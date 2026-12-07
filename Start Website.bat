@echo off
rem Double-click to view the site. Browsers block 3D models and scripts on pages opened
rem straight from disk (file:///), so this serves the folder on http://127.0.0.1:5173
cd /d "%~dp0"
set PORT=5173
set URL=http://127.0.0.1:%PORT%/

rem Already running? Just open it.
curl -s -o nul --max-time 2 %URL% && (start "" %URL% & exit /b)

echo Starting the Oni Ronin site on %URL%
echo Keep this window open while you browse. Close it to stop the server.
echo.
start "" cmd /c "timeout /t 2 >nul & start "" %URL%"

where python >nul 2>nul && (python -m http.server %PORT% --bind 127.0.0.1 & goto :end)
where py >nul 2>nul && (py -m http.server %PORT% --bind 127.0.0.1 & goto :end)
where npx >nul 2>nul && (npx --yes http-server -p %PORT% -a 127.0.0.1 -c-1 & goto :end)

echo Could not find Python or Node.js to run a local server.
echo Install Python from https://www.python.org/downloads/ and run this file again.
:end
pause
