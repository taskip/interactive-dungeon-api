# Shared by the two WSL launchers.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
umask 077
mkdir -p .run
exec 9>.run/services.lock
flock -n 9 || { echo "Another dungeon start or stop is in progress." >&2; exit 1; }

compose() {
  docker compose -p interactive-dungeon-api -f compose.yaml "$@"
}

# Match the exact launch command and working directory before signalling a PID.
gateway_running() {
  [[ -f .run/gateway.pid ]] || return 1
  read -r pid < .run/gateway.pid || return 1
  [[ $pid =~ ^[1-9][0-9]*$ && /proc/$pid/cwd -ef . ]] || return 1
  printf '%s\0' node --env-file=.env "$PWD/server.ts" | cmp -s - "/proc/$pid/cmdline"
}

stop_gateway() {
  if gateway_running; then
    kill -TERM "$pid" || return 1
    for _ in {1..100}; do
      gateway_running || break
      sleep .1
    done
    if gateway_running; then
      echo "Gateway $pid is still running." >&2
      return 1
    fi
  fi
  rm -f .run/gateway.pid
}
