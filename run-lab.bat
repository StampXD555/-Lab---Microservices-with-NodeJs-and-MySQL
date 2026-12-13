@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto nonode
if exist "C:\Program Files\Docker\Docker\resources\bin\docker.exe" set "PATH=%PATH%;C:\Program Files\Docker\Docker\resources\bin"
where docker >nul 2>nul
if errorlevel 1 goto local

:checkdocker
docker info >nul 2>nul
if not errorlevel 1 goto run
echo Docker is installed but not running.
echo Open Docker Desktop, wait for "Engine running", then press any key here.
pause >nul
goto checkdocker

:local
if exist .db-ready goto run

set "MYSQL=C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe"
echo First time only: creating the lab databases in your MySQL.
echo Type your MySQL ROOT password when asked.
"%MYSQL%" -uroot -p < db\init\01-init.sql
if errorlevel 1 goto dbfail
echo ok> .db-ready

:run
node run-all.mjs
pause
exit /b

:nonode
echo Node.js was not found. Install Node.js 20 or newer, then run this again.
pause
exit /b 1

:dbfail
echo Database setup failed. Check the password and that the MySQL80 service is running.
pause
exit /b 1
