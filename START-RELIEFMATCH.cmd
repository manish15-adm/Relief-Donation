@echo off
setlocal
cd /d "%~dp0"
where docker >nul 2>&1
if errorlevel 1 (
  echo Install and start Docker Desktop before running ReliefMatch.
  pause
  exit /b 1
)
if not exist ".env" copy ".env.prod" ".env" >nul
if not defined PORT set PORT=8080
docker compose -f docker-compose.prod.yml up -d --build
if errorlevel 1 (
  echo Docker could not start ReliefMatch. Check Docker Desktop and DEPLOY.md.
  pause
  exit /b 1
)
echo ReliefMatch starting at http://localhost:%PORT% . Wait briefly for the services to be healthy.
start "" "http://localhost:%PORT%"
pause
