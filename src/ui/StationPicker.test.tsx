import { fireEvent, render, screen, within } from "@testing-library/preact";
import { useState } from "preact/hooks";
import { describe, expect, test, vi } from "vitest";
import type { Station } from "../core/timetable.ts";
import { StationPicker } from "./StationPicker.tsx";
import { itemAt } from "./itemAt.ts";

const LINES = ["Geelong", "Ballarat", "Bendigo"];

function station(code: string, name: string, lines: number[]): Station {
  return { code, id: `vic:rail:${code}`, name, lat: 0, lon: 0, lines };
}

const STATIONS = [
  station("SSS", "Southern Cross", [0, 1, 2]),
  station("FSY", "Footscray", [0, 1, 2]),
  station("SUN", "Sunshine", [1, 2]),
  station("BAT-V", "Ballarat", [1]),
  station("LRA", "Lara", [0]),
  station("WPS", "Waurn Ponds", [0]),
  station("SOG", "South Geelong", [0]),
];

const IGNORE = () => undefined;
const NO_RECENTS: string[] = [];

/** A picker holding its own value, reporting each change to `onChange`. */
function Picker({
  initial,
  onChange = IGNORE,
  unavailable,
  recent = NO_RECENTS,
}: {
  initial?: string;
  onChange?: (code: string | undefined) => void;
  unavailable?: string;
  recent?: string[];
}) {
  const [value, setValue] = useState(initial);
  return (
    <StationPicker
      id="to"
      label="To"
      stations={STATIONS}
      lines={LINES}
      value={value}
      recent={recent}
      {...(unavailable === undefined
        ? {}
        : { unavailable: { code: unavailable, note: "same as From" } })}
      onChange={(code) => {
        setValue(code);
        onChange(code);
      }}
    />
  );
}

const input = () => screen.getByRole<HTMLInputElement>("combobox", { name: "To" });
const options = () => screen.queryAllByRole("option");
const names = () => options().map((option) => option.querySelector(".option-name")?.textContent);
const active = () => {
  const id = input().getAttribute("aria-activedescendant");
  return id === null ? undefined : document.getElementById(id);
};
const activeName = () => active()?.querySelector(".option-name")?.textContent;
const type = (text: string) => {
  fireEvent.input(input(), { target: { value: text } });
};
const key = (name: string, init: KeyboardEventInit = {}) => {
  fireEvent.keyDown(input(), { key: name, ...init });
};

describe("StationPicker", () => {
  test("is a labelled combobox controlling a hidden listbox until opened", () => {
    render(<Picker />);
    expect(input().getAttribute("aria-autocomplete")).toBe("list");
    expect(input().getAttribute("aria-expanded")).toBe("false");
    const list = document.getElementById(input().getAttribute("aria-controls") ?? "");
    expect(list?.getAttribute("role")).toBe("listbox");
    expect(list?.hidden).toBe(true);
    expect(input().hasAttribute("aria-activedescendant")).toBe(false);
    expect(input().value).toBe("");
    expect(input().placeholder).toBe("Choose a station");
  });

  test("opens on ↓ with recent stations first, then every station A–Z", () => {
    render(<Picker recent={["LRA", "GONE", "SSS", "LRA"]} />);
    key("ArrowDown");
    expect(input().getAttribute("aria-expanded")).toBe("true");
    const groups = screen.getAllByRole("group");
    const recentGroup = itemAt(groups, 0);
    const allGroup = itemAt(groups, 1);
    expect(recentGroup.getAttribute("aria-label")).toBe("Recent");
    expect(
      within(recentGroup)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["LaraGeelong line", "Southern CrossBallarat · Bendigo · Geelong lines"]);
    expect(allGroup.getAttribute("aria-label")).toBe("All stations");
    expect(within(allGroup).getAllByRole("option")).toHaveLength(STATIONS.length);
    expect(names().slice(2)).toEqual([
      "Ballarat",
      "Footscray",
      "Lara",
      "South Geelong",
      "Southern Cross",
      "Sunshine",
      "Waurn Ponds",
    ]);
    expect(activeName()).toBe("Lara");
    expect(active()?.getAttribute("aria-selected")).toBe("true");
    expect(options().filter((o) => o.getAttribute("aria-selected") === "true")).toHaveLength(1);
    expect(screen.getByText("7 stations")).toBeDefined();
  });

  test("shows each station's lines as secondary text", () => {
    render(<Picker />);
    key("ArrowDown");
    const text = (name: string) =>
      options()
        .find((o) => o.querySelector(".option-name")?.textContent === name)
        ?.querySelector(".option-detail")?.textContent;
    expect(text("Lara")).toBe("Geelong line");
    expect(text("Sunshine")).toBe("Ballarat · Bendigo lines");
  });

  test("filters and ranks as you type, marking the match and highlighting the best", () => {
    render(<Picker />);
    type("sou");
    expect(names()).toEqual(["South Geelong", "Southern Cross"]);
    expect(screen.queryAllByRole("group")).toHaveLength(0);
    expect(options().map((o) => o.querySelector("mark")?.textContent)).toEqual(["Sou", "Sou"]);
    expect(activeName()).toBe("South Geelong");
    expect(screen.getByText("2 stations")).toBeDefined();
    type("cross");
    expect(names()).toEqual(["Southern Cross"]);
    expect(screen.getByText("1 station")).toBeDefined();
    type("wp");
    expect(options()).toHaveLength(0);
    expect(input().hasAttribute("aria-activedescendant")).toBe(false);
    expect(screen.getByText("No stations match")).toBeDefined();
    type("lra");
    expect(names()).toEqual(["Lara"]);
  });

  test("moves with ↓ and ↑ and picks with Enter, showing the name", () => {
    const onChange = vi.fn<(code: string | undefined) => void>();
    render(<Picker onChange={onChange} />);
    type("s");
    expect(names()).toEqual([
      "South Geelong",
      "Southern Cross",
      "Sunshine",
      "Footscray",
      "Waurn Ponds",
    ]);
    key("ArrowDown");
    key("ArrowDown");
    expect(activeName()).toBe("Sunshine");
    key("ArrowUp");
    expect(activeName()).toBe("Southern Cross");
    key("Enter");
    expect(onChange).toHaveBeenCalledWith("SSS");
    expect(input().value).toBe("Southern Cross");
    expect(input().getAttribute("aria-expanded")).toBe("false");
  });

  test("opening again highlights the chosen station", () => {
    render(<Picker initial="LRA" />);
    expect(input().value).toBe("Lara");
    key("ArrowDown");
    expect(activeName()).toBe("Lara");
    key("ArrowDown");
    expect(activeName()).toBe("South Geelong");
  });

  test("Esc closes the list and puts back the station chosen before", () => {
    const onChange = vi.fn<(code: string | undefined) => void>();
    render(<Picker initial="LRA" onChange={onChange} />);
    type("ballar");
    expect(input().value).toBe("ballar");
    key("Escape");
    expect(input().value).toBe("Lara");
    expect(input().getAttribute("aria-expanded")).toBe("false");
    expect(onChange).not.toHaveBeenCalled();
  });

  test("Tab picks the highlighted station", () => {
    const onChange = vi.fn<(code: string | undefined) => void>();
    render(<Picker onChange={onChange} />);
    type("waurn");
    key("Tab");
    expect(onChange).toHaveBeenCalledWith("WPS");
    expect(input().value).toBe("Waurn Ponds");
  });

  test("Tab with the list closed picks nothing", () => {
    const onChange = vi.fn<(code: string | undefined) => void>();
    render(<Picker onChange={onChange} />);
    key("Tab");
    expect(onChange).not.toHaveBeenCalled();
  });

  test("opens on a click or tap and picks the option clicked", () => {
    const onChange = vi.fn<(code: string | undefined) => void>();
    render(<Picker onChange={onChange} />);
    fireEvent.click(input());
    expect(input().getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("option", { name: /^Ballarat/ }));
    expect(onChange).toHaveBeenCalledWith("BAT-V");
    expect(input().value).toBe("Ballarat");
  });

  test("closes and restores the name when focus leaves", () => {
    render(<Picker initial="LRA" />);
    type("sun");
    fireEvent.blur(input());
    expect(input().value).toBe("Lara");
    expect(input().getAttribute("aria-expanded")).toBe("false");
  });

  test("lists the unavailable station as disabled, skips it and won't pick it", () => {
    const onChange = vi.fn<(code: string | undefined) => void>();
    render(<Picker unavailable="SOG" onChange={onChange} />);
    type("sou");
    const same = itemAt(options(), 0);
    expect(names()[0]).toBe("South Geelong");
    expect(same.getAttribute("aria-disabled")).toBe("true");
    expect(same.querySelector(".option-detail")?.textContent).toBe("same as From");
    expect(activeName()).toBe("Southern Cross");
    key("ArrowUp");
    expect(activeName()).toBe("Southern Cross");
    fireEvent.click(same);
    expect(onChange).not.toHaveBeenCalled();
    expect(input().getAttribute("aria-expanded")).toBe("true");
  });

  test("the clear button empties the picker and returns focus to it", () => {
    const onChange = vi.fn<(code: string | undefined) => void>();
    render(<Picker initial="LRA" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Clear To" }));
    expect(onChange).toHaveBeenCalledWith(undefined);
    expect(input().value).toBe("");
    expect(document.activeElement).toBe(input());
    expect(screen.queryByRole("button", { name: "Clear To" })).toBeNull();
  });

  test("lists an action first while nothing is typed, and picking it runs the action", () => {
    const onPick = vi.fn<() => void>();
    const onChange = vi.fn<(code: string | undefined) => void>();
    render(
      <StationPicker
        id="to"
        label="To"
        stations={STATIONS}
        lines={LINES}
        value={undefined}
        recent={["LRA"]}
        action={{ label: "Nearest station", detail: "Uses your location", icon: "📍", onPick }}
        onChange={onChange}
      >
        <button type="button">Beside</button>
      </StationPicker>,
    );
    expect(screen.getByRole("button", { name: "Beside" })).toBeDefined();
    key("ArrowDown");
    expect(names()[0]).toBe("📍Nearest station");
    expect(itemAt(options(), 0).querySelector(".option-detail")?.textContent).toBe(
      "Uses your location",
    );
    expect(activeName()).toBe("📍Nearest station");
    // The action isn't a station, so it isn't counted as one.
    expect(screen.getByText(`${String(STATIONS.length)} stations`)).toBeDefined();
    type("foot");
    expect(names()).toEqual(["Footscray"]);
    type("");
    key("ArrowDown");
    key("Enter");
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
    expect(input().getAttribute("aria-expanded")).toBe("false");
  });
});
