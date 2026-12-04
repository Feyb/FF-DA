import { Injectable } from "@angular/core";
import { Observable } from "rxjs";
import type { TradeEngineMessage, TradeEngineRequest } from "../../core/models/trade.models";
import { runTradeEngine } from "./trade-engine.util";

/**
 * Runs trade generation in a Web Worker (pattern: DraftMcService). Emits
 * progress messages, then one result, then completes. Starting a new run
 * terminates the previous one. Falls back to the main thread when Workers are
 * unavailable.
 */
@Injectable({ providedIn: "root" })
export class TradeEngineService {
  private worker: Worker | null = null;

  run(req: TradeEngineRequest): Observable<TradeEngineMessage> {
    return new Observable<TradeEngineMessage>((observer) => {
      this.worker?.terminate();

      let workerInstance: Worker;
      try {
        workerInstance = new Worker(
          new URL("../../core/workers/trade-engine.worker", import.meta.url),
          {
            type: "module",
          },
        );
      } catch {
        const trades = runTradeEngine(req, (done, total) =>
          observer.next({ type: "progress", done, total }),
        );
        observer.next({ type: "result", trades });
        observer.complete();
        return;
      }

      this.worker = workerInstance;

      workerInstance.onmessage = (event: MessageEvent<TradeEngineMessage>) => {
        observer.next(event.data);
        if (event.data.type === "result") {
          observer.complete();
          workerInstance.terminate();
          if (this.worker === workerInstance) this.worker = null;
        }
      };

      workerInstance.onerror = (event) => {
        observer.error(new Error(event.message || "Trade engine failed."));
        if (this.worker === workerInstance) this.worker = null;
      };

      workerInstance.postMessage(req);

      return () => {
        workerInstance.terminate();
        if (this.worker === workerInstance) this.worker = null;
      };
    });
  }
}
