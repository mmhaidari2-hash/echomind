"use client";

/**
 * CommandSearch — one liquid-glass search control (PRISM demo language:
 * smoked-glass body, thin violet rim, soft spring return).
 *
 * Real search over EchoMind's existing command catalogue
 * (OPEN_APP_TARGETS + the built-in calendar/undo commands). Selecting a
 * result only fills the composer draft via onPick — it never sends,
 * opens, shares or commits anything. Query text stays on the device.
 *
 * Animation is a decorative layer only: the bulge highlight follows the
 * point of contact and settles on release; the input, caret, focus ring
 * and hit area never move. Honours prefers-reduced-motion.
 */

import { useEffect, useId, useMemo, useRef, useState } from "react";

import {
  filterCommandSearch,
  type CommandSearchItem,
} from "../lib/commandSearch";

type Props = {
  onPick: (draft: string) => void;
};

export default function CommandSearch({ onPick }: Props) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [bulge, setBulge] = useState<{ x: number; on: boolean }>({
    x: 50,
    on: false,
  });
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const results = useMemo(() => filterCommandSearch(query), [query]);
  const showResults = open && query.trim().length > 0;

  useEffect(() => {
    setActive(0);
  }, [query]);

  const pick = (item: CommandSearchItem) => {
    onPick(item.draft);
    setQuery("");
    setOpen(false);
    inputRef.current?.focus();
  };

  const onPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    setBulge({ x: Math.max(0, Math.min(100, x)), on: true });
  };
  const settle = () => setBulge((b) => ({ ...b, on: false }));

  return (
    <div className="command-search">
      <div
        className="command-search-glass"
        onPointerDown={onPointer}
        onPointerMove={(e) => bulge.on && onPointer(e)}
        onPointerUp={settle}
        onPointerLeave={settle}
        onPointerCancel={settle}
      >
        <div
          aria-hidden
          className={`command-search-skin${bulge.on ? " is-on" : ""}`}
          style={{ transformOrigin: `${bulge.x}% 50%` }}
        />
        <div
          aria-hidden
          className={`command-search-bulge${bulge.on ? " is-on" : ""}`}
          style={{ left: `${bulge.x}%` }}
        />
        <span aria-hidden className="command-search-icon">
          ⌕
        </span>
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={showResults}
          aria-controls={listId}
          aria-activedescendant={
            showResults && results[active]
              ? `${listId}-${results[active].id}`
              : undefined
          }
          aria-label="Search commands"
          placeholder="Search commands — try “open Chrome”"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setQuery("");
              setOpen(false);
            } else if (e.key === "ArrowDown" && showResults) {
              e.preventDefault();
              setActive((a) => Math.min(results.length - 1, a + 1));
            } else if (e.key === "ArrowUp" && showResults) {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === "Enter" && showResults && results[active]) {
              e.preventDefault();
              pick(results[active]);
            }
          }}
        />
        {query ? (
          <button
            type="button"
            className="command-search-clear"
            aria-label="Clear search"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
          >
            ×
          </button>
        ) : null}
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {showResults
          ? results.length === 0
            ? "No matching commands"
            : `${results.length} matching command${results.length === 1 ? "" : "s"}`
          : ""}
      </p>

      {showResults ? (
        results.length > 0 ? (
          <ul id={listId} role="listbox" className="command-search-results">
            {results.map((item, i) => (
              <li
                key={item.id}
                id={`${listId}-${item.id}`}
                role="option"
                aria-selected={i === active}
                className={i === active ? "is-active" : undefined}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(item);
                }}
                onMouseEnter={() => setActive(i)}
              >
                <span>{item.label}</span>
                <small>{item.hint}</small>
              </li>
            ))}
          </ul>
        ) : (
          <p className="command-search-empty">
            No matching commands for “{query.trim()}”. Try an app name, like
            Chrome or WhatsApp.
          </p>
        )
      ) : null}
    </div>
  );
}
