"use client";

import { Show, SignInButton, SignOutButton, UserButton } from "@clerk/react";

import { copy } from "../lib/copy";
import type { Locale } from "../lib/direction";

/** No-Clerk-key path: there is no sign-in provider to open, so the
    placeholder is a real <button> that is disabled — never a dead
    span, and never a fake sign-in. The "Auth setup" chip next to it
    says plainly that sign-in is not configured in this build. */
function AvatarPlaceholder({ label }: { label: string }) {
  return (
    <button
      type="button"
      disabled
      aria-label={label}
      className="echomind-avatar-placeholder flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 disabled:cursor-not-allowed max-[420px]:h-9 max-[420px]:w-9"
    >
      <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden>
        <circle cx="12" cy="8" r="3.5" stroke="currentColor" strokeWidth="1.6" />
        <path d="M5.5 20c1.2-3.2 3.6-4.5 6.5-4.5s5.3 1.3 6.5 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    </button>
  );
}

export default function AuthStatus({ locale = "en" }: { locale?: Locale }) {
  const t = copy[locale];
  if (!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) {
    return (
      <>
        <AvatarPlaceholder label={t.avatarLabel} />
        <span className="echomind-chip-glass rounded-full px-2 py-1.5 text-[11px] font-semibold text-gold">
          {t.authSetup}
        </span>
      </>
    );
  }

  return (
    <>
      <Show when="signed-out">
        {/* Neutral avatar placeholder: opens the same sign-in modal
            as the Sign in button — no fake account, no dead circle. */}
        <SignInButton mode="modal">
          <button
            type="button"
            aria-label={t.signInAction}
            className="echomind-avatar-placeholder flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 max-[420px]:h-9 max-[420px]:w-9"
          >
            <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden>
              <circle cx="12" cy="8" r="3.5" stroke="currentColor" strokeWidth="1.6" />
              <path d="M5.5 20c1.2-3.2 3.6-4.5 6.5-4.5s5.3 1.3 6.5 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </SignInButton>
        <SignInButton mode="modal">
          <button
            type="button"
            className="echomind-send-gradient min-h-11 rounded-full px-3 text-xs font-semibold"
          >
            {t.signInAction}
          </button>
        </SignInButton>
      </Show>
      <Show when="signed-in">
        <UserButton />
      </Show>
    </>
  );
}

/** Rail logout button (desktop icon rail). Only rendered when Clerk
    is configured — without a provider SignOutButton has nothing to
    sign out of. */
export function RailSignOut({ label }: { label: string }) {
  if (!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) return null;
  return (
    <Show when="signed-in">
      <SignOutButton>
        <button
          type="button"
          aria-label={label}
          title={label}
          className="echomind-rail-icon-btn flex h-11 w-11 items-center justify-center rounded-2xl text-muted transition hover:text-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
        >
          <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden>
            <path d="M14 4h-8v16h8M10 12h11M18 8l3 4-3 4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </SignOutButton>
    </Show>
  );
}
