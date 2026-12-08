@echo off
setlocal
set "PY=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
if not exist "%PY%" set "PY=python.exe"
echo Actualizando moldes en la sala VR y notas de Obsidian...
"%PY%" -B "%~dp0sincronizar_ecosistema.py"
pause
