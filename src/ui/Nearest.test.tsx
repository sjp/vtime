import { fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import realJson from "../../scripts/fixtures/gtfs-2026-11-27/timetable.json" with { type: "json" };
import { parseTimetable } from "../core/timetable.ts";
import { act } from "../test/act.ts";
import { SearchForm } from "./SearchForm.tsx";
import { from, setPair, to } from "./state.ts";
import { itemAt } from "./itemAt.ts";

const timetable = parseTimetable(realJson);

/** A few hundred metres from Lara station. */
const NEAR_LARA = { latitude: -38.025, longitude: 144.41 };
/** Out in Port Phillip Bay, about 30 km from Little River, the nearest station. */
const IN_THE_BAY = { latitude: -38.15, longitude: 144.75 };

/** A stand-in for navigator.geolocation that answers only when a test says so. */
function mockGeolocation() {
  let success: PositionCallback | undefined;
  let failure: PositionErrorCallback | undefined;
  const getCurrentPosition = vi.fn<Geolocation["getCurrentPosition"]>((onSuccess, onError) => {
    success = onSuccess;
    failure = onError ?? undefined;
  });
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition },
  });
  return {
    getCurrentPosition,
    answer(coords: { latitude: number; longitude: number }) {
      act(() => {
        success?.({ coords, timestamp: Date.now() } as GeolocationPosition);
      });
    },
    fail(code: 1 | 2 | 3) {
      act(() => {
        failure?.({
          code,
          message: "",
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3,
        });
      });
    },
  };
}

const nearestButton = () => screen.getByRole("button", { name: "Nearest station" });
const fromInput = () => screen.getByRole<HTMLInputElement>("combobox", { name: "From" });
const liveText = () => document.querySelector(".nearest-status p")?.textContent ?? "";

beforeEach(() => {
  setPair({ from: undefined, to: undefined });
});

afterEach(() => {
  Reflect.deleteProperty(navigator, "geolocation");
});

describe("finding the nearest station", () => {
  test("doesn't ask for the location until the button is pressed", () => {
    const geo = mockGeolocation();
    render(<SearchForm timetable={timetable} />);
    expect(geo.getCurrentPosition).not.toHaveBeenCalled();
    fireEvent.click(nearestButton());
    expect(geo.getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(itemAt(geo.getCurrentPosition.mock.calls, 0)[2]).toEqual({
      enableHighAccuracy: false,
      maximumAge: 60_000,
      timeout: 10_000,
    });
  });

  test("says the location stays on the device", () => {
    mockGeolocation();
    render(<SearchForm timetable={timetable} />);
    const id = nearestButton().getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(id)?.textContent).toContain(
      "Your location stays on this device",
    );
  });

  test("is busy while waiting", () => {
    const geo = mockGeolocation();
    render(<SearchForm timetable={timetable} />);
    expect(nearestButton().getAttribute("aria-busy")).toBe("false");
    fireEvent.click(nearestButton());
    expect(nearestButton().getAttribute("aria-busy")).toBe("true");
    expect(nearestButton().querySelector(".spinner")).not.toBeNull();
    expect(liveText()).toBe("Finding your location…");
    geo.answer(NEAR_LARA);
    expect(nearestButton().getAttribute("aria-busy")).toBe("false");
  });

  test("asks afresh if pressed while busy, and ignores the first request's answer", () => {
    const geo = mockGeolocation();
    render(<SearchForm timetable={timetable} />);
    fireEvent.click(nearestButton());
    const [firstSuccess] = itemAt(geo.getCurrentPosition.mock.calls, 0);
    fireEvent.click(nearestButton());
    expect(geo.getCurrentPosition).toHaveBeenCalledTimes(2);
    expect(nearestButton().getAttribute("aria-busy")).toBe("true");
    act(() => {
      firstSuccess({ coords: NEAR_LARA, timestamp: Date.now() } as GeolocationPosition);
    });
    expect(from.value).toBeUndefined();
    expect(nearestButton().getAttribute("aria-busy")).toBe("true");
    geo.answer(IN_THE_BAY);
    expect(liveText()).toContain("Nearest station is Little River");
  });

  test("gives up after 20 s with no answer, and suggests checking the permission", () => {
    const geo = mockGeolocation();
    render(<SearchForm timetable={timetable} />);
    fireEvent.click(nearestButton());
    act(() => {
      vi.advanceTimersByTime(19_999);
    });
    expect(nearestButton().getAttribute("aria-busy")).toBe("true");
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(nearestButton().getAttribute("aria-busy")).toBe("false");
    expect(liveText()).toBe(
      "Couldn't get your location. Check that location is allowed for this site.",
    );
    geo.answer(NEAR_LARA);
    expect(from.value).toBeUndefined();
    fireEvent.click(nearestButton());
    expect(geo.getCurrentPosition).toHaveBeenCalledTimes(2);
    expect(nearestButton().getAttribute("aria-busy")).toBe("true");
    geo.answer(NEAR_LARA);
    expect(from.value).toBe("LRA");
  });

  test("doesn't give up on a request once it's answered", () => {
    const geo = mockGeolocation();
    render(<SearchForm timetable={timetable} />);
    fireEvent.click(nearestButton());
    geo.fail(1);
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(liveText()).toBe("Location is off for this site");
  });

  test("times each request from when it was asked for", () => {
    mockGeolocation();
    render(<SearchForm timetable={timetable} />);
    fireEvent.click(nearestButton());
    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    fireEvent.click(nearestButton());
    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    expect(nearestButton().getAttribute("aria-busy")).toBe("true");
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(nearestButton().getAttribute("aria-busy")).toBe("false");
  });

  test("chooses a station within 25 km and confirms it briefly", () => {
    const geo = mockGeolocation();
    render(<SearchForm timetable={timetable} />);
    fireEvent.click(nearestButton());
    geo.answer(NEAR_LARA);
    expect(from.value).toBe("LRA");
    expect(fromInput().value).toBe("Lara");
    expect(liveText()).toBe("Nearest: Lara (0.5 km)");
    act(() => {
      vi.advanceTimersByTime(4900);
    });
    expect(liveText()).toBe("Nearest: Lara (0.5 km)");
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(liveText()).toBe("");
  });

  test("clears To when the nearest station is the one already chosen as To", () => {
    const geo = mockGeolocation();
    setPair({ from: "SSS", to: "LRA" });
    render(<SearchForm timetable={timetable} />);
    fireEvent.click(nearestButton());
    geo.answer(NEAR_LARA);
    expect(from.value).toBe("LRA");
    expect(to.value).toBeUndefined();
  });

  test("offers a station over 25 km away instead of choosing it", () => {
    const geo = mockGeolocation();
    setPair({ from: "SSS", to: undefined });
    render(<SearchForm timetable={timetable} />);
    fireEvent.click(nearestButton());
    geo.answer(IN_THE_BAY);
    expect(from.value).toBe("SSS");
    expect(liveText()).toContain("Nearest station is Little River (30 km)");
    fireEvent.click(screen.getByRole("button", { name: "Use Little River" }));
    expect(from.value).toBe("LRR");
    expect(liveText()).toBe("Nearest: Little River (30 km)");
    expect(document.activeElement).toBe(nearestButton());
  });

  test("can dismiss the offer of a faraway station", () => {
    const geo = mockGeolocation();
    render(<SearchForm timetable={timetable} />);
    fireEvent.click(nearestButton());
    geo.answer(IN_THE_BAY);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(liveText()).toBe("");
    expect(from.value).toBeUndefined();
    expect(document.activeElement).toBe(nearestButton());
  });

  test("says when location is off for the site, until dismissed", () => {
    const geo = mockGeolocation();
    render(<SearchForm timetable={timetable} />);
    fireEvent.click(nearestButton());
    geo.fail(1);
    expect(liveText()).toBe("Location is off for this site");
    expect(nearestButton().getAttribute("aria-busy")).toBe("false");
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(liveText()).toBe("Location is off for this site");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(liveText()).toBe("");
  });

  test.each([
    ["unavailable", 2],
    ["timed out", 3],
  ] as const)("says it couldn't get the location when it's %s", (_, code) => {
    const geo = mockGeolocation();
    render(<SearchForm timetable={timetable} />);
    fireEvent.click(nearestButton());
    geo.fail(code);
    expect(liveText()).toBe("Couldn't get your location");
    expect(from.value).toBeUndefined();
  });

  test("ignores an answer that comes after the form has gone", () => {
    const geo = mockGeolocation();
    const { unmount } = render(<SearchForm timetable={timetable} />);
    fireEvent.click(nearestButton());
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    geo.answer(NEAR_LARA);
    expect(from.value).toBeUndefined();
  });

  test("is offered at the top of the From list while nothing is typed", () => {
    const geo = mockGeolocation();
    render(<SearchForm timetable={timetable} />);
    fireEvent.click(fromInput());
    const first = itemAt(screen.getAllByRole("option"), 0);
    expect(first.textContent).toContain("Nearest station");
    fireEvent.input(fromInput(), { target: { value: "lar" } });
    expect(screen.getAllByRole("option").map((option) => option.textContent)).not.toContain(
      expect.stringContaining("Nearest station"),
    );
    fireEvent.input(fromInput(), { target: { value: "" } });
    fireEvent.click(itemAt(screen.getAllByRole("option"), 0));
    expect(fromInput().getAttribute("aria-expanded")).toBe("false");
    expect(geo.getCurrentPosition).toHaveBeenCalledTimes(1);
    geo.answer(NEAR_LARA);
    expect(from.value).toBe("LRA");
  });

  test("isn't offered for To", () => {
    mockGeolocation();
    render(<SearchForm timetable={timetable} />);
    fireEvent.click(screen.getByRole("combobox", { name: "To" }));
    expect(itemAt(screen.getAllByRole("option"), 0).textContent).not.toContain("Nearest station");
  });

  test("isn't offered when the browser has no geolocation", () => {
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: undefined });
    render(<SearchForm timetable={timetable} />);
    expect(screen.queryByRole("button", { name: "Nearest station" })).toBeNull();
    fireEvent.click(fromInput());
    expect(itemAt(screen.getAllByRole("option"), 0).textContent).not.toContain("Nearest station");
  });
});

describe("inside another site's frame", () => {
  beforeEach(() => {
    vi.spyOn(window, "top", "get").mockReturnValue({} as Window);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    history.replaceState(null, "", "/");
  });

  test("offers a link to open the app in its own tab instead of Nearest", () => {
    const geo = mockGeolocation();
    history.replaceState(null, "", "/?from=LRA");
    render(<SearchForm timetable={timetable} />);
    expect(screen.queryByRole("button", { name: "Nearest station" })).toBeNull();
    const link = screen.getByRole<HTMLAnchorElement>("link", {
      name: "Open vtime in its own tab",
    });
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noopener");
    history.replaceState(null, "", "/?from=LRA&to=SSS");
    // Stops the test environment following the link once the app has seen the click.
    link.addEventListener("click", (event) => {
      event.preventDefault();
    });
    fireEvent.click(link);
    expect(link.href).toBe(location.href);
    fireEvent.click(fromInput());
    expect(itemAt(screen.getAllByRole("option"), 0).textContent).not.toContain("Nearest station");
    expect(geo.getCurrentPosition).not.toHaveBeenCalled();
  });
});
