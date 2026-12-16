@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist node_modules call npm.cmd install
echo Abriendo Aerolineas Rocio en http://localhost:5173 ...
start "" cmd /c "timeout /t 6 >nul & start http://localhost:5173"
call npm.cmd run dev
