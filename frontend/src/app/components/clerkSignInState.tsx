"use client";

import { useAuth } from "@clerk/react";
import type { ReactNode } from "react";

/**
 * Real Clerk sign-in state, shared by the hub surfaces.
 *
 * `useAuth()` throws when there is no ClerkProvider — and ClerkRoot
 * renders children WITHOUT a provider when the build has no
 * publishable key. So this gate component is the only place that
 * calls `useAuth()`, and it is only rendered when a key is present.
 * Callers render it conditionally and fall back to
 * `{ configured: false, isLoaded: true, isSignedIn: false }` when
 * there is no Clerk key — never a thrown hook, never a guessed
 * sign-in state.
 */
export type ClerkSignInState = {
  /** False when the build has no NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY. */
  configured: boolean;
  /** Clerk's own loading flag — false only while it is still resolving. */
  isLoaded: boolean;
  isSignedIn: boolean;
};

export function ClerkSignInState({
  children,
}: {
  children: (state: ClerkSignInState) => ReactNode;
}) {
  const { isLoaded, isSignedIn } = useAuth();
  return <>{children({ configured: true, isLoaded, isSignedIn: isSignedIn ?? false })}</>;
}

/** True when this build has a Clerk publishable key to load. */
export function clerkConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
}

/** The no-Clerk fallback state: loaded, signed out, unconfigured. */
export const NO_CLERK_STATE: ClerkSignInState = {
  configured: false,
  isLoaded: true,
  isSignedIn: false,
};
