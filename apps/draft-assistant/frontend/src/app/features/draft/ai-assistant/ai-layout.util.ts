import { Signal, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { BreakpointObserver } from "@angular/cdk/layout";
import { map } from "rxjs/operators";

/** Desktop shows the AI Assistant in the draft sidebar; below it uses a FAB + bottom sheet. */
export const AI_DESKTOP_QUERY = "(min-width: 960px)";

/** Must be called in an injection context. */
export function injectIsAiDesktop(): Signal<boolean> {
  const observer = inject(BreakpointObserver);
  return toSignal(observer.observe(AI_DESKTOP_QUERY).pipe(map((state) => state.matches)), {
    initialValue: observer.isMatched(AI_DESKTOP_QUERY),
  });
}
