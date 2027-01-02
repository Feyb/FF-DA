/// <reference lib="webworker" />

import type { TradeEngineRequest } from "../models/trade.models";
import { runTradeEngine } from "../../features/trades/trade-engine.util";

addEventListener("message", ({ data }: MessageEvent<TradeEngineRequest>) => {
  for (const message of runTradeEngine(data)) postMessage(message);
});
