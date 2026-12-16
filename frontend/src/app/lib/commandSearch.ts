/**
 * CommandSearch catalogue — EchoMind's existing commands, searchable.
 * Source: OPEN_APP_TARGETS (the open-app engine) + built-in calendar /
 * undo commands. Selecting an item only fills the composer draft;
 * nothing is sent, opened or committed by selection.
 */
import { OPEN_APP_TARGETS } from "./openAppCommand";

export type CommandSearchItem = {
  id: string;
  label: string;
  hint: string;
  draft: string;
};

const BUILT_INS: CommandSearchItem[] = [
  { id: "check-calendar", label: "Check my calendar",
    hint: "Today's events, read-only", draft: "Check my calendar" },
  { id: "undo", label: "Undo last action",
    hint: "Within 5 minutes, when reversible", draft: "Undo" },
];

export const COMMAND_SEARCH_ITEMS: CommandSearchItem[] = [
  ...Object.values(OPEN_APP_TARGETS)
    .filter((t) => t.pkg !== null || t.scheme !== null)
    .map((t) => ({
      id: `open-${t.id}`,
      label: `Open ${t.label.en}`,
      hint: "Fills the composer — you press send",
      draft: `Open ${t.label.en}`,
    })),
  ...BUILT_INS,
];

export function filterCommandSearch(
  query: string,
  items: CommandSearchItem[] = COMMAND_SEARCH_ITEMS,
): CommandSearchItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter(
    (item) =>
      item.label.toLowerCase().includes(q) ||
      item.draft.toLowerCase().includes(q),
  );
}
