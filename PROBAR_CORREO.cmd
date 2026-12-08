@echo off
rem Envia un correo de prueba con la configuracion de correo.json
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0probar_correo.ps1"
pause
