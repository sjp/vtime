import type { LoadErrorKind } from "./data/timetable.ts";

/**
 * Placeholders shaped like the station pickers and the results list, shown while the
 * timetable loads. Screen readers hear the status line instead.
 */
export function LoadingSkeleton() {
  return (
    <div class="skeleton">
      <p role="status" class="visually-hidden">
        Loading the timetable…
      </p>
      <div aria-hidden="true">
        <div class="skeleton-picker" />
        <div class="skeleton-picker" />
        <ul class="skeleton-list">
          {[0, 1, 2, 3, 4].map((row) => (
            <li key={row} class="skeleton-row" />
          ))}
        </ul>
      </div>
    </div>
  );
}

const MESSAGES: Record<LoadErrorKind, string> = {
  network: "Couldn't load the timetable. Check your connection and try again.",
  missing: "The timetable isn't available right now. Please try again later.",
  format: "This page is out of date, please reload.",
  unexpected: "Something went wrong loading the timetable. Please try again.",
};

/** Says why the timetable didn't load and offers to try again. */
export function LoadError({
  kind,
  message,
  onRetry,
}: {
  kind: LoadErrorKind;
  message: string;
  onRetry: () => void;
}) {
  return (
    <div class="load-error" role="alert">
      <p>{MESSAGES[kind]}</p>
      <p class="load-error-detail">{message}</p>
      <button type="button" onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}
