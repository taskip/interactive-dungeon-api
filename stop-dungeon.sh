#!/usr/bin/env bash
source "$(dirname -- "${BASH_SOURCE[0]}")/dungeon-services.sh"

stop_gateway
if [[ -f .run/speech ]]; then
  compose down
  rm -f .run/speech
fi
echo "Dungeon launcher services stopped."
