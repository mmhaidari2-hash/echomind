"use client";

/**
 * DesktopRail — the left vertical icon rail (≥1024px only).
 *
 * Every icon does something real: Home scrolls the app to the top,
 * Tools / Radar / Delegated / Memory scroll the main scroller to
 * that desktop section, Chat focuses the visible composer, Context
 * opens the context drawer, and Sign out signs out via Clerk
 * (rendered only when Clerk is configured and the user is signed
 * in — see RailSignOut in AuthStatus). No icon is a dead
 * placeholder: an icon with no honest destination is left out.
 */

import { RailSignOut } from "./AuthStatus";
import { copy } from "../lib/copy";
import type { Locale } from "../lib/direction";

type RailProps = {
  locale: Locale;
  onHome: () => void;
  onScrollTo: (id: string) => void;
  onFocusComposer: () => void;
  onOpenContext: () => void;
};

function RailIcon({
  label,
  active = false,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`echomind-rail-icon-btn flex h-11 w-11 items-center justify-center rounded-2xl transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 ${
        active ? "text-gold" : "text-muted hover:text-gold"
      }`}
    >
      {children}
    </button>
  );
}

export default function DesktopRail({ locale, onHome, onScrollTo, onFocusComposer, onOpenContext }: RailProps) {
  const t = copy[locale];
  return (
    <nav
      aria-label={locale === "fa" ? "پیمایش اصلی" : "Main navigation"}
      className="echomind-rail hidden shrink-0 flex-col items-center gap-2 px-2 py-3 lg:flex"
    >
      <RailIcon label={t.railHome} active onClick={onHome}>
        <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden>
          <path d="m4 11 8-7 8 7v9a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1v-9Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
        </svg>
      </RailIcon>
      <RailIcon label={t.railTools} onClick={() => onScrollTo("echomind-desktop-tools")}>
        <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden>
          <path d="M14.5 6.5a4 4 0 0 0-5.6 5L4 16.4V20h3.6l4.9-4.9a4 4 0 0 0 5-5.6L14 13l-3-3 3.5-3.5Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
        </svg>
      </RailIcon>
      <RailIcon label={t.railRadar} onClick={() => onScrollTo("echomind-desktop-radar")}>
        <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden>
          <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.7" />
          <circle cx="12" cy="12" r="4.5" stroke="currentColor" strokeWidth="1.7" />
          <circle cx="12" cy="12" r="1.3" fill="currentColor" />
          <path d="M12 12 18.5 5.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      </RailIcon>
      <RailIcon label={t.railDelegated} onClick={() => onScrollTo("echomind-desktop-delegated")}>
        <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden>
          <path d="m5 12.5 4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </RailIcon>
      <RailIcon label={t.railMemory} onClick={() => onScrollTo("echomind-desktop-memory")}>
        <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden>
          <circle cx="6" cy="6" r="2.5" stroke="currentColor" strokeWidth="1.7" />
          <circle cx="18" cy="6" r="2.5" stroke="currentColor" strokeWidth="1.7" />
          <circle cx="12" cy="18" r="2.5" stroke="currentColor" strokeWidth="1.7" />
          <path d="m8 7.5 3 8M16 7.5l-3 8M8.5 6h7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </RailIcon>
      <RailIcon label={t.railChat} onClick={onFocusComposer}>
        <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden>
          <path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 4V6Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
        </svg>
      </RailIcon>
      <RailIcon label={t.railContext} onClick={onOpenContext}>
        <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden>
          <path d="M5 7h14M5 12h14M5 17h14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="9" cy="7" r="1.8" fill="currentColor" />
          <circle cx="15" cy="12" r="1.8" fill="currentColor" />
          <circle cx="8" cy="17" r="1.8" fill="currentColor" />
        </svg>
      </RailIcon>
      <div className="mt-auto">
        <RailSignOut label={t.railSignOut} />
      </div>
    </nav>
  );
}
