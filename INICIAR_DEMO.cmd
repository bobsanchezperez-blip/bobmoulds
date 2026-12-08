@echo off
rem Publica la demo privada de Bobmoulds para los emails de invitados.txt
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0iniciar_demo.ps1"
pause
