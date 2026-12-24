"use client";

import { useEffect, useRef, useState } from "react";

import CascadingDeck, {
  ConnectedContextBody,
  DeckGrip,
  QuickToolsBody,
} from "./components/CascadingDeck";
import ActionRadarCard, { type RadarFilter } from "./components/ActionRadarCard";
import DesktopRail from "./components/DesktopRail";
import DelegatedWork from "./components/DelegatedWork";
import CommandBrief from "./components/CommandBrief";
import { AuroraBackground, GlassPill } from "./components/Glass";
import type { ContextWorkflow } from "./components/ActiveContextBar";
import AssistantReply from "./components/AssistantReply";
import AuthStatus from "./components/AuthStatus";
import ChatInput from "./components/ChatInput";
import ContextDrawer from "./components/ContextDrawer";
import ContextualSuggestions, {
  buildSuggestions,
} from "./components/ContextualSuggestions";
import DelayRepayWizard from "./components/DelayRepayWizard";
import ConsumerRightsWizard from "./components/ConsumerRightsWizard";
import DocumentUpload from "./components/DocumentUpload";
import OverdraftShieldWizard from "./components/OverdraftShieldWizard";
import TravelApprovalCard from "./components/TravelApprovalCard";
import { copy, type IntentId } from "./lib/copy";
import { travelText } from "./lib/travelCopy";
import { isBookableTravelIntent, parseTravelIntent } from "./lib/travelIntent";
import {
  OPEN_APP_TARGETS,
  matchOpenAppCommand,
  normalizeCommandText,
  openAppReplyLocale,
  parseClarifyAnswer,
  type OpenAppId,
} from "./lib/openAppCommand";
import { parseUndoCommand } from "./lib/undoCommand";
import {
  createActionLog,
  type ActionRecord,
} from "./lib/actionLog";
import { createProductionActionLogStorage } from "@/services/actionLogStorage";
import {
  cannotUndoReceipt,
  performUndo,
  resolveUndo,
  undoOfferReceipt,
} from "./lib/undoWindow";
import { assertActionResult } from "./lib/actionResult";
import {
  formatCalendarReply,
  parseCalendarCommand,
} from "./lib/calendarCommand";
import {
  detectTextDirection,
  localeDir,
  type Locale,
} from "./lib/direction";
import { useAppViewport } from "./hooks/useAppViewport";
import { useAssistantMemory } from "./hooks/useAssistantMemory";
import {
  loadConversationId,
  loadThread,
  saveConversationId,
  saveThread,
} from "./lib/session";
import {
  loadBalance,
  loadWatches,
  saveBalance,
  saveWatches,
  upsertWatch,
  withLocale,
} from "./lib/tracking";
import {
  ApiError,
  evaluateAlerts,
  getHealth,
  getConversation,
  getGmailCleanupPreview,
  getMemoryProfile,
  getLifeSnapshot,
  isAuthError,
  isEndpointMissing,
  parseDocumentFile,
  proposeAction,
  confirmAction,
  cancelAction,
  saveContextTags,
  savePreferences,
  sendChat,
  streamChat,
  quoteTravelIntent,
  type ActionProposal,
  type AlertBundle,
  type TravelQuote,
  type ConsumerRightsPrefill,
  type DelayRepayPrefill,
  type DocumentParseResponse,
  type OverdraftPrefill,
  type PillarId,
  type UserPreferences,
  type LifeSnapshot,
  type WatchPayload,
} from "@/services/api";
import { isPhoneOnline, onPhoneNetworkChange } from "@/services/network";
import { getAppLauncher } from "@/services/appLauncher";
import { getCalendarService } from "@/services/calendarService";

type ThreadMessage = {
  id: string;
  role: "user" | "assistant" | "error";
  text: string;
  title?: string;
  steps?: string[];
  pillar?: PillarId;
  pending?: boolean;
  travelQuote?: TravelQuote;
};

type Surface = "home" | "delay" | "rights" | "shield" | "scan" | "travel" | "log";

const LOCALE_KEY = "echomind.locale";

function isGmailCleanupCommand(text: string): boolean {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return false;
  const mentionsMail = /\b(gmail|email|emails|mail)\b/i.test(normalized) || /ایمیل/.test(normalized);
  const asksCleanup =
    /\b(delete|remove|trash|clean|cleanup|clear)\b/i.test(normalized) ||
    /(پاک|حذف|تمیز|خالی)/.test(normalized);
  return mentionsMail && asksCleanup;
}

function workflowFromSurface(surface: Surface): ContextWorkflow {
  if (surface === "delay") return "delay_repay";
  if (surface === "rights") return "consumer_rights";
  if (surface === "shield") return "overdraft_shield";
  if (surface === "scan") return "scan";
  if (surface === "travel") return "travel";
  return "idle";
}

async function pingHealth(): Promise<boolean> {
  try {
    const body = await getHealth();
    return body.status === "healthy";
  } catch {
    return false;
  }
}

/** Always-answer (round 3): map any chat failure to a visible
    assistant reply in the user's language that names the cause —
    never silence, never a blank space, never a raw "Request failed
    (404)". A 404 means the live server is the older build without
    the stream endpoint; a 401 means sign-in; a timeout means the
    server was too slow. Round 6: only "phone_offline" means the
    device itself has no internet — a plain network_error means the
    phone reports online but the request failed, so the server (not
    the phone) is the cause and it gets the server message, never
    "you're offline". */
function answerForError(error: unknown, locale: Locale): string {
  const t = copy[locale];
  if (error instanceof ApiError) {
    if (isAuthError(error)) return t.answerSignIn;
    if (isEndpointMissing(error)) return t.answerServerOld;
    if (error.status === 503) return t.answerServerBusy;
    if (error.code === "timeout") return t.answerTimeout;
    if (error.code === "phone_offline") return t.answerPhoneOffline;
    if (error.code === "network_error") return t.answerFailed;
    return t.answerFailed;
  }
  if (error instanceof DOMException && error.name === "AbortError") return t.answerTimeout;
  if (error instanceof TypeError)
    return isPhoneOnline() ? t.answerFailed : t.answerPhoneOffline;
  return t.answerFailed;
}

/** The conversation thread, rendered once from the same state in
    both places: the mobile feed (below the deck) and the desktop
    Chat panel (column 3). One chat state, never two threads. */
function ThreadMessages({
  messages,
  locale,
  shellDir,
  onDelayWizard,
  onRightsWizard,
  onShieldWizard,
}: {
  messages: ThreadMessage[];
  locale: Locale;
  shellDir: "ltr" | "rtl";
  onDelayWizard: () => void;
  onRightsWizard: () => void;
  onShieldWizard: () => void;
}) {
  const t = copy[locale];
  return (
    <div className="flex flex-col gap-3" aria-live="polite">
      {messages.map((message) => {
        if (message.travelQuote) {
          return (
            <TravelApprovalCard
              key={message.id}
              locale={locale}
              quote={message.travelQuote}
            />
          );
        }
        if (message.role === "assistant") {
          return (
            <AssistantReply
              key={message.id}
              title={message.title ?? "EchoMind"}
              message={message.text}
              steps={message.steps ?? []}
              pillar={message.pillar ?? "consumer_rights"}
              locale={locale}
              pending={message.pending}
              pendingLabel={t.thinking}
              actionLabel={
                !message.pending && message.pillar === "delay_repay"
                  ? t.delayWizard
                  : !message.pending && message.pillar === "consumer_rights"
                    ? t.rightsWizard
                    : !message.pending && message.pillar === "overdraft_shield"
                      ? t.shieldWizard
                      : undefined
              }
              onAction={
                !message.pending && message.pillar === "delay_repay"
                  ? onDelayWizard
                  : !message.pending && message.pillar === "consumer_rights"
                    ? onRightsWizard
                    : !message.pending && message.pillar === "overdraft_shield"
                      ? onShieldWizard
                      : undefined
              }
            />
          );
        }
        const dir = detectTextDirection(message.text, shellDir);
        const isUser = message.role === "user";
        return (
          <article
            key={message.id}
            dir={dir}
            className={`relative echomind-glass max-w-[85%] rounded-3xl px-4 py-3 text-base leading-7 ${
              isUser ? "self-end text-ink" : "self-start text-red-300"
            }`}
          >
            {message.text}
          </article>
        );
      })}
    </div>
  );
}

export default function HomePage() {
  const [locale, setLocale] = useState<Locale>("en");
  const [online, setOnline] = useState(false);
  // Round 6: the phone's own internet (Wi-Fi / mobile data), tracked
  // separately from the server health above. The offline banner must
  // show only when the phone itself is offline — the old code showed
  // it whenever the server ping failed, so Mahdi saw "you're offline"
  // while his phone was online and other apps worked.
  const [phoneOffline, setPhoneOffline] = useState(false);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [sending, setSending] = useState(false);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [activeIntent, setActiveIntent] = useState<IntentId | undefined>();
  const [surface, setSurface] = useState<Surface>("home");
  const [delayPrefill, setDelayPrefill] = useState<DelayRepayPrefill | null>(null);
  const [rightsPrefill, setRightsPrefill] = useState<ConsumerRightsPrefill | null>(null);
  const [shieldPrefill, setShieldPrefill] = useState<OverdraftPrefill | null>(null);
  const [activeDocument, setActiveDocument] = useState<DocumentParseResponse | null>(null);
  const [pendingAction, setPendingAction] = useState<ActionProposal | null>(null);
  const [pendingWatch, setPendingWatch] = useState<WatchPayload | null>(null);
  const [authorityBusy, setAuthorityBusy] = useState(false);
  const [authorityError, setAuthorityError] = useState<string | null>(null);
  const [watches, setWatches] = useState<WatchPayload[]>([]);
  const [balance, setBalance] = useState("");
  const [threshold, setThreshold] = useState("50");
  const [bundle, setBundle] = useState<AlertBundle | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences>({ locale: "en", tone: "concise" });
  const [lifeSnapshot, setLifeSnapshot] = useState<LifeSnapshot | null>(null);
  const [tagText, setTagText] = useState("");
  const [contextOpen, setContextOpen] = useState(false);
  /** Radar filter, owned here so the header filter pill, the radar
      card and the desktop radar all filter the same real data. */
  const [radarFilter, setRadarFilter] = useState<RadarFilter>("all");
  const [modeLight, setModeLight] = useState(false);
  /** Real listening state, broadcast by ChatInput as
      "echomind-listening" — the Listening pill and mic dial read
      it, so their label is never a fake always-on "Listening". */
  const [listening, setListening] = useState(false);
  useEffect(() => {
    const onListening = (event: Event) => {
      setListening(
        Boolean(
          (event as CustomEvent<{ listening?: boolean }>).detail?.listening,
        ),
      );
    };
    window.addEventListener("echomind-listening", onListening);
    return () => window.removeEventListener("echomind-listening", onListening);
  }, []);
  const [modeRatio, setModeRatio] = useState(0);
  /** Receipts + undo (9 Dec 2026): the on-device action log and
      its UI state. The log instance lives for the page's life;
      records re-read from storage after mount (SSR-safe).
      Storage is durable filesDir on the phone (10 Dec 2026,
      services/actionLogStorage.ts): the sync cache paints
      instantly, ready() loads/migrates the native file and
      the records refresh when it lands. */
  const [logStorage] = useState(() => createProductionActionLogStorage());
  const [actionLog] = useState(() => createActionLog(logStorage.storage));
  const [actionRecords, setActionRecords] = useState<ActionRecord[]>([]);
  const [receiptCard, setReceiptCard] = useState<{
    recordId: string;
    text: string;
  } | null>(null);
  const [dismissedReceiptId, setDismissedReceiptId] = useState<string | null>(
    null,
  );
  const [pendingClarify, setPendingClarify] = useState<{
    candidates: OpenAppId[];
    locale: Locale;
  } | null>(null);
  const [pendingUndoOffer, setPendingUndoOffer] = useState<{
    candidateId: string;
    locale: Locale;
  } | null>(null);
  const [logClearArmed, setLogClearArmed] = useState(false);
  const memory = useAssistantMemory();
  useAppViewport();

  useEffect(() => {
    setActionRecords(actionLog.list());
    // The durable store finishes its native load/migration
    // just after mount; refresh the log surface when it lands.
    let cancelled = false;
    logStorage.ready.then(() => {
      if (!cancelled) setActionRecords(actionLog.list());
    });
    return () => {
      cancelled = true;
    };
  }, [actionLog, logStorage]);

  const refreshActionRecords = () => setActionRecords(actionLog.list());

  /** Round 5: a wizard renders inside main, below the fold — without
      scrolling, opening one (e.g. tapping the "continue" suggestion
      chip in the fixed footer) looks like nothing happened. Bring the
      wizard into view once React has committed it (two frames). */
  const scrollToSurface = () => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        document.getElementById("echomind-surface")?.scrollIntoView();
      });
    });
  };

  const openDelayWizard = () => {
    setActiveIntent("travel");
    setSurface("delay");
    scrollToSurface();
  };

  const openRightsWizard = () => {
    setActiveIntent("rights");
    setSurface("rights");
    scrollToSurface();
  };

  const openShieldWizard = () => {
    setActiveIntent("shield");
    setSurface("shield");
    scrollToSurface();
  };

  const openScan = () => {
    setSurface("scan");
    scrollToSurface();
  };

  const openTravel = () => {
    setActiveIntent("travel");
    setSurface("travel");
    scrollToSurface();
  };

  const clearContext = () => {
    setSurface("home");
    setActiveIntent(undefined);
    setActiveDocument(null);
    setDelayPrefill(null);
    setRightsPrefill(null);
    setShieldPrefill(null);
  };

  const mainRef = useRef<HTMLElement>(null);
  /** Length of the thread the last time the scroll effect ran. The
      home feed must NOT scroll on mount — neither for an empty thread
      nor for a restored one: the owner opens the app to the hero +
      hub, not to the end of the feed. Only a newly added message
      (the owner sending, or the assistant answering) scrolls. */
  const prevMessagesLength = useRef(0);
  /** Last message the scroll effect saw (round 5): the reply replaces
      the pending bubble with the same id, so the effect compares
      against this to notice the replacement. */
  const prevLastRef = useRef<{ id: string; text: string; pending?: boolean } | null>(null);
  const persistReady = useRef(false);
  const t = copy[locale];
  const shellDir = localeDir(locale);

  useEffect(() => {
    const stored = window.localStorage.getItem(LOCALE_KEY);
    if (stored === "fa" || stored === "en") setLocale(stored);
    setWatches(loadWatches());
    const storedBalance = loadBalance();
    setBalance(storedBalance.amount);
    setThreshold(storedBalance.threshold);
    const storedThread = loadThread();
    if (storedThread.length) {
      setMessages(storedThread);
      // A restored thread is not a new message — do not scroll for it.
      prevMessagesLength.current = storedThread.length;
    }
    const storedConvo = loadConversationId();
    if (storedConvo) setConversationId(storedConvo);

    let cancelled = false;
    const loadProtectedState = async () => {
      try {
        const [profile, life] = await Promise.all([getMemoryProfile(), getLifeSnapshot()]);
        if (cancelled) return;
        setPreferences(profile.preferences);
        setLifeSnapshot(life);
        setTagText(profile.tags.filter((tag) => tag.active).map((tag) => tag.label).join(", "));
        if (storedConvo) {
          const remote = await getConversation(storedConvo);
          if (!cancelled) {
            setMessages(
              remote.turns.map((turn) => ({
                id: crypto.randomUUID(),
                role: turn.role,
                text: turn.text,
                pillar: turn.pillar ?? undefined,
              })),
            );
            // Remote restore is not a new message either.
            prevMessagesLength.current = remote.turns.length;
          }
        }
      } catch {
        // Local cache remains visible until a secure session is available.
      }
    };

    void loadProtectedState();
    window.addEventListener("echomind-auth-ready", loadProtectedState);
    return () => {
      cancelled = true;
      window.removeEventListener("echomind-auth-ready", loadProtectedState);
    };
  }, []);

  useEffect(() => {
    window.localStorage.setItem(LOCALE_KEY, locale);
    document.documentElement.lang = locale === "fa" ? "fa" : "en";
    document.documentElement.dir = shellDir;
    document.documentElement.classList.toggle("font-fa", locale === "fa");
  }, [locale, shellDir]);

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      const ok = await pingHealth();
      if (!cancelled) setOnline(ok);
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    // Round 6: track the device's connectivity (navigator.onLine +
    // online/offline events), not the server. Initialised from the
    // current value so the banner is correct on first paint.
    setPhoneOffline(!isPhoneOnline());
    return onPhoneNetworkChange((onlineNow) => setPhoneOffline(!onlineNow));
  }, []);

  useEffect(() => {
    // Follow NEW messages only. On mount (empty or restored thread)
    // the page stays at the top: the old version scrolled to the
    // bottom on every mount, so opening the app showed the end of the
    // feed and the hero + hub were pushed above the viewport.
    // Round 5: the reply replaces the pending bubble with the SAME id
    // and the SAME length, so the old length-only effect never fired
    // for it — a reply arriving seconds later sat below the fold and
    // the owner saw "no answer". Scroll when the pending bubble
    // resolves into its answer too — but only for that replacement
    // (same id, was pending): a restored thread carries fresh ids
    // and mount has no previous last message, so neither scrolls.
    const last = messages[messages.length - 1];
    const prevLast = prevLastRef.current;
    prevLastRef.current = last
      ? { id: last.id, text: last.text, pending: last.pending }
      : null;
    const grew = messages.length > prevMessagesLength.current;
    prevMessagesLength.current = messages.length;
    const replyLanded =
      !grew &&
      prevLast !== null &&
      last !== undefined &&
      last.id === prevLast.id &&
      prevLast.pending === true &&
      last.text !== prevLast.text;
    if (!grew && !replyLanded) return;
    const main = mainRef.current;
    if (!main) return;
    // Instant, not smooth, and re-asserted after the frame settles.
    // The previous version scrolled smooth to scrollHeight: on the
    // phone that left the view on blank black space after sending —
    // the smooth programmatic scroll inside this nested scroller
    // leaves the Android WebView showing un-rasterised tiles at the
    // bottom, and its target went stale while the reply arrived (the
    // view stopped 36px short of the bottom in measurement). So
    // re-assert after a frame and after 350ms, when the final height
    // is known — and the effect itself now re-runs when the pending
    // bubble resolves (round 5, above), so a late reply re-scrolls
    // too. Direct scrollTop assignment, no behavior flag: the CSS
    // smooth behaviour is removed too (see globals.css).
    const scrollToBottom = () => {
      main.scrollTop = main.scrollHeight;
      // Desktop: the thread also lives inside the Chat panel's own
      // scroller — keep that one at the bottom too.
      const panel = document.getElementById("echomind-desktop-thread");
      if (panel) panel.scrollTop = panel.scrollHeight;
    };
    scrollToBottom();
    let timer = 0;
    const raf = window.requestAnimationFrame(() => {
      scrollToBottom();
      timer = window.setTimeout(scrollToBottom, 350);
    });
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [messages]);

  useEffect(() => {
    if (!persistReady.current) {
      persistReady.current = true;
      return;
    }
    saveThread(messages);
    saveConversationId(conversationId);
  }, [messages, conversationId]);

  useEffect(() => {
    saveWatches(watches);
    saveBalance({ amount: balance, threshold });
    let cancelled = false;
    const payload = {
      watches: watches.map((item) => withLocale(item, locale)),
      locale,
      ...(balance && threshold
        ? { balance: Number(balance), balance_threshold: Number(threshold) }
        : {}),
    };
    void evaluateAlerts(payload)
      .then((next) => {
        if (!cancelled) setBundle(next);
      })
      .catch(() => {
        if (!cancelled) setBundle(null);
      });
    return () => {
      cancelled = true;
    };
  }, [watches, balance, threshold, locale]);

  const trackWatch = async (watch: WatchPayload) => {
    const next = withLocale(watch, locale);
    setAuthorityBusy(true);
    setAuthorityError(null);
    try {
      const proposal = await proposeAction({
        tool: "watch.create",
        summary:
          locale === "fa"
            ? `پیگیری «${next.title}» را فعال کن`
            : `Track “${next.title}” and its deadline`,
        parameters: next as unknown as Record<string, unknown>,
      });
      setPendingWatch(next);
      setPendingAction(proposal);
    } catch (error) {
      setAuthorityError(error instanceof ApiError ? error.message : "Could not prepare the action.");
    } finally {
      setAuthorityBusy(false);
    }
  };

  const trackDocument = (doc: DocumentParseResponse) => {
    setActiveDocument(doc);
    if (doc.delay_repay?.journey_date) {
      trackWatch({
        kind: "delay_repay",
        title: doc.summary,
        anchor_date: doc.delay_repay.journey_date,
        amount: doc.delay_repay.ticket_cost != null ? Number(doc.delay_repay.ticket_cost) : undefined,
        locale,
      });
    }
    if (doc.consumer_rights?.purchase_date) {
      trackWatch({
        kind: "purchase",
        title: doc.consumer_rights.retailer_name || doc.summary,
        anchor_date: doc.consumer_rights.purchase_date,
        amount:
          doc.consumer_rights.purchase_price != null
            ? Number(doc.consumer_rights.purchase_price)
            : undefined,
        locale,
      });
    }
    memory.rememberDocument(doc);
    if (doc.overdraft_shield?.fee_date) {
      trackWatch({
        kind: "overdraft",
        title: doc.overdraft_shield.bank_name || doc.summary,
        anchor_date: doc.overdraft_shield.fee_date,
        amount:
          doc.overdraft_shield.fee_amount != null
            ? Number(doc.overdraft_shield.fee_amount)
            : undefined,
        locale,
      });
    }
  };

  const openParsedPillar = (pillar: PillarId, doc?: DocumentParseResponse) => {
    if (doc) setActiveDocument(doc);
    if (pillar === "delay_repay") {
      setDelayPrefill(doc?.delay_repay ?? null);
      openDelayWizard();
      return;
    }
    if (pillar === "consumer_rights") {
      setRightsPrefill(doc?.consumer_rights ?? null);
      openRightsWizard();
      return;
    }
    setShieldPrefill(doc?.overdraft_shield ?? null);
    openShieldWizard();
  };

  /** Receipts + undo helpers (9 Dec 2026). Every deterministic
      action funnels through runOpenApp / runUndo so the log, the
      receipt card and the spoken reply can never disagree. */
  const appendExchange = (userBody: string, reply: string) => {
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: "user", text: userBody },
      { id: crypto.randomUUID(), role: "assistant", text: reply },
    ]);
  };

  const runOpenApp = async (
    appId: OpenAppId,
    confidence: "exact" | "fuzzy" | "clarified",
    utterance: string,
    replyLocale: Locale,
  ): Promise<string> => {
    const launcher = await getAppLauncher();
    const result = await launcher.openApp(appId);
    const target = OPEN_APP_TARGETS[appId];
    const label = target.label[replyLocale];
    let reply: string;
    if (result.ok) {
      reply = copy[replyLocale].openAppOpened.replace("{app}", label);
    } else if (result.reason === "not-installed") {
      reply = copy[replyLocale].openAppNotInstalled.replace("{app}", label);
    } else if (result.reason === "unmapped") {
      reply = copy[replyLocale].openAppUnmapped;
    } else if (result.reason === "unavailable") {
      reply = copy[replyLocale].openAppUnavailable;
    } else {
      reply = copy[replyLocale].openAppError.replace("{app}", label);
    }
    const actionResult = {
      engine: "open-app",
      action: `open:${appId}`,
      result: result.ok ? ("done" as const) : ("failed" as const),
      receipt: reply,
      // Opening an app cannot be taken back; the honest
      // cannot-undo sentence says so when asked.
      undoable: false,
      confidence,
      undoLabel: target.label,
      cannotUndoReason: "app-opened" as const,
    };
    assertActionResult(actionResult);
    const record = actionLog.append({ ...actionResult, utterance });
    refreshActionRecords();
    if (result.ok) {
      setReceiptCard({ recordId: record.id, text: reply });
      setDismissedReceiptId(null);
    }
    return reply;
  };

  const runUndo = async (
    utterance: string,
    replyLocale: Locale,
  ): Promise<string> => {
    const resolution = resolveUndo(
      actionLog.list(),
      Date.now(),
      dismissedReceiptId,
    );
    switch (resolution.kind) {
      case "undo": {
        const { outcome, record } = await performUndo(
          actionLog,
          resolution.record,
          utterance,
          replyLocale,
        );
        refreshActionRecords();
        if (outcome.ok)
          setReceiptCard({ recordId: record.id, text: outcome.receipt });
        return outcome.receipt;
      }
      case "offer":
        setPendingUndoOffer({
          candidateId: resolution.candidate.id,
          locale: replyLocale,
        });
        return undoOfferReceipt(
          resolution.last,
          resolution.candidate,
          replyLocale,
        );
      case "cannot":
        return cannotUndoReceipt(resolution.last, replyLocale);
      case "already-undone":
        return copy[replyLocale].undoAlready;
      case "nothing":
        return copy[replyLocale].undoNothing;
    }
  };

  const isYesAnswer = (text: string): boolean => {
    const normalized = normalizeCommandText(text);
    return [
      "آره",
      "اره",
      "بله",
      "آری",
      "لغوش کن",
      "بکن",
      "yes",
      "yeah",
      "yep",
      "ok",
      "okay",
      "do it",
    ].includes(normalized);
  };

  const isNoAnswer = (text: string): boolean => {
    const normalized = normalizeCommandText(text);
    return ["نه", "نمی خوام", "نمیخوام", "no", "nope"].includes(normalized);
  };

  const appendAssistantReply = (reply: string) => {
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: "assistant", text: reply },
    ]);
  };

  /** Tap-to-undo (receipt card or a log row): the same honest
      path as spoken undo, without the 5-minute window — a
      still-live reversible action can be undone from the log. */
  const handleTapUndo = async (record: ActionRecord) => {
    const replyLocale = openAppReplyLocale(record.utterance, locale);
    if (record.undoable && record.result === "done") {
      const { outcome, record: undoRecord } = await performUndo(
        actionLog,
        record,
        copy[replyLocale].undoButton,
        replyLocale,
      );
      refreshActionRecords();
      if (outcome.ok)
        setReceiptCard({ recordId: undoRecord.id, text: outcome.receipt });
      appendAssistantReply(outcome.receipt);
      return;
    }
    appendAssistantReply(cannotUndoReceipt(record, replyLocale));
  };

  const handleSend = async ({
    text,
    attachments,
  }: {
    text: string;
    attachments: File[];
  }) => {
    const names = attachments.map((file) => file.name);
    const body = [text, names.length ? `[${names.join(", ")}]` : ""]
      .filter(Boolean)
      .join(" ");
    if (attachments[0]) {
      try {
        const parsed = await parseDocumentFile(attachments[0], {
          hint: text.trim() || undefined,
          locale,
        });
        trackDocument(parsed);
        if (parsed.suggested_pillar) {
          openParsedPillar(parsed.suggested_pillar, parsed);
          if (!text.trim()) return;
        }
      } catch {
        // Fall through to chat if the parser cannot read the file.
      }
    }
    if (!body || sending) return;

    // Unified dispatch (9–10 Dec 2026). Order is deliberate:
    // undo-offer answer → clarify answer → undo → Gmail cleanup
    // → calendar check → open-app → travel → chat. A pending
    // undo-offer answer and a pending clarifying question each
    // live one turn; then undo matching runs before every other
    // engine, so «برگردون» is never eaten by chat.
    if (pendingUndoOffer) {
      const offer = pendingUndoOffer;
      setPendingUndoOffer(null);
      if (isYesAnswer(text)) {
        const candidate = actionLog
          .list()
          .find((record) => record.id === offer.candidateId);
        if (candidate && candidate.result === "done" && candidate.undoable) {
          const { outcome, record } = await performUndo(
            actionLog,
            candidate,
            text,
            offer.locale,
          );
          refreshActionRecords();
          if (outcome.ok)
            setReceiptCard({ recordId: record.id, text: outcome.receipt });
          appendExchange(body, outcome.receipt);
          return;
        }
        appendExchange(body, copy[offer.locale].undoNothing);
        return;
      }
      if (isNoAnswer(text)) {
        appendExchange(body, copy[offer.locale].undoOfferDeclined);
        return;
      }
      // Not an answer: the offer lapses and the message is
      // processed as a fresh command below.
    }

    if (pendingClarify) {
      const clarify = pendingClarify;
      const answer = parseClarifyAnswer(text, clarify.candidates);
      if (answer === "unclear") {
        setPendingClarify(null);
        const reply = copy[clarify.locale].clarifyUnclear;
        actionLog.append({
          engine: "open-app",
          utterance: text,
          action: "open:clarify",
          result: "clarified",
          receipt: reply,
          undoable: false,
          confidence: "clarified",
        });
        refreshActionRecords();
        appendExchange(body, reply);
        return;
      }
      if (answer) {
        setPendingClarify(null);
        setSending(true);
        try {
          const reply = await runOpenApp(
            answer.appId,
            "clarified",
            text,
            clarify.locale,
          );
          appendExchange(body, reply);
        } catch (error) {
          appendExchange(body, answerForError(error, locale));
        } finally {
          setSending(false);
        }
        return;
      }
      // Not an answer: the question lapses, fresh dispatch below.
      setPendingClarify(null);
    }

    const undoCommand = parseUndoCommand(text);
    if (undoCommand) {
      const replyLocale = openAppReplyLocale(text, locale);
      const resolution = resolveUndo(
        actionLog.list(),
        Date.now(),
        dismissedReceiptId,
      );
      // «ولش کن» / "never mind" with an empty window is ordinary
      // chat ("forget it"), not an undo with a "nothing" reply.
      if (!(undoCommand.weak && resolution.kind === "nothing")) {
        setSending(true);
        try {
          const reply = await runUndo(text, replyLocale);
          appendExchange(body, reply);
        } catch (error) {
          appendExchange(body, answerForError(error, locale));
        } finally {
          setSending(false);
        }
        return;
      }
    }

    if (isGmailCleanupCommand(text)) {
      const userId = crypto.randomUUID();
      const assistantId = crypto.randomUUID();
      setMessages((prev) => [
        ...prev,
        { id: userId, role: "user", text: body },
        { id: assistantId, role: "assistant", text: "", pending: true },
      ]);
      setSending(true);
      setAuthorityError(null);
      try {
        const cleanup = await getGmailCleanupPreview(30, 20);
        if (!cleanup.candidates.length) {
          setMessages((prev) =>
            prev.map((item) =>
              item.id === assistantId
                ? {
                    id: assistantId,
                    role: "assistant",
                    text:
                      locale === "fa"
                        ? "ایمیل کم‌اهمیت امنی برای پاک‌سازی پیدا نکردم. هیچ چیزی حذف نشد."
                        : "I did not find any low-priority mail that matched the safe cleanup rules. Nothing was removed.",
                  }
                : item,
            ),
          );
          return;
        }

        const proposal = await proposeAction({
          tool: "gmail.trash",
          summary:
            locale === "fa"
              ? `${cleanup.candidates.length} ایمیل کم‌اهمیت را به Trash منتقل کن`
              : `Move ${cleanup.candidates.length} low-priority emails to Trash`,
          parameters: { message_ids: cleanup.candidates.map((item) => item.id) },
        });
        setPendingAction(proposal);
        const previewLines = cleanup.candidates
          .slice(0, 5)
          .map((item) => `• ${item.subject || item.sender || (locale === "fa" ? "بدون عنوان" : "No subject")}`)
          .join("\n");
        setMessages((prev) =>
          prev.map((item) =>
            item.id === assistantId
              ? {
                  id: assistantId,
                  role: "assistant",
                  text:
                    locale === "fa"
                      ? `برای بررسی ${cleanup.candidates.length} ایمیل پیدا کردم. فقط Promotions / Social / Forums قدیمی‌اند و Starred یا Important نیستند.\n\n${previewLines}\n\nبرای انتقال به Trash، اقدام را تأیید کن.`
                      : `I found ${cleanup.candidates.length} messages for review. They are older Promotions / Social / Forums and exclude Starred or Important mail.\n\n${previewLines}\n\nConfirm the action to move them to Trash.`,
                }
              : item,
          ),
        );
      } catch (error) {
        setMessages((prev) =>
          prev.map((item) =>
            item.id === assistantId
              ? { id: assistantId, role: "assistant", text: answerForError(error, locale) }
              : item,
          ),
        );
      } finally {
        setSending(false);
      }
      return;
    }

    const calendarCommand = parseCalendarCommand(text);
    if (calendarCommand) {
      // Calendar check (9 Dec 2026) — «تقویم رو چک کن» is a LOCAL
      // read, answered here before open-app and chat: the
      // phone's calendar needs no server and no model. The
      // parser itself guards the open verbs, so «تقویم رو باز کن»
      // and the bare «تقویم» never reach this branch and still
      // open the Calendar app below; only check-shaped commands
      // («تقویم رو چک کن», «امروز چی دارم», "check my calendar")
      // land here. Both paths funnel here: the voice auto-send
      // and the typed submit.
      //
      // Receipts contract (10 Dec 2026 integration): a calendar
      // read is logged like every other engine execution, as
      // info-only — it changed nothing, so «برگردون» after it
      // answers with the honest info-only sentence instead of
      // pretending there is something to take back.
      const replyLocale = openAppReplyLocale(text, locale);
      setSending(true);
      try {
        const service = await getCalendarService();
        const result = await service.checkCalendar(calendarCommand.day);
        let reply: string;
        if (result.ok) {
          reply = formatCalendarReply(
            result.events,
            result.day,
            replyLocale,
            copy[replyLocale],
          );
        } else if (result.reason === "permission") {
          reply = copy[replyLocale].calendarPermission;
        } else if (result.reason === "unavailable") {
          reply = copy[replyLocale].calendarUnavailable;
        } else {
          reply = copy[replyLocale].calendarError;
        }
        const actionResult = {
          engine: "calendar-check",
          action: `calendar:check:${calendarCommand.day}`,
          result: result.ok ? ("done" as const) : ("failed" as const),
          receipt: reply,
          undoable: false,
          confidence: "exact" as const,
          cannotUndoReason: "info-only" as const,
        };
        assertActionResult(actionResult);
        actionLog.append({ ...actionResult, utterance: text });
        refreshActionRecords();
        appendExchange(body, reply);
      } catch (error) {
        appendExchange(body, answerForError(error, locale));
      } finally {
        setSending(false);
      }
      return;
    }

    const openAppMatch = matchOpenAppCommand(text);
    if (openAppMatch) {
      // Round 8 — "open the app" is a LOCAL action, answered here
      // before chat: the live backend is stale and has no Gemini
      // key, so a command that needs the server would only fail.
      // Both paths funnel here: the voice auto-send
      // (ChatInput handleVoiceSessionEnd) and the typed submit.
      // 9 Dec 2026: the detailed matcher adds confidence honesty
      // — an ambiguous name asks one short question and opens
      // nothing, instead of guessing.
      const replyLocale = openAppReplyLocale(text, locale);
      if (openAppMatch.kind === "clarify") {
        const labels = openAppMatch.candidates.map(
          (appId) => OPEN_APP_TARGETS[appId].label[replyLocale],
        );
        const reply =
          labels.length >= 2
            ? copy[replyLocale].clarifyTwo
                .replace("{a}", labels[0])
                .replace("{b}", labels[1])
            : copy[replyLocale].clarifyOne.replace("{a}", labels[0]);
        setPendingClarify({
          candidates: openAppMatch.candidates,
          locale: replyLocale,
        });
        actionLog.append({
          engine: "open-app",
          utterance: text,
          action: "open:clarify",
          result: "clarified",
          receipt: reply,
          undoable: false,
          confidence: "clarified",
        });
        refreshActionRecords();
        appendExchange(body, reply);
        return;
      }
      if (openAppMatch.kind === "unknown") {
        const reply = copy[replyLocale].openAppUnknown.replace(
          "{app}",
          openAppMatch.name,
        );
        actionLog.append({
          engine: "open-app",
          utterance: text,
          action: `open:unknown:${openAppMatch.name}`,
          result: "failed",
          receipt: reply,
          undoable: false,
          confidence: "exact",
        });
        refreshActionRecords();
        appendExchange(body, reply);
        return;
      }
      setSending(true);
      try {
        const reply = await runOpenApp(
          openAppMatch.appId,
          openAppMatch.confidence,
          text,
          replyLocale,
        );
        appendExchange(body, reply);
      } catch (error) {
        appendExchange(body, answerForError(error, locale));
      } finally {
        setSending(false);
      }
      return;
    }

    const travelIntent = parseTravelIntent(text, locale);
    if (isBookableTravelIntent(travelIntent)) {
      const userId = crypto.randomUUID();
      const pendingId = crypto.randomUUID();
      setActiveIntent("travel");
      setSurface("travel");
      setMessages((prev) => [
        ...prev,
        { id: userId, role: "user", text: body },
        { id: pendingId, role: "assistant", text: "", pending: true },
      ]);
      setSending(true);
      try {
        const quote = await quoteTravelIntent({ query: text, locale });
        setMessages((prev) =>
          prev.map((item) =>
            item.id === pendingId
              ? {
                  id: pendingId,
                  role: "assistant",
                  text: quote.summary,
                  title: travelText(locale).title,
                  travelQuote: quote,
                }
              : item,
          ),
        );
      } catch (error) {
        setMessages((prev) =>
          prev.map((item) =>
            item.id === pendingId
              ? { id: pendingId, role: "assistant", text: answerForError(error, locale) }
              : item,
          ),
        );
      } finally {
        setSending(false);
      }
      return;
    }

    const userId = crypto.randomUUID();
    const pendingId = crypto.randomUUID();
    setMessages((prev) => [
      ...prev,
      { id: userId, role: "user", text: body },
      { id: pendingId, role: "assistant", text: "", pending: true },
    ]);
    setSending(true);

    const chatPayload = {
      message: body,
      conversation_id: conversationId,
      locale,
      metadata: {
        intent: activeIntent,
        source: "pwa",
        attachment_names: names,
        memory_hints: memory.recall(body),
      },
    };

    try {
      try {
        let streamedText = "";
        const streamed = await streamChat(chatPayload, (delta) => {
          streamedText += delta;
          setMessages((prev) =>
            prev.map((item) =>
              item.id === pendingId
                ? { ...item, pending: false, text: streamedText }
                : item,
            ),
          );
        });
        setConversationId(streamed.conversation_id);
        setMessages((prev) =>
          prev.map((item) =>
            item.id === pendingId
              ? {
                  id: pendingId,
                  role: "assistant",
                  text: streamed.message,
                  pillar: streamed.pillar,
                }
              : item,
          ),
        );
      } catch (streamError) {
        // Any stream failure falls back to POST /chat, which the
        // live server answers. The old code only fell back on 503,
        // so a 404 (the older server has no /chat/stream) left the
        // user with a raw error and no answer.
        const reply = await sendChat(chatPayload);
        setConversationId(reply.conversation_id);
        setMessages((prev) =>
          prev.map((item) =>
            item.id === pendingId
              ? {
                  id: pendingId,
                  role: "assistant",
                  text: reply.message,
                  title: reply.title,
                  steps: reply.steps,
                  pillar: reply.pillar,
                }
              : item,
          ),
        );
      }
    } catch (error) {
      // Always answer: even when both paths fail, the user gets a
      // visible assistant reply naming the cause — never silence,
      // never a blank space after their message.
      setMessages((prev) =>
        prev.map((item) =>
          item.id === pendingId
            ? { id: pendingId, role: "assistant", text: answerForError(error, locale) }
            : item,
        ),
      );
    } finally {
      setSending(false);
    }
  };

  const workflow = workflowFromSurface(surface);

  // Delegation from the home screen: prefill the composer with a
  // "go do this in my project" sentence and focus it, so the owner can
  // finish the instruction in Persian or English and send it.
  const handleDelegateDraft = (text: string) => {
    setDraft(text);
    window.setTimeout(() => {
      // Two composers exist in the DOM on desktop (mobile dock +
      // chat panel); focus the visible one, never a display:none
      // textarea.
      const visible = Array.from(document.querySelectorAll<HTMLTextAreaElement>("textarea")).find(
        (el) => el.offsetParent !== null,
      );
      visible?.focus();
    }, 50);
  };

  /** Focus the visible composer (rail Chat icon / desktop). */
  const focusComposer = () => {
    const visible = Array.from(document.querySelectorAll<HTMLTextAreaElement>("textarea")).find(
      (el) => el.offsetParent !== null,
    );
    visible?.focus();
  };

  /** Mic dial + Listening pill: really start/stop voice input.
      ChatInput listens for these exact events (NativeShell
      LISTEN_REQUEST / LISTEN_STOP_REQUEST) and broadcasts the
      real state back as "echomind-listening". */
  const toggleListening = () => {
    window.dispatchEvent(
      listening
        ? new Event("echomind-listen-stop-request")
        : new CustomEvent("echomind-listen-request", {
            detail: { mode: "tap" },
          }),
    );
  };

  /** The + button: a real new conversation — clear the draft and
      the thread, drop the conversation id, focus the composer. */
  const startNewConversation = () => {
    setDraft("");
    setMessages([]);
    setConversationId(undefined);
    setActiveIntent(undefined);
    setSurface("home");
    window.setTimeout(focusComposer, 50);
  };

  /** Rail / desktop scroll: bring a desktop section under the
      sticky header inside the main scroller. */
  const scrollToSection = (id: string) => {
    const main = mainRef.current;
    const el = document.getElementById(id);
    if (!main || !el) return;
    const header = document.querySelector(".echomind-sticky-header");
    const headerBottom = header ? header.getBoundingClientRect().bottom : 0;
    main.scrollTop = main.scrollTop + (el.getBoundingClientRect().top - headerBottom) - 8;
  };

  /** Header filter pill: cycles All → Overdue → Due soon → Pending.
      Never a dead button — it sets the same radarFilter the radar
      card's own pills set. */
  const cycleRadarFilter = () => {
    setRadarFilter((prev) =>
      prev === "all" ? "overdue" : prev === "overdue" ? "due_soon" : prev === "due_soon" ? "pending" : "all",
    );
  };
  const radarFilterLabel =
    radarFilter === "all"
      ? t.filterAll
      : radarFilter === "overdue"
        ? t.filterOverdue
        : radarFilter === "due_soon"
          ? t.filterDueSoon
          : t.filterPending;
  const memoryLabel = [preferences.home_station, tagText]
    .filter(Boolean)
    .join(" · ") || null;
  const documentLabel = activeDocument?.summary || activeDocument?.filename || null;

  /* One suggestion-pick path for the composer chips AND the deck's
     card 4 (Connected Context & Memory): a draft prefills the
     composer, a pillar opens its wizard. */
  const handleSuggestionPick = (item: { draft?: string; pillar?: PillarId }) => {
    if (item.draft) setDraft(item.draft);
    if (item.pillar === "delay_repay") {
      setDelayPrefill({
        origin: preferences.home_station,
        destination: preferences.work_station,
        operator: preferences.preferred_operator,
      });
      openDelayWizard();
      return;
    }
    if (item.pillar === "consumer_rights") {
      openRightsWizard();
      return;
    }
    if (item.pillar === "overdraft_shield") {
      openShieldWizard();
    }
  };
  const suggestions = buildSuggestions(
    locale,
    preferences,
    tagText.split(",").map((item) => item.trim()).filter(Boolean),
    [...messages].reverse().find((item) => item.pillar)?.pillar,
  );

  return (
    <div
      dir={shellDir}
      lang={locale === "fa" ? "fa" : "en"}
      className={`echomind-app bg-obsidian ${locale === "fa" ? "font-fa" : "font-sans"}`}
    >
      <AuroraBackground />

      {phoneOffline ? (
        <div
          role="status"
          aria-live="polite"
          className="shrink-0 border-b border-gold/30 bg-gold/10 px-4 py-2.5 text-center text-sm text-gold"
        >
          {t.offlineBanner}
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1">
        <DesktopRail
          locale={locale}
          onHome={() => {
            mainRef.current?.scrollTo({ top: 0 });
          }}
          onScrollTo={scrollToSection}
          onFocusComposer={focusComposer}
          onOpenContext={() => setContextOpen(true)}
        />
        <main ref={mainRef} className="echomind-scroll min-w-0 flex-1 px-4 pb-[calc(env(safe-area-inset-bottom,24px)+88px)] sm:px-6 lg:pb-6">
      <header className="echomind-glass-header echomind-sticky-header -mx-4 px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:-mx-6 sm:px-4 lg:px-6">
        {/* Render-match header, two wrapping rows (three visual rows
            on narrow phones, two on desktop). Row 1: wordmark + AI
            ASSISTANT badge, then the filter pill + EN / فا toggle on
            the end side. Row 2: Context + ACTIVE/OFFLINE (real
            pingHealth state) + avatar + Sign in. PR #6's guarantee
            is kept: every row is flex-wrap with min-w-0 / shrink-0
            children and <420px tightening, so nothing clips at
            320px CSS width with text at 1.33x or 1.5x — content
            wraps to another line instead of clipping. */}
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-1.5 lg:max-w-7xl">
          <div className="flex flex-wrap items-center gap-2 max-[420px]:gap-1">
            <p className="shrink-0 whitespace-nowrap text-lg font-bold tracking-tight max-[420px]:text-[15px]">
              {locale === "fa" ? (
                <span className="text-gold">{t.appName}</span>
              ) : (
                <>
                  <span className="text-gold">Echo</span>
                  <span className="text-ink">Mind</span>
                </>
              )}
            </p>
            {/* Localised badge («دستیار هوشمند» in FA).
                tracking/uppercase are LTR-only — letter spacing
                disconnects joined Persian letters. */}
            <span className="echomind-chip-glass shrink-0 rounded-full px-1.5 py-0.5 text-[8px] font-bold uppercase text-gold ltr:tracking-[0.08em]">
              {t.tagline}
            </span>
            <div className="ms-auto flex shrink-0 items-center gap-1.5 max-[420px]:gap-1">
              <GlassPill
                className="gap-1 px-2.5 max-[420px]:px-2 max-[420px]:text-[11px]"
                aria-label={`${t.filterLabel}: ${radarFilterLabel}`}
                onClick={cycleRadarFilter}
              >
                <svg viewBox="0 0 24 24" fill="none" aria-hidden className="h-3.5 w-3.5 shrink-0 text-gold">
                  <path d="M4 5h16l-6.5 7.5V19l-3 1.5v-8L4 5Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
                </svg>
                {/* Value only — the "Filter:" prefix lives in the
                    aria-label below. The full "پالایش: عقب‌افتاده"
                    label made this end group ~22px too wide at
                    320px / 1.5x / FA and clipped the lang pill; the
                    funnel icon + the radar card's own pills still
                    name the filter. Same button, same cycle handler. */}
                <span className="whitespace-nowrap">{radarFilterLabel}</span>
              </GlassPill>
              <GlassPill
                className="gap-1 px-2.5 max-[420px]:gap-0.5 max-[420px]:px-1.5 max-[420px]:text-[11px]"
                aria-label={t.langToggle}
                onClick={() => setLocale((prev) => (prev === "en" ? "fa" : "en"))}
              >
                <span className={locale === "en" ? "text-gold" : "text-muted"}>
                  EN
                </span>
                <span className="text-muted">/</span>
                <span className={locale === "fa" ? "text-gold" : "text-muted"}>
                  فا
                </span>
              </GlassPill>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 max-[420px]:gap-1">
            <GlassPill
              className="relative gap-1 px-2.5 max-[420px]:px-2 max-[420px]:text-[11px]"
              aria-label={t.contextOpen}
              aria-expanded={contextOpen}
              onClick={() => setContextOpen(true)}
            >
              {t.contextTab}
              {workflow !== "idle" || documentLabel || memoryLabel ? (
                <span className="ms-1.5 inline-block h-1.5 w-1.5 rounded-full bg-gold-light" />
              ) : null}
            </GlassPill>
            <span
              role="status"
              aria-live="polite"
              aria-label={online ? t.online : t.local}
              className={`echomind-chip-glass flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] font-bold max-[420px]:min-h-9 max-[420px]:px-2 ${
                online ? "text-emerald-300" : "text-gold"
              }`}
            >
              <span
                aria-hidden
                className={`h-2 w-2 shrink-0 rounded-full ${
                  online ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" : "bg-gold"
                }`}
              />
              {online ? t.statusActive : t.statusOffline}
            </span>
            <div className="ms-auto flex shrink-0 items-center gap-1.5 max-[420px]:gap-1">
              <AuthStatus locale={locale} />
            </div>
          </div>
        </div>
      </header>
        <div className="echomind-feed mx-auto flex w-full max-w-3xl flex-col gap-5 pt-3 lg:max-w-7xl">
          {/* Home is the cascading deck now (the orb is gone):
              Today's brief first — it stays above the deck by the
              owner's 1 Dec decision — then the four deck cards, now
              in render order: Quick Action Tools, Action Radar,
              Delegated Outcomes, Connected Context & Memory. On
              desktop (lg:) the same cards reappear as a static
              3-column grid with a Chat panel; the deck machine is
              off there, all cards expanded. */}
          <section className="lull-panel" aria-label={locale === "fa" ? "اکومایند" : "EchoMind"}>
            <p className="text-2xl font-extrabold text-ink">{locale === "fa" ? "اکومایند" : "EchoMind"}</p>
            <p className="mb-4 mt-1 text-sm text-muted">{locale === "fa" ? "دستیار صوتی فارسی و انگلیسی" : "Persian & English voice assistant"}</p>
            <div className="lull-well"><b className="text-ink">{online ? (locale === "fa" ? "آمادهٔ فرمان" : "Ready for your command") : (locale === "fa" ? "آفلاین، هستهٔ محلی آماده" : "Offline, local core ready")}</b><span className="rounded-full bg-white/10 px-2 py-0.5 text-xs text-muted">{locale === "fa" ? "فا / EN" : "EN / فا"}</span></div>
            <div className="lull-row">
              <button type="button" className="lull-dial lull-touch" onClick={toggleListening} aria-pressed={listening}
                onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.style.setProperty("--x", `${((e.clientX - r.left) / r.width) * 100}%`); e.currentTarget.style.setProperty("--y", `${((e.clientY - r.top) / r.height) * 100}%`); }}
                aria-label={locale === "fa" ? "فرمان صوتی" : "Voice command"}>
                <span className="text-3xl" aria-hidden>🎙</span>
                <span className="px-4 text-center text-xs text-muted">{listening ? (locale === "fa" ? "در حال گوش دادن… بزن تا وایسه" : "Listening… tap to stop") : (locale === "fa" ? "بگو: کروم رو باز کن" : "Say: open Chrome")}</span>
                <span className="lull-wave" aria-hidden><i /><i /><i /><i /><i /></span>
              </button>
              <button type="button" className="lull-blobcard lull-touch" onClick={toggleListening} aria-pressed={listening}
                aria-label={listening ? (locale === "fa" ? "وایسا، گوش نده" : "Stop listening") : (locale === "fa" ? "گوش بده" : "Start listening")}>
                <span className="lull-blob" aria-hidden style={{ width: "62%", height: "55%", top: "10%", insetInlineStart: "10%", transform: "rotate(-18deg)" }} />
                <span className="lull-blob" aria-hidden style={{ width: "32%", height: "32%", borderRadius: "50%", bottom: "20%", insetInlineStart: "52%" }} />
                <span className="absolute bottom-3 start-4 text-xs text-muted">{listening ? (locale === "fa" ? "در حال گوش دادن…" : "Listening…") : (locale === "fa" ? "حباب نارنجی — بزن و بگو" : "Orange jelly — tap and talk")}</span>
              </button>
            </div>
            <div className="lull-fat">
              <button type="button" className="lull-jelly lull-touch" onClick={toggleListening} aria-pressed={listening}
                onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.style.setProperty("--x", `${((e.clientX - r.left) / r.width) * 100}%`); e.currentTarget.style.setProperty("--y", `${((e.clientY - r.top) / r.height) * 100}%`); }}>
                {listening ? (locale === "fa" ? "• در حال گوش دادن" : "• Listening") : (locale === "fa" ? "بزن و بگو" : "Tap and talk")}
              </button>
              <button type="button" className="lull-plus lull-touch" aria-label={locale === "fa" ? "گفت‌وگوی تازه" : "New conversation"} onClick={startNewConversation}>+</button>
            </div>
            <div className="lull-grid">
              <div className="lull-tile"><div className="lull-ring" style={{ background: `radial-gradient(closest-side,#1b1d23 72%,transparent 73%),conic-gradient(#ff7a33 0 ${Math.min(100, messages.length * 5)}%,#2a2c33 ${Math.min(100, messages.length * 5)}% 100%)` }}>{messages.length}</div><p className="text-xs text-muted">{locale === "fa" ? "پیام این نشست" : "messages this session"}</p></div>
              <button type="button" className="lull-tile lull-touch" aria-label={copy[locale].logOpen}
                onClick={() => { refreshActionRecords(); setSurface("log"); scrollToSurface(); }}>
                <p className="pt-4 text-2xl font-extrabold text-ink">{actionRecords.length}</p><p className="text-xs text-muted">{locale === "fa" ? "کار انجام‌شده — بزن ببین" : "actions done — tap to see"}</p>
              </button>
            </div>
            <div role="switch" aria-checked={modeLight} aria-label="Dark / Light" tabIndex={0}
              className={`lull-mode ${modeLight ? "light" : ""}`}
              onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); const r = e.currentTarget.getBoundingClientRect(); const ratio = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); setModeRatio(ratio); setModeLight(ratio > 0.5); }}
              onPointerMove={(e) => { if (e.buttons !== 1) return; const r = e.currentTarget.getBoundingClientRect(); const ratio = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); setModeRatio(ratio); setModeLight(ratio > 0.5); }}
              onPointerUp={() => { setModeRatio(modeLight ? 1 : 0); }}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setModeLight(!modeLight); setModeRatio(modeLight ? 0 : 1); } }}>
              <span>{modeLight ? "LIGHT" : "DARK"}</span>
              <div className="lull-knob" style={{ insetInlineStart: `calc(6px + ${modeRatio} * (100% - 76px))` }} />
            </div>
          </section>

          <CommandBrief locale={locale} onOpenPillar={(pillar) => openParsedPillar(pillar)} />

          {/* Receipts + undo (9 Dec 2026): after an action, its
              receipt card sits on home with an Undo button — the
              visual undo window. "What I did" is one tap away. */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="min-h-11 rounded-full border border-gold/40 bg-gold/10 px-4 text-sm font-semibold text-gold"
              onClick={() => {
                refreshActionRecords();
                setSurface("log");
                scrollToSurface();
              }}
            >
              {copy[locale].logOpen}
            </button>
            {receiptCard ? (
              <section
                className="flex min-w-0 flex-1 flex-wrap items-center gap-2 rounded-[1.4rem] border border-gold/40 bg-gold/10 px-4 py-2"
                aria-live="polite"
              >
                <p className="min-w-0 flex-1 text-sm text-ink">
                  {receiptCard.text}
                </p>
                <button
                  type="button"
                  className="min-h-11 rounded-full bg-gold px-4 text-sm font-semibold text-obsidian"
                  onClick={() => {
                    const record = actionLog
                      .list()
                      .find((item) => item.id === receiptCard.recordId);
                    if (record) void handleTapUndo(record);
                  }}
                >
                  {copy[locale].undoButton}
                </button>
                <button
                  type="button"
                  aria-label={copy[locale].receiptDismiss}
                  className="min-h-11 rounded-full border border-gold/40 px-3 text-sm text-gold"
                  onClick={() => {
                    setDismissedReceiptId(receiptCard.recordId);
                    setReceiptCard(null);
                  }}
                >
                  ×
                </button>
              </section>
            ) : null}
          </div>
          <div className="lg:hidden">
            <CascadingDeck
              locale={locale}
              snapshot={lifeSnapshot}
              onLifeChanged={async () => {
                const next = await getLifeSnapshot();
                setLifeSnapshot(next);
              }}
              onDelay={() => {
                setDelayPrefill({
                  origin: preferences.home_station,
                  destination: preferences.work_station,
                  operator: preferences.preferred_operator,
                });
                openDelayWizard();
              }}
              onShield={() => {
                setShieldPrefill(null);
                openShieldWizard();
              }}
              onScan={openScan}
              onTravel={openTravel}
              radarFilter={radarFilter}
              onRadarFilterChange={setRadarFilter}
              onDelegateDraft={handleDelegateDraft}
              suggestions={suggestions}
              onPickSuggestion={handleSuggestionPick}
            />
          </div>

          {/* Desktop (≥1024px): 3-column grid. Column 1 = Tools
              vertical stack; column 2 = Radar on top, Delegated +
              Memory side-by-side below; column 3 = Chat panel with
              the real thread and the same ChatInput submit path.
              Same card components and handlers as mobile — no
              desktop-only copies of the logic. */}
          <div className="hidden lg:grid lg:grid-cols-[minmax(0,230px)_minmax(0,1fr)_minmax(320px,380px)] lg:items-start lg:gap-4">
            <section id="echomind-desktop-tools" aria-label={t.deckQuickTools} className="deck-card echomind-desktop-card scroll-mt-3">
              <div className="deck-card-header">
                <DeckGrip />
                <span className="min-w-0 flex-1 truncate text-[15px] font-bold tracking-tight text-ink">
                  {t.deckQuickTools}
                </span>
              </div>
              <QuickToolsBody
                locale={locale}
                onDelay={() => {
                  setDelayPrefill({
                    origin: preferences.home_station,
                    destination: preferences.work_station,
                    operator: preferences.preferred_operator,
                  });
                  openDelayWizard();
                }}
                onShield={() => {
                  setShieldPrefill(null);
                  openShieldWizard();
                }}
                onScan={openScan}
                onTravel={openTravel}
                layout="column"
              />
            </section>

            <div className="flex min-w-0 flex-col gap-4">
              <section id="echomind-desktop-radar" aria-label={t.deckActionRadar} className="deck-card echomind-desktop-card scroll-mt-3">
                <div className="deck-card-header">
                  <DeckGrip />
                  <span className="min-w-0 flex-1 truncate text-[15px] font-bold tracking-tight text-ink">
                    {t.deckActionRadar}
                  </span>
                </div>
                <ActionRadarCard
                  locale={locale}
                  snapshot={lifeSnapshot}
                  onChanged={async () => {
                    const next = await getLifeSnapshot();
                    setLifeSnapshot(next);
                  }}
                  filter={radarFilter}
                  onFilterChange={setRadarFilter}
                />
              </section>
              <div className="grid grid-cols-2 items-start gap-4">
                <section id="echomind-desktop-delegated" aria-label={t.deckDelegated} className="deck-card echomind-desktop-card min-w-0 scroll-mt-3">
                  <div className="deck-card-header">
                    <DeckGrip />
                    <span className="min-w-0 flex-1 truncate text-[15px] font-bold tracking-tight text-ink">
                      {t.deckDelegated}
                    </span>
                  </div>
                  <DelegatedWork lang={locale} onDelegateDraft={handleDelegateDraft} bare />
                </section>
                <section id="echomind-desktop-memory" aria-label={t.deckConnected} className="deck-card echomind-desktop-card min-w-0 scroll-mt-3">
                  <div className="deck-card-header">
                    <DeckGrip />
                    <span className="min-w-0 flex-1 truncate text-[15px] font-bold tracking-tight text-ink">
                      {t.deckConnected}
                    </span>
                  </div>
                  <ConnectedContextBody
                    locale={locale}
                    suggestions={suggestions}
                    onPickSuggestion={handleSuggestionPick}
                  />
                </section>
              </div>
            </div>

            <section id="echomind-desktop-chat" aria-label={t.chatTitle} className="deck-card echomind-desktop-card flex min-h-[480px] flex-col scroll-mt-3">
              <div className="deck-card-header">
                <DeckGrip />
                <span className="min-w-0 flex-1 truncate text-[15px] font-bold tracking-tight text-ink">
                  {t.chatTitle}
                </span>
              </div>
              <div id="echomind-desktop-thread" className="echomind-desktop-chat-thread min-h-0 flex-1 overflow-y-auto px-4 pb-3">
                {messages.length > 0 ? (
                  <ThreadMessages
                    messages={messages}
                    locale={locale}
                    shellDir={shellDir}
                    onDelayWizard={openDelayWizard}
                    onRightsWizard={openRightsWizard}
                    onShieldWizard={openShieldWizard}
                  />
                ) : (
                  <p className="py-3 text-sm leading-relaxed text-muted">{t.emptyThread}</p>
                )}
              </div>
              <div className="shrink-0 px-2 pb-2">
                <ChatInput
                  locale={locale}
                  value={draft}
                  onChange={setDraft}
                  onSend={(payload) => {
                    void handleSend(payload);
                  }}
                  disabled={sending}
                  composerId="echomind-composer-desktop"
                />
              </div>
            </section>
          </div>

          {/* Zero-height anchor at the top of the wizard surfaces
              (round 5): scrollToSurface() brings an opened wizard
              into view — without it, a wizard opened from the fixed
              footer sits below the fold and the tap looks dead. */}
          {surface !== "home" ? <div id="echomind-surface" aria-hidden className="scroll-mt-3" /> : null}

          {surface === "delay" ? (
            <DelayRepayWizard
              locale={locale}
              prefill={delayPrefill}
              onClose={() => setSurface("home")}
              onTracked={trackWatch}
            />
          ) : null}
          {surface === "rights" ? (
            <ConsumerRightsWizard
              locale={locale}
              prefill={rightsPrefill}
              onClose={() => setSurface("home")}
              onTracked={trackWatch}
            />
          ) : null}
          {surface === "shield" ? (
            <OverdraftShieldWizard
              locale={locale}
              prefill={shieldPrefill}
              onClose={() => setSurface("home")}
              onTracked={trackWatch}
            />
          ) : null}
          {surface === "scan" ? (
            <DocumentUpload
              locale={locale}
              onParsed={trackDocument}
              onOpenPillar={openParsedPillar}
            />
          ) : null}
          {surface === "travel" ? (
            <section className="echomind-glass rounded-[1.6rem] px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold/80">
                {travelText(locale).title}
              </p>
              <p className="mt-1 text-sm text-muted">{travelText(locale).hint}</p>
            </section>
          ) : null}
          {surface === "log" ? (
            <section className="echomind-glass rounded-[1.6rem] px-4 py-3">
              <div className="flex items-center gap-2">
                <p className="min-w-0 flex-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-gold/80">
                  {copy[locale].logTitle}
                </p>
                <button
                  type="button"
                  className="min-h-11 rounded-full border border-gold/40 px-3 text-sm text-gold"
                  onClick={() => setSurface("home")}
                >
                  {copy[locale].logClose}
                </button>
              </div>
              {actionRecords.length === 0 ? (
                <p className="mt-2 text-sm text-muted">
                  {copy[locale].logEmpty}
                </p>
              ) : (
                <ul className="mt-2 flex flex-col gap-2">
                  {actionRecords.map((record) => (
                    <li
                      key={record.id}
                      className="flex flex-wrap items-center gap-2 rounded-[1rem] border border-gold/20 px-3 py-2"
                    >
                      <span className="text-xs text-muted">
                        {new Date(record.ts).toLocaleTimeString(
                          locale === "fa" ? "fa-IR" : "en-GB",
                          { hour: "2-digit", minute: "2-digit" },
                        )}
                      </span>
                      <span className="min-w-0 flex-1 text-sm text-ink">
                        {record.receipt}
                      </span>
                      <span className="text-xs text-muted">
                        {record.result === "done"
                          ? copy[locale].logStatusDone
                          : record.result === "undone"
                            ? copy[locale].logStatusUndone
                            : record.result === "clarified"
                              ? copy[locale].logStatusClarified
                              : copy[locale].logStatusFailed}
                      </span>
                      {record.undoable && record.result === "done" ? (
                        <button
                          type="button"
                          className="min-h-11 rounded-full bg-gold px-3 text-sm font-semibold text-obsidian"
                          onClick={() => void handleTapUndo(record)}
                        >
                          {copy[locale].undoButton}
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-3 text-xs text-muted">
                {copy[locale].logClearNote}
              </p>
              {logClearArmed ? (
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    className="min-h-11 rounded-full bg-gold px-4 text-sm font-semibold text-obsidian"
                    onClick={() => {
                      actionLog.clear();
                      refreshActionRecords();
                      setReceiptCard(null);
                      setLogClearArmed(false);
                    }}
                  >
                    {copy[locale].logClearConfirm}
                  </button>
                  <button
                    type="button"
                    className="min-h-11 rounded-full border border-gold/40 px-4 text-sm text-gold"
                    onClick={() => setLogClearArmed(false)}
                  >
                    {copy[locale].logClearCancel}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="mt-2 min-h-11 rounded-full border border-gold/40 px-4 text-sm text-gold"
                  onClick={() => setLogClearArmed(true)}
                >
                  {copy[locale].logClear}
                </button>
              )}
            </section>
          ) : null}

          {pendingAction ? (
            <section className="rounded-[1.4rem] border border-gold/40 bg-gold/10 p-4" aria-live="polite">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold">
                {locale === "fa" ? "تأیید اقدام" : "Confirm action"}
              </p>
              <p className="mt-1 text-sm text-ink">{pendingAction.summary}</p>
              <p className="mt-1 text-xs text-muted">
                {locale === "fa"
                  ? "تا وقتی تأیید نکنی، EchoMind این اقدام را اجرا نمی‌کند."
                  : "EchoMind will not execute this action until you confirm it."}
              </p>
              {authorityError ? <p className="mt-2 text-xs text-red-300">{authorityError}</p> : null}
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={authorityBusy}
                  className="min-h-11 rounded-full bg-gold px-4 text-sm font-semibold text-obsidian disabled:opacity-50"
                  onClick={async () => {
                    setAuthorityBusy(true);
                    setAuthorityError(null);
                    try {
                      const executed = await confirmAction(pendingAction.id);
                      if (executed.status !== "executed") {
                        throw new ApiError("The action was not executed.", { code: "authority_not_executed" });
                      }
                      if (pendingWatch) {
                        setWatches((prev) => upsertWatch(prev, pendingWatch));
                        memory.rememberWatch(pendingWatch);
                      }
                      setPendingAction(null);
                      setPendingWatch(null);
                    } catch (error) {
                      setAuthorityError(error instanceof ApiError ? error.message : "Action failed.");
                    } finally {
                      setAuthorityBusy(false);
                    }
                  }}
                >
                  {locale === "fa" ? "تأیید و اجرا" : "Confirm & run"}
                </button>
                <button
                  type="button"
                  disabled={authorityBusy}
                  className="min-h-11 rounded-full border border-white/[0.09] px-4 text-sm font-semibold text-ink-soft disabled:opacity-50"
                  onClick={async () => {
                    setAuthorityBusy(true);
                    try {
                      await cancelAction(pendingAction.id);
                    } catch {
                      // Cancellation is fail-closed; the unconfirmed action cannot execute.
                    } finally {
                      setPendingAction(null);
                      setPendingWatch(null);
                      setAuthorityBusy(false);
                    }
                  }}
                >
                  {locale === "fa" ? "لغو" : "Cancel"}
                </button>
              </div>
            </section>
          ) : authorityError ? (
            <p role="alert" className="rounded-2xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
              {authorityError}
            </p>
          ) : null}

          {messages.length > 0 ? (
            <section className="flex flex-col gap-3 lg:hidden" aria-label={t.chatTitle}>
              <ThreadMessages
                messages={messages}
                locale={locale}
                shellDir={shellDir}
                onDelayWizard={openDelayWizard}
                onRightsWizard={openRightsWizard}
                onShieldWizard={openShieldWizard}
              />
            </section>
          ) : null}
        </div>
      </main>
      </div>

      {/* Mobile floating bottom dock — hidden on desktop, where the
          same ChatInput lives at the foot of the Chat panel. */}
      <div className="shrink-0 lg:hidden">
      <ChatInput
        locale={locale}
        value={draft}
        onChange={setDraft}
        onSend={(payload) => {
          void handleSend(payload);
        }}
        disabled={sending}
        leading={
          <ContextualSuggestions
            locale={locale}
            suggestions={suggestions}
            onPick={handleSuggestionPick}
          />
        }
      />
      </div>
      <ContextDrawer
        open={contextOpen}
        onClose={() => setContextOpen(false)}
        locale={locale}
        workflow={workflow}
        documentLabel={documentLabel}
        memoryLabel={memoryLabel}
        onClear={clearContext}
        bundle={bundle}
        balance={balance}
        threshold={threshold}
        onBalanceChange={setBalance}
        onThresholdChange={setThreshold}
        onOpenPillar={openParsedPillar}
        onRecommendation={(item) => openParsedPillar(item.action_pillar)}
        preferences={preferences}
        tagText={tagText}
        lifeSnapshot={lifeSnapshot}
        onLifeChanged={async () => {
          const next = await getLifeSnapshot();
          setLifeSnapshot(next);
        }}
        onSavePreferences={async (prefs, tags) => {
          const labels = tags
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean)
            .map((label) => ({ label, active: true }));
          await Promise.all([savePreferences(prefs), saveContextTags(labels)]);
          setPreferences(prefs);
          setTagText(tags);
        }}
      />
    </div>
  );
}
