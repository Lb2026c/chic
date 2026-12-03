@echo off
chcp 65001 >nul
title chic launcher
set "ROOT=%~dp0"

rem ---- Backend: install (first run only), migrate, seed ----
cd /d "%ROOT%backend"
if not exist node_modules (
  echo Installing backend dependencies, first run only...
  call npm install
  if errorlevel 1 goto :fail
)
echo Updating database...
call npm run db:migrate
if errorlevel 1 goto :fail
call npm run db:seed
if errorlevel 1 goto :fail

rem ---- Frontend: install (first run only) ----
cd /d "%ROOT%frontend"
if not exist node_modules (
  echo Installing frontend dependencies, first run only...
  call npm install
  if errorlevel 1 goto :fail
)

rem ---- Two windows: backend, and the mini program compiler (rebuilds wx_object\miniprogram on every change) ----
start "chic-backend" cmd /k "cd /d %ROOT%backend && npm run dev"
start "chic-miniprogram-build" cmd /k "cd /d %ROOT%frontend && npm run dev:mp-weixin:local"

echo.
echo Started two windows:
echo   chic-backend            http://localhost:3000
echo   chic-miniprogram-build  wait for "DONE  Build complete" before opening DevTools
echo.
echo In WeChat DevTools: import the folder  %ROOT%wx_object
echo After the build finishes, press Ctrl+B in DevTools (or Tools - Clear cache - Clear all, then compile).
echo Close the two windows to stop.
echo.
pause
exit /b 0

:fail
echo.
echo Something failed. Read the message above.
pause
exit /b 1
