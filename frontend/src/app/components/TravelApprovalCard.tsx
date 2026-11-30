"use client";

import { travelText } from "../lib/travelCopy";
import type { Locale } from "../lib/direction";
import type { TravelQuote } from "@/services/api";

type TravelEstimateCardProps = {
  locale: Locale;
  quote: TravelQuote;
};

function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(0)}`;
  }
}

/**
 * An ESTIMATE card, not a booking card. EchoMind has no travel provider
 * connected, so there is no Confirm button: no trip can be booked from
 * here, and the card says so plainly.
 */
export default function TravelApprovalCard({ locale, quote }: TravelEstimateCardProps) {
  const t = travelText(locale);

  return (
    <article className="relative w-full max-w-lg self-start rounded-[1.6rem] border border-gold/40 bg-white/[0.03] p-4 shadow-lift">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold/80">
          {t.estimate}
        </p>
        <span className="rounded-full border border-white/[0.09] px-2.5 py-1 text-[11px] text-ink-soft">
          {t.services[quote.service_type]}
        </span>
      </div>

      <h3 className="mt-2 text-xl font-semibold tracking-tight text-ink">
        {quote.destination}
        {quote.origin ? (
          <span className="ms-2 text-sm font-normal text-muted">
            ← {quote.origin}
          </span>
        ) : null}
      </h3>
      <p className="mt-1 text-sm text-muted">{quote.summary}</p>

      <dl className="mt-4 grid gap-3">
        {quote.hotel ? (
          <div className="rounded-2xl border border-white/[0.09] bg-white/[0.05] px-3 py-2.5">
            <dt className="text-[11px] uppercase tracking-[0.16em] text-muted">{t.hotel}</dt>
            <dd className="mt-1 text-sm text-ink">
              {quote.hotel.name}
              <span className="ms-2 text-muted">
                {quote.hotel.nights} {t.nights}
              </span>
            </dd>
          </div>
        ) : null}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-white/[0.09] bg-white/[0.05] px-3 py-2.5">
            <dt className="text-[11px] uppercase tracking-[0.16em] text-muted">{t.arrival}</dt>
            <dd className="mt-1 text-sm text-ink">{quote.estimated_arrival}</dd>
          </div>
          <div className="rounded-2xl border border-white/[0.09] bg-white/[0.05] px-3 py-2.5">
            <dt className="text-[11px] uppercase tracking-[0.16em] text-muted">{t.price}</dt>
            <dd className="mt-1 text-sm font-semibold text-gold">
              {money(quote.pricing.total, quote.pricing.currency)}
            </dd>
          </div>
        </div>
      </dl>

      <p className="mt-4 rounded-2xl border border-white/[0.09] bg-white/[0.05] px-3 py-2.5 text-xs leading-relaxed text-muted">
        {quote.estimate_note}
      </p>
    </article>
  );
}
