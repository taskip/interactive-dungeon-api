import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const registry: Record<string, unknown> = {};
for (const wing of ["hall", "abbey", "relay", "ash"]) {
  const scene = readFileSync(
    "../code-win/interactive-dungeon/levels/" + wing + ".tscn",
    "utf8",
  );
  const rooms = [...scene.matchAll(/^\[node name="(Room\d\d_\w+)"/gm)].map(
    (m) => m[1],
  );
  const edges = [
    ...scene.matchAll(/^\[node name="Passage_(\d\d)_(\d\d)"/gm),
  ].map((m) => [+m[1], +m[2]]);
  const entities: Record<string, number[]> = {};
  const doors = ["01_02", "03_04", "06_07", "09_10"];
  for (const block of scene.split(/^\[node /m)) {
    const action = block.match(/metadata\/action = "(\w+)"/)?.[1];
    if (wing === "hall" && action !== "talk") continue;
    if (
      !action ||
      ![
        "cache",
        "trap",
        "talk",
        "take",
        "seal",
        "heart",
        "ledger",
        "door",
      ].includes(action)
    )
      continue;
    const id =
      block.match(/metadata\/entity = "([\w.]+)"/)?.[1] ??
      block.match(/^name="(\w+)"/)![1];
    const room = Number(block.match(/parent="Room(\d+)/)?.[1] ?? 0);
    const key =
      action === "door"
        ? "Door_" + doors.find((d) => parseInt(d) === room)
        : id;
    assert(!Object.hasOwn(entities, key));
    entities[key] =
      key.startsWith("Passage") || key.startsWith("Door")
        ? key.split(".")[0].split("_").slice(1).map(Number)
        : [room];
  }
  if (wing !== "hall") {
    assert.deepEqual(
      rooms.map((r) => +r.slice(4, 6)),
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    );
    assert.deepEqual(edges, [
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
      [5, 6],
      [6, 7],
      [7, 8],
      [8, 9],
      [9, 10],
      [2, 9],
      [3, 8],
      [4, 1],
      [6, 3],
    ]);
    assert.equal(Object.keys(entities).length, 20);
  } else assert.deepEqual(entities, { Archivist: [0] });
  registry[wing] = { rooms, edges, entities };
}
writeFileSync("registry.json", JSON.stringify(registry, null, 2) + "\n");
const glb = readFileSync("../code-win/interactive-dungeon/art/teacher_01.glb");
const model = JSON.parse(
  glb.subarray(20, 20 + glb.readUInt32LE(12)).toString(),
);
for (const gesture of [
  "hand_to_chest",
  "point_down",
  "explain_open_hands",
  "present_right",
])
  assert(model.animations.some((a: { name: string }) => a.name === gesture));
for (const v of [
  "sil",
  "PP",
  "FF",
  "TH",
  "DD",
  "kk",
  "CH",
  "SS",
  "nn",
  "RR",
  "aa",
  "E",
  "I",
  "O",
  "U",
])
  assert(
    model.meshes.some((m: any) =>
      m.extras?.targetNames?.includes("viseme_" + v),
    ),
  );
