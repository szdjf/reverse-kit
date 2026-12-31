#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde_json::json;
use std::sync::{mpsc, Mutex};
use tauri::{Emitter, Manager};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    RegisterHotKey, UnregisterHotKey, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CreateIconFromResourceEx, PeekMessageW, SendMessageW, SetClassLongPtrW, GCLP_HICON, ICON_BIG,
    LR_DEFAULTCOLOR, MSG, PM_REMOVE, WM_HOTKEY, WM_SETICON,
};

// 系统级快捷键：WebView2 会把 Alt+数字截在系统层，前端 keydown 收不到，
// 因此在原生层用 RegisterHotKey 注册并转发给前端；可由界面随时关闭避免冲突。
// 注意：RegisterHotKey(NULL, ...) 把 WM_HOTKEY 投递给「调用线程」，
// 所以注册与消息循环必须在同一个线程里执行。
type HotkeyRequest = (bool, &'static str, mpsc::Sender<String>);
static HOTKEY_SENDER: Mutex<Option<mpsc::Sender<HotkeyRequest>>> = Mutex::new(None);
const HOTKEY_BASE_ID: i32 = 1001;

fn unregister_hotkeys() {
    for i in 0..8 {
        unsafe { UnregisterHotKey(std::ptr::null_mut(), HOTKEY_BASE_ID + i) };
    }
}

fn register_hotkeys(scheme: &str) -> (usize, usize) {
    unregister_hotkeys();
    let mods = if scheme == "ctrlshift" {
        MOD_CONTROL | MOD_SHIFT | MOD_NOREPEAT
    } else {
        MOD_ALT | MOD_NOREPEAT
    };
    let mut ok = 0;
    let mut failed = 0;
    for i in 0..8u32 {
        let id = HOTKEY_BASE_ID + i as i32;
        let vk = b'1' as u32 + i;
        if unsafe { RegisterHotKey(std::ptr::null_mut(), id, mods, vk) } != 0 {
            ok += 1;
        } else {
            failed += 1;
        }
    }
    (ok, failed)
}

#[tauri::command]
fn set_shortcuts(enabled: bool, scheme: String) -> Result<String, String> {
    let scheme: &'static str = if scheme == "ctrlshift" { "ctrlshift" } else { "alt" };
    let sender = HOTKEY_SENDER
        .lock()
        .map_err(|_| "快捷键状态锁异常".to_string())?
        .clone()
        .ok_or_else(|| "快捷键线程未初始化".to_string())?;
    let (reply_tx, reply_rx) = mpsc::channel();
    sender
        .send((enabled, scheme, reply_tx))
        .map_err(|e| format!("快捷键线程已退出：{}", e))?;
    reply_rx
        .recv_timeout(std::time::Duration::from_secs(2))
        .map_err(|e| format!("快捷键设置超时：{}", e))
}

fn spawn_hotkey_thread(app: tauri::AppHandle, rx: mpsc::Receiver<HotkeyRequest>) {
    std::thread::spawn(move || {
        let mut enabled = false;
        let mut msg: MSG = unsafe { std::mem::zeroed() };
        loop {
            while let Ok((en, scheme, reply)) = rx.try_recv() {
                enabled = en;
                let status = if en {
                    let (ok, failed) = register_hotkeys(scheme);
                    let name = if scheme == "ctrlshift" { "Ctrl+Shift+1~8" } else { "Alt+1~8" };
                    if ok == 0 {
                        format!("{} 已被其他程序占用，请切换方案或关闭快捷键", name)
                    } else if failed > 0 {
                        format!("{} 已启用（{} 个键位被占用）", name, failed)
                    } else {
                        format!("{} 已启用", name)
                    }
                } else {
                    unregister_hotkeys();
                    "快捷键已关闭".into()
                };
                let _ = reply.send(status);
            }
            while unsafe { PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_REMOVE) } != 0 {
                if msg.message == WM_HOTKEY {
                    let id = msg.wParam as i32;
                    if (HOTKEY_BASE_ID..HOTKEY_BASE_ID + 8).contains(&id) && enabled {
                        let _ = app.emit("tool-shortcut", (id - HOTKEY_BASE_ID + 1) as u32);
                    }
                }
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
    });
}


// tao 的 set_icon 只设置 WM_SETICON(ICON_SMALL)，ICON_BIG 槽为空；
// 第三方任务栏（Seelen dock 等）读取大图标失败会显示占位图。
// 这里从 exe 内嵌 ico 取 64x64 条目构造 HICON，挂到 BIG 槽 + 窗口类图标。
fn set_big_icon_from_ico(hwnd: isize, ico: &[u8]) {
    let n = u16::from_le_bytes([ico[4], ico[5]]) as usize;
    for i in 0..n {
        let off = 6 + i * 16;
        if off + 16 > ico.len() {
            break;
        }
        if ico[off] == 64 {
            let size = u32::from_le_bytes(ico[off + 8..off + 12].try_into().unwrap()) as usize;
            let data_off =
                u32::from_le_bytes(ico[off + 12..off + 16].try_into().unwrap()) as usize;
            if data_off + size > ico.len() {
                break;
            }
            // CreateIconFromResourceEx 接收裸图标资源数据（BITMAPINFOHEADER 起），不带 ICO 文件头
            let dib = &ico[data_off..data_off + size];
            let hicon = unsafe {
                CreateIconFromResourceEx(
                    dib.as_ptr(),
                    dib.len() as u32,
                    1,
                    0x0003_0000,
                    0,
                    0,
                    LR_DEFAULTCOLOR,
                )
            };
            if !hicon.is_null() {
                unsafe {
                    SendMessageW(
                        hwnd as *mut core::ffi::c_void,
                        WM_SETICON,
                        ICON_BIG as usize,
                        hicon as isize,
                    );
                    // 有的任务栏读窗口类图标而非 WM_GETICON，两者都设
                    SetClassLongPtrW(
                        hwnd as *mut core::ffi::c_void,
                        GCLP_HICON as i32,
                        hicon as isize,
                    );
                }
            }
            break;
        }
    }
}

// 由 Rust 后端发起 AI 请求，绕开 WebView2 的 CORS 限制。
// 前端 fetch 会因智谱接口缺少 Access-Control-Allow-Origin 而失败（Failed to fetch），
// 后端请求不受浏览器同源策略约束。
#[tauri::command]
async fn ai_translate(
    base_url: String,
    api_key: String,
    model: String,
    system_prompt: String,
    text: String,
    temperature: f64,
) -> Result<String, String> {
    let base = base_url.trim_end_matches('/');
    let url = format!("{}/chat/completions", base);

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| format!("创建客户端失败：{}", e))?;

    let body = json!({
        "model": model,
        "temperature": temperature,
        "messages": [
            { "role": "system", "content": system_prompt },
            { "role": "user", "content": text }
        ]
    });

    let resp = client
        .post(&url)
        .header("Content-Type", "application/json")
        .header("Authorization", format!("Bearer {}", api_key))
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("请求失败：{}", e))?;

    let status = resp.status();
    let raw = resp
        .text()
        .await
        .map_err(|e| format!("读取响应失败：{}", e))?;

    if !status.is_success() {
        let snippet: String = raw.chars().take(200).collect();
        return Err(format!("HTTP {}：{}", status.as_u16(), snippet));
    }

    let value: serde_json::Value =
        serde_json::from_str(&raw).map_err(|e| format!("解析响应失败：{}", e))?;

    let content = value
        .get("choices")
        .and_then(|c| c.get(0))
        .and_then(|c| c.get("message"))
        .and_then(|m| m.get("content"))
        .and_then(|c| c.as_str());

    match content {
        Some(c) if !c.trim().is_empty() => Ok(c.trim().to_string()),
        _ => {
            let err = value.get("error").map(|e| e.to_string()).unwrap_or_default();
            let snippet: String = err.chars().take(200).collect();
            Err(format!("AI 返回内容为空：{}", snippet))
        }
    }
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![ai_translate, set_shortcuts])
        .setup(|app| {
            let (tx, rx) = mpsc::channel::<HotkeyRequest>();
            *HOTKEY_SENDER.lock().unwrap() = Some(tx);
            spawn_hotkey_thread(app.handle().clone(), rx);
            // 显式设置窗口图标：Tauri 默认只注册 small 图标（WM_GETICON ICON_BIG 为空），
            // 第三方任务栏（如 Seelen dock）读取大图标失败时会显示占位图。
            if let Some(win) = app.get_webview_window("main") {
                if let Ok(hwnd) = win.hwnd() {
                    set_big_icon_from_ico(hwnd.0 as isize, include_bytes!("../icons/icon.ico"));
                }
                if let Some(icon) = tauri::image::Image::from_bytes(include_bytes!("../icons/icon.png")).ok() {
                    let _ = win.set_icon(icon);
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
