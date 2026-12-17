@echo off
chcp 65001 >nul
title Northline telefonlenke
echo.
echo Lager en lenke til telefonen. Appen ma allerede kjore (start.bat).
echo Lenken du skal apne pa telefonen kommer under "your url is".
echo Passordet pa siden vises i Chrome som et tall (IP-adressen din).
echo La dette vinduet sta apent sa lenge du bruker appen pa telefonen.
echo.
start "" https://loca.lt/mytunnelpassword
call npx.cmd --yes localtunnel --port 3000
pause
