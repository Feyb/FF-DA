import { defer, of, throwError } from "rxjs";

import { cachedBy } from "./live-data.util";

describe("cachedBy", () => {
  it("loads once per key", () => {
    const load = jasmine.createSpy().and.callFake((key: string) => of(key));
    const get = cachedBy((key: string) => defer(() => load(key)));
    get("a").subscribe();
    get("a").subscribe();
    get("b").subscribe();
    expect(load.calls.allArgs()).toEqual([["a"], ["b"]]);
  });

  it("loads again after a failed load", () => {
    let calls = 0;
    const get = cachedBy(() => defer(() => (++calls === 1 ? throwError(() => "down") : of("ok"))));
    const seen: string[] = [];
    get(1).subscribe({ error: (e) => seen.push(e) });
    get(1).subscribe((v) => seen.push(v));
    expect(seen).toEqual(["down", "ok"]);
  });
});
