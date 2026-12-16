@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Aerolineas Rocio
where node >nul 2>nul || (
  echo Falta Node.js. Instalalo desde https://nodejs.org ^(version LTS^) y vuelve a abrir este archivo.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Instalando dependencias ^(solo la primera vez^)...
  call npm.cmd ci || call npm.cmd install || (pause & exit /b 1)
)
if not exist server\.env (
  echo Falta la configuracion de las claves. Abriendo el asistente...
  call npm.cmd run setup
)
echo Preparando la web...
call npm.cmd run build >nul 2>nul || (
  echo No se pudo preparar la web. Revisa el mensaje de error:
  call npm.cmd run build
  pause
  exit /b 1
)
echo.
echo Aerolineas Rocio: http://localhost:8787
echo El navegador se abrira solo cuando este lista. Para cerrarla, cierra esta ventana.
echo.
rem Abre el navegador cuando el servidor responda (no tras un tiempo fijo).
start "" powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 90;$i++){try{Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8787/api/health -TimeoutSec 2 | Out-Null; Start-Process 'http://localhost:8787'; break}catch{Start-Sleep 1}}"
call npm.cmd start
pause
