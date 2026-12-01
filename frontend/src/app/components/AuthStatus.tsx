"use client";

import { Show, SignInButton, UserButton } from "@clerk/react";

import { copy } from "../lib/copy";
import type { Locale } from "../lib/direction";

export default function AuthStatus({ locale = "en" }: { locale?: Locale }) {
  const t = copy[locale];
  if (!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) {
    return (
      <span className="echomind-chip-glass rounded-full px-2.5 py-1.5 text-[11px] font-semibold text-gold">
        {t.authSetup}
      </span>
    );
  }

  return (
    <>
      <Show when="signed-out">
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
