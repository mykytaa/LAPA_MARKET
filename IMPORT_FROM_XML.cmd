@echo off
setlocal EnableExtensions
cd /d "%~dp0"

REM Rebuild db.json from local XML+XLSX
python scripts\rebuild_from_xml_and_xlsx.py imports\collar.xml imports\price.xlsx admin-api\data\db.json

echo.
echo Done. Restart START_CLICK_ME.cmd
pause
endlocal
