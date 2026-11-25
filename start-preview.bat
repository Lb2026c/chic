@echo off
chcp 65001 >nul
title chic preview launcher
set "ROOT=D:\Projects\Study\learn\chic"

rem ---- If WeChat DevTools is installed elsewhere, put the full path of cli.bat here ----
set "DEVTOOLS_CLI="

echo.
echo [1/4] Backing up database (backend)...
cd /d "%ROOT%\backend"
call npm run db:backup
if errorlevel 1 (
  echo.
  echo Backup failed. Check the message above. Press any key to continue anyway, or close this window to stop.
  pause >nul
)

echo.
echo [1.5/4] Applying database migrations...
call npm run db:migrate
if errorlevel 1 (
  echo.
  echo Migration failed. Check the message above. Press any key to continue anyway, or close this window to stop.
  pause >nul
)

echo.
echo [2/4] Starting backend in a new window (http://localhost:3000)...
start "chic-backend" cmd /k "cd /d %ROOT%\backend && npm run dev"

echo.
echo [3/4] Starting mini program compiler in a new window...
start "chic-frontend" cmd /k "cd /d %ROOT%\frontend && npm run dev:mp-weixin:local"

echo.
echo [4/4] Opening WeChat DevTools...
if not defined DEVTOOLS_CLI (
  for %%P in (
    "C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat"
    "C:\Program Files\Tencent\微信web开发者工具\cli.bat"
    "D:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat"
    "D:\Program Files\Tencent\微信web开发者工具\cli.bat"
    "D:\微信web开发者工具\cli.bat"
  ) do if exist %%P if not defined DEVTOOLS_CLI set "DEVTOOLS_CLI=%%~P"
)
if defined DEVTOOLS_CLI (
  echo Waiting 25 seconds for the first compile to finish...
  timeout /t 25 /nobreak >nul
  call "%DEVTOOLS_CLI%" open --project "%ROOT%\wx_object"
) else (
  echo.
  echo WeChat DevTools was not found automatically.
  echo Open it yourself and import this folder:  %ROOT%\wx_object
  echo AppID: wxf9603639f22e48ab
)

echo.
echo Done. Keep the two new windows open while previewing. This window can be closed.
pause
