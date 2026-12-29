# pack.ps1 - reverse-kit 一键打包脚本（MSVC 单文件版）
# 用法：在项目根目录执行  .\pack.ps1
# 行为：编译 -> 校验单文件 -> 软件复制到 E:\reversetool-software
#       -> 安装包复制到 E:\开发环境\reversetoolkit -> 清理代码目录产物

$ErrorActionPreference = "Stop"

$code   = "E:\reversetools"
$vc     = "E:\VisualStudio\ChanPin\VC\Tools\MSVC\14.51.36231"
$sdk    = "E:\VisualStudio\Windows Kits\10"
$appDir = "E:\reversetool-software"
$pkgDir = "E:\开发环境\reversetoolkit"
$target = "x86_64-pc-windows-msvc"
$release = "$code\src-tauri\target\$target\release"

# 1. 铺设 MSVC 编译环境（vcvars 等效）
$env:Path = "$vc\bin\Hostx64\x64;$vc\bin\Hostx64\x86;$vc\bin\Hostx86\x64;$vc\bin\Hostx86\x86;E:\AppCache\Cargo\bin;$code\.workbuddy\tmp\mingw\mingw64\bin;" + $env:Path
$env:INCLUDE = "$vc\include;$sdk\Include\10.0.26100.0\ucrt;$sdk\Include\10.0.26100.0\um;$sdk\Include\10.0.26100.0\shared"
$env:LIB     = "$vc\lib\x64;$sdk\Lib\10.0.26100.0\um\x64;$sdk\Lib\10.0.26100.0\ucrt\x64;$sdk\Lib\10.0.26100.0\um\x86"
# 注意：SDK 位置由注册表 KitsRoot10 决定，如注册表仍指向旧路径，需先改注册表

# 2. 构建（node 日志走 stderr，临时放宽错误策略避免误判）
Write-Host "[1/5] 编译（MSVC 单文件版）..."
Push-Location $code
try {
    $ErrorActionPreference = "Continue"
    npm run tauri build -- --target $target *> "$code\.workbuddy\tmp\build.log"
    $buildCode = $LASTEXITCODE
    $ErrorActionPreference = "Stop"
    if ($buildCode -ne 0) { Get-Content "$code\.workbuddy\tmp\build.log"; throw "编译失败（退出码 $buildCode）" }
} finally { Pop-Location }

$exe    = "$release\reverse-kit.exe"
$setupFile = Get-ChildItem "$release\bundle\nsis" -Filter "reverse-kit_*-setup.exe" -ErrorAction SilentlyContinue |
             Sort-Object LastWriteTime -Descending | Select-Object -First 1
$setup  = if ($setupFile) { $setupFile.FullName } else { "" }
if (-not (Test-Path $exe))    { throw "未找到产物：$exe" }
if (-not $setup)              { throw "未找到安装包（bundle\nsis 下无 reverse-kit_*-setup.exe）" }

# 3. 校验：确认不再依赖 WebView2Loader.dll（单文件的关键证据）
Write-Host "[2/5] 校验单文件依赖..."
$deps = (& "$vc\bin\Hostx64\x64\dumpbin.exe" /dependents $exe | Out-String)
if ($deps -match "WebView2Loader") { throw "产物仍依赖 WebView2Loader.dll，静态链接失败" }
Write-Host "    OK - 仅系统 DLL，无伴生依赖"

# 4. 分发：软件与安装包各归其位（若软件正在运行先提示，避免文件占用）
$appExe = "$appDir\reverse-kit.exe"
if (Test-Path $appExe -PathType Leaf) {
    $running = Get-Process reverse-kit -ErrorAction SilentlyContinue
    if ($running) {
        Write-Host "提示：检测到 reverse-kit 正在运行，尝试关闭后继续..."
        try { Stop-Process -Name reverse-kit -Force -ErrorAction Stop } catch { Write-Host "无法自动关闭，请手动关闭软件后重试"; exit 1 }
        Start-Sleep 2
    }
}
Write-Host "[3/5] 复制软件到 $appDir ..."
New-Item -ItemType Directory -Force -Path $appDir, $pkgDir | Out-Null
Copy-Item $exe   $appExe -Force
Write-Host "[4/5] 复制安装包到 $pkgDir ..."
Copy-Item $setup "$pkgDir\$($setupFile.Name)" -Force

# 5. 清理代码目录里的打包产物，并记录打包时间
Write-Host "[5/5] 清理代码目录..."
$leftovers = @(Get-ChildItem $code -File -Filter "reverse-kit*.exe" -ErrorAction SilentlyContinue)
if ($leftovers.Count -gt 0) { $leftovers | Remove-Item -Force -ErrorAction SilentlyContinue }
if (Test-Path "$code\WebView2Loader.dll") { Remove-Item "$code\WebView2Loader.dll" -Force -ErrorAction SilentlyContinue }
Set-Content "$code\.workbuddy\memory\last-package.txt" (Get-Date -Format "yyyy-MM-dd HH:mm:ss")

# 6. 创建/更新开始菜单与桌面快捷方式（COM 方式，需用户亲自运行脚本时有效）
try {
    $ws = New-Object -ComObject WScript.Shell
    $iconRef = "$appDir\reverse-kit.exe,0"
    $smPath = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Reverse Kit.lnk"
    $sm = $ws.CreateShortcut($smPath)
    $sm.TargetPath = "$appDir\reverse-kit.exe"
    $sm.WorkingDirectory = $appDir
    $sm.Description = "逆向聚合工具"
    $sm.IconLocation = $iconRef
    $sm.Save()
    $deskPath = [Environment]::GetFolderPath('Desktop') + "\Reverse Kit.lnk"
    $de = $ws.CreateShortcut($deskPath)
    $de.TargetPath = "$appDir\reverse-kit.exe"
    $de.WorkingDirectory = $appDir
    $de.Description = "逆向聚合工具"
    $de.IconLocation = $iconRef
    $de.Save()
    Write-Host "快捷方式：开始菜单 + 桌面 已更新（图标指向新 exe）"
} catch {
    Write-Host "提示：快捷方式创建失败（可能被安全策略拦截），可手动右键 exe 创建"
}

Write-Host ""
Write-Host "打包完成："
Write-Host "  软件    : $appDir\reverse-kit.exe ($([math]::Round((Get-Item "$appDir\reverse-kit.exe").Length / 1MB, 2)) MB)"
Write-Host "  安装包  : $pkgDir\$($setupFile.Name) ($([math]::Round((Get-Item "$pkgDir\$($setupFile.Name)").Length / 1MB, 2)) MB)"
