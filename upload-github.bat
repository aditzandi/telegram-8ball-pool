@echo off
cd /d "%~dp0"
git add .
git commit -m "Auto update Pool Arena"
git push -f origin main
echo.
echo === UPLOAD TO GITHUB COMPLETE ===
pause
