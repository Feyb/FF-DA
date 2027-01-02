import { Injectable } from "@angular/core";
import { asyncScheduler, Observable, scheduled } from "rxjs";
import type { TradeEngineMessage, TradeEngineRequest } from "../../core/models/trade.models";
import { runTradeEngine } from "./trade-engine.util";

@Injectable({ providedIn: "root" })
export class TradeEngineService {
  private worker: Worker | null = null;

  run(req: TradeEngineRequest): Observable<TradeEngineMessage> {
    return new Observable<TradeEngineMessage>((observer) => {
      this.worker?.terminate();

      // One partner per task, so that the page stays usable in between.
      const calculateInPage = () =>
        scheduled(runTradeEngine(req), asyncScheduler).subscribe(observer);

      let workerInstance: Worker;
      try {
        workerInstance = new Worker(
          new URL("../../core/workers/trade-engine.worker", import.meta.url),
          {
            type: "module",
          },
        );
      } catch {
        calculateInPage();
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
        if (this.worker === workerInstance) this.worker = null;
        // Only an error inside the worker has a message. Without one the file did not load, which
        // happens offline and when a deploy has replaced it.
        if (event.message) observer.error(new Error(event.message));
        else calculateInPage();
      };

      workerInstance.postMessage(req);

      return () => {
        workerInstance.terminate();
        if (this.worker === workerInstance) this.worker = null;
      };
    });
  }
}
