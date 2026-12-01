@echo off
setlocal
title Ritham ERP - Purge Transactional Database
cls

echo =======================================================================
echo                  RITHAM ERP - DATABASE PURGE UTILITY
echo   Clears: customers, measurements, orders, payments, production, OCR
echo   Keeps : branches, roles, departments, employees/users, stages
echo =======================================================================
echo.

set "FORCE_FLAG=0"
set "TARGET_MODE=AUTO"

:parse_args
if "%~1"=="" goto :args_done
if /I "%~1"=="--force" set "FORCE_FLAG=1"
if /I "%~1"=="-Force" set "FORCE_FLAG=1"
if /I "%~1"=="Both" set "TARGET_MODE=Both"
if /I "%~1"=="H2" set "TARGET_MODE=H2"
if /I "%~1"=="Postgres" set "TARGET_MODE=Postgres"
shift
goto :parse_args

:args_done
if "%FORCE_FLAG%"=="1" goto :confirmed

echo WARNING: This permanently deletes all customers, measurements, orders,
echo payments, production tracking, and migration records.
echo.
set "CONFIRM="
set /p "CONFIRM=Type PURGE to continue (or press Enter to cancel): "
if "%CONFIRM%"=="PURGE" goto :confirmed

echo.
echo Aborted. No database changes were made.
if "%FORCE_FLAG%"=="0" pause
exit /b 0

:confirmed
echo.
if not "%TARGET_MODE%"=="AUTO" goto :check_server

set "ERP_H2_FILE=%~dp0data\ritham_erp.mv.db"
for /f "usebackq delims=" %%T in (`powershell -NoProfile -ExecutionPolicy Bypass -Command "$hasH2 = Test-Path -LiteralPath $env:ERP_H2_FILE; $hasPg = (Test-Path 'C:\Program Files\PostgreSQL\17\bin\psql.exe') -and [bool](Get-NetTCPConnection -LocalPort 5432 -State Listen -ErrorAction SilentlyContinue); if ($hasH2 -and $hasPg) { 'Both' } elseif ($hasH2) { 'H2' } elseif ($hasPg) { 'Postgres' } else { 'NONE' }"`) do set "TARGET_MODE=%%T"

if not "%TARGET_MODE%"=="NONE" goto :check_server
echo ERROR: Neither H2 database ^(data\ritham_erp.mv.db^) nor running PostgreSQL ^(port 5432^) was detected.
if "%FORCE_FLAG%"=="0" pause
exit /b 1

:check_server
set "SERVER_WAS_RUNNING=0"
if /I "%TARGET_MODE%"=="Postgres" goto :run_purge

echo [1/3] Checking running Ritham ERP server processes ^(H2 lock release^)...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$procs = Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'java.exe' -or $_.Name -eq 'javaw.exe') -and ($_.CommandLine -like '*RithamErpApplication*' -or $_.CommandLine -like '*target-server*spring-boot:run*') }; if ($procs) { Write-Host 'Stopping Ritham ERP server to release H2 database lock...'; $procs | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; for ($w=0; $w -lt 25; $w++) { if (-not (Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue)) { break }; Start-Sleep -Milliseconds 250 }; Start-Sleep -Milliseconds 500; exit 10 } exit 0"
if %ERRORLEVEL% EQU 10 set "SERVER_WAS_RUNNING=1"

:run_purge
echo [2/3] Purging target database^(s^): %TARGET_MODE%...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\db\purge-transactional-data.ps1" -Target "%TARGET_MODE%" -Force
set "PURGE_EXIT=%ERRORLEVEL%"

echo.
if "%PURGE_EXIT%"=="0" goto :purge_ok

echo =======================================================================
echo   DATABASE PURGE FAILED ^(Exit Code: %PURGE_EXIT%^)
echo =======================================================================
if "%FORCE_FLAG%"=="0" pause
exit /b %PURGE_EXIT%

:purge_ok
echo [3/3] Database purge finished successfully.
echo =======================================================================
if not "%SERVER_WAS_RUNNING%"=="1" goto :done

echo Note: The Ritham ERP server was stopped to unlock the H2 database file.
if "%FORCE_FLAG%"=="1" goto :done_unattended

set "RESTART_CHOICE="
set /p "RESTART_CHOICE=Start Ritham ERP server now? (Y/N): "
if /I "%RESTART_CHOICE%"=="Y" (
    start "" "%~dp0start.bat"
    exit /b 0
)
goto :done

:done_unattended
echo Run start.bat when ready to start the server again.
exit /b 0

:done
if "%FORCE_FLAG%"=="0" pause
exit /b 0
