/**
 * The hub model — one source of truth for every hub surface.
 *
 * The deck's Connected Context card (the home screen) and
 * ConnectionsHub (the Local context drawer) used to carry their own
 * app lists: the drawer only had 5 apps, so Bank, Instagram and
 * YouTube never appeared there even though the connectors exist.
 * Both hubs now render this list — all 8 apps — and load their
 * states from the same real status endpoints.
 *
 * Nothing here is mocked: a state comes from a status endpoint, and
 * an endpoint that cannot be read leaves the app "unknown", which the
 * UI explains as "sign in to see status". Slack and Notion have no
 * connector, so they stay in the honest "coming soon" strip, never as
 * a connection.
 */

import type { BrandIconId } from "./BrandIcons";
import {
  ApiError,
  GOOGLE_CALENDAR_SCOPE,
  GOOGLE_DOCS_SCOPE,
  GOOGLE_DRIVE_SCOPE,
  GOOGLE_GMAIL_SCOPE,
  GOOGLE_SHEETS_SCOPE,
  getBankStatus,
  getGoogleConnectorStatus,
  getInstagramStatus,
  getYouTubeStatus,
  isEndpointMissing,
  startBankConnection,
  startGoogleConnection,
  startInstagramConnection,
  startYouTubeConnection,
} from "@/services/api";

export type HubState =
  | "connected"
  | "not_connected"
  | "needs_setup"
  | "coming_soon"
  | "unknown";

export type HubAppId =
  | "gmail"
  | "calendar"
  | "drive"
  | "docs"
  | "sheets"
  | "bank"
  | "instagram"
  | "youtube";

export type HubConnectKind =
  | "google"
  | "google-drive"
  | "google-docs"
  | "google-sheets"
  | "bank"
  | "instagram"
  | "youtube";

export type HubApp = {
  id: HubAppId;
  /** Official brand SVG icon — never a text placeholder. */
  icon: BrandIconId;
  label: { en: string; fa: string };
  /** What this connection powers inside EchoMind — the "so what?". */
  powers: { en: string; fa: string };
  /** Shown when the state is needs_setup and the missing piece is server-side. */
  setupNote?: { en: string; fa: string };
  /** Which connect flow this app uses; null means no connect action. */
  connect: HubConnectKind | null;
};

export const HUB_APPS: HubApp[] = [
  {
    id: "gmail",
    icon: "gmail",
    label: { en: "Gmail", fa: "جیمیل" },
    powers: {
      en: "Watches your inbox for train delays, refunds and renewals — and turns them into claims and follow-ups.",
      fa: "ایمیل‌های شما را برای تأخیر قطار، بازپرداخت و تمدید زیر نظر می‌گیرد و آن‌ها را به درخواست و پیگیری تبدیل می‌کند.",
    },
    setupNote: {
      en: "Google sign-in needs to be set up on the server first — then connect from here.",
      fa: "اول باید ورود با گوگل روی سرور راه‌اندازی شود — بعد از همین‌جا وصل کنید.",
    },
    connect: "google",
  },
  {
    id: "calendar",
    icon: "calendar",
    label: { en: "Calendar", fa: "تقویم" },
    powers: {
      en: "Knows your journeys and deadlines, so Delay Repay claims and renewals never slip past their date.",
      fa: "سفرها و مهلت‌های شما را می‌داند، تا درخواست تأخیر قطار و تمدیدها از مهلتشان نگذرند.",
    },
    setupNote: {
      en: "Google sign-in needs to be set up on the server first — then connect from here.",
      fa: "اول باید ورود با گوگل روی سرور راه‌اندازی شود — بعد از همین‌جا وصل کنید.",
    },
    connect: "google",
  },
  {
    id: "drive",
    icon: "drive",
    label: { en: "Drive", fa: "درایو" },
    powers: {
      en: "Your tickets, receipts and documents, ready as evidence for claims and case files.",
      fa: "بلیت‌ها، رسیدها و مدارک شما، آماده به‌عنوان مدرک برای درخواست‌ها و پرونده‌ها.",
    },
    setupNote: {
      en: "Google sign-in needs to be set up on the server first — then connect from here.",
      fa: "اول باید ورود با گوگل روی سرور راه‌اندازی شود — بعد از همین‌جا وصل کنید.",
    },
    connect: "google-drive",
  },
  {
    id: "docs",
    icon: "docs",
    label: { en: "Docs", fa: "داکس" },
    powers: {
      en: "Claim letters and consumer-rights case files, drafted from your own evidence.",
      fa: "نامه‌های درخواست و پرونده‌های حقوق مصرف‌کننده، نوشته‌شده از روی مدارک خودتان.",
    },
    setupNote: {
      en: "Google sign-in needs to be set up on the server first — then connect from here.",
      fa: "اول باید ورود با گوگل روی سرور راه‌اندازی شود — بعد از همین‌جا وصل کنید.",
    },
    connect: "google-docs",
  },
  {
    id: "sheets",
    icon: "sheets",
    label: { en: "Sheets", fa: "شیت" },
    powers: {
      en: "Tracks refunds, claims and renewals in one place, so nothing is forgotten.",
      fa: "بازپرداخت‌ها، درخواست‌ها و تمدیدها را در یک جا دنبال می‌کند، تا چیزی فراموش نشود.",
    },
    setupNote: {
      en: "Google sign-in needs to be set up on the server first — then connect from here.",
      fa: "اول باید ورود با گوگل روی سرور راه‌اندازی شود — بعد از همین‌جا وصل کنید.",
    },
    connect: "google-sheets",
  },
  {
    id: "bank",
    icon: "bank",
    label: { en: "Bank", fa: "بانک" },
    powers: {
      en: "Read-only: spots refunds, duplicate charges and renewal payments. EchoMind can never move money.",
      fa: "فقط خواندنی: بازپرداخت‌ها، برداشت‌های تکراری و پرداخت‌های تمدید را پیدا می‌کند. اکومایند هرگز نمی‌تواند پول جابه‌جا کند.",
    },
    setupNote: {
      en: "Needs a TrueLayer account on the server first — then you approve the bank's own consent screen.",
      fa: "اول باید حساب TrueLayer روی سرور راه‌اندازی شود — بعد شما صفحهٔ رضایت خود بانک را تأیید می‌کنید.",
    },
    connect: "bank",
  },
  {
    id: "instagram",
    icon: "instagram",
    label: { en: "Instagram", fa: "اینستاگرام" },
    powers: {
      en: "Your posts and reels, read-only — so EchoMind can help with your content and your channels.",
      fa: "پست‌ها و ریل‌های شما، فقط خواندنی — تا اکومایند در محتوا و کانال‌هایتان به شما کمک کند.",
    },
    setupNote: {
      en: "Needs a Meta app (client id and secret) on the server first.",
      fa: "اول باید یک برنامهٔ متا (شناسه و رمز کاربری) روی سرور راه‌اندازی شود.",
    },
    connect: "instagram",
  },
  {
    id: "youtube",
    icon: "youtube",
    label: { en: "YouTube", fa: "یوتیوب" },
    powers: {
      en: "Your channel and videos, read-only — so EchoMind can help with your channel.",
      fa: "کانال و ویدیوهای شما، فقط خواندنی — تا اکومایند در کانالتان به شما کمک کند.",
    },
    setupNote: {
      en: "Google sign-in needs to be set up on the server first — then connect from here.",
      fa: "اول باید ورود با گوگل روی سرور راه‌اندازی شود — بعد از همین‌جا وصل کنید.",
    },
    connect: "youtube",
  },
];

export const HUB_COMING_SOON: Array<{ icon: BrandIconId; label: { en: string; fa: string } }> = [
  { icon: "slack", label: { en: "Slack", fa: "اسلک" } },
  { icon: "notion", label: { en: "Notion", fa: "نوشن" } },
];

export type HubStates = Record<HubAppId, HubState>;

export function emptyHubStates(): HubStates {
  return {
    gmail: "unknown",
    calendar: "unknown",
    drive: "unknown",
    docs: "unknown",
    sheets: "unknown",
    bank: "unknown",
    instagram: "unknown",
    youtube: "unknown",
  };
}

/** The request failed before it was sent: there is no usable
    session token (the API layer converts the pre-fetch
    AuthSessionError into ApiError code "auth_session"). The UI
    shows the calm sign-in prompt for this — and only for this. */
function isNoSessionError(error: unknown): boolean {
  return error instanceof ApiError && error.code === "auth_session";
}

/** The backend actually answered HTTP 401 to a real token: the
    server rejected the session. This is NOT "signed out" — the UI
    must say the session was rejected and offer sign-out-and-back-in
    + retry, never the sign-in prompt. */
function isServerRejectedError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401 && error.code !== "auth_session";
}

/** Loads every app's state from its real status endpoint.
    `readFailed` is true only when every endpoint failed to answer —
    the UI then says the status could not be read, instead of guessing.
    `outdated` is true when the failures are 404s: the backend is an
    older build without these endpoints (the branch is not merged) —
    the UI then says the connections arrive with the next app update.
    `googleConfigured` is true only when the Google connector is set
    up on the server — the Connect button for Drive/Docs/Sheets must
    not appear before that, or it could only fail with a 503.
    `noSession` vs `serverRejected` are deliberately separate: a
    missing local token is not the same as the server rejecting a
    real JWT, and the UI must never show "sign in" to a user who
    already signed in. `unauthenticated` is kept only as the OR of
    the two, for older callers — new code reads the split flags. */
export async function loadHubStatuses(): Promise<{
  states: HubStates;
  readFailed: boolean;
  outdated: boolean;
  /** Deprecated alias for `noSession || serverRejected` — kept for
      older callers. New code reads `noSession` / `serverRejected`. */
  unauthenticated: boolean;
  /** At least one status endpoint failed pre-fetch: no usable token. */
  noSession: boolean;
  /** At least one status endpoint was answered HTTP 401 by the server. */
  serverRejected: boolean;
  googleConfigured: boolean;
}> {
  const next = emptyHubStates();
  let failures = 0;
  let endpointMissing = false;
  let noSession = false;
  let serverRejected = false;
  let googleConfigured = false;

  // Google — one account, per-scope truth. Base connect grants Gmail +
  // Calendar; Drive/Docs/Sheets are extra scopes requested on demand.
  try {
    const google = await getGoogleConnectorStatus();
    googleConfigured = google.configured;
    if (!google.configured) {
      next.gmail = next.calendar = next.drive = next.docs = next.sheets = "needs_setup";
    } else if (!google.connected) {
      next.gmail = next.calendar = next.drive = next.docs = next.sheets = "not_connected";
    } else {
      next.gmail = google.scopes.includes(GOOGLE_GMAIL_SCOPE) ? "connected" : "not_connected";
      next.calendar = google.scopes.includes(GOOGLE_CALENDAR_SCOPE)
        ? "connected"
        : "not_connected";
      next.drive = google.scopes.includes(GOOGLE_DRIVE_SCOPE) ? "connected" : "needs_setup";
      next.docs = google.scopes.includes(GOOGLE_DOCS_SCOPE) ? "connected" : "needs_setup";
      next.sheets = google.scopes.includes(GOOGLE_SHEETS_SCOPE) ? "connected" : "needs_setup";
    }
  } catch (error) {
    // Not signed in (or the backend is unreachable): stay "unknown".
    failures += 1;
    if (isEndpointMissing(error)) endpointMissing = true;
    if (isNoSessionError(error)) noSession = true;
    if (isServerRejectedError(error)) serverRejected = true;
  }

  try {
    const bank = await getBankStatus();
    next.bank = !bank.configured ? "needs_setup" : bank.connected ? "connected" : "not_connected";
  } catch (error) {
    // keep "unknown"
    failures += 1;
    if (isEndpointMissing(error)) endpointMissing = true;
    if (isNoSessionError(error)) noSession = true;
    if (isServerRejectedError(error)) serverRejected = true;
  }

  try {
    const instagram = await getInstagramStatus();
    next.instagram = !instagram.configured
      ? "needs_setup"
      : instagram.connected
        ? "connected"
        : "not_connected";
  } catch (error) {
    // keep "unknown"
    failures += 1;
    if (isEndpointMissing(error)) endpointMissing = true;
    if (isNoSessionError(error)) noSession = true;
    if (isServerRejectedError(error)) serverRejected = true;
  }

  try {
    const youtube = await getYouTubeStatus();
    next.youtube = !youtube.configured
      ? "needs_setup"
      : youtube.connected
        ? "connected"
        : "not_connected";
  } catch (error) {
    // keep "unknown"
    failures += 1;
    if (isEndpointMissing(error)) endpointMissing = true;
    if (isNoSessionError(error)) noSession = true;
    if (isServerRejectedError(error)) serverRejected = true;
  }

  return {
    states: next,
    readFailed: failures === 4,
    outdated: failures === 4 && endpointMissing,
    unauthenticated: noSession || serverRejected,
    noSession,
    serverRejected,
    googleConfigured,
  };
}

/** Opens the connect flow for one hub app; returns the sign-in URL. */
export async function startHubAppConnection(
  app: HubApp,
): Promise<{ authorization_url: string }> {
  switch (app.connect) {
    case "google":
      return startGoogleConnection("read");
    case "google-drive":
      return startGoogleConnection("read", [GOOGLE_DRIVE_SCOPE]);
    case "google-docs":
      return startGoogleConnection("read", [GOOGLE_DOCS_SCOPE]);
    case "google-sheets":
      return startGoogleConnection("read", [GOOGLE_SHEETS_SCOPE]);
    case "bank":
      return startBankConnection();
    case "instagram":
      return startInstagramConnection();
    case "youtube":
      return startYouTubeConnection();
    default:
      throw new Error("This app has no connect flow.");
  }
}

/** The Connect button is only offered when the tap can actually do
    something: "not connected" for every app, plus Drive/Docs/Sheets
    when only their scope is missing (the scope is requested from the
    already-connected Google account). When the missing piece is
    server-side, the setup note is the truth — no button that can
    only fail. `googleConfigured` gates the Drive/Docs/Sheets button:
    without the Google connector set up on the server, the connect
    flow would only answer 503. */
export function hubAppCanConnect(app: HubApp, state: HubState, googleConfigured: boolean): boolean {
  if (app.connect === null) return false;
  if (state === "connected" || state === "unknown") return false;
  if (state === "not_connected") return true;
  if (app.id === "drive" || app.id === "docs" || app.id === "sheets") {
    return googleConfigured;
  }
  return false;
}
