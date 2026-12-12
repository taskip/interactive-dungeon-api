import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
if (!existsSync(".env")) {
  const keys = ["ADMISSION", "SPEECH"].map(
    (name) => "DUNGEON_" + name + "=" + randomBytes(32).toString("hex"),
  );
  writeFileSync(".env", keys.join("\n") + "\n", { flag: "wx", mode: 0o600 });
}
