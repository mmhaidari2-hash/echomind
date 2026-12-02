"use client";

/**
 * DelegatedWork — the other half of the home screen's promise.
 *
 * The hub answers "what is connected"; this answers "what is it doing
 * for me". It surfaces the owner's projects and the tasks delegated to
 * EchoMind (the project registry + propose → confirm → run path with
 * allowlists and an evidence trail), and it makes delegating visible:
 * every project has a "Delegate" action that pre-fills the chat composer
 * below, so the owner types "go do this in my such-and-such project"
 * in Persian or English and EchoMind proposes a plan.
 *
 * Nothing runs without the owner's confirmation: a proposed task shows
 * its plan and a Confirm button. The confirm call runs the task through
 * Bounded Authority; the result and the evidence trail show here.
 *
 * Bilingual EN/FA.
 */

import { useCallback, useState } from "react";

import { Cascade, GlassCard, SectionHeading, SignInPrompt, SpotlightCard } from "./Glass";
import { useLiveRefresh } from "../hooks/useLiveRefresh";
import {
  confirmProjectTask,
  isAuthError,
  listProjects,
  listProjectTasks,
  type DelegatedTask,
  type Project,
} from "@/services/api";
import { taskNotifier } from "@/services/taskNotifications";

type Lang = "en" | "fa";

type ProjectWithTasks = {
  project: Project;
  tasks: DelegatedTask[];
};

const STRINGS = {
  eyebrow: { en: "Delegation", fa: "واگذاری کار" },
  title: { en: "What it's doing for me", fa: "چی داره برام انجام می‌ده" },
  subtitle: {
    en: "Like a human assistant: tell EchoMind in the chat below — “go do this in my project” — and it proposes a plan. Nothing runs until you confirm it.",
    fa: "مثل یک دستیار انسانی: در گفت‌وگوی پایین بگویید «برو تو فلان پروژه‌م این کار رو بکن» — اکومایند یک برنامه پیشنهاد می‌کند. هیچ کاری تا تأیید شما اجرا نمی‌شود.",
  },
  delegateTo: { en: "Delegate", fa: "واگذار کن" },
  noProjects: {
    en: "No projects yet. Add one from the chat — for example: “In my launcher project, fix the home screen.”",
    fa: "هنوز پروژه‌ای نیست. از گفت‌وگو اضافه کنید — مثلاً: «تو پروژهٔ لانچرم، صفحهٔ اصلی را درست کن.»",
  },
  noTasks: { en: "No delegated tasks yet.", fa: "هنوز کاری واگذار نشده است." },
  needsConfirmation: { en: "Needs your confirmation", fa: "نیاز به تأیید شما" },
  confirm: { en: "Confirm and run", fa: "تأیید و اجرا" },
  confirming: { en: "Running…", fa: "در حال اجرا…" },
  running: { en: "Running", fa: "در حال اجرا" },
  done: { en: "Done", fa: "انجام شد" },
  failed: { en: "Failed", fa: "ناموفق" },
  needsYou: { en: "Needs you", fa: "نیاز به شما دارد" },
  proposed: { en: "Proposed", fa: "پیشنهاد شده" },
  steps: {
    en: (done: number, total: number) => `${done}/${total} steps done`,
    fa: (done: number, total: number) => `${done} از ${total} مرحله انجام شد`,
  },
  progressOf: {
    en: (done: number, total: number) => `${done} of ${total} done`,
    fa: (done: number, total: number) => `${done} از ${total} انجام شد`,
  },
  evidence: { en: "Evidence", fa: "مدرک" },
  result: { en: "Result", fa: "نتیجه" },
  loadFailed: {
    en: "Could not load your projects. Sign in and try again.",
    fa: "پروژه‌ها بارگذاری نشدند. وارد شوید و دوباره تلاش کنید.",
  },
  signInProjects: {
    en: "Sign in to see your projects",
    fa: "برای دیدن پروژه‌ها وارد شوید",
  },
  confirmFailed: {
    en: "Could not run that task. Try again from the chat.",
    fa: "اجرای آن کار ممکن نشد. از گفت‌وگو دوباره تلاش کنید.",
  },
} as const;

function statusLabel(status: string, lang: Lang): string {
  switch (status) {
    case "proposed":
      return STRINGS.proposed[lang];
    case "running":
      return STRINGS.running[lang];
    case "done":
      return STRINGS.done[lang];
    case "failed":
      return STRINGS.failed[lang];
    case "needs_owner":
      return STRINGS.needsYou[lang];
    default:
      return status;
  }
}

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

function DelegatedProgress({ lang, tasks }: { lang: Lang; tasks: DelegatedTask[] }) {
  const done = tasks.filter((task) => task.status === "done").length;
  const total = tasks.length;
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  const r = 15.5;
  const circumference = 2 * Math.PI * r;
  return (
    <div className="mt-4 flex items-center gap-3 rounded-2xl border border-white/[0.09] bg-white/[0.03] px-3 py-2.5">
      <svg viewBox="0 0 36 36" aria-hidden className="h-9 w-9 shrink-0 -rotate-90">
        <circle cx="18" cy="18" r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="3.5" />
        <circle
          cx="18"
          cy="18"
          r={r}
          fill="none"
          stroke="#e5a93c"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={`${(pct / 100) * circumference} ${circumference}`}
        />
      </svg>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-ink">
          {STRINGS.progressOf[lang](done, total)} · {pct}%
        </p>
        <div
          className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={STRINGS.progressOf[lang](done, total)}
        >
          <div className="h-full rounded-full bg-gradient-to-r from-gold to-gold-light" style={{ width: `${pct}%` }} />
        </div>
      </div>
    </div>
  );
}

export default function DelegatedWork({
  lang,
  onDelegateDraft,
  bare = false,
}: {
  lang: Lang;
  /** Prefill the chat composer with a delegation sentence. */
  onDelegateDraft: (text: string) => void;
  /** Render only the feed, without the section heading — the
      cascading deck's card 3 carries its own "Delegated Outcomes"
      header. All loading, sign-in, error and confirm wiring is
      identical in both modes. */
  bare?: boolean;
}) {
  const [projects, setProjects] = useState<ProjectWithTasks[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** No signed-in session — the section shows the calm sign-in
      prompt, never the raw red error. */
  const [unauthenticated, setUnauthenticated] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listProjects();
      setUnauthenticated(false);
      const withTasks = await Promise.all(
        list.map(async (project) => {
          try {
            return { project, tasks: await listProjectTasks(project.id) };
          } catch {
            return { project, tasks: [] as DelegatedTask[] };
          }
        }),
      );
      setProjects(withTasks);
      // Notification contract: announce any task that reached a terminal
      // state since the last load (done / failed / needs_owner). First
      // sight of an already-finished task is recorded silently, so
      // opening the app never floods old finished tasks.
      void taskNotifier
        .check(
          withTasks.flatMap((entry) => entry.tasks),
          lang,
        )
        .catch(() => undefined);
    } catch (error) {
      setError(STRINGS.loadFailed[lang]);
      setUnauthenticated(isAuthError(error));
    } finally {
      setLoading(false);
    }
  }, [lang]);

  /* No manual Refresh: projects and tasks revalidate themselves. */
  useLiveRefresh(load, { intervalMs: 30_000 });

  const handleConfirm = async (taskId: string) => {
    setConfirmingId(taskId);
    setConfirmError(null);
    try {
      await confirmProjectTask(taskId);
    } catch {
      setConfirmError(STRINGS.confirmFailed[lang]);
    } finally {
      setConfirmingId(null);
      // Refresh even when the confirm call itself failed: the server may
      // have finished the task, and the list must show the true state
      // (result + reason) instead of the stale one.
      await load();
    }
  };

  const body = (
    <>
      {/* Collapsed-peek progress, from real task state only: the
          ring + bar show the share of delegated tasks whose status
          is "done". No tasks yet → no ring, the honest empty state
          below speaks instead. Never a fake 100%. */}
      {projects.length > 0 &&
      projects.flatMap((entry) => entry.tasks).length > 0 ? (
        <DelegatedProgress
          lang={lang}
          tasks={projects.flatMap((entry) => entry.tasks)}
        />
      ) : null}
      {error ? (
        unauthenticated ? (
          <SignInPrompt locale={lang} message={STRINGS.signInProjects[lang]} />
        ) : (
          <p role="alert" className="mt-4 text-sm text-red-300">
            {error}
          </p>
        )
      ) : null}

      {loading ? (
        <p className="mt-4 text-sm text-muted">…</p>
      ) : projects.length === 0 ? (
        <SpotlightCard className="mt-4 rounded-[1.4rem]">
          <GlassCard className="p-4">
            <p className="w-full min-w-0 text-sm leading-relaxed text-ink-soft [overflow-wrap:break-word]">{STRINGS.noProjects[lang]}</p>
            <button
              type="button"
              onClick={() =>
                onDelegateDraft(
                  lang === "fa"
                    ? "تو پروژه‌م این کار رو بکن: "
                    : "In my project, do this: ",
                )
              }
              className="mt-3 rounded-full bg-gradient-to-r from-gold to-gold-light px-4 py-2 text-sm font-bold text-obsidian transition"
            >
              {STRINGS.delegateTo[lang]}
            </button>
          </GlassCard>
        </SpotlightCard>
      ) : (
        <Cascade className="echomind-waterfall-offset mt-4 grid gap-4" staggerMs={40}>
          {projects.map(({ project, tasks }) => (
            <div key={project.id}>
              {/* Aceternity spotlight follows the pointer across the card. */}
              <SpotlightCard className="rounded-[1.4rem]">
                <GlassCard className="p-4" strong>
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h3 className="w-full min-w-0 font-sans text-base font-semibold tracking-tight text-ink [overflow-wrap:break-word]">{project.name}</h3>
                    {/* Technical readout (Linear-style): repo identity in mono. */}
                    <p className="mt-0.5 w-full min-w-0 font-mono text-[11px] font-medium tracking-wide text-muted [overflow-wrap:anywhere]">
                      {[project.kind, project.repo, project.branch].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onDelegateDraft(
                        lang === "fa"
                          ? `تو پروژهٔ ${project.name} این کار رو بکن: `
                          : `In ${project.name}, do this: `,
                      )
                    }
                    className="rounded-full bg-gradient-to-r from-gold to-gold-light px-3.5 py-1.5 text-xs font-bold text-obsidian transition"
                  >
                    {STRINGS.delegateTo[lang]}
                  </button>
                </div>

                {tasks.length === 0 ? (
                  <p className="mt-3 text-sm text-muted">{STRINGS.noTasks[lang]}</p>
                ) : (
                  <ul className="mt-3 space-y-3">
                    {tasks.map((task) => {
                      const doneSteps = task.plan.filter((step) => step.status === "done").length;
                      const evidenceSteps = task.plan.filter((step) => step.evidence);
                      return (
                        <li
                          key={task.id}
                          className="echomind-glass rounded-2xl p-3"
                        >
                          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                            <p className="min-w-0 flex-1 text-sm font-semibold leading-snug text-ink [overflow-wrap:break-word]">
                              {task.instruction}
                            </p>
                            <span
                              className={`shrink-0 rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider ${statusTone(task.status)}`}
                            >
                              {statusLabel(task.status, lang)}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-muted">
                            {STRINGS.steps[lang](doneSteps, task.plan.length)}
                          </p>
                          {task.plan.length > 0 ? (
                            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/10" aria-hidden>
                              <div
                                className="h-full rounded-full bg-gold/80"
                                style={{ width: `${Math.round((doneSteps / task.plan.length) * 100)}%` }}
                              />
                            </div>
                          ) : null}
                          {task.status === "proposed" ? (
                            <div className="mt-2">
                              <p className="text-xs text-gold/90">
                                {STRINGS.needsConfirmation[lang]}
                              </p>
                              <button
                                type="button"
                                disabled={confirmingId === task.id}
                                onClick={() => void handleConfirm(task.id)}
                                className="mt-2 rounded-full bg-gradient-to-r from-gold to-gold-light px-4 py-2 text-sm font-bold text-obsidian transition disabled:opacity-60"
                              >
                                {confirmingId === task.id
                                  ? STRINGS.confirming[lang]
                                  : STRINGS.confirm[lang]}
                              </button>
                            </div>
                          ) : null}
                          {task.result ? (
                            <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                              <span className="font-semibold text-ink">
                                {STRINGS.result[lang]}:{" "}
                              </span>
                              {task.result}
                            </p>
                          ) : null}
                          {evidenceSteps.length > 0 ? (
                            <p className="mt-1 text-xs text-muted">
                              <span className="font-semibold text-ink-soft">
                                {STRINGS.evidence[lang]}:{" "}
                              </span>
                              {evidenceSteps
                                .map((step) => step.evidence)
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </GlassCard>
              </SpotlightCard>
            </div>
          ))}
        </Cascade>
      )}

      {confirmError ? (
        <p role="alert" className="mt-3 text-sm text-red-300">
          {confirmError}
        </p>
      ) : null}
    </>
  );

  if (bare) {
    return <div className="w-full min-w-0 px-4 pb-4">{body}</div>;
  }

  return (
    <section
      aria-label={STRINGS.title[lang]}
      id="echomind-delegated-work"
      className="mt-8 w-full min-w-0"
    >
      {/* No Reveal here (round 3): the heading and the empty state
          used to start at opacity 0 until an IntersectionObserver
          fired — that is the black intermediate scroll state with
          the half-clipped "Delegate" pill. Content is always
          painted now. */}
      <SectionHeading
        eyebrow={STRINGS.eyebrow[lang]}
        title={STRINGS.title[lang]}
        subtitle={STRINGS.subtitle[lang]}
      />

      {body}
    </section>
  );
}
