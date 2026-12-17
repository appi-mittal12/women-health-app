@echo off
cd /d "%~dp0"
python -m pip install -r requirements.txt || (echo Install Python from python.org and tick "Add python.exe to PATH" & pause & exit /b)
start "" /b cmd /c "timeout /t 3 >nul & start http://localhost:5000"
python app.py
pause
