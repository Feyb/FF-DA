/**
 * Hallucination guard — parses Player references (`[[Display Name|playerId]]`)
 * out of model output and flags ids not present in the Draft context.
 */

export type AiSegment =
  | { kind: "text"; text: string }
  | { kind: "player"; name: string; id: string; known: boolean };

const PLAYER_REF_RE = /\[\[([^[\]|]+)\|([^[\]|]+)\]\]/g;

function pushText(segments: AiSegment[], text: string): void {
  if (!text) return;
  const last = segments[segments.length - 1];
  if (last && last.kind === "text") {
    last.text += text;
  } else {
    segments.push({ kind: "text", text });
  }
}

/**
 * Split text into text and player segments.
 *
 * @param streaming When true (stream still running), an unclosed `[[` (or a
 *   lone trailing `[`) at the end is held back until it closes or the stream
 *   ends. When false, any unclosed tail is emitted as plain text.
 */
export function parsePlayerRefs(
  text: string,
  knownIds: ReadonlySet<string>,
  streaming = false,
): AiSegment[] {
  let source = text;
  if (streaming) {
    const open = source.lastIndexOf("[[");
    if (open !== -1 && source.indexOf("]]", open) === -1) {
      source = source.slice(0, open);
    } else if (source.endsWith("[")) {
      source = source.slice(0, -1);
    }
  }

  const segments: AiSegment[] = [];
  let cursor = 0;
  for (const match of source.matchAll(PLAYER_REF_RE)) {
    const start = match.index ?? 0;
    pushText(segments, source.slice(cursor, start));
    const name = match[1].trim();
    const id = match[2].trim();
    segments.push({ kind: "player", name, id, known: knownIds.has(id) });
    cursor = start + match[0].length;
  }
  pushText(segments, source.slice(cursor));
  return segments;
}
