@echo off
chcp 65001 >nul
title chic push to gitee
set "ROOT=D:\Projects\Study\learn\chic"
set "REMOTE=https://gitee.com/lb666uhiuiho/chic.git"
set "BRANCH=main"

cd /d "%ROOT%"

where git >nul 2>nul
if errorlevel 1 (
  echo Git was not found. Install Git for Windows first: https://git-scm.com/download/win
  pause
  exit /b 1
)

echo.
echo [1/5] Checking remote...
git remote get-url origin >nul 2>nul
if errorlevel 1 (
  git remote add origin %REMOTE%
  echo Added remote origin = %REMOTE%
) else (
  git remote set-url origin %REMOTE%
  echo Remote origin set to %REMOTE%
)

echo.
echo [2/5] Checking commit author...
for /f "delims=" %%i in ('git config user.name') do set "GIT_NAME=%%i"
for /f "delims=" %%i in ('git config user.email') do set "GIT_MAIL=%%i"
if not defined GIT_NAME (
  echo user.name is not set. Run these two commands once, then run this script again:
  echo   git config --global user.name "your name"
  echo   git config --global user.email "your email"
  pause
  exit /b 1
)
echo Author: %GIT_NAME% ^<%GIT_MAIL%^>

echo.
echo [3/5] Files that will be committed (.env, databases and node_modules are ignored):
git add -A
git status --short
echo.
echo Check the list above. If it contains anything secret (a .env file, a key, a database), close this window now.
pause

echo.
echo [4/5] Committing...
git diff --cached --quiet
if errorlevel 1 (
  git commit -m "feat: 没有衣橱也能用、小程序登录、早晨提醒、穿搭日历、备用天气源" -m "详见 一橱晴好项目文档.md"
  if errorlevel 1 ( echo Commit failed. & pause & exit /b 1 )
) else (
  echo Nothing new to commit.
)

echo.
echo [5/5] Pushing to Gitee (a sign-in window may appear: use your Gitee account, or a private access token as the password)...
git push -u origin %BRANCH%
if errorlevel 1 (
  echo.
  echo Push failed. Common reasons:
  echo   1. Wrong account or password. Gitee often needs a private access token instead of the password:
  echo      Gitee - Settings - Private tokens.
  echo   2. The Gitee repository is not empty (it was created with a README or license),
  echo      so its history differs from yours. Do NOT force push. Send me the message above.
  pause
  exit /b 1
)

echo.
echo Done. Open https://gitee.com/lb666uhiuiho/chic to check.
pause
