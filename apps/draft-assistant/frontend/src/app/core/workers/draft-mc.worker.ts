/// <reference lib="webworker" />
import { McSimRequest, runSimulation } from "../utils/draft-simulation.util";

addEventListener("message", (event: MessageEvent<McSimRequest>) => {
  postMessage(runSimulation(event.data));
});
