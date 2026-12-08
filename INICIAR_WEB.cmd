@echo off
rem Arranca (o reinicia) la web de Bobmoulds en http://localhost:8787/cerebro
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0iniciar_web.ps1"
pause
