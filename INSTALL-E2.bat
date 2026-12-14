@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Healthy Vibes E.2.0
set "HV_HOME=%~dp0"
set "HV_ZIP=%~dp0Healthy_Vibes_E2.0_Database_Optimization.zip"
set "HV_SHA=9a0145ab7ffaa0bc4edd4f116df60a1e57fd34818ebff5ba3af9f56bdc6cea2a"
set "HV_WORK=%TEMP%\HealthyVibes-%RANDOM%-%RANDOM%-%RANDOM%"
echo Healthy Vibes E.2.0 - Instalasi dan rollback
if not exist "%HV_ZIP%" (
 echo STOP: letakkan ZIP asli dan INSTALL-E2.bat di folder yang sama. Periksa nama ZIP.
 goto fail
)
where.exe node.exe >nul 2>&1
if errorlevel 1 (
 echo STOP: pasang Node.js 22 atau lebih baru.
 goto fail
)
powershell.exe -NoLogo -NoProfile -Command "$ErrorActionPreference='Stop';try {if ((Get-FileHash -LiteralPath $env:HV_ZIP -Algorithm SHA256).Hash -ne $env:HV_SHA) {throw 'ZIP berbeda atau rusak. Unduh ulang pasangan ZIP dan BAT.'}; if (Test-Path -LiteralPath $env:HV_WORK) {throw 'Folder sementara sudah ada. Coba kembali.'}; Expand-Archive -LiteralPath $env:HV_ZIP -DestinationPath $env:HV_WORK } catch { Write-Host $_.Exception.Message;exit 1 }"
if errorlevel 1 goto fail
node.exe "%HV_WORK%\healthyvibes\installer\install.cjs"
set "HV_RC=%ERRORLEVEL%"
powershell.exe -NoProfile -Command "Remove-Item -LiteralPath $env:HV_WORK -Recurse -Force -ErrorAction SilentlyContinue"
if not "%HV_RC%"=="0" goto fail
echo Proses selesai sesuai pilihan. Deployment Google tetap manual.
pause
exit /b 0
:fail
echo Proses dihentikan. Jangan deploy sebelum kesalahan diatasi.
pause
exit /b 1
