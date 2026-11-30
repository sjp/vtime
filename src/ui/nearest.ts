// Finding the station nearest the user with the browser's geolocation. The position is
// asked for only when the user asks, is used once to rank the stations, and is never
// sent anywhere or stored.
//
// GitHub Pages can't send headers, so there's no Permissions-Policy header to allow or
// limit geolocation, and the CSP doesn't govern it: the browser's own permission prompt
// is the only gate.

import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { nearestStations } from "../core/geo.ts";
import type { Station } from "../core/timetable.ts";
import { itemAt } from "./itemAt.ts";

/** Further than this, the nearest station is offered rather than chosen. */
const AUTO_CHOOSE_KM = 25;

/** How long the confirmation of a chosen station stays up. */
const CONFIRM_MS = 5000;

/** A position up to a minute old will do, and a rough one is close enough. */
const POSITION_OPTIONS: PositionOptions = {
  enableHighAccuracy: false,
  maximumAge: 60_000,
  timeout: 10_000,
};

/**
 * How long to wait for any answer before giving up. The position options' timeout only
 * starts once permission is granted, so a permission prompt that's ignored, or dismissed in
 * a way that answers neither callback, would otherwise leave the request busy for good.
 */
const WATCHDOG_MS = 20_000;

/** GeolocationPositionError.PERMISSION_DENIED. */
const PERMISSION_DENIED = 1;

export type NearestStatus =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "chosen"; name: string; km: number }
  | { kind: "far"; code: string; name: string; km: number }
  | { kind: "denied" }
  | { kind: "failed" }
  | { kind: "unanswered" };

/** Whether this browser can tell the page where it is. */
export function canLocate(): boolean {
  // Typed as always there, but missing in some browsers and contexts.
  return (navigator as Partial<Navigator>).geolocation !== undefined;
}

/**
 * Whether the page is shown inside another site's frame. GitHub Pages can't send headers
 * that stop other sites framing the app, so a framing site could allow geolocation in
 * its frame and trick the user into pressing Nearest. The app doesn't offer it there.
 */
export function isFramed(): boolean {
  return window.top !== window.self;
}

/**
 * Finds the station nearest the user on `locate()`, choosing it with `choose` if it's
 * within 25 km and otherwise offering it, through `status`, for `chooseFar()` to choose.
 */
export function useNearest(
  stations: readonly Station[],
  choose: (code: string) => void,
): { status: NearestStatus; locate: () => void; chooseFar: () => void; dismiss: () => void } {
  const [status, setStatus] = useState<NearestStatus>({ kind: "idle" });
  /** Counts requests, so only the latest one's answer, while mounted, counts. */
  const request = useRef(0);
  /** Gives up on the current request if the browser never answers it. */
  const watchdog = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stopWatchdog = () => {
    clearTimeout(watchdog.current);
    watchdog.current = undefined;
  };
  useLayoutEffect(
    () => () => {
      request.current++;
      stopWatchdog();
    },
    [],
  );

  useLayoutEffect(() => {
    if (status.kind !== "chosen") {
      return undefined;
    }
    const timer = setTimeout(() => {
      setStatus({ kind: "idle" });
    }, CONFIRM_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [status]);

  // Pressing the button while busy starts a fresh request, and the old one's answer is
  // ignored, so a request the browser never answers can't hold the button busy.
  const locate = () => {
    stopWatchdog();
    const id = ++request.current;
    setStatus({ kind: "busy" });
    watchdog.current = setTimeout(() => {
      watchdog.current = undefined;
      if (id === request.current) {
        request.current++;
        setStatus({ kind: "unanswered" });
      }
    }, WATCHDOG_MS);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (id !== request.current) {
          return;
        }
        stopWatchdog();
        const nearest = nearestStations({ stations }, coords.latitude, coords.longitude, 1).at(0);
        if (nearest === undefined) {
          setStatus({ kind: "failed" });
          return;
        }
        const { code, name } = itemAt(stations, nearest.index);
        if (nearest.km > AUTO_CHOOSE_KM) {
          setStatus({ kind: "far", code, name, km: nearest.km });
        } else {
          choose(code);
          setStatus({ kind: "chosen", name, km: nearest.km });
        }
      },
      (error) => {
        if (id === request.current) {
          stopWatchdog();
          setStatus({ kind: error.code === PERMISSION_DENIED ? "denied" : "failed" });
        }
      },
      POSITION_OPTIONS,
    );
  };

  const chooseFar = () => {
    if (status.kind === "far") {
      choose(status.code);
      setStatus({ kind: "chosen", name: status.name, km: status.km });
    }
  };

  const dismiss = () => {
    setStatus({ kind: "idle" });
  };

  return { status, locate, chooseFar, dismiss };
}
