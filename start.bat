@echo off
chcp 65001 >nul
title Northline
cd /d "%~dp0"

echo.
echo === 1/3 Installerer pakker (forste gang tar det litt tid) ===
call npm.cmd install
if errorlevel 1 goto feil

set "PGBIN="
for /d %%D in ("C:\Program Files\PostgreSQL\*") do set "PGBIN=%%D\bin"
if not defined PGBIN (
  echo Fant ikke PostgreSQL i C:\Program Files\PostgreSQL
  goto feil
)
set "PGPASSWORD=postgres"
set "PGCLIENTENCODING=UTF8"
set "PSQL=%PGBIN%\psql.exe"

echo.
echo === 2/3 Setter opp databasen med ferske testdata ===
"%PSQL%" -U postgres -h localhost -q -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS northline WITH (FORCE);" || goto feil
"%PSQL%" -U postgres -h localhost -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE northline ENCODING 'UTF8' TEMPLATE template0;" || goto feil
"%PSQL%" -U postgres -h localhost -d northline -q -v ON_ERROR_STOP=1 -v app_passord=northline -f db\00_roller.sql || goto feil
"%PSQL%" -U postgres -h localhost -d northline -q -v ON_ERROR_STOP=1 -f db\01_schema.sql || goto feil
"%PSQL%" -U postgres -h localhost -d northline -q -v ON_ERROR_STOP=1 -f db\02_tilgang.sql || goto feil
"%PSQL%" -U postgres -h localhost -d northline -q -v ON_ERROR_STOP=1 -f db\03_testdata.sql || goto feil
echo Databasen er klar.

echo.
echo === 3/3 Starter appen ===
echo La dette vinduet sta apent mens du bruker appen. Lukk det for a stoppe appen.
start "" cmd /c "timeout /t 6 >nul & start http://localhost:3000"
call npm.cmd start
goto slutt

:feil
echo.
echo Noe gikk galt. Se feilmeldingen over.
pause
exit /b 1

:slutt
pause
