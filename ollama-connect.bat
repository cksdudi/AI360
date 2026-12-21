@echo off
chcp 65001 >nul
echo [AI360] Ollama 접속 허용 설정 후 Ollama를 다시 시작합니다...
rem 1) 사용자 환경변수 OLLAMA_ORIGINS=* (index.html을 파일로 바로 열어도 Ollama 호출 허용)
setx OLLAMA_ORIGINS "*" >nul
set OLLAMA_ORIGINS=*
rem 2) 실행 중인 Ollama 종료
taskkill /f /im "ollama app.exe" >nul 2>&1
taskkill /f /im ollama.exe >nul 2>&1
timeout /t 3 /nobreak >nul
rem 3) 새 설정으로 Ollama 다시 시작
start "" "%LOCALAPPDATA%\Programs\Ollama\ollama app.exe"
echo [AI360] 완료. 이제 AI360(index.html)을 새로고침하면 Gemma3에 자동 연결됩니다.
echo 시험이 끝나면 setx OLLAMA_ORIGINS "" 로 해제하세요.
timeout /t 5 >nul
