import type { Locale } from "./direction";

export type IntentId = "financial" | "rights" | "travel" | "shield";

export const copy = {
  en: {
    appName: "EchoMind",
    tagline: "AI Assistant",
    greeting: "Welcome to EchoMind",
    subtitle: "Choose a path or type a message.",
    phase: "Production · PWA & packaging",
    online: "Online",
    local: "Local",
    offlineBanner: "You're offline. The shell is cached; claims need a connection.",
    langToggle: "Switch language",
    placeholder: "Message EchoMind…",
    send: "Send",
    voiceStart: "Start voice input",
    voiceStop: "Stop listening",
    attach: "Attachment or camera",
    camera: "Camera",
    files: "Files",
    photoLibrary: "Photo library",
    takePhoto: "Take a photo",
    photoDenied:
      "EchoMind can't open your photos — photo access is turned off. Allow it in Settings → Apps → EchoMind → Permissions, then try again.",
    photoError: "Couldn't read that photo. Try another one.",
    recording: "Listening… tap to stop",
    recordingHold: "Recording — release to stop",
    speechUnsupported: "Voice input is not supported in this browser.",
    micDenied:
      "Microphone permission is off. Allow it in Settings → Apps → EchoMind → Permissions, then try again.",
    speechNoSpeech: "No speech detected. Tap the mic and try again.",
    speechNetwork: "Voice recognition needs a network connection.",
    speechAudio: "No microphone was found.",
    speechUnknown: "Voice input failed. Try again.",
    /** Round 4: the recognizer started but never began listening
        (zombie bind on the device) — name the stall, not a generic
        failure. */
    speechStalled:
      "The phone's speech service didn't start. Try again — if it keeps failing, make sure the Google app is enabled.",
    /** Round 9: the endpoint now exists, so this line is only shown
        when BOTH the on-device recognizer AND the server recorder
        cannot start (no MediaRecorder either) — say so plainly. */
    speechServiceMissing:
      "The phone's speech service isn't available, and server transcription couldn't start either — please type for now.",
    /** Round 9 — server transcription states. Every voice attempt
        ends in a visible result, never silence. */
    transcribing: "Turning your voice into text…",
    transcribeKeyMissing:
      "Voice transcription isn't available yet — no model is connected. Type instead for now.",
    transcribeServerOld:
      "The server is still running the older version, so server transcription isn't available yet. Type for now — it arrives with the next server update.",
    transcribeServerBusy:
      "The transcription server is busy right now. Please try again in a moment.",
    transcribeBadAudio:
      "That recording couldn't be read. Try again — speak a little closer to the phone.",
    emptyThread:
      "Your message stays on this device. Live replies connect in a later phase.",
    thinking: "EchoMind is thinking…",
    sendFailed: "Could not reach EchoMind. Check the API and try again.",
    /** Always-answer replies — EchoMind ALWAYS answers, even when the
        server cannot. The reply names the cause in the user's language
        instead of leaving a blank space or a raw error. */
    answerSignIn:
      "I can't answer from your personal data yet — please sign in first, then ask me again.",
    answerServerOld:
      "The server is still running the older version, so the live answer service isn't available yet. Your message was received — the built-in guides still work, and I'll answer fully once the server is updated.",
    answerPhoneOffline:
      "Your phone has no internet — turn on Wi-Fi or mobile data. Your message is saved on this device — try again when you're back online.",
    answerTimeout:
      "The server took too long to answer. Please try again in a moment.",
    answerServerBusy:
      "The server is busy right now. Please try again in a moment.",
    answerFailed:
      "I couldn't reach the server just now. Your message wasn't lost — please try again.",
    /** Round 8: open-app results — the action always answers, even
        when the app cannot be opened. {app} is the app's label.
        The success reply is a receipt (7 Dec 2026): it is sent
        only after the launcher confirms the app opened, so it
        says "done", never "doing". */
    openAppOpened: "Opened {app}.",
    openAppNotInstalled:
      "{app} isn't installed on this phone — install it first, then ask me again.",
    openAppUnmapped:
      "Your bank doesn't have one app I can open — tell me which bank app you use and I'll open it.",
    openAppUnknown:
      "I don't know an app called \"{app}\". I can open Instagram, YouTube, Gmail, Yahoo Mail, Drive, Docs, Sheets, Calendar, Chrome, WhatsApp, Telegram, Maps or Settings.",
    openAppError:
      "I couldn't open {app} — try opening it yourself and tell me what you see.",
    openAppUnavailable:
      "I can only open apps from the phone app, not from the browser.",
    /** Calendar check (9 Dec 2026): «تقویم رو چک کن» reads the
        phone calendar and answers with the day's events. The
        reply always answers — events, an honest "nothing", or
        the missing permission named with the way to grant it.
        Headers/none/all-day/more are composed by
        formatCalendarReply (calendarCommand.ts). */
    calendarTodayHeader: "Today you have:",
    calendarTomorrowHeader: "Tomorrow you have:",
    calendarNoneToday: "Nothing on your calendar today.",
    calendarNoneTomorrow: "Nothing on your calendar tomorrow.",
    calendarAllDay: "all day",
    calendarNoTitle: "No title",
    calendarMore: "…and {n} more.",
    calendarPermission:
      "I can't read your calendar yet — calendar permission is off. Allow it in Settings → Apps → EchoMind → Permissions → Calendar, then ask me again.",
    calendarUnavailable:
      "I can only read your calendar from the phone app, not from the browser.",
    calendarError:
      "I couldn't read your calendar just now — try again in a moment.",
    /** Receipts + undo (9 Dec 2026): every action says what it
        did; when it cannot be taken back, it says that too —
        short, factual, with the next step when there is one. */
    undoNothing: "There's nothing to undo.",
    undoAlready: "Already undone — nothing left to undo.",
    undoCannotApp: "{app} is open — that can't be undone. You can close it.",
    undoCannotMessage:
      "That message was already sent — it can't be taken back.",
    undoCannotCall: "The call was already placed — it can't be undone.",
    undoCannotInfo: "That was just an answer — there's nothing to undo.",
    undoCannotGeneric: "That can't be undone.",
    undoFailed: "I couldn't undo it — {thing} is already gone.",
    undoOffer: "{last} {thing} is still set — cancel it?",
    undoOfferDeclined: "OK — leaving it as it is.",
    undoDone: "Undid it.",
    /** Confidence honesty: one short question, at most two
        options, instead of a guess. */
    clarifyTwo: "Open {a} or {b}?",
    clarifyOne: "Did you mean {a}?",
    clarifyUnclear: "I didn't catch which one. Try: open Chrome.",
    /** The action log surface ("What I did"). */
    logTitle: "What I did",
    logOpen: "What I did",
    logEmpty: "Nothing yet — actions I take will show up here.",
    logClose: "Close",
    logClear: "Clear history",
    logClearConfirm: "Clear it",
    logClearCancel: "Keep it",
    logClearNote:
      "Clearing removes the history only — it does not undo anything I did.",
    logStatusDone: "Done",
    logStatusUndone: "Undone",
    logStatusFailed: "Didn't work",
    logStatusClarified: "Asked first",
    undoButton: "Undo",
    receiptDismiss: "Dismiss",
    signInPrompt: "Sign in to sync live connections",
    providersSignIn: "Sign in to configure model providers",
    hubSignIn: "Sign in to see the command hub",
    signInSetupNote:
      "Sign-in is being set up — it arrives with the next app update.",
    signInAction: "Sign in",
    authSetup: "Auth setup",
    removeAttachment: "Remove attachment",
    retryAction: "Try again",
    providersOutdated:
      "Providers arrive with the next app update — the server still runs the older version.",
    hubOutdated:
      "The hub arrives with the next app update — the server still runs the older version.",
    delayWizard: "Open Delay Repay calculator",
    rightsWizard: "Open Consumer Rights notice",
    shieldWizard: "Open Overdraft Shield",
    financial: "Financial",
    financialHint: "Overdraft Shield for unexpected fees",
    rights: "Consumer Rights",
    rightsHint: "CRA 2015 refunds and notices",
    travel: "Travel",
    travelHint: "Delay Repay for late UK trains",
    shield: "Shield",
    shieldHint: "Challenge arranged or unarranged charges",
    activeContext: "Active context",
    contextIdle: "Ready — no document or workflow loaded",
    contextClear: "Clear",
    actionDelay: "Delay Repay",
    actionShield: "Overdraft Shield",
    actionScan: "Document Scan",
    actionRights: "Consumer Rights",
    actionHintDelay: "Late UK train claim",
    actionHintShield: "Challenge a bank fee",
    actionHintScan: "Ticket, receipt, or invoice",
    actionTravel: "Travel",
    actionHintTravel: "Book a trip in one tap",
    actionHintRights: "Faulty purchase, your rights",
    /** Cascading deck (home redesign): the four card titles and the
        radar's honest empty state. */
    deckActionRadar: "Action Radar",
    deckPending: "Pending",
    deckQuickTools: "Quick Action Tools",
    deckDelegated: "2. Delegated Outcomes",
    deckConnected: "3. Connected Context & Memory",
    statusActive: "Active",
    statusOffline: "Offline",
    filterLabel: "Filter",
    filterAll: "All",
    filterOverdue: "Overdue",
    filterDueSoon: "Due soon",
    filterPending: "Pending",
    radarItemsTitle: "Open items",
    radarNoItems: "Nothing in this filter.",
    radarItemObligation: "Deadline",
    radarItemPromise: "Promise",
    chatTitle: "Chat",
    toolMenu: "More about this tool",
    scanRowTitle: "Document Scan",
    memoryGraphTitle: "Connected apps",
    memoryGraphHint: "Tap a node to see what it powers.",
    avatarLabel: "Account",
    railHome: "Home",
    railTools: "Tools",
    railRadar: "Radar",
    railDelegated: "Delegated",
    railMemory: "Memory",
    railChat: "Chat",
    railContext: "Context",
    railSignOut: "Sign out",
    radarEmpty: "Sign in to see your deadlines, promises and follow-ups.",
    contextOpen: "Local context",
    contextClose: "Close context",
    contextTab: "Context",
    trackingTab: "Tracking",
    providersTitle: "Model providers",
    providersHint: "Pick the model EchoMind answers with. Keys stay on the server and are never shown.",
    providersActive: "Active",
    providersReady: "Ready",
    providersNeedsKey: "Needs key",
    providersNeedsEndpoint: "Needs endpoint",
    providersEmptySlot: "Empty slot — add a provider",
    providersApiKey: "API key",
    providersApiKeyPlaceholder: "Paste the API key…",
    providersSaveKey: "Save key",
    providersSave: "Save",
    providersTest: "Test",
    providersActivate: "Set active",
    providersDelete: "Remove",
    providersModel: "Model",
    providersEndpoint: "Endpoint",
    providersName: "Name",
    providersKeySaved: "Key saved.",
    providersSaved: "Saved.",
    providersTestOk: "The key and endpoint work.",
    providersTestFail: "The provider did not answer. Check the key and endpoint.",
    providersAdd: "Add another provider",
    providersUnavailable: "Providers could not be read.",
    providersKeySet: "Key set — never shown again.",
    hubTitle: "Command hub",
    hubHint:
      "The hub runs the work EchoMind hands over, so you can command it hands-free by voice. Plug in any hub you like — MENTOR is one example.",
    hubEmpty: "No hub connected yet",
    hubReady: "Ready",
    hubPaused: "Agents paused",
    hubNeedsSignIn: "Needs sign-in",
    hubSessionExpired: "Session expired",
    hubUnknown: "Unknown",
    hubEndpoint: "Hub address",
    hubEndpointPlaceholder: "https://mentor-web-production-096b.up.railway.app",
    hubSession: "Hub session cookie",
    hubSessionPlaceholder: "Paste the session cookie from your signed-in hub browser…",
    hubSave: "Save",
    hubSaved: "Saved.",
    hubSessionSet: "Session saved — never shown again.",
    hubHowTo:
      "Sign in to your hub in your browser, copy its session cookie, and paste it here. EchoMind stores it encrypted and never shows it back.",
    hubUnavailable: "Hub status could not be read.",
    hubPausedHint: "The hub's agents are paused — new tasks stay queued until a worker is enabled.",
  },
  fa: {
    appName: "اکومایند",
    tagline: "دستیار هوشمند",
    greeting: "به اکومایند خوش آمدید",
    subtitle: "یک مسیر انتخاب کنید یا پیام بنویسید.",
    phase: "تولید · PWA و بسته‌بندی",
    online: "آنلاین",
    local: "محلی",
    offlineBanner: "آفلاین هستید. پوسته ذخیره شده؛ ثبت ادعا به اتصال نیاز دارد.",
    langToggle: "تغییر زبان",
    placeholder: "پیام به اکومایند…",
    send: "ارسال",
    voiceStart: "شروع ورودی صوتی",
    voiceStop: "توقف شنیدن",
    attach: "پیوست یا دوربین",
    camera: "دوربین",
    files: "فایل",
    photoLibrary: "گالری عکس",
    takePhoto: "گرفتن عکس",
    photoDenied:
      "اکومایند نمی‌تواند به عکس‌های شما دسترسی داشته باشد — دسترسی به عکس خاموش است. در تنظیمات ← برنامه‌ها ← EchoMind ← دسترسی‌ها آن را روشن کنید و دوباره تلاش کنید.",
    photoError: "خواندن آن عکس ممکن نشد. عکس دیگری را امتحان کنید.",
    recording: "در حال شنیدن… برای توقف بزنید",
    recordingHold: "در حال ضبط — برای توقف رها کنید",
    speechUnsupported: "ورودی صوتی در این مرورگر پشتیبانی نمی‌شود.",
    micDenied:
      "دسترسی به میکروفون خاموش است. در تنظیمات ← برنامه‌ها ← EchoMind ← دسترسی‌ها آن را روشن کنید و دوباره تلاش کنید.",
    speechNoSpeech: "صدایی شنیده نشد. دوباره روی میکروفون بزنید.",
    speechNetwork: "تشخیص گفتار به اتصال شبکه نیاز دارد.",
    speechAudio: "میکروفونی پیدا نشد.",
    speechUnknown: "ورودی صوتی ناموفق بود. دوباره تلاش کنید.",
    /** Round 4: the recognizer started but never began listening
        (zombie bind on the device) — name the stall, not a generic
        failure. */
    speechStalled:
      "سرویس گفتار گوشی شروع نشد. دوباره تلاش کنید — اگر باز هم نشد، مطمئن شوید برنامهٔ Google فعال است.",
    /** Round 9: the endpoint now exists, so this line is only shown
        when BOTH the on-device recognizer AND the server recorder
        cannot start (no MediaRecorder either) — say so plainly. */
    speechServiceMissing:
      "سرویس گفتار گوشی در دسترس نیست و رونویسی سرور هم شروع نشد — فعلاً تایپ کنید.",
    /** Round 9 — server transcription states. Every voice attempt
        ends in a visible result, never silence. */
    transcribing: "در حال تبدیل صدا به متن…",
    transcribeKeyMissing:
      "رونویسی صدا هنوز در دسترس نیست — مدل وصل نیست. فعلاً تایپ کن.",
    transcribeServerOld:
      "سرور هنوز نسخهٔ قدیمی را اجرا می‌کند، پس رونویسی سرور هنوز در دسترس نیست. فعلاً تایپ کن — با به‌روزرسانی بعدی سرور می‌آید.",
    transcribeServerBusy:
      "سرور رونویسی الان شلوغ است. لطفاً لحظه‌ای دیگر دوباره تلاش کنید.",
    transcribeBadAudio:
      "آن ضبط خوانده نشد. دوباره تلاش کن — کمی نزدیک‌تر به گوشی صحبت کن.",
    emptyThread:
      "پیام روی همین دستگاه می‌ماند. پاسخ زنده در فازهای بعدی وصل می‌شود.",
    thinking: "اکومایند در حال فکر کردن است…",
    sendFailed: "ارتباط با اکومایند برقرار نشد. API را بررسی کنید و دوباره تلاش کنید.",
    answerSignIn:
      "هنوز نمی‌توانم از داده‌های شخصی‌تان جواب دهم — لطفاً اول وارد شوید و دوباره بپرسید.",
    answerServerOld:
      "سرور هنوز نسخهٔ قدیمی را اجرا می‌کند، پس سرویس پاسخ زنده هنوز در دسترس نیست. پیام‌تان رسید — راهنماهای داخلی هنوز کار می‌کنند و پس از به‌روزرسانی سرور کامل جواب می‌دهم.",
    answerPhoneOffline:
      "اینترنت گوشی وصل نیست — وای‌فای یا دیتا را روشن کن. پیام‌تان روی همین دستگاه ذخیره شد — وقتی آنلاین شدید دوباره تلاش کنید.",
    answerTimeout:
      "سرور دیر جواب داد. لطفاً لحظه‌ای دیگر دوباره تلاش کنید.",
    answerServerBusy:
      "سرور الان شلوغ است. لطفاً لحظه‌ای دیگر دوباره تلاش کنید.",
    answerFailed:
      "الان نتوانستم به سرور وصل شوم. پیام‌تان گم نشده — لطفاً دوباره تلاش کنید.",
    /** Round 8: open-app results — the action always answers, even
        when the app cannot be opened. {app} is the app's label.
        The success reply is a receipt (7 Dec 2026): it is sent
        only after the launcher confirms the app opened, so it
        says "done", never "doing". */
    openAppOpened: "«{app}» رو باز کردم.",
    openAppNotInstalled:
      "«{app}» روی این گوشی نصب نیست — اول نصبش کن، بعد دوباره بگو.",
    openAppUnmapped:
      "بانک یه اپ واحد نداره که بازش کنم — بگو اپ بانکت چیه تا بازش کنم.",
    openAppUnknown:
      "اپی به اسم «{app}» نمی‌شناسم. اینستاگرام، یوتیوب، جیمیل، یاهو میل، درایو، داکس، شیت، تقویم، کروم، واتساپ، تلگرام، نقشه یا تنظیمات رو می‌تونم باز کنم.",
    openAppError:
      "نتونستم «{app}» رو باز کنم — خودت بازش کن و بگو چی می‌بینی.",
    openAppUnavailable:
      "اپ‌ها رو فقط از برنامهٔ گوشی می‌تونم باز کنم، نه از مرورگر.",
    /** Calendar check (9 Dec 2026) — Persian side of the keys
        above: the reply speaks the command's language. */
    calendarTodayHeader: "امروز این‌ها رو داری:",
    calendarTomorrowHeader: "فردا این‌ها رو داری:",
    calendarNoneToday: "امروز چیزی تو تقویمت نیست.",
    calendarNoneTomorrow: "فردا چیزی تو تقویمت نیست.",
    calendarAllDay: "تمام روز",
    calendarNoTitle: "بدون عنوان",
    calendarMore: "…و {n} مورد دیگه.",
    calendarPermission:
      "هنوز نمی‌تونم تقویمت رو بخونم — اجازهٔ تقویم خاموشه. توی تنظیمات ← برنامه‌ها ← EchoMind ← مجوزها ← تقویم روشنش کن، بعد دوباره بپرس.",
    calendarUnavailable:
      "تقویم رو فقط از اپ گوشی می‌تونم بخونم، نه از مرورگر.",
    calendarError:
      "الان نتونستم تقویمت رو بخونم — یه لحظه دیگه دوباره بپرس.",
    /** رسید + برگردون (۹ دسامبر ۲۰۲۶): هر اقدام می‌گوید چه کرد؛
        وقتی برگشت ندارد، همان را می‌گوید — کوتاه و واقعی. */
    undoNothing: "چیزی برای برگردوندن نیست.",
    undoAlready: "برگردونده شد؛ دیگه چیزی نیست.",
    undoCannotApp: "{app} باز شده؛ برگردون نداره. خودت ببندش.",
    undoCannotMessage: "پیام فرستاده شد؛ دیگه برگشت نداره.",
    undoCannotCall: "تماس گرفته شد؛ برگردون نداره.",
    undoCannotInfo: "اون فقط یه جواب بود؛ چیزی برای برگردوندن نیست.",
    undoCannotGeneric: "اون برگردون نداره.",
    undoFailed: "نتونستم برگردونم — {thing} دیگه نیست.",
    undoOffer: "{last} {thing} هنوز هست؛ لغوش کنم؟",
    undoOfferDeclined: "باشه، می‌مونه.",
    undoDone: "برگردوندمش.",
    /** صداقت اطمینان: یک سوال کوتاه، حداکثر دو گزینه، به‌جای حدس. */
    clarifyTwo: "{a} رو باز کنم یا {b} رو؟",
    clarifyOne: "منظورت {a}ه؟",
    clarifyUnclear: "نفهمیدم کدوم رو می‌گی. مثلاً بگو: کروم رو باز کن.",
    /** صفحهٔ لاگ اقدامات («کارهایی که کردم»). */
    logTitle: "کارهایی که کردم",
    logOpen: "کارهایی که کردم",
    logEmpty: "هنوز چیزی نیست — کارهایی که بکنم این‌جا دیده می‌شن.",
    logClose: "بستن",
    logClear: "پاک کردن سابقه",
    logClearConfirm: "پاک کن",
    logClearCancel: "بمونه",
    logClearNote:
      "پاک‌کردن فقط سابقه رو پاک می‌کنه — هیچ کاری رو برنمی‌گردونه.",
    logStatusDone: "انجام شد",
    logStatusUndone: "برگردانده شد",
    logStatusFailed: "نشد",
    logStatusClarified: "اول پرسیدم",
    undoButton: "برگردون",
    receiptDismiss: "بستن",
    signInPrompt: "برای همگام‌سازی اتصالات زنده وارد شوید",
    providersSignIn: "برای تنظیم ارائه‌دهندگان مدل وارد شوید",
    hubSignIn: "برای دیدن هاب فرمان وارد شوید",
    signInSetupNote:
      "ورود در حال راه‌اندازی است — با به‌روزرسانی بعدی برنامه می‌آید.",
    signInAction: "ورود",
    authSetup: "راه‌اندازی ورود",
    removeAttachment: "حذف پیوست",
    retryAction: "دوباره تلاش کن",
    providersOutdated:
      "ارائه‌دهندگان با به‌روزرسانی بعدی برنامه می‌آیند — سرور هنوز نسخهٔ قدیمی را اجرا می‌کند.",
    hubOutdated:
      "هاب با به‌روزرسانی بعدی برنامه می‌آید — سرور هنوز نسخهٔ قدیمی را اجرا می‌کند.",
    delayWizard: "باز کردن محاسبه Delay Repay",
    rightsWizard: "باز کردن نامه حقوق مصرف‌کننده",
    shieldWizard: "باز کردن سپر اضافه برداشت",
    financial: "مالی",
    financialHint: "سپر اضافه برداشت برای کارمزد غیرمنتظره",
    rights: "حقوق مصرف‌کننده",
    rightsHint: "بازپرداخت و نامه قانون ۲۰۱۵",
    travel: "سفر",
    travelHint: "جبران تأخیر قطارهای بریتانیا",
    shield: "سپر",
    shieldHint: "پیگیری کارمزد ترتیبی یا غیرترتیبی",
    activeContext: "زمینه فعال",
    contextIdle: "آماده — سند یا گردش‌کاری بار نشده",
    contextClear: "پاک کردن",
    actionDelay: "Delay Repay",
    actionShield: "سپر اضافه برداشت",
    actionScan: "اسکن سند",
    actionRights: "حقوق مصرف‌کننده",
    actionHintDelay: "ادعای تأخیر قطار",
    actionHintShield: "پیگیری کارمزد بانک",
    actionHintScan: "بلیت، رسید یا فاکتور",
    actionTravel: "سفر",
    actionHintTravel: "رزرو سفر با یک ضربه",
    actionHintRights: "خرید معیوب، حقوق شما",
    /** Cascading deck (home redesign): the four card titles and the
        radar's honest empty state. */
    deckActionRadar: "رادار اقدام",
    deckPending: "در انتظار",
    deckQuickTools: "ابزارهای اقدام سریع",
    deckDelegated: "2. نتایج واگذارشده",
    deckConnected: "3. زمینه و حافظهٔ متصل",
    statusActive: "فعال",
    statusOffline: "آفلاین",
    filterLabel: "پالایش",
    filterAll: "همه",
    filterOverdue: "عقب‌افتاده",
    filterDueSoon: "نزدیک",
    filterPending: "در انتظار",
    radarItemsTitle: "موارد باز",
    radarNoItems: "در این پالایش چیزی نیست.",
    radarItemObligation: "مهلت",
    radarItemPromise: "قول",
    chatTitle: "گفت‌وگو",
    toolMenu: "دربارهٔ این ابزار بیشتر",
    scanRowTitle: "اسکن سند",
    memoryGraphTitle: "برنامه‌های متصل",
    memoryGraphHint: "روی یک گره بزن تا ببینی چه چیزی را تغذیه می‌کند.",
    avatarLabel: "حساب",
    railHome: "خانه",
    railTools: "ابزارها",
    railRadar: "رادار",
    railDelegated: "واگذارشده",
    railMemory: "حافظه",
    railChat: "گفت‌وگو",
    railContext: "زمینه",
    railSignOut: "خروج",
    radarEmpty: "برای دیدن مهلت‌ها، قول‌ها و پیگیری‌ها وارد شوید.",
    contextOpen: "زمینه محلی",
    contextClose: "بستن زمینه",
    contextTab: "زمینه",
    trackingTab: "پیگیری",
    providersTitle: "ارائه‌دهندگان مدل",
    providersHint: "مدلی را انتخاب کنید که اکومایند با آن جواب می‌دهد. کلیدها روی سرور می‌مانند و هرگز نشان داده نمی‌شوند.",
    providersActive: "فعال",
    providersReady: "آماده",
    providersNeedsKey: "کلید لازم دارد",
    providersNeedsEndpoint: "آدرس لازم دارد",
    providersEmptySlot: "جای خالی — یک ارائه‌دهنده اضافه کنید",
    providersApiKey: "کلید API",
    providersApiKeyPlaceholder: "کلید API را اینجا بگذارید…",
    providersSaveKey: "ذخیره کلید",
    providersSave: "ذخیره",
    providersTest: "آزمایش",
    providersActivate: "فعال کن",
    providersDelete: "حذف",
    providersModel: "مدل",
    providersEndpoint: "آدرس",
    providersName: "نام",
    providersKeySaved: "کلید ذخیره شد.",
    providersSaved: "ذخیره شد.",
    providersTestOk: "کلید و آدرس کار می‌کنند.",
    providersTestFail: "ارائه‌دهنده جواب نداد. کلید و آدرس را بررسی کنید.",
    providersAdd: "یک ارائه‌دهنده دیگر اضافه کنید",
    providersUnavailable: "ارائه‌دهندگان خوانده نشدند.",
    providersKeySet: "کلید ذخیره شده — دیگر نشان داده نمی‌شود.",
    hubTitle: "هاب فرمان",
    hubHint:
      "هاب کارهایی را اجرا می‌کند که اکومایند به آن می‌سپارد، تا بتوانید با صدا و بدون دست فرمان بدهید. هر هابی که دوست دارید وصل کنید — منتور یک نمونه است.",
    hubEmpty: "هنوز هابی وصل نشده",
    hubReady: "آماده",
    hubPaused: "ایجنت‌ها متوقف‌اند",
    hubNeedsSignIn: "ورود لازم دارد",
    hubSessionExpired: "نشست منقضی شده",
    hubUnknown: "نامشخص",
    hubEndpoint: "آدرس هاب",
    hubEndpointPlaceholder: "https://mentor-web-production-096b.up.railway.app",
    hubSession: "کوکی نشست هاب",
    hubSessionPlaceholder: "کوکی نشست را از مرورگری که در هاب وارد شده‌اید کپی کنید…",
    hubSave: "ذخیره",
    hubSaved: "ذخیره شد.",
    hubSessionSet: "نشست ذخیره شد — دیگر نشان داده نمی‌شود.",
    hubHowTo:
      "در مرورگر وارد هاب خود شوید، کوکی نشست را کپی کنید و اینجا بگذارید. اکومایند آن را رمزگذاری‌شده نگه می‌دارد و هرگز نشان نمی‌دهد.",
    hubUnavailable: "وضعیت هاب خوانده نشد.",
    hubPausedHint: "ایجنت‌های هاب متوقف‌اند — کارهای جدید در صف می‌مانند تا ورکر فعال شود.",
  },
} as const;

export const intentPrompts: Record<Locale, Record<IntentId, string>> = {
  en: {
    financial: "I was charged an unexpected overdraft fee. Can Overdraft Shield help?",
    rights: "A shop refused my refund on a faulty item. What are my consumer rights?",
    travel: "My train was delayed 45 minutes. Can I claim Delay Repay?",
    shield: "Help me challenge an unarranged overdraft charge on my account.",
  },
  fa: {
    financial: "یک کارمزد اضافه برداشت غیرمنتظره از حسابم کم شده. سپر اضافه برداشت کمک می‌کند؟",
    rights: "فروشگاه بازپرداخت کالای معیوب را رد کرد. حقوق مصرف‌کننده‌ام چیست؟",
    travel: "قطار ۴۵ دقیقه تأخیر داشت. می‌توانم Delay Repay بگیرم؟",
    shield: "کمک کن یک کارمزد اضافه برداشت غیرترتیبی را پیگیری کنم.",
  },
};

export const intents: IntentId[] = [
  "financial",
  "rights",
  "travel",
  "shield",
];
