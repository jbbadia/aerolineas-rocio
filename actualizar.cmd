@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Actualizar Aerolineas Rocio desde GitHub
echo ^(Cierra antes la ventana de la app si esta abierta.^)
echo.
where git >nul 2>nul || (echo Falta Git. Instalalo desde https://git-scm.com & pause & exit /b 1)
for /f %%b in ('git rev-parse --abbrev-ref HEAD') do set RAMA=%%b
if not "%RAMA%"=="main" (echo Estas en la rama "%RAMA%". Cambia a main antes de actualizar. & pause & exit /b 1)
git remote get-url origin | findstr /i "jbbadia/aerolineas-rocio" >nul || (echo El repositorio remoto no es jbbadia/aerolineas-rocio: no actualizo. & pause & exit /b 1)
git diff --quiet && git diff --cached --quiet || (echo Hay cambios locales sin subir: no actualizo para no perderlos. & pause & exit /b 1)
rem server\.env (tus claves) y server\data (precios guardados) estan fuera de git: no se tocan.
git pull --ff-only || (echo No se pudo actualizar ^(sin conexion o cambios incompatibles^). & pause & exit /b 1)
call npm.cmd ci || (echo Fallo al instalar dependencias. & pause & exit /b 1)
call npm.cmd run build || (echo Fallo al preparar la web. & pause & exit /b 1)
echo.
echo Listo. Abre arrancar.cmd para usar la version nueva.
pause
