import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { searchStations } from "../core/stationSearch.ts";
import type { Station } from "../core/timetable.ts";

/** How many recent stations an empty picker lists above the A–Z list. */
const RECENT_LIMIT = 5;

interface Option {
  /** Undefined for the picker's action, listed above the stations. */
  station: Station | undefined;
  /** [start, end) of the typed text within the name, to mark. */
  highlight: readonly [number, number] | undefined;
  disabled: boolean;
}

/** Something the list offers above the stations, such as finding the nearest one. */
interface Action {
  label: string;
  detail: string;
  /** A symbol shown before the label, hidden from screen readers. */
  icon: string;
  onPick: () => void;
}

interface Group {
  /** Undefined for the matches of a typed query, which aren't grouped. */
  label: string | undefined;
  options: Option[];
}

/** "Geelong line", or "Ballarat · Bendigo lines" for a station on more than one. */
function linesText(station: Station, lines: readonly string[]): string {
  const names = station.lines
    .flatMap((line) => lines[line] ?? [])
    .toSorted((a, b) => a.localeCompare(b));
  if (names.length === 0) {
    return "";
  }
  return names.length === 1 ? `${names.join("")} line` : `${names.join(" · ")} lines`;
}

/** The name, with the part that matches the typed text in a <mark>. */
function Name({ name, highlight }: { name: string; highlight: Option["highlight"] }) {
  if (highlight === undefined) {
    return <>{name}</>;
  }
  const [start, end] = highlight;
  return (
    <>
      {name.slice(0, start)}
      <mark>{name.slice(start, end)}</mark>
      {name.slice(end)}
    </>
  );
}

function countText(count: number): string {
  if (count === 0) {
    return "No stations match";
  }
  return count === 1 ? "1 station" : `${String(count)} stations`;
}

/**
 * A searchable station picker, following the WAI-ARIA combobox pattern with a listbox
 * popup and list autocomplete. Typing filters the list and highlights the best match;
 * ↓ and ↑ move, Enter or Tab picks, and Esc closes and puts back the station chosen
 * before. With nothing typed, the list shows recent stations and then every station A–Z.
 * The station given as `unavailable` is listed but can't be picked, with its note in
 * place of its lines. An `action` is listed first while nothing is typed, and `children`
 * go after the field, beside it.
 */
export function StationPicker({
  id,
  label,
  stations,
  lines,
  value,
  onChange,
  recent,
  unavailable,
  action,
  children,
}: {
  id: string;
  label: string;
  stations: readonly Station[];
  lines: readonly string[];
  /** The chosen station's code. */
  value: string | undefined;
  onChange: (code: string | undefined) => void;
  /** Recently used station codes, most recent first. Unknown codes are ignored. */
  recent: readonly string[];
  unavailable?: { code: string | undefined; note: string };
  action?: Action | undefined;
  children?: ComponentChildren;
}) {
  /** The text typed since the list opened, or undefined while showing the chosen name. */
  const [query, setQuery] = useState<string | undefined>(undefined);
  const [open, setOpen] = useState(false);
  /** The highlighted option's position in the list, or -1 for none. */
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);

  const byName = useMemo(
    () => stations.toSorted((a, b) => a.name.localeCompare(b.name, "en")),
    [stations],
  );
  const byCode = useMemo(
    () => new Map(stations.map((station) => [station.code, station])),
    [stations],
  );
  const chosen = value === undefined ? undefined : byCode.get(value);
  const unavailableCode = unavailable?.code;

  const groupsFor = (text: string | undefined): Group[] => {
    const option = (station: Station, highlight?: Option["highlight"]): Option => ({
      station,
      highlight,
      disabled: station.code === unavailableCode,
    });
    if (text !== undefined && text.trim() !== "") {
      const matches = searchStations(stations, text);
      return [
        {
          label: undefined,
          options: matches.flatMap((match) => {
            const station = stations[match.index];
            return station === undefined ? [] : [option(station, match.highlight)];
          }),
        },
      ];
    }
    const recentStations = [...new Set(recent)]
      .flatMap((code) => {
        const station = byCode.get(code);
        return station === undefined ? [] : [station];
      })
      .slice(0, RECENT_LIMIT);
    const all = { label: "All stations", options: byName.map((station) => option(station)) };
    const stationGroups =
      recentStations.length === 0
        ? [all]
        : [{ label: "Recent", options: recentStations.map((station) => option(station)) }, all];
    return action === undefined
      ? stationGroups
      : [
          {
            label: undefined,
            options: [{ station: undefined, highlight: undefined, disabled: false }],
          },
          ...stationGroups,
        ];
  };

  const groups = groupsFor(query);
  const options = groups.flatMap((group) => group.options);
  const optionId = (position: number) => `${id}-option-${String(position)}`;
  const listId = `${id}-list`;
  const labelId = `${id}-label`;

  /** The first or last option that can be picked, searching from `start` by `step`. */
  const enabledFrom = (list: readonly Option[], start: number, step: 1 | -1): number => {
    for (let at = start; at >= 0 && at < list.length; at += step) {
      if (list[at]?.disabled === false) {
        return at;
      }
    }
    return -1;
  };

  const activeId = open && active >= 0 ? optionId(active) : undefined;
  useEffect(() => {
    if (activeId !== undefined) {
      document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
    }
  }, [activeId]);

  /** Opens the full list with the chosen station highlighted, or the first or last one. */
  const openList = (step: 1 | -1 | 0) => {
    const list = groupsFor(query).flatMap((group) => group.options);
    const chosenAt =
      chosen === undefined ? -1 : list.findLastIndex((option) => option.station === chosen);
    setOpen(true);
    if (step === 0) {
      setActive(chosenAt);
    } else {
      setActive(
        list[chosenAt]?.disabled === false
          ? chosenAt
          : enabledFrom(list, step === 1 ? 0 : list.length - 1, step),
      );
    }
  };

  /** Closes the list and shows the chosen station's name again. */
  const close = () => {
    setOpen(false);
    setQuery(undefined);
    setActive(-1);
  };

  const pick = (position: number) => {
    const option = options[position];
    if (option === undefined || option.disabled) {
      return;
    }
    close();
    if (option.station === undefined) {
      action?.onPick();
    } else {
      onChange(option.station.code);
    }
  };

  const onInput = (text: string) => {
    setQuery(text);
    setOpen(true);
    const list = groupsFor(text).flatMap((group) => group.options);
    setActive(text.trim() === "" ? -1 : enabledFrom(list, 0, 1));
  };

  const onKeyDown = (event: KeyboardEvent) => {
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        if (!open) {
          openList(event.altKey ? 0 : step);
          return;
        }
        if (event.altKey && step === -1) {
          close();
          return;
        }
        const start = active === -1 ? (step === 1 ? 0 : options.length - 1) : active + step;
        const next = enabledFrom(options, start, step);
        if (next !== -1) {
          setActive(next);
        }
        return;
      }
      case "Enter":
        if (open) {
          event.preventDefault();
          if (active >= 0) {
            pick(active);
          } else {
            close();
          }
        }
        return;
      case "Escape":
        if (open || query !== undefined) {
          event.preventDefault();
          close();
        }
        return;
      case "Tab":
        // Picks the highlighted station and lets focus move on as usual.
        if (open && active >= 0) {
          pick(active);
        }
        return;
      default:
    }
  };

  let position = 0;
  return (
    <div class="field">
      <label id={labelId} for={id}>
        {label}
      </label>
      <div class="combobox">
        <input
          ref={input}
          id={id}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open ? "true" : "false"}
          aria-controls={listId}
          aria-activedescendant={activeId}
          autocomplete="off"
          autocapitalize="none"
          autocorrect="off"
          spellcheck={false}
          enterKeyHint="done"
          placeholder="Choose a station"
          value={query ?? chosen?.name ?? ""}
          onInput={(event) => {
            onInput(event.currentTarget.value);
          }}
          onKeyDown={onKeyDown}
          onClick={() => {
            if (!open) {
              openList(0);
              // Selects the chosen name so typing replaces it.
              if (query === undefined) {
                input.current?.select();
              }
            }
          }}
          onBlur={close}
        />
        {chosen !== undefined && query === undefined && (
          <button
            type="button"
            class="combobox-clear"
            aria-label={`Clear ${label}`}
            onClick={() => {
              onChange(undefined);
              close();
              input.current?.focus();
            }}
          >
            <span aria-hidden="true">×</span>
          </button>
        )}
        <div
          id={listId}
          role="listbox"
          aria-labelledby={labelId}
          class="combobox-list"
          hidden={!open}
          // Keeps focus in the input, so picking with the mouse or a tap doesn't blur it
          // and close the list first.
          onMouseDown={(event) => {
            event.preventDefault();
          }}
        >
          {open &&
            groups.map((group) => {
              const items = group.options.map((option) => {
                const at = position++;
                const { station } = option;
                let detail: string | undefined;
                if (station === undefined) {
                  detail = action?.detail;
                } else {
                  detail = option.disabled ? unavailable?.note : linesText(station, lines);
                }
                return (
                  <div
                    key={
                      station === undefined ? "action" : `${group.label ?? "match"}-${station.code}`
                    }
                    id={optionId(at)}
                    role="option"
                    class="combobox-option"
                    aria-selected={at === active ? "true" : "false"}
                    aria-disabled={option.disabled ? "true" : undefined}
                    onClick={() => {
                      pick(at);
                    }}
                  >
                    <span class="option-name">
                      {station === undefined ? (
                        <>
                          <span class="option-icon" aria-hidden="true">
                            {action?.icon}
                          </span>
                          {action?.label}
                        </>
                      ) : (
                        <Name name={station.name} highlight={option.highlight} />
                      )}
                    </span>
                    {detail !== undefined && detail !== "" && (
                      <span class="option-detail">{detail}</span>
                    )}
                  </div>
                );
              });
              return group.label === undefined ? (
                items
              ) : (
                <div key={group.label} role="group" aria-label={group.label}>
                  <div class="combobox-group" aria-hidden="true">
                    {group.label}
                  </div>
                  {items}
                </div>
              );
            })}
        </div>
        <div class="visually-hidden" aria-live="polite">
          {open
            ? countText(
                new Set(
                  options.flatMap((option) =>
                    option.station === undefined ? [] : [option.station],
                  ),
                ).size,
              )
            : ""}
        </div>
      </div>
      {children}
    </div>
  );
}
