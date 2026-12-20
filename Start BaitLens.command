#!/usr/bin/env bash
# BaitLens one-click launcher for macOS Finder (double-click).
# Runs the shared setup_and_run.sh in this folder. Kept thin on purpose:
# all logic lives in setup_and_run.sh so terminal launches behave identically.
set -uo pipefail
cd "$(dirname "$0")" || exit 1
./setup_and_run.sh
status=$?
if [ "$status" -ne 0 ]; then
  echo ""
  echo "BaitLens setup or launch failed (exit $status). The error above stays readable here."
  printf 'Press any key to close this window...'
  read -rn1 _ || true
fi
