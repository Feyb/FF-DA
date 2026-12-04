/// <reference types="jasmine" />

import { TestBed } from "@angular/core/testing";
import { MatSnackBar } from "@angular/material/snack-bar";
import { StorageService } from "../../core/services/storage.service";
import { COMPARE_STORAGE_KEY, CompareStore } from "./compare.store";
import { ComparePlayerSnapshot } from "./compare.util";

function snap(id: string): ComparePlayerSnapshot {
  return { playerId: id, fullName: `P ${id}`, position: "QB" };
}

describe("CompareStore", () => {
  let saved: Record<string, unknown>;
  let snackBar: jasmine.SpyObj<MatSnackBar>;

  function setup(initial: unknown = null): InstanceType<typeof CompareStore> {
    saved = { [COMPARE_STORAGE_KEY]: initial };
    snackBar = jasmine.createSpyObj<MatSnackBar>("MatSnackBar", ["open"]);
    TestBed.configureTestingModule({
      providers: [
        { provide: MatSnackBar, useValue: snackBar },
        {
          provide: StorageService,
          useValue: {
            getItem: (k: string) => saved[k] ?? null,
            setItem: (k: string, v: unknown) => (saved[k] = v),
            removeItem: (k: string) => delete saved[k],
          },
        },
      ],
    });
    return TestBed.inject(CompareStore);
  }

  it("restores a persisted selection", () => {
    const store = setup([snap("a"), snap("b")]);
    expect(store.count()).toBe(2);
    expect(store.canCompare()).toBeTrue();
  });

  it("toggles, persists and drops the oldest with a snackbar at max", () => {
    const store = setup();
    ["a", "b", "c", "d", "e"].forEach((id) => store.toggle(snap(id)));
    expect(store.players().map((p) => p.playerId)).toEqual(["b", "c", "d", "e"]);
    expect(snackBar.open).toHaveBeenCalledTimes(1);
    expect((saved[COMPARE_STORAGE_KEY] as ComparePlayerSnapshot[]).length).toBe(4);
    store.toggle(snap("b"));
    expect(store.isSelected("b")).toBeFalse();
  });

  it("clear empties the selection and storage", () => {
    const store = setup([snap("a"), snap("b")]);
    store.clear();
    expect(store.count()).toBe(0);
    expect(COMPARE_STORAGE_KEY in saved).toBeFalse();
  });

  it("refresh merges fresh data for known ids", () => {
    const store = setup([snap("a"), snap("b")]);
    store.refresh((id) => (id === "a" ? { ...snap("a"), ktcValue: 9000 } : null));
    expect(store.players()[0].ktcValue).toBe(9000);
    expect(store.players()[1].ktcValue).toBeUndefined();
  });
});
