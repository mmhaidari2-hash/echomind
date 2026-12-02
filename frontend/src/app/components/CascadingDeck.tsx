"use client";

/**
 * CascadingDeck — the home screen's four-card cascading deck.
 *
 * The orbital sphere is gone. Home is now four obsidian glass cards
 * stacked vertically with a -12px negative overlap, so each inactive
 * card peeks out with its header strip visible:
 *
 *   1. Quick Action Tools — one horizontal row of three embossed
 *      glass tiles (Delay Repay, Travel, Overdraft Shield), each
 *      with a raised icon slab, a "…" detail chip and a label pill;
 *      Document Scan has no tile — it stays reachable from the scan
 *      row under the tiles (same onScan handler).
 *   2. Action Radar — Overdue / Due Soon / Pending tiles + the
 *      + Deadline / + Promise / Check Inbox pills (hoisted from the
 *      drawer-only LifeSummaryCard; the snapshot is passed in, never
 *      re-fetched here).
 *   3. Delegated Outcomes — the live DelegatedWork feed (bare mode)
 *      and its pending approvals.
 *   4. Connected Context & Memory — a node graph of the real
 *      connected apps (Gmail, Calendar, Drive, YouTube) with status
 *      dots from the same endpoints, plus the connection pills and
 *      the Continue-from-Memory quick-resume pills.
 *
 * "Securing Agent Intelligence" is deliberately NOT here: its five
 * items have no real endpoints, and this deck never invents
 * checkmarks. CommandBrief ("Today's brief") stays above the deck,
 * in the page.
 *
 * Interaction physics (transform/opacity only, never opacity 0,
 * never scroll-gated visibility — the Samsung WebView node-drop
 * failure mode from rounds 3/5):
 *  (a) clicking a peeking .deck-card-header elevates that card to
 *      data-state="active" (z-index 20, scale 1, opacity 1) and
 *      brings it to the top under the sticky header; cards above
 *      tuck (scale 0.95, opacity 0.75), cards below peek cleanly.
 *  (b) a requestAnimationFrame-throttled scroll/wheel/touch listener
 *      on the deck tucks the front card (scale 0.94, dimmed) as it
 *      slides under the sticky header and brings the next card
 *      forward. Spring easing cubic-bezier(0.22, 1, 0.36, 1) — the
 *      curve already used across the app.
 * Reduced motion: no animation, no scroll tuck, no click scroll —
 * every card stays fully painted and the headers still elevate.
 *
 * Full RTL parity: logical properties (ms-/me-/ps-/pe-) throughout,
 * dir-aware chevrons (the header chevron turns vertically, so it
 * needs no mirror).
 */

import { useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";

import { SignInButton } from "@clerk/react";
import { Browser } from "@capacitor/browser";

import ActionRadarCard, { type RadarFilter } from "./ActionRadarCard";
import { BrandIcon } from "./BrandIcons";
import DelegatedWork from "./DelegatedWork";
import { Button } from "./ui/button";
import { SignInPrompt } from "./Glass";
import {
  ClerkSignInState,
  NO_CLERK_STATE,
  clerkConfigured,
} from "./clerkSignInState";
import { copy } from "../lib/copy";
import { dashText } from "../lib/dashboardCopy";
import type { ContextSuggestion } from "./ContextualSuggestions";
import { useLiveRefresh } from "../hooks/useLiveRefresh";
import {
  HUB_APPS,
  emptyHubStates,
  hubAppCanConnect,
  loadHubStatuses,
  startHubAppConnection,
  type HubApp,
  type HubAppId,
  type HubState,
} from "./hubApps";
import type { LifeSnapshot } from "@/services/api";
import type { Locale } from "../lib/direction";

type CascadingDeckProps = {
  locale: Locale;
  /** Life Graph snapshot, loaded once by the page and shared with
      the drawer — the deck never fetches it again. */
  snapshot: LifeSnapshot | null;
  onLifeChanged: () => Promise<void>;
  onDelay: () => void;
  onShield: () => void;
  onScan: () => void;
  onTravel: () => void;
  /** Radar filter, owned by the page so the header filter pill and
      the radar card filter the same real data. */
  radarFilter: RadarFilter;
  onRadarFilterChange: (filter: RadarFilter) => void;
  /** Prefill the chat composer with a delegation sentence. */
  onDelegateDraft: (text: string) => void;
  /** Continue-from-Memory quick-resume pills (built by the page,
      the same list the composer shows). */
  suggestions: ContextSuggestion[];
  onPickSuggestion: (item: ContextSuggestion) => void;
};

export type { RadarFilter } from "./ActionRadarCard";

function ChevronDown({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={`h-4 w-4 shrink-0 text-gold ${className}`}>
      <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Gold dual-rail grip (adapted from the SHADOW handle motif —
    technique only: two thin gold rails + a gold knob). It marks the
    tappable header strips of the deck cards and the desktop panels,
    never a drag handle: tapping the strip elevates the card. */
export function DeckGrip() {
  return (
    <span aria-hidden className="echomind-grip shrink-0">
      <span className="echomind-grip-rail" />
      <span className="echomind-grip-rail" />
      <span className="echomind-grip-knob" />
    </span>
  );
}

function IconTrain({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
      <rect x="5" y="3" width="14" height="13" rx="3.5" stroke="currentColor" strokeWidth="1.6" />
      <path d="M5 10h14M9 20l1.5-4M15 20l-1.5-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="9" cy="13" r="1" fill="currentColor" />
      <circle cx="15" cy="13" r="1" fill="currentColor" />
    </svg>
  );
}

function IconPlane({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
      <path d="M10.5 13.5 3 11l1.5-1.5L11 10l3.5-5.5c.4-.6 1.3-.7 1.8-.2.5.5.4 1.3-.2 1.8L12 10.5l.5 6.5L11 18.5l-2.5-3.5-3 1.5L5 15l5.5-1.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

function IconShield({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
      <path d="M12 3 5 6v5c0 4.5 3 8.5 7 10 4-1.5 7-5.5 7-10V6l-7-3Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="m9 11.5 2 2 4-4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function IconScan({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
      <path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M7 12h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** One deck card: the tappable header strip + the body. The header
    is a real <button> (keyboard + screen reader get the same elevate
    action); the chevron turns as the card becomes active. */
function DeckCard({
  index,
  state,
  tucked,
  title,
  labelledBy,
  onActivate,
  children,
  id,
}: {
  index: number;
  state: "active" | "above" | "below";
  tucked: boolean;
  title: string;
  labelledBy: string;
  onActivate: (index: number) => void;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section
      id={id}
      aria-label={title}
      data-state={state}
      data-tucked={tucked ? "true" : "false"}
      className="deck-card"
      ref={(el) => {
        cardRefsGlobal[index] = el;
      }}
    >
      <button
        type="button"
        className="deck-card-header"
        aria-expanded={state === "active"}
        aria-controls={labelledBy}
        onClick={() => onActivate(index)}
      >
        <DeckGrip />
        <span className="min-w-0 flex-1 truncate text-[15px] font-bold tracking-tight text-ink">
          {title}
        </span>
        <ChevronDown className="deck-card-chevron" />
      </button>
      <div id={labelledBy}>{children}</div>
    </section>
  );
}

/* The card elements, collected by DeckCard refs so the scroll
   physics can measure them. Module-level on purpose: DeckCard is
   defined above and the deck below shares the same array. */
const cardRefsGlobal: Array<HTMLElement | null> = [null, null, null, null];

/** The Quick Action Tools body, shared by the mobile deck card
    (one horizontal row of 3 tiles) and the desktop Tools column
    (a vertical stack) — one implementation, orientation via CSS.
    No tool artwork exists in the repo, so the tiles are built from
    the existing icon system on embossed glass slabs — no invented
    image assets. The "…" chip on each tile toggles that tile's
    hint line (a real action, never a dead button); the tile itself
    opens the tool. Document Scan has no tile: it stays reachable
    from the scan row directly under the tiles, same handler. */
export function QuickToolsBody({
  locale,
  onDelay,
  onShield,
  onScan,
  onTravel,
  layout = "row",
}: {
  locale: Locale;
  onDelay: () => void;
  onShield: () => void;
  onScan: () => void;
  onTravel: () => void;
  layout?: "row" | "column";
}) {
  const t = copy[locale];
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const tools = [
    { id: "delay", title: t.actionDelay, hint: t.actionHintDelay, onClick: onDelay, Icon: IconTrain },
    { id: "travel", title: t.actionTravel, hint: t.actionHintTravel, onClick: onTravel, Icon: IconPlane },
    { id: "shield", title: t.actionShield, hint: t.actionHintShield, onClick: onShield, Icon: IconShield },
  ];
  return (
    <div className="px-4 pb-4">
      <div
        className={
          layout === "column"
            ? "flex flex-col gap-2.5"
            : "grid grid-cols-3 gap-2"
        }
      >
        {tools.map((tool) => {
          const showingDetails = detailsId === tool.id;
          return (
            <div
              key={tool.id}
              className={`echomind-tool-tile relative min-w-0 overflow-hidden rounded-3xl ${
                layout === "column" ? "flex items-center gap-3 p-3" : "p-3 pb-2.5"
              }`}
            >
              <button
                type="button"
                onClick={tool.onClick}
                aria-label={tool.title}
                className={`flex min-w-0 items-center gap-2 text-start ${
                  layout === "column" ? "flex-1" : "w-full flex-col items-start"
                }`}
              >
                <span className="echomind-tool-slab flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-gold">
                  <tool.Icon className="h-6 w-6" />
                </span>
                <span
                  className={`min-w-0 flex-1 text-[13px] font-bold leading-snug tracking-tight text-ink ${
                    layout === "column" ? "" : "mt-1 line-clamp-2"
                  }`}
                >
                  {tool.title}
                </span>
                {/* Dir-aware chevron: forward in LTR, mirrored in RTL. */}
                <span aria-hidden="true" className="shrink-0 text-base leading-none text-gold">
                  {locale === "fa" ? "‹" : "›"}
                </span>
              </button>
              <button
                type="button"
                aria-label={t.toolMenu}
                aria-expanded={showingDetails}
                onClick={() => setDetailsId(showingDetails ? null : tool.id)}
                className="echomind-tool-more absolute end-2 top-2 flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold text-gold"
              >
                …
              </button>
              {showingDetails ? (
                <span className="mt-1.5 block text-[11px] leading-snug text-muted">{tool.hint}</span>
              ) : null}
            </div>
          );
        })}
      </div>
      {/* Document Scan: no tile in the render, but the handler must
          stay reachable — this scan row is its home on both
          breakpoints (same onScan handler as before). */}
      <button
        type="button"
        onClick={onScan}
        className="echomind-embossed mt-2.5 flex min-h-11 w-full items-center gap-2.5 rounded-2xl px-3.5 text-start"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gold/15 text-gold">
          <IconScan className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-bold text-ink">{t.scanRowTitle}</span>
          <span className="block truncate text-[11px] text-muted">{t.actionHintScan}</span>
        </span>
        <span aria-hidden="true" className="shrink-0 text-base leading-none text-gold">
          {locale === "fa" ? "‹" : "›"}
        </span>
      </button>
    </div>
  );
}

function LockIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
      <rect x="5" y="11" width="14" height="9" rx="2" stroke="currentColor" strokeWidth="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

/** Card 4 body: Gmail / Calendar / Drive connection pills with
    subtle status dots, the OAuth connect entry, and the
    Continue-from-Memory quick-resume pills. States come from the
    same real status endpoints as the drawer hub — nothing mocked:
    an app with no connector, no keys, or no granted scope shows as
    "needs setup" / "not connected" / "sign in to see status", never
    a fake checkmark. YouTube is wired in too: it exists in
    hubApps.ts and its status comes from the same loader — it shows
    only when its real state says so. Above the pills, a node graph
    draws the same four apps as nodes around an EchoMind hub, edges
    in gold, status dots from the same states. */
export function ConnectedContextBodyInner({
  locale,
  suggestions,
  onPickSuggestion,
  clerk,
}: {
  locale: Locale;
  suggestions: ContextSuggestion[];
  onPickSuggestion: (item: ContextSuggestion) => void;
  /** Real Clerk sign-in state — the only source of signed-in truth. */
  clerk: ClerkSignInState;
}) {
  const t = copy[locale];
  const dash = dashText(locale);
  const [states, setStates] = useState<Record<HubAppId, HubState>>(emptyHubStates);
  const [googleConfigured, setGoogleConfigured] = useState(false);
  const [readFailed, setReadFailed] = useState(false);
  const [serverRejected, setServerRejected] = useState(false);
  const [selectedId, setSelectedId] = useState<HubAppId | null>(null);
  const [connectingId, setConnectingId] = useState<HubAppId | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);

  /** Clerk is the only source of sign-in truth — never the load
      result. While Clerk is still resolving, everything is inert. */
  const clerkLoading = clerk.configured && !clerk.isLoaded;
  const signedOut = clerk.isLoaded && !clerk.isSignedIn;

  const load = useCallback(async () => {
    // Signed out (or Clerk still loading): nothing to load, and no
    // failure to report — the prompt comes from Clerk state.
    if (!clerk.isLoaded || !clerk.isSignedIn) return;
    const {
      states: next,
      readFailed: failed,
      serverRejected: rejected,
      googleConfigured: configured,
    } = await loadHubStatuses();
    setStates(next);
    setGoogleConfigured(configured);
    setReadFailed(failed);
    setServerRejected(rejected);
  }, [clerk.isLoaded, clerk.isSignedIn]);

  /* No manual Refresh: status revalidates itself — only while
     signed in. Flipping to signed-in re-runs the effect and loads. */
  useLiveRefresh(load, { intervalMs: 30_000, enabled: clerk.isLoaded && clerk.isSignedIn });

  const shown = HUB_APPS.filter(
    (app) =>
      app.id === "gmail" || app.id === "calendar" || app.id === "drive" || app.id === "youtube",
  );
  const selected = shown.find((app) => app.id === selectedId) ?? null;
  const selectedState = selected ? states[selected.id] : null;

  const stateLabel = (state: HubState): string => {
    switch (state) {
      case "connected":
        return locale === "fa" ? "متصل" : "Connected";
      case "not_connected":
        return locale === "fa" ? "متصل نیست" : "Not connected";
      case "needs_setup":
        return locale === "fa" ? "نیاز به راه‌اندازی" : "Needs setup";
      case "coming_soon":
        return locale === "fa" ? "به‌زودی" : "Coming soon";
      default:
        return locale === "fa" ? "برای دیدن وضعیت وارد شوید" : "Sign in to see status";
    }
  };

  const dotTone = (state: HubState): string =>
    state === "connected"
      ? "bg-emerald-400"
      : state === "needs_setup"
        ? "bg-gold"
        : "bg-white/30";

  const handleConnect = async (app: HubApp) => {
    setConnectingId(app.id);
    setConnectError(null);
    try {
      const { authorization_url } = await startHubAppConnection(app);
      // Capacitor Browser (in-app tab), not window.open: opening the
      // OAuth page in the WebView itself would navigate the app away.
      await Browser.open({ url: authorization_url });
      window.setTimeout(() => void load(), 30_000);
    } catch (cause) {
      const detail = cause instanceof Error && cause.message ? cause.message : null;
      setConnectError(
        detail ??
          (locale === "fa"
            ? "صفحهٔ ورود باز نشد. اتصال را بررسی کنید و دوباره تلاش کنید."
            : "Could not open the sign-in page. Check your connection and try again."),
      );
    } finally {
      setConnectingId(null);
    }
  };

  /* Locked while signed out: faded, a lock badge, and the tap opens
     the Clerk sign-in modal instead of selecting. A literal
     `disabled` would swallow that tap, so the lock is aria-disabled
     + visual + no select handler; the SignInButton wrapper supplies
     the tap. Without a Clerk key there is no modal to open, so the
     tile is truly disabled. While Clerk is still loading the tiles
     are inert skeletons. */
  const wrapForSignIn = (key: string, tile: ReactElement) =>
    clerk.configured && signedOut ? (
      <SignInButton key={key} mode="modal">
        {tile}
      </SignInButton>
    ) : (
      tile
    );
  const selectProps = (app: HubApp, isSelected: boolean) =>
    clerk.isSignedIn
      ? {
          onClick: () => {
            setSelectedId(isSelected ? null : app.id);
            setConnectError(null);
          },
        }
      : {};

  return (
    <div className="px-4 pb-4">
      {/* Node graph: the four real apps as nodes around the EchoMind
          hub. Edges are gold hairlines; each node's dot is the same
          real status as its pill below. Tapping a node selects the
          app, exactly like tapping its pill. */}
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted [dir='rtl']:tracking-normal">
        {t.memoryGraphTitle}
      </p>
      <div className="echomind-graph relative mt-2 h-32 overflow-hidden rounded-2xl" role="group" aria-label={t.memoryGraphTitle}>
        <svg aria-hidden className="absolute inset-0 h-full w-full" viewBox="0 0 320 128" preserveAspectRatio="none">
          <line x1="160" y1="64" x2="48" y2="26" stroke="rgba(229,169,60,0.45)" strokeWidth="1" />
          <line x1="160" y1="64" x2="272" y2="26" stroke="rgba(229,169,60,0.45)" strokeWidth="1" />
          <line x1="160" y1="64" x2="48" y2="102" stroke="rgba(229,169,60,0.45)" strokeWidth="1" />
          <line x1="160" y1="64" x2="272" y2="102" stroke="rgba(229,169,60,0.45)" strokeWidth="1" />
        </svg>
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-gold/50 bg-gold/15 px-2.5 py-1 text-[10px] font-bold text-gold">
          EchoMind
        </div>
        {shown.map((app, i) => {
          const state = states[app.id];
          const isSelected = selectedId === app.id;
          const pos = [
            "left-2 top-2",
            "right-2 top-2",
            "left-2 bottom-2",
            "right-2 bottom-2",
          ][i] ?? "left-2 top-2";
          return wrapForSignIn(
            app.id,
            <button
              key={app.id}
              type="button"
              {...selectProps(app, isSelected)}
              disabled={clerkLoading || !clerk.configured}
              aria-disabled={signedOut || clerkLoading}
              aria-pressed={isSelected}
              aria-label={`${app.label[locale]} — ${signedOut ? t.hubSignInToSee : stateLabel(state)}`}
              className={`echomind-graph-node absolute ${pos} flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] font-semibold text-ink-soft ${
                isSelected ? "ring-2 ring-gold/70" : ""
              } ${signedOut || clerkLoading ? "opacity-40" : ""} ${clerkLoading ? "animate-pulse" : ""}`}
            >
              <BrandIcon id={app.icon} className="h-4 w-4 shrink-0" />
              <span className="max-w-[4.5rem] truncate">{app.label[locale]}</span>
              {signedOut ? (
                <LockIcon className="h-3 w-3 shrink-0 text-gold" />
              ) : (
                <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${dotTone(state)}`} />
              )}
            </button>,
          );
        })}
      </div>
      <p className="mt-1.5 text-[11px] text-muted">{t.memoryGraphHint}</p>

      <div className="mt-3 flex flex-wrap gap-2">
        {shown.map((app) => {
          const state = states[app.id];
          const isSelected = selectedId === app.id;
          return wrapForSignIn(
            app.id,
            <button
              key={app.id}
              type="button"
              {...selectProps(app, isSelected)}
              disabled={clerkLoading || !clerk.configured}
              aria-disabled={signedOut || clerkLoading}
              aria-pressed={isSelected}
              aria-label={`${app.label[locale]} — ${signedOut ? t.hubSignInToSee : stateLabel(state)}`}
              className={`echomind-embossed flex min-h-11 items-center gap-2 rounded-full px-3.5 text-xs font-semibold text-ink-soft ${
                isSelected ? "ring-2 ring-gold/70" : ""
              } ${signedOut || clerkLoading ? "opacity-40" : ""} ${clerkLoading ? "animate-pulse" : ""}`}
            >
              <BrandIcon id={app.icon} className="h-4 w-4 shrink-0" />
              {app.label[locale]}
              {signedOut ? (
                <LockIcon className="h-3 w-3 shrink-0 text-gold" />
              ) : (
                <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${dotTone(state)}`} />
              )}
            </button>,
          );
        })}
      </div>

      {signedOut ? (
        <SignInPrompt locale={locale} message={t.signInPrompt} />
      ) : readFailed && serverRejected ? (
        <div
          role="alert"
          className="mt-3 w-full min-w-0 rounded-2xl border border-red-400/25 bg-red-400/[0.06] px-3 py-2.5"
        >
          <p className="w-full text-xs leading-relaxed text-ink-soft [overflow-wrap:break-word]">
            {t.hubSessionRejected}
          </p>
          <button
            type="button"
            onClick={() => void load()}
            className="mt-2 min-h-10 rounded-full border border-white/[0.09] px-4 text-xs font-semibold text-ink-soft hover:text-gold"
          >
            {t.retryAction}
          </button>
        </div>
      ) : readFailed ? (
        <button
          type="button"
          onClick={() => void load()}
          className="mt-3 min-h-10 rounded-full border border-white/[0.09] px-4 text-xs font-semibold text-ink-soft hover:text-gold"
        >
          {t.retryAction}
        </button>
      ) : null}

      {clerk.isSignedIn && selected && selectedState ? (
        <div className="mt-3 rounded-2xl border border-white/[0.09] bg-white/[0.04] px-3 py-2.5">
          <p className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1 text-xs font-semibold text-ink [overflow-wrap:break-word]">
              {selected.label[locale]}
            </span>
            <span className="shrink-0 text-[11px] font-semibold text-muted">{stateLabel(selectedState)}</span>
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-muted [overflow-wrap:break-word]">
            {selected.powers[locale]}
          </p>
          {selectedState === "needs_setup" && selected.setupNote ? (
            <p className="mt-1 text-[11px] leading-relaxed text-gold [overflow-wrap:break-word]">
              {selected.setupNote[locale]}
            </p>
          ) : null}
          {selectedState === "unknown" ? (
            <p className="mt-1 text-[11px] leading-relaxed text-muted [overflow-wrap:break-word]">
              {locale === "fa"
                ? "اول وارد اکومایند شوید، بعد برنامه‌هایتان را از همین‌جا وصل کنید."
                : "Sign in to EchoMind first, then connect your apps from here."}
            </p>
          ) : null}
          {hubAppCanConnect(selected, selectedState, googleConfigured) ? (
            <Button
              size="sm"
              className="mt-2"
              disabled={connectingId === selected.id}
              onClick={() => void handleConnect(selected)}
            >
              {connectingId === selected.id
                ? locale === "fa"
                  ? "در حال باز شدن…"
                  : "Opening…"
                : locale === "fa"
                  ? "متصل کن"
                  : "Connect"}
            </Button>
          ) : null}
          {connectError ? (
            <p role="alert" className="mt-2 text-xs text-red-300">
              {connectError}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="mt-2.5 text-xs text-muted">
          {signedOut
            ? locale === "fa"
              ? "برای دیدن وضعیت هر اتصال، اول وارد شوید."
              : "Sign in to see what each connection powers."
            : locale === "fa"
              ? "روی یک اتصال بزن تا ببینی چه چیزی را تغذیه می‌کند."
              : "Tap a connection to see what it powers."}
        </p>
      )}

      {suggestions.length > 0 ? (
        <div className="mt-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted [dir='rtl']:tracking-normal">
            {dash.contextTitle}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {suggestions.map((item) => (
              <button
                key={item.id}
                type="button"
                className="echomind-embossed rounded-full px-3 py-1.5 text-xs text-ink-soft"
                onClick={() => onPickSuggestion(item)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Public entry point — same props as before. `useAuth()` throws
    without a ClerkProvider, and ClerkRoot renders children without
    one when the build has no Clerk key, so the gate only mounts
    when a key is present. */
export function ConnectedContextBody({
  locale,
  suggestions,
  onPickSuggestion,
}: {
  locale: Locale;
  suggestions: ContextSuggestion[];
  onPickSuggestion: (item: ContextSuggestion) => void;
}) {
  if (!clerkConfigured()) {
    return (
      <ConnectedContextBodyInner
        locale={locale}
        suggestions={suggestions}
        onPickSuggestion={onPickSuggestion}
        clerk={NO_CLERK_STATE}
      />
    );
  }
  return (
    <ClerkSignInState>
      {(clerk) => (
        <ConnectedContextBodyInner
          locale={locale}
          suggestions={suggestions}
          onPickSuggestion={onPickSuggestion}
          clerk={clerk}
        />
      )}
    </ClerkSignInState>
  );
}

export default function CascadingDeck({
  locale,
  snapshot,
  onLifeChanged,
  onDelay,
  onShield,
  onScan,
  onTravel,
  radarFilter,
  onRadarFilterChange,
  onDelegateDraft,
  suggestions,
  onPickSuggestion,
}: CascadingDeckProps) {
  const t = copy[locale];
  const deckRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [tuckedIndex, setTuckedIndex] = useState<number | null>(null);
  const activeRef = useRef(0);
  const tuckedRef = useRef<number | null>(null);
  const rafRef = useRef(0);
  const reduceMotionRef = useRef(false);

  useEffect(() => {
    reduceMotionRef.current =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  /* Geometry read: which card is currently the front one (the last
     card whose top has crossed the sticky header line) and which
     card is straddling that line (the one tucking under the header
     right now). Pure measurement — no scroll-gated visibility: every
     card stays painted at every scroll position, motion only moves
     it. */
  const updateFromGeometry = useCallback(() => {
    const deck = deckRef.current;
    if (!deck) return;
    const header = document.querySelector(".echomind-sticky-header");
    const headerBottom = header ? header.getBoundingClientRect().bottom : 0;
    let front = 0;
    let tucked: number | null = null;
    for (let i = 0; i < cardRefsGlobal.length; i += 1) {
      const el = cardRefsGlobal[i];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.top <= headerBottom + 8) front = i;
      if (tucked === null && rect.top <= headerBottom + 8 && rect.bottom > headerBottom) {
        tucked = i;
      }
    }
    if (front !== activeRef.current) {
      activeRef.current = front;
      setActiveIndex(front);
    }
    if (tucked !== tuckedRef.current) {
      tuckedRef.current = tucked;
      setTuckedIndex(tucked);
    }
  }, []);

  /* rAF-throttled: one geometry read per frame at most, no matter
     how many scroll / wheel / touch events arrive. */
  const scheduleUpdate = useCallback(() => {
    if (rafRef.current) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = 0;
      updateFromGeometry();
    });
  }, [updateFromGeometry]);

  useEffect(() => {
    const deck = deckRef.current;
    if (!deck) return;
    /* The deck lives inside the app's nested scroller
       (.echomind-scroll — body scroll is locked); the scroll event
       fires there, while wheel/touch fire on the deck itself. All
       three funnel into the same rAF-throttled update. Passive:
       the listener never blocks scrolling. */
    const scroller = deck.closest(".echomind-scroll");
    scroller?.addEventListener("scroll", scheduleUpdate, { passive: true });
    deck.addEventListener("wheel", scheduleUpdate, { passive: true });
    deck.addEventListener("touchmove", scheduleUpdate, { passive: true });
    scheduleUpdate();
    return () => {
      scroller?.removeEventListener("scroll", scheduleUpdate);
      deck.removeEventListener("wheel", scheduleUpdate);
      deck.removeEventListener("touchmove", scheduleUpdate);
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    };
  }, [scheduleUpdate]);

  /* Bring the activated card to the top, just under the sticky
     header — instant (no smooth scroll: a smooth programmatic
     scroll inside this nested scroller leaves the Android WebView
     showing blank tiles). Skipped on reduced motion: the card still
     elevates, it just does not move the viewport. */
  const scrollCardToHeader = useCallback((index: number) => {
    const deck = deckRef.current;
    const el = cardRefsGlobal[index];
    if (!deck || !el) return;
    const scroller = deck.closest(".echomind-scroll") as HTMLElement | null;
    if (!scroller) return;
    const header = document.querySelector(".echomind-sticky-header");
    const headerBottom = header ? header.getBoundingClientRect().bottom : 0;
    scroller.scrollTop =
      scroller.scrollTop + (el.getBoundingClientRect().top - headerBottom) - 8;
  }, []);

  const activate = useCallback(
    (index: number) => {
      activeRef.current = index;
      setActiveIndex(index);
      if (reduceMotionRef.current) return;
      /* Two frames: the state commit changes the card's scale, which
         moves its measured rect — measure after it lands. */
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => scrollCardToHeader(index));
      });
    },
    [scrollCardToHeader],
  );

  const stateFor = (index: number): "active" | "above" | "below" =>
    index === activeIndex ? "active" : index < activeIndex ? "above" : "below";

  return (
    <div ref={deckRef} className="cascading-deck w-full" role="group" aria-label={t.appName}>
      <DeckCard
        index={0}
        state={stateFor(0)}
        tucked={tuckedIndex === 0}
        title={t.deckQuickTools}
        labelledBy="deck-card-tools"
        onActivate={activate}
        id="echomind-tools"
      >
        <QuickToolsBody
          locale={locale}
          onDelay={onDelay}
          onShield={onShield}
          onScan={onScan}
          onTravel={onTravel}
          layout="row"
        />
      </DeckCard>

      <DeckCard
        index={1}
        state={stateFor(1)}
        tucked={tuckedIndex === 1}
        title={t.deckActionRadar}
        labelledBy="deck-card-radar"
        onActivate={activate}
        id="echomind-radar"
      >
        <ActionRadarCard
          locale={locale}
          snapshot={snapshot}
          onChanged={onLifeChanged}
          filter={radarFilter}
          onFilterChange={onRadarFilterChange}
        />
      </DeckCard>

      <DeckCard
        index={2}
        state={stateFor(2)}
        tucked={tuckedIndex === 2}
        title={t.deckDelegated}
        labelledBy="deck-card-delegated"
        onActivate={activate}
        id="echomind-delegated-work"
      >
        <DelegatedWork lang={locale} onDelegateDraft={onDelegateDraft} bare />
      </DeckCard>

      <DeckCard
        index={3}
        state={stateFor(3)}
        tucked={tuckedIndex === 3}
        title={t.deckConnected}
        labelledBy="deck-card-connected"
        onActivate={activate}
        id="echomind-memory"
      >
        <ConnectedContextBody
          locale={locale}
          suggestions={suggestions}
          onPickSuggestion={onPickSuggestion}
        />
      </DeckCard>
    </div>
  );
}
