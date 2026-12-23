@echo off
rem AI360 - Allow browser access to local Ollama, then restart Ollama.
rem Keep this file ASCII-only with CRLF line endings (Korean text breaks cmd parsing).
title AI360 - Ollama connect
set "APP=%LOCALAPPDATA%\Programs\Ollama\ollama app.exe"
echo.
echo [1/3] Setting OLLAMA_ORIGINS ...
setx OLLAMA_ORIGINS "*" >nul
set "OLLAMA_ORIGINS=*"
echo [2/3] Stopping Ollama ...
taskkill /f /im "ollama app.exe" >nul 2>&1
taskkill /f /im ollama.exe >nul 2>&1
ping -n 4 127.0.0.1 >nul
echo [3/3] Starting Ollama ...
if not exist "%APP%" goto noapp
start "" "%APP%"
echo.
echo  DONE. Open index.html again (or press F5).
echo  To undo after testing:  setx OLLAMA_ORIGINS ""
echo.
pause
exit /b 0
:noapp
echo.
echo  Settings saved, but the Ollama app was not found here:
echo  "%APP%"
echo  Please start Ollama from the Start menu.
echo.
pause
exit /b 1
