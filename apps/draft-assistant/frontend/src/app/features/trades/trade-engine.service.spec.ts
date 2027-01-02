import type { TradeEngineMessage, TradeEngineRequest } from "../../core/models/trade.models";
import { TradeEngineService } from "./trade-engine.service";

const team = (rosterId: number): TradeEngineRequest["user"] => ({
  rosterId,
  ownerName: `Team ${rosterId}`,
  assets: [],
  inactivePlayerIds: [],
  otherActivePlayers: 0,
  direction: "contend",
});

const REQUEST: TradeEngineRequest = {
  user: team(1),
  partners: [team(2), team(3)],
  rosterPositions: ["RB", "WR"],
  fairnessKey: "dynastyValue",
};

const IN_PAGE: TradeEngineMessage[] = [
  { type: "progress", done: 1, total: 2 },
  { type: "progress", done: 2, total: 2 },
  { type: "result", trades: [] },
];

describe("TradeEngineService", () => {
  let worker: jasmine.SpyObj<Worker>;
  let messages: TradeEngineMessage[];
  let errors: Error[];

  const run = () =>
    new TradeEngineService().run(REQUEST).subscribe({
      next: (message) => messages.push(message),
      error: (error: Error) => errors.push(error),
    });

  beforeEach(() => {
    jasmine.clock().install();
    worker = jasmine.createSpyObj<Worker>("Worker", ["postMessage", "terminate"]);
    spyOn(window, "Worker").and.returnValue(worker);
    messages = [];
    errors = [];
  });

  afterEach(() => jasmine.clock().uninstall());

  it("REQ-TR-08: calculates in the page when the worker file does not load", () => {
    run();
    worker.onerror!(new Event("error") as ErrorEvent);
    jasmine.clock().tick(10);

    expect(messages).toEqual(IN_PAGE);
    expect(errors).toEqual([]);
  });

  it("REQ-TR-08: calculates in the page when the browser has no workers", () => {
    (window.Worker as unknown as jasmine.Spy).and.throwError("no workers");
    run();
    jasmine.clock().tick(10);

    expect(messages).toEqual(IN_PAGE);
  });

  it("stops the calculation in the page when nobody waits for it", () => {
    const subscription = run();
    worker.onerror!(new Event("error") as ErrorEvent);
    subscription.unsubscribe();
    jasmine.clock().tick(10);

    expect(messages).toEqual([]);
  });

  it("reports an error inside the worker", () => {
    run();
    worker.onerror!(new ErrorEvent("error", { message: "Uncaught TypeError" }));
    jasmine.clock().tick(10);

    expect(errors.map((e) => e.message)).toEqual(["Uncaught TypeError"]);
    expect(messages).toEqual([]);
  });
});
