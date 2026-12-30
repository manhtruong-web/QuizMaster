@echo off
setlocal
title QuizMaster LAN
cd /d "%~dp0"

for /f "delims=" %%A in ('powershell -NoProfile -Command "(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -like '192.168.*' -or $_.IPAddress -like '10.*' -or $_.IPAddress -like '172.*' } | Sort-Object PrefixLength | Select-Object -First 1 -ExpandProperty IPAddress)"') do set LAN_IP=%%A
if "%LAN_IP%"=="" (
  for /f "delims=" %%A in ('powershell -NoProfile -Command "(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | Sort-Object PrefixLength | Select-Object -First 1 -ExpandProperty IPAddress)"') do set LAN_IP=%%A
)

echo ==================================================
echo QuizMaster - LAN
echo ==================================================
echo LAN IP: %LAN_IP%
echo Frontend: http://%LAN_IP%:5173
echo Backend:  http://%LAN_IP%:5000
echo ==================================================

start "QuizMaster Backend" cmd /k "cd /d ""%~dp0QuizMaster\backend"" && npm.cmd run dev"
start "QuizMaster Frontend" cmd /k "cd /d ""%~dp0QuizMaster\frontend"" && npm.cmd run dev"

echo Backend and Frontend windows have been opened.
echo Press Enter to close this launcher.
pause >nul
