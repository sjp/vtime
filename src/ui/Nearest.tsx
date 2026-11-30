import type { Ref } from "preact";
import { formatKm } from "../core/geo.ts";
import type { NearestStatus } from "./nearest.ts";

const DESCRIPTION_ID = "nearest-description";

/**
 * The button that finds the nearest station. It says it's busy while waiting for the
 * position, and its description says the location stays on the device.
 */
export function NearestButton({
  busy,
  onClick,
  buttonRef,
}: {
  busy: boolean;
  onClick: () => void;
  buttonRef: Ref<HTMLButtonElement>;
}) {
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        class="nearest"
        aria-busy={busy ? "true" : "false"}
        aria-describedby={DESCRIPTION_ID}
        onClick={onClick}
      >
        {busy ? (
          <span class="spinner" aria-hidden="true" />
        ) : (
          <span class="nearest-icon" aria-hidden="true">
            📍
          </span>
        )}
        <span class="nearest-text">Nearest</span>
        <span class="visually-hidden"> station</span>
      </button>
      <span id={DESCRIPTION_ID} class="visually-hidden">
        Sets From to the station closest to you. Your location stays on this device and isn't
        stored.
      </span>
    </>
  );
}

/**
 * Shown in place of the Nearest button when the app is inside another site's frame: a
 * link that opens the same page in a tab of its own, where finding the nearest station
 * works. The address is read again on click, so it carries the current search.
 */
export function OpenInOwnTab() {
  return (
    <a
      class="nearest-elsewhere"
      href={location.href}
      target="_blank"
      rel="noopener"
      onClick={(event) => {
        event.currentTarget.href = location.href;
      }}
    >
      Open vtime in its own tab
    </a>
  );
}

/**
 * What finding the nearest station came to, in a live region that's always there so
 * screen readers announce each change. A station too far away to choose by itself is
 * offered with a button to use it anyway.
 */
export function NearestNotice({
  status,
  onUse,
  onDismiss,
}: {
  status: NearestStatus;
  onUse: () => void;
  onDismiss: () => void;
}) {
  let text: string | undefined;
  switch (status.kind) {
    case "busy":
      text = "Finding your location…";
      break;
    case "chosen":
      text = `Nearest: ${status.name} (${formatKm(status.km)})`;
      break;
    case "far":
      text = `Nearest station is ${status.name} (${formatKm(status.km)})`;
      break;
    case "denied":
      text = "Location is off for this site";
      break;
    case "failed":
      text = "Couldn't get your location";
      break;
    case "unanswered":
      text = "Couldn't get your location. Check that location is allowed for this site.";
      break;
    case "idle":
  }
  const dismissable = status.kind !== "idle" && status.kind !== "busy";
  return (
    <div class="nearest-status" aria-live="polite">
      {text !== undefined && (
        <div class="notice">
          <p>{text}</p>
          <div class="notice-actions">
            {status.kind === "far" && (
              <button type="button" class="notice-action" onClick={onUse}>
                Use {status.name}
              </button>
            )}
            {dismissable && (
              <button type="button" class="notice-dismiss" aria-label="Dismiss" onClick={onDismiss}>
                <span aria-hidden="true">×</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
