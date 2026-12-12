# The Forgotten Vault · standalone dungeon world

Node 24 runs the TypeScript gateway and scripted director on WSL loopback. SQLite holds one save per adventure. The Windows Godot client owns visuals, rig and physics. No School session, model account, portal or internet service is required for play.

## Everyday use

Run these commands from this directory in WSL with Node 24.22+ and the local speech images described below.

```sh
./start-dungeon.sh
./stop-dungeon.sh
```

Start installs missing dependencies, sets up private keys, starts Whisper, renders missing or invalid recordings with Kokoro and launches the gateway in the background. Kokoro stops after rendering. Start waits for gateway health. Repeated starts leave a running gateway alone. Check `.run/gateway.log` for diagnostics.

Use `./start-dungeon.sh --preview` to skip Docker and microphone transcription. This uses the existing recordings if available, otherwise the bundled preview. Stop before switching modes. The stop script targets the launcher-managed gateway and dungeon speech stack, preserving saves and recordings. Stop any manually launched gateway separately.

## Manual foreground run

From this directory, with Node 24.22 or later in the 24 series, run

```sh
npm ci
node setup.ts
npm test
npm start
```

Open http://127.0.0.1:9200/health from Windows to check WSL localhost forwarding. See the [Godot API handoff](docs/API.md) for admission, saves and playback. Setup creates a private .env only if absent. Keep the two random keys separate. Stop Node with Ctrl+C. Restarting drops sessions and retains dungeon.sqlite. Keep the database, WAL and resume credentials private.

## Voice mode

`npm run start:voice` starts two dedicated containers, renders the entire script through Kokoro, stops the renderer and starts Node with Whisper available. Stop the regular gateway first. Subsequent runs can use `docker compose up -d --wait stt && npm start`. Run `docker compose down` after use. This project claims 9200–9299 locally and uses only 9200 for Godot, 9201 for whisper.cpp and 9202 for offline Kokoro synthesis. There is no dependency on running School services or their credentials.

Compose reuses the locally installed VR School speech **images**. If missing, build the two pinned images once from the sibling checkout with Docker and network access.

```sh
docker build --target stt -t vr-tutor-stt:local-v1 -f ../vrschool/speech/Dockerfile ../vrschool
docker build --target tts -t vr-tutor-tts:local-v1 -f ../vrschool/speech/Dockerfile ../vrschool
```

[story.ts](story.ts) contains 23 lines and hand-scored previews. Ember Abbey's bell steals voices, Nadir Station receives a signal from a dead star and the dust in Ash Shelter breathes. The three roles use distinct pitch profiles. The Kokoro image supplies a single af_heart voice, resampled with matched alignment for the Watchman and Iven. These are synthetic takes. Review the pronunciation of Iven and timing in the headset.

The bundled preview WAVs are rough robotic formant synthesis for integration. Rebuild with `node render.ts --preview`. For the intended recordings use `docker compose up -d --wait tts && npm run render && docker compose stop tts`, then restart Node. A complete recordings/index.json takes precedence over preview/index.json. Keep prior WAVs for replay of stored events. Each index maps line IDs to text, speaker, audio SHA-256 and sample intervals. Alignment is predicted, with no acoustic verification.

## Maintenance

Run `node export.ts` with the Windows inventory mounted to refresh registry.json from the four scenes and check gestures and face channels against teacher_01.glb. Review changes and update the pinned client hash together. A changed registry invalidates old saves. Bump package/rules for incompatible edits. Tests use disposable databases, an in-memory socket and mock transcription. Live WSL forwarding, actual worker inference and Windows play require separate checks.

The [original plan](docs/sources/dungeon-adventure-plan.md) and concept document remain in docs/sources. The scripted director is deliberately bounded to authored dialogue. Freeform inference, spatial host travel, combat and tutorials remain future work.
