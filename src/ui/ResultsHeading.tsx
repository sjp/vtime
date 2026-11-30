import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { takeResultsFocus } from "./focus.ts";

/** The heading above a list of trains, which takes focus when asked to. */
export function ResultsHeading({ children }: { children: ComponentChildren }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (takeResultsFocus()) {
      heading.current?.focus();
    }
  });
  return (
    <h2 class="results-heading" tabIndex={-1} ref={heading}>
      {children}
    </h2>
  );
}
