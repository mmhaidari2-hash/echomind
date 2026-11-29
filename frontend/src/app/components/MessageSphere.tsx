/**
 * MessageSphere — the sphere's message card (round 12).
 *
 * Tapping the orb opens this card under it. It shows ONE message
 * at a time — the real delegated-task feed, attention first — and
 * cycles through them like a globe turning: auto-advance every
 * ~4 s, pause while touched, tap / swipe / dots to move manually.
 * Tapping a message (or "see the full list") opens the full task
 * list below (DelegatedWork).
 *
 * GPU rule (rounds 3/5 — do not repeat it): NOTHING in this card
 * touches the orbit container or the 8 node buttons. The card
 * lives BELOW the orbit in the page flow, and its own crossfade is
 * framer-motion on the card content only. The rotation itself lives
 * on the orb wrapper in HomeHub (.echomind-sphere-rotator), never
 * on the container.
 *
 * Nothing is mocked: with no tasks the card says so honestly, in
 * both languages. Auto-advance pauses while the owner touches the
 * card, while the tab is hidden, and on reduced motion the
 * crossfade is a plain swap (the interval still cycles — the owner
 * asked for the turning globe, and the motion is the message
 * changing, not a spinning element).
 */

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

import { GlassCard, SignInPrompt } from "./Glass";
import {
  advanceSphereIndex,
  formatSphereCounter,
  sphereStatusLabel,
  type SphereMessage,
} from "@/services/messageSphere";

type Lang = "en" | "fa";

/** Auto-advance: one message every ~4 s, like the globe turning. */
const ADVANCE_MS = 4000;
/** After the owner lifts their finger, resume cycling after this long. */
const RESUME_MS = 2500;
/** A horizontal swipe of at least this far moves to the next / previous message. */
const SWIPE_PX = 40;

const STRINGS = {
  eyebrow: { en: "EchoMind messages", fa: "پیام‌های اکومایند" },
  empty: {
    en: "No messages yet — delegate a task and its outcome will show up here.",
    fa: "هنوز پیامی نیست — کاری که به اکومایند بسپاری، نتیجه‌اش اینجا می‌چرخه.",
  },
  signIn: {
    en: "Sign in to see your messages",
    fa: "برای دیدن پیام‌ها وارد شوید",
  },
  loadFailed: {
    en: "Messages could not be loaded.",
    fa: "پیام‌ها بارگذاری نشدند.",
  },
  seeList: { en: "See the full list", fa: "لیست کامل رو ببین" },
  previous: { en: "Previous message", fa: "پیام قبلی" },
  next: { en: "Next message", fa: "پیام بعدی" },
  goTo: {
    en: (n: number) => `Go to message ${n}`,
    fa: (n: number) => `رفتن به پیام ${n}`,
  },
} as const;

function statusTone(status: string): string {
  switch (status) {
    case "done":
      return "bg-emerald-600/15 text-emerald-300 border-emerald-600/30";
    case "running":
      return "bg-gold/10 text-gold border-gold/40";
    case "failed":
      return "bg-rose-400/15 text-red-300 border-rose-300/30";
    case "needs_owner":
      return "bg-gold/15 text-gold border-gold/30";
    default:
      return "bg-gold/15 text-gold border-gold/30";
  }
}

export default function MessageSphere({
  lang,
  messages,
  loading,
  error,
  unauthenticated,
  onOpenList,
}: {
  lang: Lang;
  messages: SphereMessage[];
  loading: boolean;
  error: string | null;
  unauthenticated: boolean;
  /** Scroll to the full DelegatedWork list. */
  onOpenList: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hidden, setHidden] = useState(false);
  const resumeTimer = useRef(0);
  const touchStartX = useRef<number | null>(null);
  const reduceMotion = useReducedMotion();

  const total = messages.length;

  /* The feed can shrink (a task list refresh): never point past
     the last message. */
  useEffect(() => {
    setIndex((prev) => (total === 0 ? 0 : Math.min(prev, total - 1)));
  }, [total]);

  /* Pause while the tab is hidden — cycling unseen messages is
     pointless, and the timer would fire a burst on return. */
  useEffect(() => {
    const onVisibility = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const go = useCallback(
    (direction: 1 | -1) => {
      setIndex((prev) => advanceSphereIndex(prev, total, direction));
    },
    [total],
  );

  /* Auto-advance: a fresh 4 s interval after every index change
     (manual or automatic), so a manual step restarts the clock.
     Paused while touched, while hidden, or with 0–1 messages. */
  useEffect(() => {
    if (paused || hidden || total <= 1) return;
    const timer = window.setInterval(() => go(1), ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [paused, hidden, total, go, index]);

  /* Touch = pause; lifting the finger resumes after a beat, so the
     owner can read the message they stopped on. */
  const pause = () => {
    window.clearTimeout(resumeTimer.current);
    setPaused(true);
  };
  const resumeSoon = () => {
    window.clearTimeout(resumeTimer.current);
    resumeTimer.current = window.setTimeout(() => setPaused(false), RESUME_MS);
  };
  useEffect(() => () => window.clearTimeout(resumeTimer.current), []);

  const onTouchStart = (event: React.TouchEvent) => {
    touchStartX.current = event.touches[0]?.clientX ?? null;
  };
  const onTouchEnd = (event: React.TouchEvent) => {
    const startX = touchStartX.current;
    touchStartX.current = null;
    if (startX === null) return;
    const dx = (event.changedTouches[0]?.clientX ?? startX) - startX;
    if (dx <= -SWIPE_PX) go(1);
    else if (dx >= SWIPE_PX) go(-1);
  };

  const current = total > 0 ? messages[Math.min(index, total - 1)] : undefined;

  return (
    <section
      aria-label={STRINGS.eyebrow[lang]}
      data-sphere="card"
      className="mt-3 w-full"
      onPointerDown={pause}
      onPointerUp={resumeSoon}
      onPointerLeave={resumeSoon}
      onPointerCancel={resumeSoon}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      <GlassCard className="p-4" strong>
        <p className="echomind-meta text-gold">{STRINGS.eyebrow[lang]}</p>

        {loading ? (
          <p className="mt-2 text-sm text-muted">…</p>
        ) : error ? (
          unauthenticated ? (
            <SignInPrompt locale={lang} message={STRINGS.signIn[lang]} />
          ) : (
            <p role="alert" className="mt-2 text-sm text-red-300">
              {STRINGS.loadFailed[lang]}
            </p>
          )
        ) : !current ? (
          <p className="mt-2 w-full min-w-0 text-sm leading-relaxed text-ink-soft [overflow-wrap:break-word]">
            {STRINGS.empty[lang]}
          </p>
        ) : (
          <>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={current.id}
                initial={reduceMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? { opacity: 1 } : { opacity: 0, y: -6 }}
                transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              >
                <button
                  type="button"
                  onClick={onOpenList}
                  data-sphere-message-id={current.id}
                  aria-label={`${current.instruction} — ${STRINGS.seeList[lang]}`}
                  className="mt-2 block w-full min-w-0 text-start"
                >
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <span
                      className={`shrink-0 rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider ${statusTone(current.status)}`}
                    >
                      {sphereStatusLabel(current.status, lang)}
                    </span>
                    <span className="min-w-0 truncate text-xs font-semibold text-muted">
                      {current.projectName}
                    </span>
                  </div>
                  <p className="mt-2 w-full min-w-0 text-sm font-semibold leading-snug text-ink [overflow-wrap:break-word]">
                    {current.instruction}
                  </p>
                  <p className="mt-1 w-full min-w-0 text-sm leading-relaxed text-ink-soft [overflow-wrap:break-word]">
                    {current.detail}
                  </p>
                </button>
              </motion.div>
            </AnimatePresence>

            {/* One by one: counter + dots + prev/next. The counter
                is the "۲ از ۵" Mahdi asked the globe to turn
                through. */}
            <div className="mt-3 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => go(-1)}
                disabled={total <= 1}
                aria-label={STRINGS.previous[lang]}
                data-sphere-prev="true"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/[0.09] bg-white/[0.04] text-lg leading-none text-ink-soft transition disabled:opacity-40"
              >
                {/* In RTL (fa) "previous" points right, "next" left. */}
                {lang === "fa" ? "›" : "‹"}
              </button>
              <div className="flex min-w-0 flex-col items-center gap-1.5">
                <span
                  className="text-xs font-semibold tabular-nums text-muted"
                  data-sphere-counter="true"
                >
                  {formatSphereCounter(index, total, lang)}
                </span>
                <span className="flex items-center gap-1.5" role="tablist" aria-label={STRINGS.eyebrow[lang]}>
                  {messages.map((message, dotIndex) => (
                    <button
                      key={message.id}
                      type="button"
                      role="tab"
                      aria-selected={dotIndex === index}
                      aria-label={STRINGS.goTo[lang](dotIndex + 1)}
                      data-sphere-dot={String(dotIndex)}
                      onClick={() => setIndex(dotIndex)}
                      className={`h-2 rounded-full transition-all ${
                        dotIndex === index
                          ? "w-5 bg-gold"
                          : "w-2 bg-white/25 hover:bg-white/40"
                      }`}
                    />
                  ))}
                </span>
              </div>
              <button
                type="button"
                onClick={() => go(1)}
                disabled={total <= 1}
                aria-label={STRINGS.next[lang]}
                data-sphere-next="true"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/[0.09] bg-white/[0.04] text-lg leading-none text-ink-soft transition disabled:opacity-40"
              >
                {lang === "fa" ? "‹" : "›"}
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenList}
              data-sphere-list="true"
              className="mt-3 w-full rounded-full bg-gradient-to-r from-gold to-gold-light px-4 py-2 text-sm font-bold text-obsidian transition"
            >
              {STRINGS.seeList[lang]}
            </button>
          </>
        )}
      </GlassCard>
    </section>
  );
}
