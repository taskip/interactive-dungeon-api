import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { randomUUID } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { WebSocketServer, type WebSocket } from "ws";
import {
  Store,
  Fault,
  requireThat,
  content,
  worldId,
  token,
  dir,
  registry,
  type Action,
} from "./world.ts";
const manifest = {
  protocolVersion: "0.1",
  worldId,
  content,
  entryPoints: [{ id: "hall" }],
  services: {
    sessions: "/v1/sessions",
    events: "/v1/events",
    capabilities: "/v1/capabilities",
    agentTurns: "/v1/agent/turns",
    instances: "/v1/instances",
  },
  activation: { mode: "on-demand", idleGraceSeconds: 60 },
  billing: { mode: "free" },
};
type Session = {
  id: string;
  token: string;
  active: boolean;
  expires: number;
  seq: number;
  instance?: string;
  ws?: WebSocket;
  turn?: string;
};
function send(s: Session, type: string, payload: unknown) {
  if (s.ws?.readyState === 1)
    s.ws.send(
      JSON.stringify({
        version: "0.1",
        worldId,
        sessionId: s.id,
        seq: ++s.seq,
        type,
        timestamp: new Date().toISOString(),
        payload,
      }),
    );
}
async function body(req: IncomingMessage, max = 8192) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    requireThat(size <= max, 413, "too_large");
    chunks.push(chunk);
  }
  try {
    const b = JSON.parse(Buffer.concat(chunks).toString());
    if (b && typeof b === "object" && !Array.isArray(b)) return b;
  } catch {}
  throw new Fault(400, "bad_json");
}
export function gateway(
  secret: string,
  path = "dungeon.sqlite",
  now = Date.now,
  delay = 150,
) {
  requireThat(secret?.length >= 32, 500, "Set DUNGEON_ADMISSION");
  const store = new Store(path),
    sessions = new Map<string, Session>();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  let drain = 0;
  function leave(s: Session) {
    sessions.delete(s.id);
    delete s.turn;
    s.ws?.terminate();
    if (s.active && ![...sessions.values()].some((t) => t.active))
      drain = now() + 60000;
  }
  function sweep() {
    for (const s of sessions.values()) if (s.expires <= now()) leave(s);
  }
  const timer = setInterval(sweep, 1000).unref();
  function auth(
    req: IncomingMessage,
    id = String(req.headers["x-session-id"]),
    pending = false,
  ) {
    sweep();
    const s = sessions.get(id);
    requireThat(
      s &&
        (pending || s.active) &&
        req.headers.authorization === "Bearer " + s.token,
      401,
      "invalid_session",
    );
    return s;
  }
  function snapshot(s: Session) {
    return { state: s.instance ? store.load(s.instance).state : null };
  }
  function act(s: Session, a: Action) {
    requireThat(s.instance, 409, "select_instance");
    const { result, fresh } = store.apply(s.instance, a);
    if (fresh) send(s, "dungeon.delta", result);
    return result;
  }
  async function handle(req: IncomingMessage, res: ServerResponse) {
    const p = req.url!,
      post = req.method === "POST",
      get = req.method === "GET";
    const json = (status: number, obj: unknown) => {
      res.writeHead(status, {
        "content-type": "application/json",
        "cache-control": "no-store",
      });
      res.end(JSON.stringify(obj));
    };
    try {
      sweep();
      requireThat(!req.headers.origin, 403, "native_only");
      if (get && p === "/health")
        return json(200, {
          state: [...sessions.values()].some((t) => t.active)
            ? "active"
            : drain > now()
              ? "draining"
              : "idle",
        });
      if (get && p === "/.well-known/spatial-world.json")
        return json(200, manifest);
      if (get && p === "/v1/capabilities")
        return json(200, {
          director: "scripted",
          speech: "dungeon.wav.v1",
          render: dir,
          sttConfigured: !!process.env.DUNGEON_SPEECH,
        });
      if (get && p === "/v1/registry") return json(200, registry);
      if (post && p === "/v1/sessions") {
        requireThat(
          req.headers.authorization === "Bearer " + secret,
          401,
          "admission",
        );
        const b = await body(req);
        requireThat(
          b.packageId === worldId &&
            b.packageVersion === content.packageVersion &&
            b.entryPoint === "hall" &&
            b.registrySha256 === content.registrySha256,
          409,
          "package_mismatch",
        );
        const s = {
          id: randomUUID(),
          token: token(),
          expires: now() + 30000,
          active: false,
          seq: 0,
        };
        sessions.set(s.id, s);
        return json(201, {
          sessionId: s.id,
          token: s.token,
          leaseSeconds: 30,
          heartbeatSeconds: 10,
        });
      }
      const lease = p.match(
        /^\/v1\/sessions\/([\w-]+)(?:\/(commit|heartbeat))?$/,
      );
      if (lease) {
        const s = auth(req, lease[1], true);
        if (req.method === "DELETE" && !lease[2]) {
          leave(s);
          return json(200, { state: "left" });
        }
        requireThat(
          post &&
            (lease[2] === "commit" || (lease[2] === "heartbeat" && s.active)),
          409,
          "transition",
        );
        s.active = true;
        s.expires = now() + 30000;
        return json(200, { state: "active", leaseSeconds: 30 });
      }
      auth(req);
      const b =
        post && !p.endsWith("/cancel")
          ? await body(req, p === "/v1/speech/transcribe" ? 860000 : 8192)
          : {};
      const s = auth(req);
      if (post && p === "/v1/instances") {
        requireThat(!s.turn, 409, "busy");
        let result;
        if ("instanceId" in b) {
          requireThat(
            typeof b.instanceId === "string" &&
              typeof b.resumeToken === "string",
            400,
            "bad_resume",
          );
          const { state } = store.load(b.instanceId, b.resumeToken);
          requireThat(
            ![...sessions.values()].some(
              (t) => t !== s && t.instance === state.instanceId,
            ),
            409,
            "in_use",
          );
          result = { state };
        } else result = store.create(b.world);
        s.instance = result.state.instanceId;
        send(s, "dungeon.snapshot", { state: result.state });
        return json(200, result);
      }
      if (s.instance && p === "/v1/instances/" + s.instance && get)
        return json(200, snapshot(s));
      if (
        s.instance &&
        p === "/v1/instances/" + s.instance + "/actions" &&
        post
      ) {
        requireThat(!s.turn, 409, "busy");
        return json(200, act(s, b));
      }
      const audio = p.match(/^\/v1\/speech\/([a-f0-9]{64})\.wav$/);
      if (get && audio) {
        requireThat(s.instance, 409, "select_instance");
        const seen = store.db
          .prepare(
            "SELECT 1 FROM events WHERE id=? AND json_extract(result,'$.event.speech.sha256')=?",
          )
          .get(s.instance, audio[1]);
        requireThat(seen, 404, "unknown_clip");
        const filename = audio[1] + ".wav";
        const data = readFileSync(
          existsSync(dir + "/" + filename)
            ? dir + "/" + filename
            : "preview/" + filename,
        );
        res.writeHead(200, {
          "content-type": "audio/wav",
          "cache-control": "private, immutable, max-age=86400",
        });
        return res.end(data);
      }
      if (post && p === "/v1/speech/transcribe") {
        requireThat(process.env.DUNGEON_SPEECH, 503, "speech_offline");
        requireThat(
          typeof b.audioBase64 === "string" && b.audioBase64.length <= 853392,
          400,
          "bad_audio",
        );
        const reply = await fetch("http://127.0.0.1:9201/transcribe", {
          method: "POST",
          headers: {
            Authorization: "Bearer " + process.env.DUNGEON_SPEECH,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ audioBase64: b.audioBase64, language: "en" }),
          signal: AbortSignal.timeout(30000),
        }).catch(() => null);
        requireThat(
          reply?.ok,
          reply?.status === 400 ? 400 : reply?.status === 429 ? 429 : 503,
          "speech_unavailable",
        );
        const out = (await reply.json()) as any;
        auth(req);
        requireThat(
          out.final === true &&
            typeof out.text === "string" &&
            out.text.length <= 4000,
          502,
          "bad_transcript",
        );
        return json(200, { text: out.text, final: true });
      }
      if (post && p === "/v1/agent/turns") {
        requireThat(
          s.ws?.readyState === 1 &&
            s.instance === b.instanceId &&
            s.instance &&
            !s.turn,
          409,
          "not_ready",
        );
        requireThat(
          typeof b.text === "string" &&
            b.text.trim() &&
            b.text.length <= 500 &&
            ["Watchman", "Iven", "Archivist"].includes(b.entityId),
          400,
          "bad_turn",
        );
        const turnId = (s.turn = randomUUID());
        const kind =
          b.entityId !== "Watchman"
            ? "talk"
            : /\b(persuade|trust|shortcut)\b/i.test(b.text)
              ? "persuade"
              : /\b(plate|trap)s?\b/i.test(b.text)
                ? "hint"
                : "talk";
        const action = {
          kind,
          actionId: b.actionId,
          expectedRevision: b.expectedRevision,
          entityId: b.entityId,
          distanceM: b.distanceM,
        };
        send(s, "agent.started", { turnId });
        setTimeout(() => {
          sweep();
          if (s.turn !== turnId) return;
          delete s.turn;
          try {
            const result = act(s, action);
            send(s, "agent.completed", { turnId, ...result });
          } catch (e) {
            send(s, "agent.failed", {
              turnId,
              error: e instanceof Fault ? e.message : "internal",
            });
          }
        }, delay).unref();
        return json(202, { turnId });
      }
      if (post && s.turn && p === "/v1/agent/turns/" + s.turn + "/cancel") {
        const turnId = s.turn;
        delete s.turn;
        send(s, "agent.cancelled", { turnId });
        return json(200, { turnId });
      }
      throw new Fault(404, "unknown_route");
    } catch (e) {
      if (e instanceof Fault) return json(e.status, { error: e.message });
      json(500, { error: "internal" });
    }
  }
  const server = createServer(handle);
  server.on("upgrade", (req, socket, head) => {
    try {
      requireThat(req.url === "/v1/events" && !req.headers.origin);
      const s = auth(req);
      wss.handleUpgrade(req, socket, head, (ws) => {
        delete s.turn;
        s.ws?.terminate();
        s.ws = ws;
        ws.on("error", () => ws.terminate());
        ws.on("close", () => {
          if (s.ws === ws) {
            delete s.ws;
            delete s.turn;
          }
        });
        ws.on("message", () => ws.close(1008));
        send(s, "dungeon.snapshot", snapshot(s));
      });
    } catch {
      socket.destroy();
    }
  });
  return {
    server,
    handle,
    close() {
      clearInterval(timer);
      for (const s of sessions.values()) leave(s);
      server.close();
      wss.close();
      store.db.close();
    },
  };
}
if (import.meta.main)
  gateway(process.env.DUNGEON_ADMISSION ?? "").server.listen(9200, "127.0.0.1");
