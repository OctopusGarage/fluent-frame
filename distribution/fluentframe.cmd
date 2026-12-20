@echo off
if "%~1"=="update" (
  powershell.exe -NoProfile -File "%~dp0install.ps1"
  exit /b
)
"%~dp0node.exe" "%~dp0manage.mjs" "%~1"
if errorlevel 1 exit /b 1
if "%~1"=="uninstall" rmdir /s /q "%~dp0"
