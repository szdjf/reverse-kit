# Reverse Kit · 逆向聚合工具

一个面向逆向分析 / 接口调试 / 日常开发的 Windows 桌面小工具箱，Tauri v2 + 原生 JS 构建，单文件 exe 约 7MB，无运行时依赖。

> 仅供学习与研究，请勿用于任何违法违规用途。

## 功能一览（Alt+1~8 快捷切换）

| 工具 | 说明 |
| --- | --- |
| curl 转 requests | 把 curl 命令转成 Python requests 代码，自动整理 headers/data |
| 时间戳工具 | Unix 时间戳 ↔ 北京时间（UTC+8）互转，支持秒/毫秒 |
| Base64 编解码 | 文本 ↔ Base64；解码出 PNG/JPEG/WebP/GIF/BMP/ICO 时自动预览图片，并给出尺寸与「背景图 / 滑块拼图块」参考判断（透明通道分析） |
| 加解密对照 | MD5 / SHA 系列 / RIPEMD160 / HMAC / Base64 一次性对照输出 |
| 专业加解密 | AES（CBC/ECB/CFB/OFB/CTR 多填充）、国密 SM2/SM4、PBKDF2 |
| Base64 转图片 | 从裸 Base64 / Data URI 识别格式并预览图片，显示格式、字节数、尺寸与透明通道判断 |
| 编程术语英汉互译 | 英文变量名 / 中文术语 ↔ 编程语境互译，支持 AI 逐词拆解 |
| JSON 格式化 | 格式化 / 压缩 / 转义互转 / 按路径取值（`data.list[0].token`）；容错修复（Python 字典、JSONP、缺括号/引号/逗号、多余逗号、混杂文本提取、多段 JSON 合并），可关掉容错看严格报错 |

### 编程术语英汉互译的玩法

输入 `ScrapeDiagnosisReport` 这类标识符，输出整体译文 + 逐词拆解，帮助记忆：

```
ScrapeDiagnosisReport → 抓取诊断报告（Scrape 抓取 + Diagnosis 诊断 + Report 报告）
add_messages → 追加消息（add 添加 + messages 消息）
thread_id → 线程 ID（thread 线程 + id）
```

反过来输入中文术语，自动识别方向译成英文（反向词典 + AI）：

```
配置项 → config item（配置 config + 项 item）
集合 → collection
爬取诊断报告 → scrape diagnostic report
```

- 内置离线词典：常见编程术语零延迟、零错译（`collection → 集合`，不是「收藏品」）
- 可接 AI（默认智谱 GLM-4-Flash 免费档）：词典优先，生僻词逐个问 AI 再拼回去，AI 挂了自动回退离线
- snake_case / camelCase / PascalCase / 点号路径通吃，专名（openai、json…）保留原文

## 开发与构建

```bash
npm install            # 安装前端依赖
npm run dev            # Vite 开发服务器（浏览器调试）
npm run tauri dev      # Tauri 桌面窗口调试
npm run tauri build    # 构建 release exe
```

环境要求：Node.js 18+、Rust（MSVC 工具链）、WebView2（Win10/11 自带）。

## AI 翻译配置

三种方式，优先级：界面填写 > 本地私有文件 > 内置默认：

1. **界面配置（推荐）**：翻译页配置面板直接填 API Key / 接口地址 / 模型，保存即生效，存于应用本地
2. **本地文件**：复制 `ai-translate.config.example.js` 为 `ai-translate.config.local.js` 并填入 Key（该文件已被 .gitignore，不会误提交）
3. 什么都不配也能用——离线词典模式照常工作

任何 OpenAI 兼容接口均可（智谱 / DeepSeek / OpenAI 等），改 `baseUrl` 即可。真实 Key 永远不会进 git 仓库：本地文件被 gitignore，构建时经 vite `define` 注入。

## 项目结构

```
├── index.html                 # 单页入口 + 八个工具面板骨架
├── src/main.js                # 工具状态机、面板渲染、事件分发
├── src/lib/tools.js           # 各工具实现（curl 解析、加解密、编解码、JSON 处理）
├── src/lib/translator.js      # 术语翻译内核：词典 + 拆词 + AI 调度
├── ai-translate.config.example.js  # AI 配置模板
├── pack.ps1                   # 一键打包脚本（MSVC 编译 + 产物分发）
└── src-tauri/                 # Rust 侧：窗口、图标、AI 请求代理（绕过 CORS）
```

## License

MIT
