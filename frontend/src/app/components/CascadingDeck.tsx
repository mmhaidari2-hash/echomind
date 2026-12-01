"use client";

/**
 * CascadingDeck — the home screen's four-card cascading deck.
 *
 * The orbital sphere is gone. Home is now four obsidian glass cards
 * stacked vertically with a -12px negative overlap, so each inactive
 * card peeks out with its header strip visible:
 *
 *   1. Action Radar — Overdue / Due Soon / Pending tiles + the
 *      + Deadline / + Promise / Check Inbox pills (hoisted from the
 *      drawer-only LifeSummaryCard; the snapshot is passed in, never
 *      re-fetched here).
 *   2. Quick Action Tools — a 2x2 grid of embossed 3D tool cards
 *      (Travel, Delay Repay, Overdraft Shield, Document Scan).
 *   3. Delegated Outcomes — the live DelegatedWork feed (bare mode)
 *      and its pending approvals.
 *   4. Connected Context & Memory — glass connection pills for
 *      Gmail, Calendar and Drive with status dots and the OAuth
 *      connect entry (the orb was the only home surface for it), plus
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

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { Browser } from "@capacitor/browser";

import ActionRadarCard from "./ActionRadarCard";
import { BrandIcon } from "./BrandIcons";
import DelegatedWork from "./DelegatedWork";
import { Button } from "./ui/button";
import { SignInPrompt } from "./Glass";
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
  /** Prefill the chat composer with a delegation sentence. */
  onDelegateDraft: (text: string) => void;
  /** Continue-from-Memory quick-resume pills (built by the page,
      the same list the composer shows). */
  suggestions: ContextSuggestion[];
  onPickSuggestion: (item: ContextSuggestion) => void;
};

function ChevronDown({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={`h-4 w-4 shrink-0 text-gold ${className}`}>
      <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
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

/** Card 4 body: Gmail / Calendar / Drive connection pills with
    subtle status dots, the OAuth connect entry, and the
    Continue-from-Memory quick-resume pills. States come from the
    same real status endpoints as the drawer hub — nothing mocked:
    an app with no connector, no keys, or no granted scope shows as
    "needs setup" / "not connected" / "sign in to see status", never
    a fake checkmark. */
function ConnectedContextBody({
  locale,
  suggestions,
  onPickSuggestion,
}: {
  locale: Locale;
  suggestions: ContextSuggestion[];
  onPickSuggestion: (item: ContextSuggestion) => void;
}) {
  const t = copy[locale];
  const dash = dashText(locale);
  const [states, setStates] = useState<Record<HubAppId, HubState>>(emptyHubStates);
  const [googleConfigured, setGoogleConfigured] = useState(false);
  const [selectedId, setSelectedId] = useState<HubAppId | null>(null);
  const [connectingId, setConnectingId] = useState<HubAppId | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { states: next, googleConfigured: configured } = await loadHubStatuses();
    setStates(next);
    setGoogleConfigured(configured);
  }, []);

  /* No manual Refresh: status revalidates itself. */
  useLiveRefresh(load, { intervalMs: 30_000 });

  const shown = HUB_APPS.filter(
    (app) => app.id === "gmail" || app.id === "calendar" || app.id === "drive",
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

  return (
    <div className="px-4 pb-4">
      <div className="flex flex-wrap gap-2">
        {shown.map((app) => {
          const state = states[app.id];
          const isSelected = selectedId === app.id;
          return (
            <button
              key={app.id}
              type="button"
              onClick={() => {
                setSelectedId(isSelected ? null : app.id);
                setConnectError(null);
              }}
              aria-pressed={isSelected}
              aria-label={`${app.label[locale]} — ${stateLabel(state)}`}
              className={`echomind-embossed flex min-h-11 items-center gap-2 rounded-full px-3.5 text-xs font-semibold text-ink-soft ${
                isSelected ? "ring-2 ring-gold/70" : ""
              }`}
            >
              <BrandIcon id={app.icon} className="h-4 w-4 shrink-0" />
              {app.label[locale]}
              <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${dotTone(state)}`} />
            </button>
          );
        })}
      </div>

      {selected && selectedState ? (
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
          {locale === "fa"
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

export default function CascadingDeck({
  locale,
  snapshot,
  onLifeChanged,
  onDelay,
  onShield,
  onScan,
  onTravel,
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

  const tools = [
    { id: "travel", title: t.actionTravel, hint: t.actionHintTravel, onClick: onTravel },
    { id: "delay", title: t.actionDelay, hint: t.actionHintDelay, onClick: onDelay },
    { id: "shield", title: t.actionShield, hint: t.actionHintShield, onClick: onShield },
    { id: "scan", title: t.actionScan, hint: t.actionHintScan, onClick: onScan },
  ];

  return (
    <div ref={deckRef} className="cascading-deck w-full" role="group" aria-label={t.appName}>
      <DeckCard
        index={0}
        state={stateFor(0)}
        tucked={tuckedIndex === 0}
        title={t.deckActionRadar}
        labelledBy="deck-card-radar"
        onActivate={activate}
      >
        <ActionRadarCard locale={locale} snapshot={snapshot} onChanged={onLifeChanged} />
      </DeckCard>

      <DeckCard
        index={1}
        state={stateFor(1)}
        tucked={tuckedIndex === 1}
        title={t.deckQuickTools}
        labelledBy="deck-card-tools"
        onActivate={activate}
      >
        <div className="grid grid-cols-2 gap-2.5 px-4 pb-4">
          {tools.map((tool) => (
            <button
              key={tool.id}
              type="button"
              onClick={tool.onClick}
              aria-label={tool.title}
              className="echomind-embossed min-w-0 rounded-3xl p-4 text-start"
            >
              <span className="flex items-center justify-between gap-2">
                <span className="min-w-0 flex-1 text-[15px] font-bold leading-snug tracking-tight text-ink line-clamp-2">
                  {tool.title}
                </span>
                {/* Dir-aware chevron: forward in LTR, mirrored in RTL. */}
                <span aria-hidden="true" className="shrink-0 text-base leading-none text-gold">
                  {locale === "fa" ? "‹" : "›"}
                </span>
              </span>
              <span className="mt-1.5 block text-xs leading-snug text-muted line-clamp-2">{tool.hint}</span>
            </button>
          ))}
        </div>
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
