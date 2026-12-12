import { DatabaseSync } from "node:sqlite";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { lines } from "./story.ts";
export const hash = (s: string | Buffer) =>
  createHash("sha256").update(s).digest("hex");
export const token = () => randomBytes(32).toString("hex");
export const worldId = "interactive-dungeon";
const raw = readFileSync("registry.json");
export const registry: Record<
  string,
  { entities: Record<string, number[]>; edges: number[][] }
> = JSON.parse(raw.toString());
export const content = {
  delivery: "preinstalled",
  packageId: worldId,
  packageVersion: "0.1.0",
  registrySha256: hash(raw),
};
export const dir = existsSync("recordings/index.json")
  ? "recordings"
  : "preview";
export const clips = JSON.parse(readFileSync(dir + "/index.json", "utf8"));
for (const [id, [speaker, text]] of Object.entries(lines)) {
  const c = clips[id];
  if (
    c?.speaker !== speaker ||
    c.text !== text ||
    hash(readFileSync(dir + "/" + c.sha256 + ".wav")) !== c.sha256
  )
    throw Error("Re-render " + id);
}
export class Fault extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
export function requireThat(
  ok: unknown,
  status = 422,
  error = "invalid_action",
): asserts ok {
  if (!ok) throw new Fault(status, error);
}
const initial = (world: string) => ({
  instanceId: randomUUID(),
  world,
  revision: 0,
  room: world === "hall" ? 0 : 1,
  hp: 3,
  coins: 0,
  record: false,
  Iven: false,
  roll: 0,
  spent: [] as string[],
  doors: [] as string[],
  ending: "",
  rules: 1,
  content,
});
export type State = ReturnType<typeof initial>;
export type Action = {
  actionId: string;
  expectedRevision: number;
  kind: string;
  entityId: string;
  distanceM?: number;
};
function check(a: Action) {
  requireThat(
    typeof a.actionId === "string" &&
      /^[\w-]{1,80}$/.test(a.actionId) &&
      typeof a.kind === "string" &&
      typeof a.entityId === "string" &&
      (a.distanceM === undefined || Number.isFinite(a.distanceM)) &&
      Number.isSafeInteger(a.expectedRevision) &&
      Object.keys(a).every((k) =>
        [
          "actionId",
          "expectedRevision",
          "kind",
          "entityId",
          "distanceM",
        ].includes(k),
      ),
    400,
    "bad_action",
  );
}
function resolve(s: State, a: Action, seed: string) {
  const { kind, entityId: id } = a,
    w = s.world,
    map = registry[w];
  requireThat(s.revision === a.expectedRevision, 409, "stale_revision");
  requireThat(!s.ending, 409, "finished");
  let text = "",
    cue = "seal",
    gesture = "explain_open_hands",
    clip = "",
    respawn = false;
  if (kind === "move") {
    const to = Number(id);
    requireThat(
      String(to) === id &&
        to !== s.room &&
        map.edges.some((edge) => edge.includes(s.room) && edge.includes(to)),
    );
    if ([s.room, to].sort().join() === "2,9")
      requireThat(s.roll >= 11 || s.record, 409, "need_record");
    const door = Object.keys(map.entities).find(
      (k) =>
        k.startsWith("Door_") &&
        map.entities[k].includes(s.room) &&
        map.entities[k].includes(to),
    );
    requireThat(!door || s.doors.includes(door), 409, "closed");
    s.room = to;
  } else {
    requireThat(
      Object.hasOwn(map.entities, id) &&
        map.entities[id].includes(s.room) &&
        typeof a.distanceM === "number" &&
        a.distanceM >= 0 &&
        a.distanceM <= (kind === "hit" ? 1.1 : 2.6),
    );
    requireThat(!s.spent.includes(id), 409, "spent");
    switch (kind) {
      case "door":
        requireThat(id.startsWith("Door_"));
        if (id === "Door_09_10") requireThat(s.Iven, 409, "find_iven");
        if (s.doors.includes(id)) s.doors.splice(s.doors.indexOf(id), 1);
        else s.doors.push(id);
        cue = "latch";
        break;
      case "talk":
        if (id === "Watchman") {
          clip = w + "Watch";
          gesture = "point_down";
        } else if (id === "Archivist") {
          clip = "hall";
          gesture = "present_right";
        } else {
          requireThat(id === "Iven");
          s.Iven = true;
          clip = w + "Iven";
          gesture = "hand_to_chest";
        }
        break;
      case "persuade":
        requireThat(id === "Watchman" && !s.roll);
        s.roll = 1 + (parseInt(hash(seed + ":watch").slice(0, 8), 16) % 20);
        clip = s.roll >= 11 ? "pass" : "fail";
        break;
      case "hint":
        requireThat(id === "Watchman");
        clip = "hint";
        break;
      case "ledger":
        requireThat(id === "Ledger");
        s.record = true;
        clip = w + "Ledger";
        break;
      case "cache":
        requireThat(id.endsWith(".cache"));
        s.spent.push(id);
        s.coins++;
        cue = "coin";
        text = "Keeper coins • " + s.coins + " / 3";
        break;
      case "trap":
      case "hit":
        requireThat(id.endsWith(".trap"));
        s.spent.push(id);
        text = "The plate goes dark.";
        if (kind === "hit") {
          cue = "shock";
          text = "A heart lost.";
          if (--s.hp === 0) {
            s.hp = 3;
            s.room = 1;
            respawn = true;
            text = "The gate calls you back. Your coins are safe.";
          }
        }
        break;
      case "heart":
        requireThat(id === "Heart");
        clip = "heart";
        break;
      case "take":
      case "seal":
        requireThat(id === kind && s.Iven);
        s.ending =
          kind === "take"
            ? "breach"
            : s.record && s.coins >= 3
              ? "ransom"
              : "vigil";
        if (s.ending === "ransom") s.coins -= 3;
        clip = w + s.ending;
        break;
      default:
        throw new Fault(422, "invalid_action");
    }
  }
  if (clip) text = lines[clip][0] + " / " + lines[clip][1];
  s.revision++;
  return {
    state: s,
    event: {
      world: w,
      revision: s.revision,
      actionId: a.actionId,
      subject: id,
      action: kind,
      text,
      cue,
      gesture,
      ...(clip ? { speech: clips[clip] } : {}),
      ...(respawn ? { respawn } : {}),
      ...(s.ending ? { resolved: true } : {}),
    },
  };
}
export class Store {
  db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(
      "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS saves(id TEXT PRIMARY KEY, owner TEXT, seed TEXT, snapshot TEXT); CREATE TABLE IF NOT EXISTS events(id TEXT, action TEXT, args TEXT, result TEXT, PRIMARY KEY(id,action))",
    );
  }
  create(world: string, seed = token()) {
    requireThat(typeof world === "string" && Object.hasOwn(registry, world));
    const state = initial(world),
      resumeToken = token();
    this.db
      .prepare("INSERT INTO saves VALUES(?,?,?,?)")
      .run(state.instanceId, hash(resumeToken), seed, JSON.stringify(state));
    return { state, resumeToken };
  }
  load(id: string, key?: string) {
    const row = this.db.prepare("SELECT * FROM saves WHERE id=?").get(id);
    requireThat(
      row && (key === undefined || row.owner === hash(key)),
      404,
      "unknown_save",
    );
    const state: State = JSON.parse(String(row.snapshot));
    requireThat(
      state.rules === 1 &&
        JSON.stringify(state.content) === JSON.stringify(content),
      409,
      "save_version",
    );
    return { state, seed: String(row.seed) };
  }
  apply(id: string, a: Action) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const { state, seed } = this.load(id);
      check(a);
      const args = JSON.stringify([
        a.expectedRevision,
        a.kind,
        a.entityId,
        a.distanceM,
      ]);
      const prior = this.db
        .prepare("SELECT * FROM events WHERE id=? AND action=?")
        .get(id, a.actionId);
      if (prior) {
        requireThat(prior.args === args, 409, "action_reused");
        this.db.exec("COMMIT");
        return { result: JSON.parse(String(prior.result)), fresh: false };
      }
      const result = resolve(state, a, seed);
      this.db
        .prepare("INSERT INTO events VALUES(?,?,?,?)")
        .run(id, a.actionId, args, JSON.stringify(result));
      this.db
        .prepare("UPDATE saves SET snapshot=? WHERE id=?")
        .run(JSON.stringify(state), id);
      this.db.exec("COMMIT");
      return { result, fresh: true };
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
}
