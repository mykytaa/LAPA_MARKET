#!/bin/bash
cd "$(dirname "$0")" || exit 1
echo "Manual start (run each in its own Terminal):"
echo "1) cd admin-api/api && PORT=8787 npm start"
echo "2) cd admin-api/admin && npm start"
echo "3) cd mini-app && npm start"
