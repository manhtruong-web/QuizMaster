@echo off
setlocal
title QuizMaster LAN Firewall
net session >nul 2>&1
if errorlevel 1 (
  echo This script requires Administrator privileges.
  echo Right-click this file and choose "Run as administrator".
  pause
  exit /b 1
)
netsh advfirewall firewall add rule name="QuizMaster Frontend TCP 5173" dir=in action=allow protocol=TCP localport=5173 profile=private
netsh advfirewall firewall add rule name="QuizMaster Backend TCP 5000" dir=in action=allow protocol=TCP localport=5000 profile=private
echo QuizMaster ports 5173 and 5000 are allowed on Private networks.
pause
