@echo off
setlocal
cd /d "%~dp0"
if errorlevel 1 exit /b 1
set "NODE_OPTIONS="
if /I "%~1"=="--check" goto check
if /I "%~1"=="--stop" goto stop
if /I "%~1"=="--no-open" goto quiet
"runtime\node.exe" "launch.mjs"
if errorlevel 1 (
  echo Motif Atlas did not start. See the message above.
  pause
  exit /b 1
)
exit /b 0
:check
"runtime\node.exe" "launch.mjs" --check
exit /b %errorlevel%
:stop
"runtime\node.exe" "launch.mjs" --stop
exit /b %errorlevel%
:quiet
"runtime\node.exe" "launch.mjs" --no-open
exit /b %errorlevel%
