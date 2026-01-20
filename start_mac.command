#!/bin/bash
set -e
cd "$(dirname "$0")"

# remove quarantine (safe no-op if already clean)
xattr -dr com.apple.quarantine "$(pwd)" 2>/dev/null || true

echo "================================="
echo "ZOO старт (macOS)"
echo "ROOT: $(pwd)"
echo "Ports: SHOP 1234 | ADMIN 4242 | API 8787"
echo "================================="
echo

NODEV="$(node -v 2>/dev/null || true)"
if [[ -z "$NODEV" ]]; then
  echo "ERROR: Node.js не знайдено. Постав Node 20 (через nvm: nvm install 20 && nvm use 20)."
  exit 1
fi

export NPM_CONFIG_FUND=false
export NPM_CONFIG_AUDIT=false

echo "[1/4] Install ROOT deps..."
( cd "." && npm install --no-audit --no-fund )

echo "[2/4] Install API deps..."
( cd "admin-api/api" && npm install --no-audit --no-fund )

echo "[3/4] Install ADMIN deps..."
( cd "admin-api/admin" && npm install --no-audit --no-fund )

echo "[4/4] Install SHOP deps..."
( cd "mini-app" && npm install --no-audit --no-fund )

# Auto import once (or force with FORCE_IMPORT=1)
DB="admin-api/data/db.json"
FLAG="admin-api/data/.import_done"
NEED=$(node -e "const fs=require('fs');const p='${DB}';let j=null;try{j=JSON.parse(fs.readFileSync(p,'utf8'));}catch(e){j=null;}const hasFlag=fs.existsSync('${FLAG}');const force=process.env.FORCE_IMPORT==='1';const cnt=j?((j.products?.cats||[]).length+(j.products?.dogs||[]).length):0;const hasPlaceholders=j?Object.values(j.products||{}).flat().some(x=>typeof x?.image==='string' && x.image.startsWith('/img/zoo/')):true;process.stdout.write((force||!hasFlag||cnt===0||hasPlaceholders)?'YES':'NO');")
if [[ "$NEED" == "YES" ]]; then
  echo "Importing catalog from Collar XML (one-time)..."
  node scripts/import_from_xml.cjs "https://b2b.collar.com/data/b4bd3031bea436b0723f5fd0c10fa897.xml" "${DB}" all
  mkdir -p "admin-api/data" 2>/dev/null || true
  date > "${FLAG}" || true
fi

echo "Starting services..."
osascript <<OSA
tell application "Terminal"
  do script "cd \"$(pwd)/admin-api/api\" && PORT=8787 npm start"
  delay 0.8
  do script "cd \"$(pwd)/admin-api/admin\" && npm start"
  delay 0.8
  do script "cd \"$(pwd)/mini-app\" && PORT=1234 npm run start:prod"
end tell
OSA

echo
echo "DONE. Open:"
echo "  SHOP : http://localhost:1234"
echo "  ADMIN: http://localhost:4242"
echo "  API  : http://localhost:8787"
echo
