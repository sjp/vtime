import type { ComponentChildren } from "preact";
import { useRef } from "preact/hooks";
import type { View } from "../core/query.ts";
import { itemAt } from "./itemAt.ts";
import { view } from "./state.ts";

const TABS: { id: View; label: string }[] = [
  { id: "trains", label: "Trains" },
  { id: "board", label: "Board" },
];

/**
 * The Trains and Board tabs and the panel of the chosen one, following the WAI-ARIA tabs
 * pattern: one tab stop, with the arrow keys, Home and End moving between tabs and
 * choosing them.
 */
export function ViewTabs({ children }: { children: ComponentChildren }) {
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const choose = (index: number) => {
    const tab = itemAt(TABS, (index + TABS.length) % TABS.length);
    view.value = tab.id;
    tabs.current[TABS.indexOf(tab)]?.focus();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const current = TABS.findIndex((tab) => tab.id === view.value);
    const next = {
      ArrowLeft: current - 1,
      ArrowRight: current + 1,
      Home: 0,
      End: TABS.length - 1,
    }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      choose(next);
    }
  };
  return (
    <>
      <div class="tabs" role="tablist" aria-label="View" onKeyDown={onKeyDown}>
        {TABS.map((tab, index) => {
          const selected = tab.id === view.value;
          return (
            <button
              key={tab.id}
              ref={(element) => {
                tabs.current[index] = element;
              }}
              type="button"
              role="tab"
              id={`tab-${tab.id}`}
              aria-selected={selected}
              aria-controls="view-panel"
              tabIndex={selected ? 0 : -1}
              onClick={() => {
                view.value = tab.id;
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      <div
        class="view-panel"
        id="view-panel"
        role="tabpanel"
        aria-labelledby={`tab-${view.value}`}
        tabIndex={0}
      >
        {children}
      </div>
    </>
  );
}
