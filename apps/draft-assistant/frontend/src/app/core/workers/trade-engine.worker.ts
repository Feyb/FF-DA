/// <reference lib="webworker" />

import type { TradeEngineMessage, TradeEngineRequest } from "../models/trade.models";
import { runTradeEngine } from "../../features/trades/trade-engine.util";

addEventListener("message", ({ data }: MessageEvent<TradeEngineRequest>) => {
  const trades = runTradeEngine(data, (done, total) => {
    postMessage({ type: "progress", done, total } satisfies TradeEngineMessage);
  });
  postMessage({ type: "result", trades } satisfies TradeEngineMessage);
});
