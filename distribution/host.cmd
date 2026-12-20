@echo off
set "FF_YTDLP_PATH=%~dp0yt-dlp.exe"
set "PATH=%~dp0;%PATH%"
"%~dp0node.exe" "%~dp0host-runtime\index.js"
