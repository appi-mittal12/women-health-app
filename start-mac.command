#!/bin/bash
cd "$(dirname "$0")"
python3 -m pip install -r requirements.txt || { echo "Install Python from python.org, then try again."; read -r; exit 1; }
(sleep 3; open http://localhost:5001) &
PORT=5001 python3 app.py
