"use client";

/**
 * ActionRadarCard — card 2 of the cascading deck.
 *
 * The radar is the home surface for the Life Graph's open work: three
 * embossed metric tiles (Overdue, Due Soon, Pending) and three tactile
 * action pills (+ Deadline, + Promise, Check Inbox). The handlers used
 * to live only in the drawer-only LifeSummaryCard; they are hoisted
 * here so the owner can act from the home screen. The snapshot itself
 * is NOT re-fetched here — it arrives as a prop from the page, which
 * loads it once (getLifeSnapshot) and shares it with the drawer.
 *
 * "Pending" is ALL open items: open obligations (open / due_soon /
 * overdue) plus open promises — the owner's decision, not a subset.
 *
 * Metric values come only from the real snapshot. Signed out, the
 * snapshot is null and the card shows an honest empty state — never
 * a fake 0.
 *
 * Bilingual EN/FA. Copy is the app's real localised copy: tile and
 * pill labels are the same strings LifeSummaryCard used.
 */

import { useState } from "react";

export type RadarFilter = "all" | "overdue" | "due_soon" | "pending";

import {
  ApiError,
  confirmAction,
  createLifeObligation,
  createLifePromise,
  dismissDetectionProposal,
  proposeAction,
  scanInboxForDeadlines,
  type DetectionProposal,
  type LifeSnapshot,
} from "@/services/api";
import { copy } from "../lib/copy";
import { SignInPrompt } from "./Glass";
import type { Locale } from "../lib/direction";

const fieldClass =
  "w-full rounded-2xl border border-white/[0.09] bg-white/[0.06] px-3 py-2.5 text-[16px] text-ink";

export default function ActionRadarCard({
  locale,
  snapshot,
  onChanged,
  filter = "all",
  onFilterChange,
}: {
  locale: Locale;
  /** Life Graph snapshot, loaded once by the page. Null = signed out. */
  snapshot: LifeSnapshot | null;
  onChanged: () => Promise<void>;
  /** Which open items the list below shows. Owned by the page so
      the header filter pill and this card filter the same data. */
  filter?: RadarFilter;
  onFilterChange?: (filter: RadarFilter) => void;
}) {
  const t = copy[locale];
  const [mode, setMode] = useState<"idle" | "obligation" | "promise">("idle");
  const [title, setTitle] = useState("");
  const [counterparty, setCounterparty] = useState("");
  const [promise, setPromise] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposals, setProposals] = useState<DetectionProposal[]>([]);
  const [scanState, setScanState] = useState<"idle" | "scanning" | "done">("idle");
  const [scanError, setScanError] = useState<string | null>(null);

  /* Signed out: an honest empty state, not a fake 0. The tiles and
     pills need a real snapshot; without one there is nothing to count
     and no action that could succeed. */
  if (!snapshot) {
    return (
      <div className="px-4 pb-4">
        <SignInPrompt locale={locale} message={t.radarEmpty} />
      </div>
    );
  }

  const overdue = snapshot.obligations.filter((item) => item.status === "overdue").length;
  const dueSoon = snapshot.obligations.filter((item) => item.status === "due_soon").length;
  /* Pending = ALL open items: every obligation that is not completed
     or cancelled, plus every open promise. */
  const pending =
    snapshot.obligations.filter(
      (item) => item.status === "open" || item.status === "due_soon" || item.status === "overdue",
    ).length + snapshot.promises.filter((item) => item.status === "open").length;

  const resetForm = () => {
    setMode("idle");
    setTitle("");
    setCounterparty("");
    setPromise("");
    setDueDate("");
    setError(null);
  };

  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
      await onChanged();
      resetForm();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : locale === "fa" ? "ذخیره نشد." : "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  const scanInbox = async () => {
    setScanState("scanning");
    setScanError(null);
    try {
      const result = await scanInboxForDeadlines();
      setProposals(result.proposals.filter((item) => item.status === "new"));
      setScanState("done");
    } catch (cause) {
      setScanState("idle");
      if (cause instanceof ApiError && cause.status === 409) {
        setScanError(locale === "fa" ? "اول گوگل را وصل کنید." : "Connect Google first.");
      } else if (cause instanceof ApiError && cause.status === 503) {
        setScanError(locale === "fa" ? "اتصال گوگل تنظیم نشده." : "Google connection is not set up.");
      } else {
        setScanError(
          cause instanceof ApiError
            ? cause.message
            : locale === "fa"
              ? "بررسی صندوق ناموفق بود."
              : "Inbox check failed.",
        );
      }
    }
  };

  const acceptProposal = async (proposal: DetectionProposal) => {
    setBusy(true);
    setScanError(null);
    try {
      const parameters =
        proposal.target === "promise"
          ? {
              counterparty: proposal.counterparty ?? "",
              promise: proposal.promise_text ?? proposal.title,
              due_date: proposal.due_date ?? null,
              evidence_ids: [proposal.evidence_message_id],
            }
          : {
              title: proposal.title,
              due_date: proposal.due_date ?? null,
              source: "gmail",
              notes: proposal.notes ?? proposal.reason,
              evidence_ids: [proposal.evidence_message_id],
            };
      const action = await proposeAction({
        tool: proposal.target === "promise" ? "life.create_promise" : "life.create_obligation",
        summary: proposal.title,
        parameters,
        evidence_ids: [proposal.evidence_message_id],
        idempotency_key: proposal.id,
      });
      await confirmAction(action.id);
      setProposals((rows) => rows.filter((item) => item.id !== proposal.id));
      await onChanged();
    } catch (cause) {
      setScanError(
        cause instanceof ApiError ? cause.message : locale === "fa" ? "ثبت نشد." : "Could not save.",
      );
    } finally {
      setBusy(false);
    }
  };

  const dismissProposal = async (proposal: DetectionProposal) => {
    setBusy(true);
    try {
      await dismissDetectionProposal(proposal.id);
      setProposals((rows) => rows.filter((item) => item.id !== proposal.id));
    } catch (cause) {
      setScanError(
        cause instanceof ApiError ? cause.message : locale === "fa" ? "رد نشد." : "Could not dismiss.",
      );
    } finally {
      setBusy(false);
    }
  };

  /* The filtered open-item list: real obligations + promises from
     the snapshot, nothing invented. "All" and "Pending" both show
     every open item; Overdue / Due soon narrow to that status. */
  type RadarItem = { id: string; kind: "obligation" | "promise"; title: string; due?: string | null };
  const openItems: RadarItem[] = [
    ...snapshot.obligations
      .filter((item) => item.status === "open" || item.status === "due_soon" || item.status === "overdue")
      .map((item) => ({ id: item.id, kind: "obligation" as const, title: item.title, due: item.due_date })),
    ...snapshot.promises
      .filter((item) => item.status === "open")
      .map((item) => ({
        id: item.id,
        kind: "promise" as const,
        title: `${item.counterparty}: ${item.promise}`,
        due: item.due_date,
      })),
  ];
  const filteredItems =
    filter === "overdue"
      ? openItems.filter(
          (item) =>
            item.kind === "obligation" &&
            snapshot.obligations.find((o) => o.id === item.id)?.status === "overdue",
        )
      : filter === "due_soon"
        ? openItems.filter(
            (item) =>
              item.kind === "obligation" &&
              snapshot.obligations.find((o) => o.id === item.id)?.status === "due_soon",
          )
        : openItems;

  const filterOptions: Array<{ id: RadarFilter; label: string }> = [
    { id: "all", label: t.filterAll },
    { id: "overdue", label: t.filterOverdue },
    { id: "due_soon", label: t.filterDueSoon },
    { id: "pending", label: t.filterPending },
  ];

  return (
    <div className="px-4 pb-4">
      {/* Filter — the same control the header pill cycles. Tapping a
          count tile filters too. */}
      <div className="mb-2.5 flex flex-wrap items-center gap-1.5" role="group" aria-label={t.filterLabel}>
        <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted [dir='rtl']:tracking-normal">
          {t.filterLabel}
        </span>
        {filterOptions.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={filter === option.id}
            onClick={() => onFilterChange?.(option.id)}
            className={`min-h-8 rounded-full px-3 text-[11px] font-semibold ${
              filter === option.id
                ? "bg-gold text-obsidian"
                : "echomind-embossed text-ink-soft"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => onFilterChange?.("overdue")}
          aria-pressed={filter === "overdue"}
          aria-label={`${locale === "fa" ? "عقب‌افتاده" : "Overdue"}: ${overdue}`}
          className="echomind-embossed echomind-radar-tile echomind-radar-tile-red rounded-2xl p-3 text-start"
        >
          <p className="echomind-num-mono text-xl leading-none text-red-300">{overdue}</p>
          <p className="mt-1.5 text-[11px] leading-tight text-muted">
            {locale === "fa" ? "عقب‌افتاده" : "Overdue"}
          </p>
        </button>
        <button
          type="button"
          onClick={() => onFilterChange?.("due_soon")}
          aria-pressed={filter === "due_soon"}
          aria-label={`${locale === "fa" ? "نزدیک" : "Due soon"}: ${dueSoon}`}
          className="echomind-embossed echomind-radar-tile echomind-radar-tile-amber rounded-2xl p-3 text-start"
        >
          <p className="echomind-num-mono text-xl leading-none text-gold">{dueSoon}</p>
          <p className="mt-1.5 text-[11px] leading-tight text-muted">
            {locale === "fa" ? "نزدیک" : "Due soon"}
          </p>
        </button>
        <button
          type="button"
          onClick={() => onFilterChange?.("pending")}
          aria-pressed={filter === "pending"}
          aria-label={`${t.deckPending}: ${pending}`}
          className="echomind-embossed echomind-radar-tile echomind-radar-tile-gold rounded-2xl p-3 text-start"
        >
          <p className="echomind-num-mono text-xl leading-none text-gold">{pending}</p>
          <p className="mt-1.5 text-[11px] leading-tight text-muted">{t.deckPending}</p>
        </button>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="echomind-embossed min-h-9 rounded-full px-3.5 text-[11px] font-semibold text-gold"
          onClick={() => {
            setMode("obligation");
            setError(null);
          }}
        >
          {locale === "fa" ? "+ مهلت" : "+ Deadline"}
        </button>
        <button
          type="button"
          className="echomind-embossed min-h-9 rounded-full px-3.5 text-[11px] font-semibold text-gold"
          onClick={() => {
            setMode("promise");
            setError(null);
          }}
        >
          {locale === "fa" ? "+ قول" : "+ Promise"}
        </button>
        <button
          type="button"
          className="echomind-embossed min-h-9 rounded-full px-3.5 text-[11px] font-semibold text-emerald-100"
          disabled={scanState === "scanning"}
          onClick={() => void scanInbox()}
        >
          {scanState === "scanning"
            ? locale === "fa"
              ? "در حال بررسی…"
              : "Checking…"
            : locale === "fa"
              ? "بررسی صندوق"
              : "Check inbox"}
        </button>
      </div>

      {/* Filtered open items — the filter's real output. */}
      <div className="mt-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted [dir='rtl']:tracking-normal">
          {t.radarItemsTitle}
        </p>
        {filteredItems.length === 0 ? (
          <p className="mt-1.5 text-xs text-muted">{t.radarNoItems}</p>
        ) : (
          <ul className="mt-1.5 space-y-1.5">
            {filteredItems.slice(0, 6).map((item) => (
              <li key={item.id} className="flex min-w-0 items-center gap-2 rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 py-2">
                <span className="shrink-0 rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-semibold text-gold">
                  {item.kind === "promise" ? t.radarItemPromise : t.radarItemObligation}
                </span>
                <span className="min-w-0 flex-1 truncate text-xs text-ink-soft">{item.title}</span>
                {item.due ? <span className="shrink-0 font-mono text-[11px] text-muted">{item.due}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </div>

      {scanState === "done" ? (
        <div className="mt-3 space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-300/80">
            {locale === "fa" ? "از صندوق پیدا شد" : "Found in your inbox"}
          </p>
          {proposals.length === 0 ? (
            <p className="text-xs text-muted">
              {locale === "fa"
                ? "در ۳۰ روز گذشته مهلت تازه‌ای پیدا نشد."
                : "No new deadlines found in the last 30 days."}
            </p>
          ) : (
            proposals.map((item) => (
              <div key={item.id} className="rounded-xl border border-white/[0.09] px-3 py-2">
                <p className="text-xs font-medium text-ink-soft">{item.title}</p>
                <p className="mt-0.5 text-[11px] text-muted">{item.reason}</p>
                <p className="mt-0.5 text-[11px] text-muted">
                  {item.evidence_sender}
                  {item.due_date ? ` · ${item.due_date}` : ""}
                  {item.due_date_estimated ? (locale === "fa" ? " (تخمینی)" : " (estimated)") : ""}
                </p>
                <div className="mt-1.5 flex gap-3">
                  <button
                    type="button"
                    disabled={busy}
                    className="text-[11px] font-semibold text-emerald-300 disabled:opacity-50"
                    onClick={() => void acceptProposal(item)}
                  >
                    {locale === "fa" ? "اضافه کن" : "Add"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className="text-[11px] font-semibold text-muted disabled:opacity-50"
                    onClick={() => void dismissProposal(item)}
                  >
                    {locale === "fa" ? "رد کن" : "Dismiss"}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : null}

      {scanError ? (
        <p role="alert" className="mt-2 text-xs text-red-300">
          {scanError}
        </p>
      ) : null}

      {mode === "obligation" ? (
        <div className="mt-3 space-y-2 rounded-2xl border border-white/[0.09] p-3">
          <input
            className={fieldClass}
            value={title}
            placeholder={locale === "fa" ? "چه کاری باید انجام شود؟" : "What needs to be done?"}
            onChange={(event) => setTitle(event.target.value)}
          />
          <input
            className={fieldClass}
            type="date"
            value={dueDate}
            onChange={(event) => setDueDate(event.target.value)}
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy || !title.trim()}
              className="min-h-10 rounded-full bg-gold px-4 text-xs font-semibold text-obsidian disabled:opacity-50"
              onClick={() =>
                void run(() =>
                  createLifeObligation({
                    title: title.trim(),
                    due_date: dueDate || null,
                    source: "user",
                  }),
                )
              }
            >
              {locale === "fa" ? "ثبت مهلت" : "Save deadline"}
            </button>
            <button
              type="button"
              disabled={busy}
              className="min-h-10 rounded-full border border-white/[0.09] px-4 text-xs font-semibold text-ink-soft"
              onClick={resetForm}
            >
              {locale === "fa" ? "لغو" : "Cancel"}
            </button>
          </div>
        </div>
      ) : null}

      {mode === "promise" ? (
        <div className="mt-3 space-y-2 rounded-2xl border border-white/[0.09] p-3">
          <input
            className={fieldClass}
            value={counterparty}
            placeholder={locale === "fa" ? "چه کسی / چه شرکتی؟" : "Who made the promise?"}
            onChange={(event) => setCounterparty(event.target.value)}
          />
          <textarea
            className={fieldClass}
            value={promise}
            rows={3}
            placeholder={locale === "fa" ? "چه قولی داده شد؟" : "What was promised?"}
            onChange={(event) => setPromise(event.target.value)}
          />
          <input
            className={fieldClass}
            type="date"
            value={dueDate}
            onChange={(event) => setDueDate(event.target.value)}
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy || !counterparty.trim() || !promise.trim()}
              className="min-h-10 rounded-full bg-gold px-4 text-xs font-semibold text-obsidian disabled:opacity-50"
              onClick={() =>
                void run(() =>
                  createLifePromise({
                    counterparty: counterparty.trim(),
                    promise: promise.trim(),
                    due_date: dueDate || null,
                  }),
                )
              }
            >
              {locale === "fa" ? "ثبت قول" : "Save promise"}
            </button>
            <button
              type="button"
              disabled={busy}
              className="min-h-10 rounded-full border border-white/[0.09] px-4 text-xs font-semibold text-ink-soft"
              onClick={resetForm}
            >
              {locale === "fa" ? "لغو" : "Cancel"}
            </button>
          </div>
        </div>
      ) : null}

      {error ? <p role="alert" className="mt-2 text-xs text-red-300">{error}</p> : null}
    </div>
  );
}
