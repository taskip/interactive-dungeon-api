# Godot handoff · interactive-dungeon 0.1.0

Implement an explicit connected mode in the Windows client. Preserve the existing offline fixture. Use native HTTPRequest and WebSocketPeer with custom headers, no Origin header, no redirects and no cookies. Pin http://127.0.0.1:9200 and ws://127.0.0.1:9200. JSON is UTF-8. Send application/json and keep normal requests within 8192 bytes. Use separate requests for heartbeat and blocking operations. Never forward a bearer to another origin or log credentials or microphone data.

## Connect

1. GET /.well-known/spatial-world.json without credentials. Verify protocolVersion 0.1, worldId interactive-dungeon, entryPoints containing hall, and content fields against the constants below. Bundle [registry.json](../registry.json) in the trusted local registry, preserving LF bytes. GET /v1/registry returns its parsed contents with compact formatting. Compare the manifest hash to the pinned file hash. GET /health shows idle, active or draining. GET /v1/capabilities shows render mode and speech configuration. Discovery is passive.
2. POST /v1/sessions with Authorization header `Bearer <DUNGEON_ADMISSION>` from private local development config and this body

```json
{"packageId":"interactive-dungeon","packageVersion":"0.1.0","entryPoint":"hall","registrySha256":"481a6c1a910762558e7916f1c92b1a03483203421fdc9eb9375122b00f84e5e0"}
```

3. Expect 201 with sessionId, token, leaseSeconds 30 and heartbeatSeconds 10. From here use `Authorization: Bearer <token>` and `X-Session-Id: <sessionId>` on every request including audio and socket upgrades. Load the local hall from LEVELS, then POST /v1/sessions/{sessionId}/commit with {} within 30 seconds. Expect 200 with state active. POST /v1/sessions/{sessionId}/heartbeat every 10 seconds. Only commit and heartbeat renew the 30-second lease. DELETE /v1/sessions/{sessionId} on failed loading or departure. Local return must work even without a response. After the last exit the gateway reports draining for 60 seconds. Workers are operator-managed.
4. Open /v1/events and POST /v1/instances with {"world":"hall"}. Use the same endpoint with {"world":"abbey"}, {"world":"relay"} or {"world":"ash"} at a portal. Each creates a new save and selects it for this session. A 200 response contains state and resumeToken. Persist instanceId and resumeToken together in private user storage per save. To switch back or recover after restart, POST /v1/instances with {"instanceId":"…","resumeToken":"…"}. This returns {state} and selects the existing save. One active session per save. Prevent concurrent switches. Restore the room from state, using a local safe spawn. Switch to the hall via its saved credentials or create a fresh hall. Starting a new instance is never a retry of an action.

## Authoritative play

GET /v1/instances/{instanceId} returns {state} for the selected save. Example fields for a new abbey run, with content abbreviated

```json
{"state":{"instanceId":"…","world":"abbey","revision":0,"room":1,"hp":3,"coins":0,"record":false,"Iven":false,"roll":0,"spent":[],"doors":[],"ending":"","rules":1,"content":{"delivery":"preinstalled","packageId":"interactive-dungeon","packageVersion":"0.1.0","registrySha256":"…"}}}
```

POST /v1/instances/{instanceId}/actions one at a time. For example, open the first door and then cross its boundary with two requests

```json
{"actionId":"a1","expectedRevision":0,"kind":"door","entityId":"Door_01_02","distanceM":1.2}
```
```json
{"actionId":"a2","expectedRevision":1,"kind":"move","entityId":"2"}
```

The 200 result is {state,event}. Each success increments revision once. Event includes world, revision, actionId, action, subject, text, cue and gesture, with optional speech, respawn:true or resolved:true. Never infer success from the presence of a false flag. Use unique action IDs of 1–80 ASCII letters, digits, underscore or hyphen. Retain the original body until accepted. Send the identical body after a lost response. An identical retry returns the original result, potentially older than current state. Never regress the revision. Hold pending trap IDs until settled. Collect, disable, toggle and play only after acceptance.

| kind | entityId and effect |
| --- | --- |
| move | Unpadded decimal destination string on a registry edge. Edges are bidirectional. Send at the room boundary. In passages keep the last entered room. Hall is room 0. |
| door | Door_01_02, Door_03_04, Door_06_07 or Door_09_10. Map by parent room 01, 03, 06 or 09. Toggle membership in doors, the open list. These edges require open doors. The vault door requires Iven. Hall portals are local travel triggers. |
| talk | Archivist in hall, Watchman in 02 or Iven in 07. Talking to Iven sets Iven true. |
| persuade, hint | Watchman only. One seeded d20 per save, roll 0 before attempt. A roll of 11+ or reading Ledger opens edge 02–09. The normal route via 03 stays available. Hint covers traps. |
| ledger | Ledger in 05 sets record true. |
| cache | Use exact metadata/entity. Grants one coin once. |
| trap, hit | Use exact plate metadata/entity. Disarm or suffer one damage. Both consume the plate. At zero HP reset to 3 in room 01 with discoveries retained. |
| heart | Heart in 10 explains the plinths. |
| take, seal | Match lowercase plinth name in 10. Take ends in breach. Seal gives ransom if record and at least three coins, spending three. Otherwise vigil. Finished saves are read-only. |

Except move, include measured distanceM from 0 to 2.6 inclusive, or up to 1.1 for plate contact. Range relies on trusted local hit reporting. Loose objects, continuous pose, tracking and hinge physics stay local. Passage entities are valid from either endpoint. Restore spent caches and plates as absent on every snapshot. Apply door states explicitly. Keep the local rig on the accepted side of a rejected transition.

A quick ransom route starts with Passage_01_02.cache, opens the first door, crosses 02 to 03, collects the Room03 cache and Passage_03_04.cache, opens the second door and visits 04, 05 Ledger, 06, third door, 07 Iven, 08, 09, last door and 10 seal. Read the wing-specific cache names from the registry.

## Ordered events and dialogue

The receiving socket is private and server-to-client only. Opening a replacement closes the old one. A first message may look like

```json
{"version":"0.1","worldId":"interactive-dungeon","sessionId":"…","seq":1,"type":"dungeon.snapshot","timestamp":"2026-12-12T10:00:00.000Z","payload":{"state":null}}
```

The first snapshot establishes the sequence baseline, then expect increments of one. Reconnect on gaps. State is null until selection. Instance selection also sends dungeon.snapshot. A fresh action sends dungeon.delta containing the same {state,event} as HTTP. Deduplicate by instanceId and revision across HTTP, socket and director completion. Ignore obsolete sockets and saves.

With a socket attached, POST /v1/agent/turns for a deliberate nearby NPC interaction

```json
{"instanceId":"…","actionId":"ask-1","expectedRevision":2,"entityId":"Watchman","distanceM":1.3,"text":"Can I persuade you?"}
```

Text is 1–500 characters. Watchman words persuade, trust or shortcut select persuade. Plate or trap keywords select hint. Other utterances select talk. No freeform model runs. The 202 response has turnId. Buffer events arriving first. Match payload.turnId in agent.started then agent.completed with state and event, agent.failed with error, or agent.cancelled. POST /v1/agent/turns/{turnId}/cancel with {} before completion. Disconnect cancels pending work. A late cancellation cannot undo a commit. Resync on uncertain outcomes. Only one turn per session. Use actionId to deduplicate the resulting action.

## Audio and face

POST /v1/speech/transcribe with {"audioBase64":"…"} containing a complete English mono 16 kHz PCM16 WAV up to 20 seconds, maximum 640044 decoded bytes. Expect {"text":"…","final":true}. A silent result may be empty. Show the transcript and submit a deliberate nonempty turn once. Drop late results using a local capture generation. Stop recording during playback. sttConfigured means a key exists, independent of worker readiness. No raw microphone storage. Never contact workers from Godot.

For dungeon.wav.v1, event.speech carries id, speaker, text, model, sha256, sampleRate, sampleCount and events. See [actual preview metadata](../preview/index.json). Fetch GET /v1/speech/{sha256}.wav with session headers after commitment. Only revealed clips in the selected save are available. Require 64 lowercase hex characters, verify digest, mono PCM16 little endian at 24000 Hz, 1–480000 samples and matching WAV bounds. Play subtitles alone on failure.

Route by session, instance, revision, actionId and speech.id. Bind an agent turn by turnId if present. Use speaker for the matching positional Voice when the actor is present. Use narration audio for remote Archivist records and Iven epilogues. Replace the three-second speech timer. Drive shapes from the audible sample clock using [startSample,endSample) in events. Require monotonic contiguous intervals, with a final zero-length sil at sampleCount. Blend matching viseme_ suffixes across face, tongue and teeth. Valid suffixes are sil PP FF TH DD kk CH SS nn RR aa E I O U. Clear shapes and invalidate pending downloads on interruption, tracking loss, scene change or exit.

Map gestures only to present_right, point_down, hand_to_chest and explain_open_hands. Map cues only to seal, coin, latch and shock. Suppress move audio. Never pass network strings to load(), call() or an unrestricted scene lookup. Keep client/story.gd offline. Adapt game.gd present() to consume committed state, including the additional movement, door and persuasion events.

## Failure handling

Errors use {"error":"code"}. Handle 400 malformed input, 401 expired credentials, 403 disallowed Origin, 404 unknown route/save/clip, 409 conflict, 413 too large, 422 invalid action or range, 429 busy speech and 503 unavailable speech. On stale_revision fetch state before accepting new input. On action_reused inspect the original command. Never mint a fresh ID to force a retry. On lease loss restore local control, re-admit and resume with the saved pair.
