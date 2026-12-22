@echo off
cd /d "%~dp0"
set "PORT=3179"
set "NODE_ENV=production"
set "ALLOW_PASOKHNAME_PAGES=1"
call npm start
if errorlevel 1 pause
