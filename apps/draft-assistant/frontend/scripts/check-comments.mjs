import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const FRONTEND = join(dirname(fileURLToPath(import.meta.url)), "..");
const FOLDERS = ["src", "scripts", "e2e"];
const CODE = /\.(ts|html|css|mjs)$/;
const REQUIREMENT_IN_COMMENT = /(?:^\s*\*|\/\/|\/\*|<!--).*REQ-[A-Z]/;

/** The numbers of the lines whose comment names a requirement. */
export function linesWithRequirement(text) {
  return text
    .split("\n")
    .flatMap((line, index) => (REQUIREMENT_IN_COMMENT.test(line) ? [index + 1] : []));
}

function check() {
  const found = FOLDERS.flatMap((folder) =>
    readdirSync(join(FRONTEND, folder), { recursive: true })
      .filter((file) => CODE.test(file) && !file.endsWith("check-comments.test.mjs"))
      .map((file) => join(FRONTEND, folder, file))
      .flatMap((path) =>
        linesWithRequirement(readFileSync(path, "utf8")).map(
          (line) => `${relative(FRONTEND, path)}:${line}`,
        ),
      ),
  );
  if (!found.length) return;
  console.error("Requirement numbers belong in REQUIREMENTS.md and test names, not in comments:");
  for (const place of found) console.error(`  ${place}`);
  process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) check();
