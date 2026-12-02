@echo off
chcp 65001 >nul
setlocal EnableExtensions

set "SCRIPT_DIR=%~dp0"
set "PORT=4173"
set "APP_URL=http://127.0.0.1:%PORT%"
set "HEALTH_URL=%APP_URL%/api/health"

set "ROOT_DIR="
if exist "%SCRIPT_DIR%server.mjs" (
  set "ROOT_DIR=%SCRIPT_DIR%"
) else if exist "%SCRIPT_DIR%..\server.mjs" (
  for %%I in ("%SCRIPT_DIR%..") do set "ROOT_DIR=%%~fI\"
)

set "STANDALONE_HTML="
if exist "%SCRIPT_DIR%lab-standalone.html" (
  set "STANDALONE_HTML=%SCRIPT_DIR%lab-standalone.html"
) else if exist "%SCRIPT_DIR%dist\lab-standalone.html" (
  set "STANDALONE_HTML=%SCRIPT_DIR%dist\lab-standalone.html"
) else if defined ROOT_DIR (
  if exist "%ROOT_DIR%dist\lab-standalone.html" (
    set "STANDALONE_HTML=%ROOT_DIR%dist\lab-standalone.html"
  )
)

call :find_browser

where node >nul 2>nul
if errorlevel 1 goto :fallback_standalone
if not defined ROOT_DIR goto :fallback_standalone

call :check_health
if not errorlevel 1 (
  echo [综合 Lab 练习站] 检测到本地服务已在 %APP_URL% 运行。
  goto :launch_server_app
)

echo [综合 Lab 练习站] 正在启动本地 Node.js 服务 (server.mjs)...
start "综合 Lab 练习站 - 本地服务" /D "%ROOT_DIR%" /min node server.mjs

set /a WAIT_COUNT=0
:wait_health
call :check_health
if not errorlevel 1 goto :launch_server_app
set /a WAIT_COUNT+=1
if %WAIT_COUNT% GEQ 20 (
  echo [综合 Lab 练习站] 本地服务响应超时，尝试切换到离线单文件模式...
  goto :fallback_standalone
)
ping -n 1 -w 300 127.0.0.1 >nul
goto :wait_health

:launch_server_app
echo [综合 Lab 练习站] 正在打开桌面应用窗口: %APP_URL%
if defined BROWSER_EXE (
  start "" "%BROWSER_EXE%" --app=%APP_URL% --window-size=1440,900
) else (
  start "" "%APP_URL%"
)
goto :eof

:fallback_standalone
if not defined STANDALONE_HTML (
  echo [综合 Lab 练习站] 未检测到 Node.js 环境，且未找到 dist\lab-standalone.html。
  echo 请先安装 Node.js (v20+) 或运行 npm run build 生成离线单文件版本。
  pause
  exit /b 1
)

echo [综合 Lab 练习站] 使用离线单文件模式启动: %STANDALONE_HTML%
set "STANDALONE_URL=file:///%STANDALONE_HTML:\=/%"
if defined BROWSER_EXE (
  start "" "%BROWSER_EXE%" --app="%STANDALONE_URL%" --window-size=1440,900
) else (
  start "" "%STANDALONE_HTML%"
)
goto :eof

:check_health
where curl.exe >nul 2>nul
if not errorlevel 1 (
  curl.exe -fsS --max-time 1 "%HEALTH_URL%" >nul 2>nul
  exit /b %errorlevel%
)
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 -Uri '%HEALTH_URL%'; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>nul
exit /b %errorlevel%

:find_browser
set "BROWSER_EXE="
for %%P in (
  "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
  "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
  "%LocalAppData%\Microsoft\Edge\Application\msedge.exe"
  "%ProgramFiles%\Google\Chrome\Application\chrome.exe"
  "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
  "%LocalAppData%\Google\Chrome\Application\chrome.exe"
) do (
  if not defined BROWSER_EXE (
    if exist "%%~P" set "BROWSER_EXE=%%~P"
  )
)
exit /b 0
