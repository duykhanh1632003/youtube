@echo off
setlocal
pushd "%~dp0" || exit /b 1
set "PYTHONUTF8=1"
where py >nul 2>&1
if errorlevel 1 (
    python -m studio dev
) else (
    py -3 -m studio dev
)
set "STUDIO_EXIT=%errorlevel%"
popd
if not "%STUDIO_EXIT%"=="0" pause
exit /b %STUDIO_EXIT%
