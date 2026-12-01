"use client";

/**
 * HomeHub — the home screen IS the hub (mockup 3).
 *
 * The brand title sits ABOVE the golden living orb; the owner's apps
 * orbit it in a circle around the golden Saturn rings. No text is
 * stamped across the orb, and no truncated labels hang under the
 * nodes — each node is a crisp official brand SVG inside a glass
 * circle. Tapping an app
 * answers "so what?" in the glass card below: its full name, live
 * sync status and a 1-tap OAuth Connect action.
 *
 * The app list and the status loading live in ./hubApps (shared with
 * the drawer hub), so both hubs always show the same 8 apps with the
 * same real states. Every state comes from a real status endpoint
 * (Google, Instagram, YouTube, Bank). Nothing is mocked: an app with
 * no connector, no keys, or no granted scope shows as "needs setup" /
 * "not connected" / "coming soon" — never a fake checkmark. Slack and
 * Notion have no connector, so they sit in the honest "coming soon"
 * strip, not in the orbit. Instagram here is EchoMind's own connector,
 * not Muse's.
 *
 * Status revalidates itself (focus, visibility, interval, auth-ready)
 * — there is no manual Refresh button. The orb is alive: it breathes
 * when idle, spins its golden core while EchoMind thinks, and pulses
 * crisply while an action runs.
 *
 * Round 12 — the orb is NO LONGER a microphone. Mahdi: «اون
 * میکروفونی که وسطه رو نذار» — the middle mic goes. Tapping the orb
 * opens the Message Sphere: the messages EchoMind wants to give him
 * (work it did — «اینا رو من انجام دادم، تو لیسته چک کن» — and work
 * it wants to do), cycling one by one «مثل کره بچرخه». Voice lives
 * only in the composer mic now (ChatInput) and the home-screen Mic
 * widget / Speak notification (NativeShell → ChatInput); the orb
 * dispatches no listen events at all. The orb keeps its
 * thinking/executing visual states — those are not voice.
 *
 * The hub renders statically — no scroll-linked reveal
 * (IntersectionObserver / whileInView), no 3D pointer parallax, and
 * no scroll-linked ring rotation. All three used to gate or move the
 * hub's visibility on scrolling, and a mobile GPU mis-culled the
 * transformed layers while scrolling: Mahdi's round-3 screenshots
 * showed 4, then 4, then only 2 of the 8 orbit nodes painted, the
 * set changing with scroll position (pixel analysis: painted nodes
 * +33..+136 brightness vs background, absent nodes -19..+17 — the
 * absent ones were never painted at all, not dark or clipped). The
 * orbit is now plain positioned buttons in a plain div with NO
 * transforms at all (nodes are offset by calc() margins, the
 * selected node reads as selected through a static gold ring, the
 * tick ring is static): every node is painted on first paint and
 * stays painted while scrolling. The only motion left on the hub is
 * state-driven (orb states, the "so what?" crossfade on selection).
 *
 * The orb IS the Message Sphere (round 12): tapping it opens the
 * messages EchoMind wants to give the owner — work it did and work
 * it wants to do — cycling one by one, like a globe turning. It is
 * NOT a microphone any more (rounds 3–11): no hold-to-talk, no
 * tap-to-listen, no listen events from the orb. Voice lives in the
 * composer mic and the home-screen Mic widget.
 *
 * Dark Obsidian design (obsidian, dark glass, Amber-Gold),
 * shadcn Button for the connect action.
 * Bilingual EN/FA; the orbit is symmetric so RTL needs no mirror.
 */

import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

import { Browser } from "@capacitor/browser";

import { AnimatedCount, GlassCard, Kbd, LivingOrb, SpotlightCard, StatusDot, type OrbState } from "./Glass";
import { BrandIcon } from "./BrandIcons";
import { Button } from "./ui/button";
import MessageSphere from "./MessageSphere";
import { useSphereMessages } from "../hooks/useSphereMessages";
import { toFaDigits } from "@/services/messageSphere";
import { useLiveRefresh } from "../hooks/useLiveRefresh";
import {
  HUB_APPS,
  HUB_COMING_SOON,
  emptyHubStates,
  hubAppCanConnect,
  loadHubStatuses,
  startHubAppConnection,
  type HubApp,
  type HubAppId,
  type HubState,
} from "./hubApps";

type Lang = "en" | "fa";

const STRINGS = {
  hubLabel: { en: "EchoMind hub", fa: "هاب اکومایند" },
  connected: { en: "Connected", fa: "متصل" },
  notConnected: { en: "Not connected", fa: "متصل نیست" },
  needsSetup: { en: "Needs setup", fa: "نیاز به راه‌اندازی" },
  comingSoon: { en: "Coming soon", fa: "به‌زودی" },
  unknown: { en: "Sign in to see status", fa: "برای دیدن وضعیت وارد شوید" },
  connect: { en: "Connect", fa: "متصل کن" },
  requestAccess: { en: "Request access", fa: "درخواست دسترسی" },
  connecting: { en: "Opening…", fa: "در حال باز شدن…" },
  connectFailed: {
    en: "Could not open the sign-in page. Check your connection and try again.",
    fa: "صفحهٔ ورود باز نشد. اتصال را بررسی کنید و دوباره تلاش کنید.",
  },
  whatItPowers: { en: "What it powers", fa: "چه کاری برایتان می‌کند" },
  signInFirst: {
    en: "Sign in to EchoMind first, then connect your apps from here.",
    fa: "اول وارد اکومایند شوید، بعد برنامه‌هایتان را از همین‌جا وصل کنید.",
  },
  orbSphereTap: {
    en: "Tap the sphere to see your messages",
    fa: "روی دایره بزن — پیام‌ها رو ببین",
  },
  orbSphereUnread: {
    en: (n: number) => `${n} new ${n === 1 ? "message" : "messages"} — tap the sphere`,
    fa: (n: number) => `${toFaDigits(n)} پیام تازه — روی دایره بزن`,
  },
  orbSphereOpen: {
    en: "Messages — tap a message to see the full list",
    fa: "پیام‌ها — روی پیام بزن تا لیست کامل رو ببینی",
  },
} as const;

/** Orbit geometry: 8 nodes, clockwise from the top. Radius 40 keeps
    the 56px nodes inside the container on a 360px viewport. */
const ANGLES = [-90, -45, 0, 45, 90, 135, 180, 225];
const ORBIT_RADIUS = 40; // percent of the container

function nodePosition(index: number): { x: number; y: number } {
  const radians = (ANGLES[index] * Math.PI) / 180;
  return {
    x: 50 + ORBIT_RADIUS * Math.cos(radians),
    y: 50 + ORBIT_RADIUS * Math.sin(radians),
  };
}

function stateLabel(state: HubState, lang: Lang): string {
  switch (state) {
    case "connected":
      return STRINGS.connected[lang];
    case "not_connected":
      return STRINGS.notConnected[lang];
    case "needs_setup":
      return STRINGS.needsSetup[lang];
    case "coming_soon":
      return STRINGS.comingSoon[lang];
    default:
      return STRINGS.unknown[lang];
  }
}

function stateTone(state: HubState): string {
  switch (state) {
    case "connected":
      return "bg-emerald-500/15 text-emerald-300 border-emerald-500/30";
    case "needs_setup":
      return "bg-gold/15 text-gold border-gold/30";
    case "coming_soon":
      return "bg-white/[0.06] text-muted border-white/[0.09]";
    case "unknown":
      return "bg-white/[0.06] text-muted border-white/[0.09]";
    default:
      return "bg-gold/10 text-gold border-gold/30";
  }
}

export default function HomeHub({
  lang,
  thinking = false,
  executing = false,
}: {
  lang: Lang;
  /** EchoMind is composing a reply. */
  thinking?: boolean;
  /** A confirmed action is running. */
  executing?: boolean;
}) {
  const [states, setStates] = useState<Record<HubAppId, HubState>>(emptyHubStates);
  const [googleConfigured, setGoogleConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<HubAppId>("gmail");
  const [connectingId, setConnectingId] = useState<HubAppId | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  /** The Message Sphere (round 12): tapping the orb opens the
      message card under it; tapping again closes it. */
  const [messageOpen, setMessageOpen] = useState(false);
  const sphere = useSphereMessages(lang);

  /* Reduced motion skips the "so what?" crossfade (plain swap). The
     orbit itself has no pointer parallax: it is mouse-only, does
     nothing on the phone, and its 3D perspective context is what a
     mobile GPU can mis-cull while scrolling. */
  const reduceMotion = useReducedMotion();

  const load = useCallback(async () => {
    const { states: next, googleConfigured: configured } = await loadHubStatuses();
    setStates(next);
    setGoogleConfigured(configured);
    setLoading(false);
  }, []);

  /* No manual Refresh: status revalidates on mount, interval, focus,
     visibility and auth-ready. */
  useLiveRefresh(load, { intervalMs: 30_000 });

  /** Round 12 — the orb is a message sphere, not a microphone.
      Tapping it opens the sphere; opening marks the current
      messages seen (the owner is viewing them), which clears the
      unread badge. The orb dispatches NO listen events: voice lives
      only in the composer mic and the Mic widget / Speak
      notification, which talk to ChatInput directly. */
  const toggleMessageSphere = useCallback(() => {
    if (!messageOpen) sphere.markAllSeen();
    setMessageOpen((open) => !open);
  }, [messageOpen, sphere]);

  /* While the sphere stays open it auto-advances through all the
     messages, so a terminal transition arriving mid-view is seen
     too — mark it seen on each refresh while open. */
  useEffect(() => {
    if (messageOpen) sphere.markAllSeen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messageOpen, sphere.messages]);

  /** "Check the list": close the sphere first, then scroll once the
      layout has settled. The card unmounting shortens the hero
      above the list, so scrolling in the same tick would aim at a
      target that moves mid-scroll (the probe measured top -131
      that way). rAF + a short timeout lets the unmount land first. */
  const openFullList = useCallback(() => {
    setMessageOpen(false);
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        document
          .getElementById("echomind-delegated-work")
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    });
  }, []);

  /** Round 12: the orb's only states are idle / thinking /
      executing. "listening" and "recording" no longer come from the
      orb — it is not a microphone any more. (The LivingOrb states
      still exist in Glass.tsx / globals.css for the component's own
      API; nothing sets them from here.) */
  const orbState: OrbState = executing ? "executing" : thinking ? "thinking" : "idle";

  const teacherLine = messageOpen
    ? STRINGS.orbSphereOpen[lang]
    : sphere.unreadCount > 0
      ? STRINGS.orbSphereUnread[lang](sphere.unreadCount)
      : STRINGS.orbSphereTap[lang];

  const connectedCount = HUB_APPS.filter((app) => states[app.id] === "connected").length;
  const selected = HUB_APPS.find((app) => app.id === selectedId) ?? HUB_APPS[0];
  const selectedIndex = HUB_APPS.findIndex((app) => app.id === selected.id);
  const selectedState = states[selected.id];

  const handleConnect = async (app: HubApp) => {
    setConnectingId(app.id);
    setConnectError(null);
    try {
      const { authorization_url } = await startHubAppConnection(app);
      // Capacitor Browser (in-app tab), not window.open: opening the
      // OAuth page in the WebView itself would navigate the app away.
      await Browser.open({ url: authorization_url });
      // Statuses refresh when the user returns; also re-check after a
      // short delay in case the OAuth tab completed quickly.
      window.setTimeout(() => void load(), 30_000);
    } catch (cause) {
      // Show the server's own reason (e.g. "not configured") when we
      // have it, instead of a generic message.
      const detail = cause instanceof Error && cause.message ? cause.message : null;
      setConnectError(detail ?? STRINGS.connectFailed[lang]);
    } finally {
      setConnectingId(null);
    }
  };

  const canConnect = hubAppCanConnect(selected, selectedState, googleConfigured);
  const connectLabel =
    selected.id === "drive" || selected.id === "docs" || selected.id === "sheets" || selected.id === "youtube"
      ? STRINGS.requestAccess[lang]
      : STRINGS.connect[lang];

  /** The "so what?" card body — extracted so AnimatePresence
      can crossfade it when the selected app changes. */
  const SoWhatContent = () => (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="echomind-num-mono text-xs text-gold">
            APP {String(selectedIndex + 1).padStart(2, "0")}
          </span>
          <StatusDot
            tone={
              selectedState === "connected"
                ? "ok"
                : selectedState === "needs_setup"
                  ? "warn"
                  : "idle"
            }
            label={stateLabel(selectedState, lang)}
          />
        </div>
        <span
          className={`rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider ${stateTone(selectedState)}`}
        >
          {stateLabel(selectedState, lang)}
        </span>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center echomind-glass rounded-2xl text-ink">
          <BrandIcon id={selected.icon} className="h-6 w-6" />
        </span>
        <h3 className="min-w-0 truncate text-base font-bold tracking-tight text-ink">{selected.label[lang]}</h3>
      </div>
      <p className="echomind-meta mt-3 text-gold">
        {STRINGS.whatItPowers[lang]}
      </p>
      <p className="mt-1 w-full min-w-0 text-sm leading-relaxed text-ink-soft [overflow-wrap:break-word]">{selected.powers[lang]}</p>
      {selectedState === "needs_setup" && selected.setupNote ? (
        <p className="mt-2 text-sm leading-relaxed text-gold">
          {selected.setupNote[lang]}
        </p>
      ) : null}
      {selectedState === "unknown" ? (
        <p className="mt-2 text-sm leading-relaxed text-muted">
          {STRINGS.signInFirst[lang]}
        </p>
      ) : null}
      {canConnect ? (
        <div className="mt-3 flex items-center gap-2">
          <Button
            disabled={connectingId === selected.id}
            onClick={() => void handleConnect(selected)}
          >
            {connectingId === selected.id ? STRINGS.connecting[lang] : connectLabel}
          </Button>
          <Kbd>↵</Kbd>
          {selectedState === "needs_setup" && selected.id !== "bank" && selected.id !== "instagram" ? (
            <span className="ms-2 text-xs text-muted">
              {lang === "fa"
                ? "دسترسی با حساب گوگل شما درخواست می‌شود."
                : "Requested with your Google account."}
            </span>
          ) : null}
        </div>
      ) : null}
      {connectError ? (
        <p role="alert" className="mt-2 text-sm text-red-300">
          {connectError}
        </p>
      ) : null}
    </>
  );

  return (
    <section aria-label={STRINGS.hubLabel[lang]} className="w-full overflow-visible">
      {/* Live count pill — the only header the hub needs. Rendered
          statically: a scroll-linked reveal could leave it invisible
          after a fast scroll. */}
      <div className="flex justify-center">
        <span className="echomind-glass rounded-full px-3 py-1.5 text-xs font-semibold text-gold">
          {loading ? (
            "…"
          ) : (
            <>
              <AnimatedCount value={connectedCount} />{" "}
              {lang === "fa"
                ? "برنامه متصل"
                : connectedCount === 1
                  ? "app connected"
                  : "apps connected"}
            </>
          )}
        </span>
      </div>

      {/* The orbit: the living orb at the centre, apps around it on
          the golden Saturn rings (round 7, mockup). Plain div, no
          entrance animation, no 3D perspective, no transforms, no
          scroll-linked rotation — every node is painted on first
          paint and stays painted while scrolling. No dashed circle,
          no spokes, no tick ring: only the nodes and the two smooth
          elliptical rings.
          Round 5: the container is its own compositing layer
          (translateZ(0)) so the compositor rasterizes the container
          and all 8 nodes atomically. On Mahdi's phone the round-4
          build still dropped exactly Drive/Docs/Sheets/Bank (the
          right + bottom nodes) while the ring and spokes painted —
          and the node buttons were already maximally plain (no
          transform, no transition, no animation, no filter), with
          correct geometry headlessly at 360/412px. The failure could
          NOT be reproduced in staging, so this is a targeted
          hardening for the Android WebView raster path, not a proven
          fix: the phone test is still the gate. */}
      {/* Round 10: mb-3 bottom clearance so the bottom two nodes
          can never be cropped by the card below. Margin only — the
          orbit math (angles, radius, node offsets) is untouched. */}
      <div
        className="relative mx-auto mb-3 mt-2 aspect-square w-full max-w-[340px] overflow-visible [transform:translateZ(0)]"
        role="group"
        aria-label={STRINGS.hubLabel[lang]}
      >
          {/* Back ring (round 7, mockup 18112_24_qs19.jpg): a smooth
              golden ellipse behind the orb — the Saturn ring passing
              behind the top of the sphere. SVG geometry, not a CSS
              transform, and fully static: no rotation, no animation.
              The tick ring, the dashed circle and the straight spokes
              are GONE (Mahdi: «خطای دورشو پاک کن، فقط اپا دورش
              باشه») — only the app nodes orbit the orb now, on these
              rings. */}
          <svg
            aria-hidden="true"
            viewBox="0 0 100 100"
            className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          >
            <defs>
              <linearGradient
                id="echomind-ring-gold"
                x1="0"
                y1="0"
                x2="1"
                y2="1"
              >
                <stop offset="0%" stopColor="#f6d789" />
                <stop offset="45%" stopColor="#e5a93c" />
                <stop offset="100%" stopColor="#9a6b1f" />
              </linearGradient>
            </defs>
            <ellipse
              cx="50"
              cy="50"
              rx="47"
              ry="15"
              fill="none"
              stroke="url(#echomind-ring-gold)"
              strokeWidth="2.4"
              opacity="0.16"
              transform="rotate(-18 50 50)"
            />
            <ellipse
              cx="50"
              cy="50"
              rx="47"
              ry="15"
              fill="none"
              stroke="url(#echomind-ring-gold)"
              strokeWidth="0.9"
              opacity="0.85"
              transform="rotate(-18 50 50)"
            />
          </svg>

          {/* Centre: the living orb — a real button (round 3), now
              the Message Sphere (round 12): one tap opens the
              messages, another closes them. No hold-to-talk, no
              tap-to-listen, no listen events — the orb is not a
              microphone any more. No text stamped across it — the
              brand title sits above it in the hero. Centred with
              margins, not transforms: a -translate centring is a
              transform layer the mobile GPU can mis-cull, same
              failure as the orbit nodes.
              The rotating wrapper (.echomind-sphere-rotator) turns
              the sphere itself while the messages cycle — the
              "like a globe" Mahdi asked for. The rotation lives on
              this dedicated wrapper around the orb ONLY: never on
              the orbit container, never on the node buttons
              (rounds 3/5 — transformed layers vanish on his
              Samsung). The unread badge rides on the orb button
              itself, same rule. */}
          <button
            type="button"
            onClick={toggleMessageSphere}
            aria-label={teacherLine}
            aria-pressed={messageOpen}
            data-sphere-orb="true"
            className="absolute left-1/2 top-1/2 cursor-pointer select-none rounded-full outline-none transition focus-visible:ring-2 focus-visible:ring-gold/70 focus-visible:ring-offset-2 focus-visible:ring-offset-obsidian active:brightness-110"
            style={{ marginLeft: -75, marginTop: -75 }}
          >
            <span
              className={`block rounded-full ${messageOpen ? "echomind-sphere-rotator" : ""}`}
            >
              <LivingOrb size={150} state={orbState} />
            </span>
            {sphere.unreadCount > 0 ? (
              <span
                aria-hidden="true"
                data-sphere-badge="true"
                className="absolute -top-1 -end-1 flex h-7 min-w-7 items-center justify-center rounded-full bg-gold px-1.5 text-xs font-bold tabular-nums text-obsidian"
              >
                {lang === "fa" ? toFaDigits(sphere.unreadCount) : sphere.unreadCount}
              </span>
            ) : null}
          </button>

          {/* Front band (round 7, mockup): the near side of the Saturn
              ring — one shallow golden arc sweeping across the LOWER
              third of the orb, in front of it. A separate SVG above
              the orb button (the back ellipse above is below it), so
              the ring reads as passing behind the top and in front
              of the bottom. pointer-events none: it never blocks the
              orb press. The nodes below paint above it. */}
          <svg
            aria-hidden="true"
            viewBox="0 0 100 100"
            className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          >
            <path
              d="M 4 54 A 46 12 -12 0 1 96 46"
              fill="none"
              stroke="url(#echomind-ring-gold)"
              strokeWidth="3"
              opacity="0.18"
              strokeLinecap="round"
            />
            <path
              d="M 4 54 A 46 12 -12 0 1 96 46"
              fill="none"
              stroke="url(#echomind-ring-gold)"
              strokeWidth="1.4"
              opacity="0.9"
              strokeLinecap="round"
            />
          </svg>

          {/* Orbiting apps — brand icons only, no labels. Raised
              beveled medallions (round 3), not flat glass circles:
              radial surface gradient, specular rim, amber glow. Plain
              positioned buttons with NO transform and no transition:
              nodes used to be centred with -translate-x/y and the
              selected one scaled to 110% — each a compositing layer
              a mobile GPU mis-culls while scrolling, so nodes
              vanished on the phone (4, then 4, then 2 of 8 in
              Mahdi's round-3 screenshots). Centring is now a calc()
              margin (56px node → 28px half) and the selected node
              reads as selected through a static gold ring
              (.echomind-node-selected). Nothing animates.
              Round 5: the round-4 build STILL dropped Drive/Docs/
              Sheets/Bank on Mahdi's phone (18:19 screenshots) even
              though these buttons carry no transform, no transition,
              no animation and no filter, and headless probes show
              all 8 painted at 360/412px at every scroll position.
              No further class can be removed from the buttons — the
              remaining hardening is the translateZ(0) layer on the
              orbit container above. Phone confirmation is the gate. */}
          {HUB_APPS.map((app, index) => {
            const { x, y } = nodePosition(index);
            const state = states[app.id];
            const isSelected = app.id === selectedId;
            return (
              <button
                key={app.id}
                type="button"
                onClick={() => {
                  setSelectedId(app.id);
                  setConnectError(null);
                }}
                aria-pressed={isSelected}
                aria-label={`${app.label[lang]} — ${stateLabel(state, lang)}`}
                className={`absolute flex h-14 w-14 items-center justify-center rounded-full ${
                  isSelected
                    ? "echomind-medallion-gold echomind-node-selected"
                    : "echomind-medallion"
                }`}
                style={{ left: `calc(${x}% - 28px)`, top: `calc(${y}% - 28px)` }}
              >
                <BrandIcon id={app.icon} className="h-6 w-6" />
                {state === "connected" ? (
                  <span
                    aria-hidden="true"
                    className="absolute -top-1 -end-1 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-[11px] font-bold text-white"
                  >
                    ✓
                  </span>
                ) : state === "needs_setup" ? (
                  // Round 10: a quiet muted dot, not a shouting gold
                  // «!». The state stays honest — connected keeps
                  // its green ✓, and the full status is in the
                  // aria-label and the selected-app card below.
                  // Presentation only; hubApps.ts logic untouched.
                  <span
                    aria-hidden="true"
                    className="absolute -top-0.5 -end-0.5 h-2.5 w-2.5 rounded-full border border-obsidian bg-white/40"
                  />
                ) : null}
              </button>
            );
          })}
      </div>

      {/* The orb is the Message Sphere (round 12): a one-line
          teacher when closed — the unread count when there is news
          — and the open hint while the messages cycle. */}
      <p
        role="status"
        data-sphere-teacher="true"
        className={`mt-1 text-center text-[11px] font-semibold ${
          messageOpen || sphere.unreadCount > 0 ? "text-gold" : "text-muted"
        }`}
      >
        {teacherLine}
      </p>

      {/* The sphere itself: one message at a time, cycling like a
          globe. Mounted only while open. */}
      {messageOpen ? (
        <MessageSphere
          lang={lang}
          messages={sphere.messages}
          loading={sphere.loading}
          error={sphere.error}
          unauthenticated={sphere.unauthenticated}
          onOpenList={openFullList}
        />
      ) : null}

      {/* "So what?" — the selected app, and its connect action.
          Dense command-row layout (Raycast): object id + status dot
          on top, one-line powers, one action. Aceternity spotlight
          follows the pointer; a magicui border beam travels around
          the border; switching apps crossfades the content
          (framer-motion AnimatePresence, skipped on reduced motion).
          No scroll-linked reveal: the card is always painted. */}
      <div>
        <SpotlightCard className="mt-3 rounded-2xl">
          <GlassCard className="p-4" strong dense beam>
            {reduceMotion ? (
              <SoWhatContent />
            ) : (
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={selected.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                >
                  <SoWhatContent />
                </motion.div>
              </AnimatePresence>
            )}
          </GlassCard>
        </SpotlightCard>
      </div>

      {/* Honest "coming soon": no connector exists, so no orbit node.
          Rendered statically, like the rest of the hub. */}
      <div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="echomind-meta text-muted">
            {STRINGS.comingSoon[lang]}
          </span>
          {HUB_COMING_SOON.map((app) => (
            <span
              key={app.label.en}
              className="echomind-glass flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold text-muted"
            >
              <BrandIcon id={app.icon} className="h-4 w-4" />
              {app.label[lang]}
              <span className="text-muted">· {STRINGS.comingSoon[lang]}</span>
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
