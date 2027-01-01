@echo off
title Postmortem
cd /d "%~dp0"
where node >nul 2>nul || (echo Postmortem needs Node.js. Get it from https://nodejs.org & pause & exit /b 1)
if not exist node_modules (echo First start: installing... & call npm ci --ignore-scripts --no-audit --no-fund || (pause & exit /b 1))
if not exist dist\index.html (echo First start: building... & call npm run build || (pause & exit /b 1))
start "Postmortem" /min node server.mjs --open
