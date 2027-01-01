import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import type { BrowserContext, Route } from "@playwright/test";

const DIR = join(__dirname, "../recordings");
const APP_PATH = "/FF-DA/";

const TYPES: Record<string, string> = {
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

/** Files whose address says nothing about the test: one recording answers all of them. */
const ANY: [RegExp, string][] = [
  [/^fonts\.googleapis\.com\//, "any/fonts.css"],
  [/^fonts\.gstatic\.com\/s\/inter\//, "any/inter.woff2"],
  [/^fonts\.gstatic\.com\/s\/plusjakartasans\//, "any/jakarta.woff2"],
  [/^(sleepercdn\.com|a\.espncdn\.com)\//, "any/picture.png"],
];

interface Answer {
  status: number;
  body: unknown;
}

/**
 * Answers every request that leaves the app, and every synced data file under `assets/`.
 *
 * An address is a full URL or `assets/…`. An answer given for an address without a query counts
 * for every query. `e2e/README.md` explains the files.
 */
export class Recordings {
  private readonly answers = new Map<string, Answer>();
  private readonly requested: string[] = [];
  /** Requests that had no recording. A test that expects one has to empty this list. */
  readonly missing: string[] = [];

  /** The body is read at each request, so a test can change the object it passed in. */
  set(url: string, body: unknown): void {
    this.answers.set(addressOf(url), { status: 200, body });
  }

  fail(url: string, status = 500): void {
    this.answers.set(addressOf(url), { status, body: { error: "failed by the test" } });
  }

  get<T>(url: string): T | undefined {
    const address = addressOf(url);
    const answer = this.answers.get(address);
    if (answer) return answer.body as T;
    const file = fileOf(address);
    return file ? (JSON.parse(readFileSync(file, "utf8")) as T) : undefined;
  }

  /** `edit` gets the current body, or undefined when there is no recording yet. */
  change<T>(url: string, edit: (body: T | undefined) => T): void {
    this.set(url, edit(this.get<T>(url)));
  }

  /** How often the app asked for this address. */
  requestsTo(url: string): number {
    const address = addressOf(url);
    return this.requested.filter((r) => r === address || withoutQuery(r) === address).length;
  }

  async attach(context: BrowserContext, appOrigin: string): Promise<void> {
    await context.route(/^https?:/, (route) => this.answer(route, appOrigin));
  }

  private async answer(route: Route, appOrigin: string): Promise<void> {
    const url = new URL(route.request().url());
    const isAppFile = url.origin === appOrigin && !isSyncedData(url.pathname);
    if (isAppFile) return route.continue();

    const address = addressOf(url.href);
    this.requested.push(address);

    const answer = this.answers.get(address) ?? this.answers.get(withoutQuery(address));
    if (answer) return fulfill(route, answer.status, JSON.stringify(answer.body), ".json");

    const file = fileOf(address);
    if (file) return fulfill(route, 200, readFileSync(file), extname(file));

    this.missing.push(address);
    return route.abort();
  }
}

export function missingMessage(missing: string[]): string {
  return [
    "The app asked for data that has no recording:",
    ...[...new Set(missing)].flatMap((address) => [
      `  ${address}`,
      `    add e2e/recordings/${address.replace("?", "__")}.json`.replace(/\.json\.json$/, ".json"),
    ]),
    "or answer it in the test with data.set(address, body).",
  ].join("\n");
}

const isSyncedData = (path: string): boolean =>
  path.startsWith(`${APP_PATH}assets/`) && path.endsWith(".json");

const withoutQuery = (address: string): string => address.split("?")[0];

function addressOf(url: string): string {
  if (!/^https?:/.test(url)) return url;
  const { host, pathname, search } = new URL(url);
  return isSyncedData(pathname) ? pathname.slice(APP_PATH.length) : host + pathname + search;
}

function fileOf(address: string): string | undefined {
  const any = ANY.find(([pattern]) => pattern.test(address))?.[1];
  const names = [any, address.replace("?", "__"), withoutQuery(address)].filter((n) => !!n);
  return names
    .map((name) => join(DIR, extname(name!) in TYPES ? name! : `${name}.json`))
    .find(existsSync);
}

function fulfill(route: Route, status: number, body: string | Buffer, type: string): Promise<void> {
  return route.fulfill({
    status,
    body,
    contentType: TYPES[type],
    headers: { "access-control-allow-origin": "*" },
  });
}
