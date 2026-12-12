#!/usr/bin/env bash
source "$(dirname -- "${BASH_SOURCE[0]}")/dungeon-services.sh"

if (( $# > 1 )) || [[ $# == 1 && $1 != --preview ]]; then
  echo "Usage: ./start-dungeon.sh [--preview]" >&2
  exit 2
fi
url=http://127.0.0.1:9200
healthy() { curl --noproxy '*' -fsS --max-time 1 "$url/health" >/dev/null 2>&1; }

if gateway_running; then
  healthy || { echo "Gateway $pid is unresponsive. Run ./stop-dungeon.sh first." >&2; exit 1; }
  echo "Dungeon already running at $url. Stop it first to change modes."
  exit 0
fi
if curl --noproxy '*' -s --max-time 1 "$url/health" >/dev/null; then
  echo "Port 9200 is already serving HTTP. Stop that service first." >&2
  exit 1
fi

node -e 'if (parseInt(process.versions.node) < 24) throw Error("Use Node 24.22 or later")'
[[ -d node_modules/ws ]] || npm ci
node setup.ts
if [[ ${1:-} != --preview ]]; then
  # Only start the renderer when the existing voice pack needs replacing.
  services=(stt)
  if [[ ! -s recordings/index.json ]] || ! node --input-type=module -e 'import "./world.ts"' 2>/dev/null; then
    services+=(tts)
  fi
  compose ps --quiet >/dev/null
  touch .run/speech
  trap 'echo "Startup failed. Run ./stop-dungeon.sh to clean up speech services." >&2' EXIT
  compose up -d --wait "${services[@]}"
  if (( ${#services[@]} == 2 )); then
    npm run render
    compose stop tts
  fi
fi

nohup node --env-file=.env "$PWD/server.ts" 9>&- </dev/null >.run/gateway.log 2>&1 &
echo "$!" > .run/gateway.pid
for _ in {1..100}; do
  sleep .1
  if healthy && gateway_running; then
    trap - EXIT
    echo "Dungeon ready at $url (PID $pid). Log: $PWD/.run/gateway.log"
    exit 0
  fi
  kill -0 "$!" 2>/dev/null || break
done
echo "Gateway failed to start. See $PWD/.run/gateway.log" >&2
stop_gateway
exit 1
