@echo off
setlocal
set "ADB=%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe"
if exist "%ADB%" goto have_adb
set "ADB=adb"
where adb >nul 2>&1 || goto missing_adb
:have_adb
if not exist "%~dp0ReVive-USB-Test.apk" goto missing_apk
"%ADB%" -d get-state >nul 2>&1 || goto no_phone
"%ADB%" -d reverse tcp:4543 tcp:4543 || goto failed
set "REVIVE_APK_DIR=%~dp0"
set "HASH="
for /f %%I in ('powershell -NoProfile -Command "(Get-FileHash -LiteralPath (Join-Path $env:REVIVE_APK_DIR 'ReVive-USB-Test.apk')).Hash.Substring(0,12)"') do set "HASH=%%I"
if not defined HASH goto failed
"%ADB%" -d push "%~dp0ReVive-USB-Test.apk" "/sdcard/Download/ReVive-USB-%HASH%.apk" || goto failed
echo USB connection ready. Open ReVive-USB-%HASH%.apk in Downloads on your phone.
echo Leave the cable connected while you sign in and save your repetitions.
pause
exit /b 0
:no_phone
echo Connect one USB-debugging-authorized Android phone using a data cable, then retry.
goto failed
:missing_adb
echo Android platform-tools could not be found on this laptop.
goto failed
:missing_apk
echo Place this launcher alongside ReVive-USB-Test.apk, then retry.
:failed
pause
exit /b 1
