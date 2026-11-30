// The testing library's act, typed so it returns a promise only when its callback does.
// Its own type always returns a promise, so no-floating-promises can't tell the calls
// that must be awaited from the ones that needn't be.

// oxlint-disable-next-line no-restricted-imports -- this module is the wrapper the rule points to
import { act as preactAct } from "@testing-library/preact";

export function act(callback: () => Promise<unknown>): Promise<void>;
export function act(callback: () => void): void;
export function act(callback: () => unknown): Promise<void> | undefined {
  let returned: unknown;
  const done = preactAct(() => {
    returned = callback();
    return returned instanceof Promise ? returned.then(() => undefined) : undefined;
  });
  if (returned instanceof Promise) {
    return done;
  }
  // A synchronous act has already flushed its updates.
  void done;
  return undefined;
}
