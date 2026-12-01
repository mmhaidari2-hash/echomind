"use client";

/**
 * LifeSummaryCard — the drawer-only life summary (Local context
 * drawer). The home surface for the same data is the deck's Action
 * Radar card: the + Deadline / + Promise / Check Inbox pills and
 * their forms were hoisted there, so this card keeps only the
 * brief, the outcomes, and the obligations/promises lists with
 * their verify / follow-up actions. The snapshot still arrives as
 * a prop from the page — loaded once, never re-fetched here.
 */

import { useEffect, useState } from "react";

import {
  ApiError,
  confirmAction,
  draftPromiseFollowup,
  getMorningBrief,
  getPendingOutcomes,
  proposeAction,
  updateLifeObligationStatus,
  updateLifePromiseStatus,
  verifyOutcome,
  type FollowupDraftResponse,
  type LifeSnapshot,
  type MorningBrief,
  type OutcomeItem,
  type VerificationResult,
} from "@/services/api";
import type { Locale } from "../lib/direction";

const fieldClass =
  "w-full rounded-2xl border border-white/[0.09] bg-white/[0.06] px-3 py-2.5 text-[16px] text-ink";

export default function LifeSummaryCard({
  locale,
  snapshot,
  onChanged,
}: {
  locale: Locale;
  snapshot: LifeSnapshot | null;
  onChanged: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<OutcomeItem[] | null>(null);
  const [brief, setBrief] = useState<MorningBrief | null>(null);
  const [followup, setFollowup] = useState<Record<string, FollowupDraftResponse>>({});
  const [followupTo, setFollowupTo] = useState<Record<string, string>>({});
  const [verifications, setVerifications] = useState<Record<string, VerificationResult>>({});

  useEffect(() => {
    let cancelled = false;
    void getMorningBrief(locale)
      .then((rows) => {
        if (!cancelled) setBrief(rows);
      })
      .catch(() => {
        if (!cancelled) setBrief(null);
      });
    return () => {
      cancelled = true;
    };
  }, [locale]);

  useEffect(() => {
    let cancelled = false;
    void getPendingOutcomes()
      .then((rows) => {
        if (!cancelled) setOutcomes(rows);
      })
      .catch(() => {
        if (!cancelled) setOutcomes(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!snapshot) return null;

  const overdue = snapshot.obligations.filter((item) => item.status === "overdue").length;
  const dueSoon = snapshot.obligations.filter((item) => item.status === "due_soon").length;
  const openPromises = snapshot.promises.filter((item) => item.status === "open").length;

  const refreshOutcomes = async () => {
    try {
      setOutcomes(await getPendingOutcomes());
    } catch {
      setOutcomes(null);
    }
  };

  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
      await onChanged();
      await refreshOutcomes();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : locale === "fa" ? "ذخیره نشد." : "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  const loadFollowup = async (promiseId: string) => {
    setBusy(true);
    setError(null);
    try {
      const draft = await draftPromiseFollowup(promiseId, "chase", { locale });
      setFollowup((rows) => ({ ...rows, [promiseId]: draft }));
      setFollowupTo((rows) => ({ ...rows, [promiseId]: draft.draft.to }));
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : locale === "fa" ? "پیش‌نویس ساخته نشد." : "Could not draft the follow-up.");
    } finally {
      setBusy(false);
    }
  };

  const sendFollowup = async (promiseId: string) => {
    const draft = followup[promiseId];
    if (!draft) return;
    const to = (followupTo[promiseId] ?? "").trim();
    if (!to) {
      setError(locale === "fa" ? "گیرنده را وارد کنید." : "Add the recipient first.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const action = await proposeAction({
        tool: "gmail.send",
        summary: draft.draft.subject,
        parameters: { to, subject: draft.draft.subject, body: draft.draft.body },
        evidence_ids: draft.authority_proposal.evidence_ids ?? [],
        idempotency_key: draft.authority_proposal.idempotency_key,
      });
      await confirmAction(action.id);
      setFollowup((rows) => {
        const next = { ...rows };
        delete next[promiseId];
        return next;
      });
      await onChanged();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : locale === "fa" ? "ارسال نشد." : "Could not send.");
    } finally {
      setBusy(false);
    }
  };

  const verifyRecord = async (kind: "obligation" | "promise", sourceId: string) => {
    setBusy(true);
    try {
      const result = await verifyOutcome(kind, sourceId);
      setVerifications((rows) => ({ ...rows, [sourceId]: result }));
    } catch {
      // Verification needs Gmail; a failure leaves the row unchanged and
      // the brief/outcomes still show the record as open.
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="echomind-glass rounded-[1.4rem] border border-white/[0.09] bg-white/[0.03] p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold/80">
          {locale === "fa" ? "زندگی من" : "My life"}
        </p>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <div className="rounded-2xl border border-rose-500/20 bg-red-500/10 p-3">
          <p className="text-xl font-semibold text-red-300">{overdue}</p>
          <p className="mt-1 text-[11px] text-muted">{locale === "fa" ? "عقب‌افتاده" : "Overdue"}</p>
        </div>
        <div className="rounded-2xl border border-amber-500/20 bg-amber-400/100/10 p-3">
          <p className="text-xl font-semibold text-gold">{dueSoon}</p>
          <p className="mt-1 text-[11px] text-muted">{locale === "fa" ? "نزدیک" : "Due soon"}</p>
        </div>
        <div className="rounded-2xl border border-gold/40 bg-gold/10 p-3">
          <p className="text-xl font-semibold text-gold">{openPromises}</p>
          <p className="mt-1 text-[11px] text-muted">{locale === "fa" ? "قول باز" : "Promises"}</p>
        </div>
      </div>

      {brief && brief.items.length ? (
        <div className="mt-3 space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold/80">
            {locale === "fa" ? "امروز" : "Today"}
          </p>
          {brief.items.slice(0, 3).map((item) => (
            <div key={`${item.kind}-${item.title}`} className="rounded-xl border border-gold/40 bg-gold/10 px-3 py-2">
              <p className="text-xs font-medium text-ink-soft">{item.title}</p>
              <p className="mt-0.5 text-[11px] text-muted">
                {item.reason}
                {item.due_date ? ` · ${item.due_date}` : ""}
              </p>
            </div>
          ))}
        </div>
      ) : null}

      {outcomes && outcomes.length ? (
        <div className="mt-3 space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold/80">
            {locale === "fa" ? "نیاز به پیگیری" : "Needs follow-up"}
          </p>
          {outcomes.slice(0, 5).map((item) => (
            <div key={item.id} className="rounded-xl border border-amber-500/20 bg-amber-400/100/5 px-3 py-2">
              <p className="text-xs font-medium text-ink-soft">{item.title}</p>
              <p className="mt-0.5 text-[11px] text-muted">
                {item.reason}
                {item.due_date ? ` · ${item.due_date}` : ""}
              </p>
            </div>
          ))}
        </div>
      ) : null}

      {error ? <p role="alert" className="mt-2 text-xs text-red-300">{error}</p> : null}

      {snapshot.obligations.length || snapshot.promises.length ? (
        <div className="mt-3 space-y-2">
          {snapshot.obligations.slice(0, 5).map((item) => (
            <div key={item.id} className="rounded-xl border border-white/[0.09] px-3 py-2">
              <p className="text-xs font-medium text-ink-soft">{item.title}</p>
              <div className="mt-1 flex items-center justify-between gap-2">
                <p className="text-[11px] text-muted">
                  {item.status.replace("_", " ")}
                  {item.due_date ? ` · ${item.due_date}` : ""}
                  {verifications[item.id]
                    ? ` · ${
                        verifications[item.id].status === "verified"
                          ? locale === "fa"
                            ? "تأیید شد"
                            : "verified"
                          : verifications[item.id].status === "failed"
                            ? locale === "fa"
                              ? "نشد"
                              : "did not happen"
                            : locale === "fa"
                              ? "در انتظار"
                              : "awaiting"
                      }`
                    : ""}
                </p>
                <div className="flex gap-3">
                  <button
                    type="button"
                    disabled={busy}
                    className="text-[11px] font-semibold text-gold disabled:opacity-50"
                    onClick={() => void verifyRecord("obligation", item.id)}
                  >
                    {locale === "fa" ? "بررسی" : "Verify"}
                  </button>
                  {item.status !== "completed" && item.status !== "cancelled" ? (
                    <button
                      type="button"
                      disabled={busy}
                      className="text-[11px] font-semibold text-emerald-300 disabled:opacity-50"
                      onClick={() => void run(() => updateLifeObligationStatus(item.id, "completed"))}
                    >
                      {locale === "fa" ? "انجام شد" : "Done"}
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          ))}
          {snapshot.promises.slice(0, 5).map((item) => (
            <div key={item.id} className="rounded-xl border border-white/[0.09] px-3 py-2">
              <p className="text-xs font-medium text-ink-soft">{item.counterparty}</p>
              <p className="mt-0.5 line-clamp-2 text-[11px] text-muted">{item.promise}</p>
              {item.status === "open" ? (
                <div className="mt-1.5 flex gap-3">
                  <button
                    type="button"
                    disabled={busy}
                    className="text-[11px] font-semibold text-emerald-300 disabled:opacity-50"
                    onClick={() => void run(() => updateLifePromiseStatus(item.id, "kept"))}
                  >
                    {locale === "fa" ? "عمل شد" : "Kept"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className="text-[11px] font-semibold text-red-300 disabled:opacity-50"
                    onClick={() => void run(() => updateLifePromiseStatus(item.id, "broken"))}
                  >
                    {locale === "fa" ? "عمل نشد" : "Broken"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className="text-[11px] font-semibold text-gold disabled:opacity-50"
                    onClick={() => void loadFollowup(item.id)}
                  >
                    {locale === "fa" ? "پیگیری" : "Follow up"}
                  </button>
                </div>
              ) : null}
              {followup[item.id] ? (
                <div className="mt-2 space-y-2 rounded-xl border border-white/[0.09] p-2">
                  <input
                    className={fieldClass}
                    value={followupTo[item.id] ?? ""}
                    placeholder={locale === "fa" ? "ایمیل گیرنده" : "Recipient email"}
                    onChange={(event) =>
                      setFollowupTo((rows) => ({ ...rows, [item.id]: event.target.value }))
                    }
                  />
                  <p className="text-[11px] text-muted">{followup[item.id].draft.subject}</p>
                  <p className="whitespace-pre-wrap text-[11px] leading-relaxed text-muted">
                    {followup[item.id].draft.body}
                  </p>
                  <div className="flex gap-3">
                    <button
                      type="button"
                      disabled={busy || !(followupTo[item.id] ?? "").trim()}
                      className="text-[11px] font-semibold text-emerald-300 disabled:opacity-50"
                      onClick={() => void sendFollowup(item.id)}
                    >
                      {locale === "fa" ? "ارسال" : "Send"}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      className="text-[11px] font-semibold text-muted disabled:opacity-50"
                      onClick={() =>
                        setFollowup((rows) => {
                          const next = { ...rows };
                          delete next[item.id];
                          return next;
                        })
                      }
                    >
                      {locale === "fa" ? "لغو" : "Cancel"}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted">
          {locale === "fa" ? "هنوز مهلت یا قولی ثبت نشده." : "No obligations or promises yet."}
        </p>
      )}
    </section>
  );
}
