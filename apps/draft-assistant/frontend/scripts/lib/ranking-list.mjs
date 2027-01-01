import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname } from "node:path";

/** An empty list throws, so that the last good file stays. */
export async function writeList(path, players) {
  if (!players.length) throw new Error(`No players for ${basename(path)}; keeping the last list`);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(players)}\n`, "utf8");
}
