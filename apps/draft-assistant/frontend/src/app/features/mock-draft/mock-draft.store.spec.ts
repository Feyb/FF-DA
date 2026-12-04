/// <reference types="jasmine" />

import { TestBed } from "@angular/core/testing";
import { of } from "rxjs";
import { PlayerNormalizationService } from "../../core/services/player-normalization.service";
import { NflverseService } from "../../core/adapters/nflverse/nflverse.service";
import { CfbdService } from "../../core/adapters/cfbd/cfbd.service";
import { StorageService } from "../../core/services/storage.service";
import { MOCK_SETTINGS_STORAGE_KEY, MockDraftStore } from "./mock-draft.store";
import { buildMockPool } from "./mock-draft.testing";

describe("MockDraftStore", () => {
  let store: InstanceType<typeof MockDraftStore>;
  let buildPlayerRows: jasmine.Spy;
  const saved = new Map<string, unknown>();

  beforeEach(() => {
    saved.clear();
    buildPlayerRows = jasmine
      .createSpy("buildPlayerRows")
      .and.callFake(async () => buildMockPool(120));
    const emptyMap$ = of(new Map());
    TestBed.configureTestingModule({
      providers: [
        MockDraftStore,
        { provide: PlayerNormalizationService, useValue: { buildPlayerRows } },
        {
          provide: NflverseService,
          useValue: {
            playerStats$: emptyMap$,
            pfrAdvStats$: emptyMap$,
            ngsStats$: emptyMap$,
            ffOpportunity$: emptyMap$,
            draftPicks$: emptyMap$,
          },
        },
        { provide: CfbdService, useValue: { rookieMetricsByName$: emptyMap$ } },
        {
          provide: StorageService,
          useValue: {
            getItem: (k: string) => saved.get(k) ?? null,
            setItem: (k: string, v: unknown) => saved.set(k, v),
            getRawItem: () => null,
            setRawItem: () => undefined,
            removeItem: () => undefined,
          },
        },
      ],
    });
    store = TestBed.inject(MockDraftStore);
    store.updateSettings({ teams: 8, rounds: 4, userSlot: 3, speed: "instant", mode: "startup" });
  });

  it("persists settings", () => {
    expect(saved.get(MOCK_SETTINGS_STORAGE_KEY)).toEqual(
      jasmine.objectContaining({ teams: 8, rounds: 4, userSlot: 3 }),
    );
  });

  it("runs CPU picks until the user's slot and recommends players", async () => {
    await store.start(123);
    expect(store.phase()).toBe("drafting");
    expect(store.picks().length).toBe(2);
    expect(store.isUserTurn()).toBeTrue();
    expect(store.recommendations().length).toBeGreaterThan(0);
    expect(store.recommendations()[0].explanation).toEqual(jasmine.any(String));
    expect(store.playerList()[0].wcs).not.toBeNull();
  });

  it("is deterministic for a seed and completes the draft", async () => {
    const draftAll = async (): Promise<string[]> => {
      await store.start(77);
      while (store.phase() === "drafting") {
        store.draftPlayer(store.recommendations()[0].row.playerId);
      }
      return store.picks().map((p) => p.playerId);
    };
    const first = await draftAll();
    const second = await draftAll();
    expect(first).toEqual(second);
    expect(first.length).toBe(32);
    expect(new Set(first).size).toBe(32);
    expect(store.phase()).toBe("complete");
    expect(store.grades().length).toBe(8);
    expect(store.userRosterByPosition().reduce((n, g) => n + g.rows.length, 0)).toBe(4);
    expect(buildPlayerRows).toHaveBeenCalledTimes(1);
  });

  it("undo removes the user's pick and later CPU picks", async () => {
    await store.start(5);
    const before = store.picks().length;
    store.draftPlayer(store.recommendations()[0].row.playerId);
    expect(store.picks().length).toBeGreaterThan(before + 1);
    store.undo();
    expect(store.picks().length).toBe(before);
    expect(store.isUserTurn()).toBeTrue();
  });

  it("ignores draft attempts when it's not the user's turn and restarts", async () => {
    await store.start(5);
    const id = store.recommendations()[0].row.playerId;
    store.draftPlayer(id);
    const n = store.picks().length;
    store.draftPlayer(id);
    expect(store.picks().length).toBe(n);
    store.restart();
    expect(store.phase()).toBe("setup");
    expect(store.picks().length).toBe(0);
  });

  it("uses linear order in rookie mode", async () => {
    store.updateSettings({ mode: "rookie", rounds: 2 });
    await store.start(1);
    expect(store.snake()).toBeFalse();
    expect(store.rows().every((r) => r.rookie)).toBeTrue();
  });

  it("surfaces load errors and returns to setup", async () => {
    buildPlayerRows.and.callFake(async () => {
      throw new Error("boom");
    });
    await store.start(1);
    expect(store.phase()).toBe("setup");
    expect(store.error()).toContain("boom");
  });
});
