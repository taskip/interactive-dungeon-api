import { lines } from "./story.ts";
import { mkdirSync, writeFileSync, renameSync } from "node:fs";
import { createHash } from "node:crypto";
const preview = process.argv.includes("--preview");
const voices: Record<string, number> = {
  Archivist: 185,
  Watchman: 111,
  Iven: 146,
};
const channels: Record<string, string> = {
  PP: "pbm",
  FF: "fv",
  TH: "TD",
  DD: "td",
  kk: "kgN",
  CH: "SCJ",
  SS: "sz",
  nn: "nl",
  RR: "r",
  ih: "iIy",
  E: "eA",
  aa: "auW",
  oh: "oOY",
  ou: "Uw",
  sil: ". h",
};
const vowels: Record<string, number[]> = {
  a: [760, 1650, 2550],
  o: [670, 980, 2400],
  i: [310, 2650, 3250],
  e: [550, 1910, 2590],
  u: [550, 1250, 2500],
  U: [320, 850, 2200],
  r: [410, 1250, 1590],
  l: [380, 990, 2660],
  m: [260, 1100, 2150],
  n: [290, 1650, 2600],
  N: [310, 2100, 2600],
  y: [270, 2350, 3200],
  w: [290, 750, 2100],
};
function synth(score: string, f0: number) {
  const samples: number[] = [],
    events = [];
  let phase = 0,
    seed = 12;
  const noise = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648 - 1;
  const states = [
    [0, 0],
    [0, 0],
    [0, 0],
  ];
  let last = vowels.u;
  for (const [index, c] of [...(" " + score + ".")].entries()) {
    const viseme = Object.keys(channels).find((k) => channels[k].includes(c));
    if (!viseme) throw Error(c);
    const pair: Record<string, string> = {
      I: "ai",
      O: "oU",
      W: "aU",
      Y: "oi",
      A: "ei",
    };
    const startSample = samples.length;
    const stop = "ptkbdgCJ".includes(c);
    const length =
      24 *
      (c === "."
        ? 250
        : c === " "
          ? 48
          : pair[c]
            ? 188
            : vowels[c]
              ? 110
              : stop
                ? 84
                : 96);
    const first = vowels[pair[c]?.[0] ?? c] ?? last,
      end = vowels[pair[c]?.[1]] ?? first;
    for (let j = 0; j < length; j++) {
      const t = j / length;
      phase =
        (phase +
          (f0 *
            (1.07 -
              (0.14 * index) / score.length +
              0.052 * Math.sin(index * 0.83 + t * 0.83))) /
            24000) %
        1;
      const voiced = 2 * phase - 1;
      let value = 0;
      if (vowels[c] || pair[c] || "zvDJ".includes(c)) {
        for (let k = 0; k < 3; k++) {
          const [a, b] = states[k];
          const freq =
            (first[k] +
              (end[k] - first[k]) * t +
              (last[k] - first[k]) * Math.max(0, 1 - t * 6)) *
            (0.87 + f0 * 0.00095);
          const q = 0.986 - 0.006 * k;
          const x =
            voiced + 2 * q * Math.cos((freq * Math.PI) / 12000) * a - q * q * b;
          states[k] = [x, a];
          value += x * [0.007, 0.011, 0.007][k];
        }
        if ("mnN".includes(c)) value *= 0.51;
      } else if (j === 0) states.forEach((s) => s.fill(0));
      if (!" .".includes(c) && !pair[c] && !vowels[c]) {
        value *= 0.32;
        if (!stop || t > 0.65)
          value += noise() * ("sSCJz".includes(c) ? 0.24 : 0.095);
      }
      samples.push(
        Math.round(
          26500 * Math.tanh(value) * Math.min(1, j / 140, (length - j) / 140),
        ),
      );
    }
    last = end;
    events.push({ startSample, endSample: samples.length, viseme });
  }
  return { samples, events };
}
function wav(samples: number[]) {
  const data = Buffer.alloc(44 + samples.length * 2);
  data.write("RIFF");
  data.writeUInt32LE(data.length - 8, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(24000, 24);
  data.writeUInt32LE(48000, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(data.length - 44, 40);
  samples.forEach((v, i) => data.writeInt16LE(v, 44 + i * 2));
  return data;
}
async function kokoro(text: string, f0: number) {
  const res = await fetch("http://127.0.0.1:9202/synthesize", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + process.env.DUNGEON_SPEECH,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ text }),
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) throw Error("Kokoro " + res.status);
  const result = (await res.json()) as any;
  const input = Buffer.from(result.audioBase64, "base64");
  const rate = f0 === 111 ? 0.78 : f0 === 146 ? 0.91 : 1;
  if (
    result.sampleRate !== 24000 ||
    input.length !== 44 + result.sampleCount * 2
  )
    throw Error("Invalid audio");
  const samples = Array.from(
    { length: Math.round(result.sampleCount / rate) },
    (_, i) => {
      const pos = i * rate,
        base = Math.floor(pos),
        mix = pos - base;
      return Math.round(
        input.readInt16LE(44 + 2 * base) * (1 - mix) +
          input.readInt16LE(
            44 + 2 * Math.min(result.sampleCount - 1, base + 1),
          ) *
            mix,
      );
    },
  );
  const events = result.alignment.events.map((e: any) => ({
    startSample: Math.round(e.startSample / rate),
    endSample: Math.round(e.endSample / rate),
    viseme: e.viseme,
  }));
  return { samples, events };
}
const dir = preview ? "preview" : "recordings";
mkdirSync(dir, { recursive: true });
const index: Record<string, unknown> = {};
for (const [id, [speaker, text, score]] of Object.entries(lines)) {
  const { samples, events } = preview
    ? synth(score, voices[speaker])
    : await kokoro(text, voices[speaker]);
  const sampleCount = samples.length;
  let cursor = 0;
  for (const e of events) {
    if (
      !Number.isSafeInteger(e.endSample) ||
      !Object.hasOwn(channels, e.viseme) ||
      e.startSample !== cursor ||
      e.endSample < cursor
    )
      throw Error(id);
    cursor = e.endSample;
    // Translate the three School vowel names to the actual Dungeon GLB suffixes.
    const vowels: Record<string, string> = { ih: "I", oh: "O", ou: "U" };
    e.viseme = vowels[e.viseme] ?? e.viseme;
  }
  if (cursor !== sampleCount || !sampleCount || sampleCount > 480000)
    throw Error(id);
  events.push({ startSample: cursor, endSample: cursor, viseme: "sil" });
  const data = wav(samples);
  const sha256 = createHash("sha256").update(data).digest("hex");
  writeFileSync(dir + "/" + sha256 + ".wav", data);
  index[id] = {
    id,
    speaker,
    text,
    sha256,
    sampleCount,
    sampleRate: 24000,
    events,
    model: preview ? "formant-preview" : "Kokoro-af_heart-pitch",
  };
}
writeFileSync(dir + "/index.tmp", JSON.stringify(index));
renameSync(dir + "/index.tmp", dir + "/index.json");
