@echo off
rem agent-kit installer for Windows cmd.
rem One command in cmd (curl ships with Windows 10 and 11):
rem   curl -fsSLo "%TEMP%\agent-kit.bat" https://raw.githubusercontent.com/Justsav1e/agent-kit/main/install.bat && "%TEMP%\agent-kit.bat"
rem From a ZIP copy: double-click this file.
rem Downloads the kit to %USERPROFILE%\.agent-kit (running it again updates it) and starts install.mjs,
rem which asks what to install. The intro animation plays in cmd too.
rem This file is ASCII only and does not call chcp: cmd parses .bat in the OEM code page,
rem so Cyrillic here breaks on some PCs. Node prints Russian text itself via the Unicode console API.
setlocal
set "REPO=https://github.com/Justsav1e/agent-kit.git"
if defined AGENT_KIT_DIR (set "DIR=%AGENT_KIT_DIR%") else (set "DIR=%USERPROFILE%\.agent-kit")

rem everything at once, one list: otherwise people install one thing, rerun and only then learn about the next
set "MISSING="
where node >nul 2>nul || (set "MISSING=1" & echo   - Node.js 22 or newer, with npm: https://nodejs.org   winget install -e --id OpenJS.NodeJS.LTS)
where node >nul 2>nul && (where npx >nul 2>nul || (set "MISSING=1" & echo   - npm/npx, comes with Node.js: https://nodejs.org   winget install -e --id OpenJS.NodeJS.LTS))
where git >nul 2>nul || (set "MISSING=1" & echo   - git: https://git-scm.com   winget install -e --id Git.Git)
if defined MISSING (
  echo.
  echo Install everything above, open a new cmd window and run the installer again.
  pause
  exit /b 1
)

if exist "%~dp0install.mjs" (
  set "KIT=%~dp0."
) else if exist "%DIR%\.git" (
  echo Updating agent-kit in %DIR%
  git -C "%DIR%" pull --ff-only -q || echo Could not update, using the existing copy
  set "KIT=%DIR%"
) else (
  echo Downloading agent-kit to %DIR%
  git clone --depth 1 -q "%REPO%" "%DIR%" || (echo Download failed & pause & exit /b 1)
  set "KIT=%DIR%"
)

node "%KIT%\install.mjs" %*
set "CODE=%ERRORLEVEL%"
pause
exit /b %CODE%
