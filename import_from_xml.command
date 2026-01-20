#!/bin/bash
cd "$(dirname "$0")"

XML="${1:-imports/collar.xml}"
XLSX="${2:-imports/price.xlsx}"
DB="admin-api/data/db.json"

python3 scripts/rebuild_from_xml_and_xlsx.py "$XML" "$XLSX" "$DB"

echo "Done. Restart start_mac.command"
read -n 1 -s -r -p "Press any key to continue..."
echo
