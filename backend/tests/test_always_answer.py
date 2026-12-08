"""Always-answer rule: EchoMind must ALWAYS answer, naming what is missing.

When a message needs a connector that is not connected/configured, or
needs the model while no model is connected, the reply must say so in
the user's language and name the missing thing — instead of calling
the LLM or returning a generic error. Mahdi's rule (6 Dec 2026): the
no-model reply must NEVER instruct creating a Gemini key or setting
hosting variables; model keys live server-side only. These tests
assert the reply text names the missing thing, carries no key
instructions, and that no LLM call is attempted in those cases.
"""

import json

from fastapi.testclient import TestClient

from app.api.endpoints import chat as chat_module
from app.auth import require_user
from app.main import app
from app.schemas.chat import ChatMetadata
from app.services import guidance, pillars
from app.services.pillars import process_message

client = TestClient(app)


def _no_llm(*args, **kwargs):
    raise AssertionError("LLM must not be called for a guidance reply")


def _chat(user_id: str, message: str, locale: str = "fa"):
    return process_message(user_id, message, locale, "conv-1", ChatMetadata())


def _set_status(monkeypatch, module_name: str, status: dict):
    module = getattr(guidance, module_name)
    monkeypatch.setattr(module, "status", lambda user_id: dict(status))


def _set_google(monkeypatch, *, connected: bool, scopes: list | None = None):
    _set_status(
        monkeypatch,
        "google_connector",
        {"configured": True, "connected": connected, "scopes": scopes or []},
    )


def _parse_sse(text: str):
    """Parse SSE the way the frontend's stream parser does."""
    events = []
    for block in text.split("\n\n"):
        if not block.strip():
            continue
        event = None
        data = None
        for line in block.split("\n"):
            if line.startswith("event:"):
                event = line[6:].strip()
            elif line.startswith("data:"):
                data = json.loads(line[5:].strip())
        events.append((event, data))
    return events


# --- missing Instagram -----------------------------------------------

def test_instagram_missing_replies_with_guidance_no_llm(monkeypatch) -> None:
    monkeypatch.setattr(pillars, "generate_with_memory", _no_llm)
    _set_status(monkeypatch, "instagram_connector", {"configured": True, "connected": False})
    reply = _chat("user-a", "برو تو اینستاگرام آخرین چیزمو نگاه کن")
    assert reply.engine == "guidance"
    assert "اینستاگرام" in reply.message
    assert "متصل کن" in reply.message
    assert reply.metadata.get("connector") == "instagram"


def test_instagram_not_set_up_names_the_setup(monkeypatch) -> None:
    monkeypatch.setattr(pillars, "generate_with_memory", _no_llm)
    _set_status(monkeypatch, "instagram_connector", {"configured": False, "connected": False})
    reply = _chat("user-a", "برو تو اینستاگرام آخرین چیزمو نگاه کن")
    assert "اینستاگرام" in reply.message
    assert "Meta app" in reply.message


def test_instagram_connected_falls_through_to_no_model_guidance(monkeypatch) -> None:
    monkeypatch.setattr(pillars, "generate_with_memory", _no_llm)
    monkeypatch.setattr(guidance.gemini, "is_configured", lambda: False)
    _set_status(monkeypatch, "instagram_connector", {"configured": True, "connected": True, "username": "oldembermusic"})
    reply = _chat("user-a", "برو تو اینستاگرام آخرین چیزمو نگاه کن")
    assert "مدل وصل نیست" in reply.message
    assert "aistudio" not in reply.message


# --- open-app commands are never connector guidance (7 Dec 2026) ---
# Mahdi's phone test: «اینستاگرام رد بازکن» was answered with the
# Meta-app setup guidance instead of opening Instagram. Opening an
# app on the phone needs no connector; a whole-message open command
# for a known app must not be intercepted by connector guidance.
# «رد» is the one-letter slip for «رو»; «بازکن» the joined verb.

def test_open_instagram_command_skips_connector_guidance(monkeypatch) -> None:
    monkeypatch.setattr(pillars, "generate_with_memory", _no_llm)
    monkeypatch.setattr(guidance.gemini, "is_configured", lambda: False)
    _set_status(monkeypatch, "instagram_connector", {"configured": False, "connected": False})
    reply = _chat("user-a", "اینستاگرام رو باز کن")
    assert "Meta app" not in reply.message
    assert reply.metadata.get("connector") != "instagram"
    assert "مدل وصل نیست" in reply.message


def test_open_instagram_particle_slip_skips_connector_guidance(monkeypatch) -> None:
    monkeypatch.setattr(pillars, "generate_with_memory", _no_llm)
    monkeypatch.setattr(guidance.gemini, "is_configured", lambda: False)
    _set_status(monkeypatch, "instagram_connector", {"configured": False, "connected": False})
    reply = _chat("user-a", "اینستاگرام رد بازکن")
    assert "Meta app" not in reply.message
    assert reply.metadata.get("connector") != "instagram"
    assert "مدل وصل نیست" in reply.message


def test_open_instagram_english_skips_connector_guidance(monkeypatch) -> None:
    monkeypatch.setattr(pillars, "generate_with_memory", _no_llm)
    monkeypatch.setattr(guidance.gemini, "is_configured", lambda: False)
    _set_status(monkeypatch, "instagram_connector", {"configured": False, "connected": False})
    reply = _chat("user-a", "open instagram", locale="en")
    assert "Meta app" not in reply.message
    assert reply.metadata.get("connector") != "instagram"


def test_instagram_question_keeps_connector_guidance(monkeypatch) -> None:
    # A question ABOUT Instagram is a topic message, not an open
    # command — its guidance stays.
    monkeypatch.setattr(pillars, "generate_with_memory", _no_llm)
    _set_status(monkeypatch, "instagram_connector", {"configured": False, "connected": False})
    reply = _chat("user-a", "اینستاگرام چیه؟")
    assert "Meta app" in reply.message
    assert reply.metadata.get("connector") == "instagram"


# --- Google-scope connectors ------------------------------------------

def test_youtube_scope_missing_asks_for_request_access(monkeypatch) -> None:
    monkeypatch.setattr(pillars, "generate_with_memory", _no_llm)
    _set_status(monkeypatch, "youtube_connector", {"configured": True, "connected": False, "scopes": []})
    _set_google(monkeypatch, connected=True, scopes=["https://www.googleapis.com/auth/gmail.readonly"])
    reply = _chat("user-a", "آخرین ویدیوی یوتیوبم رو نشون بده")
    assert "یوتیوب" in reply.message
    assert "درخواست دسترسی" in reply.message


def test_youtube_with_google_disconnected_asks_to_connect_google(monkeypatch) -> None:
    monkeypatch.setattr(pillars, "generate_with_memory", _no_llm)
    _set_status(monkeypatch, "youtube_connector", {"configured": True, "connected": False, "scopes": []})
    _set_google(monkeypatch, connected=False)
    reply = _chat("user-a", "آخرین ویدیوی یوتیوبم رو نشون بده")
    assert "گوگل" in reply.message
    assert "متصل کن" in reply.message


def test_drive_scope_missing_names_drive(monkeypatch) -> None:
    monkeypatch.setattr(pillars, "generate_with_memory", _no_llm)
    _set_status(monkeypatch, "drive_connector", {"configured": True, "connected": False, "scopes": []})
    _set_google(monkeypatch, connected=True, scopes=[])
    reply = _chat("user-a", "فایل قرارداد رو تو درایو پیدا کن")
    assert "درایو" in reply.message
    assert "درخواست دسترسی" in reply.message


# --- Bank --------------------------------------------------------------

def test_bank_not_set_up_names_truelayer(monkeypatch) -> None:
    monkeypatch.setattr(pillars, "generate_with_memory", _no_llm)
    _set_status(monkeypatch, "truelayer_connector", {"configured": False, "connected": False})
    reply = _chat("user-a", "موجودی بانکم چقدره؟")
    assert "بانک" in reply.message
    assert "TrueLayer" in reply.message


# --- no model connected -------------------------------------------------

# Mahdi's rule (6 Dec 2026 phone test): when no model is connected the
# reply says so honestly and NEVER instructs creating a Gemini key,
# opening aistudio, or setting Railway variables. Keys are server-side
# only and never the user's job.
_FORBIDDEN_IN_NO_MODEL_REPLY = (
    "aistudio",
    "Railway",
    "GEMINI_API_KEY",
    "Create API key",
    "کلید",
)


def test_open_ended_without_model_says_so_honestly(monkeypatch) -> None:
    monkeypatch.setattr(pillars, "generate_with_memory", _no_llm)
    monkeypatch.setattr(guidance.gemini, "is_configured", lambda: False)
    reply = _chat("user-a", "برام یه شعر بگو")
    assert reply.engine == "guidance"
    assert reply.message == (
        "هنوز نمی‌توانم به سوال‌های باز جواب بدهم — مدل وصل نیست. "
        "اپ‌هات رو می‌تونم باز کنم و به چیزهایی که موتورهای داخلی‌ام بلدن "
        "جواب بدم؛ یکی از اونا رو بپرس."
    )
    for forbidden in _FORBIDDEN_IN_NO_MODEL_REPLY:
        assert forbidden not in reply.message


def test_open_gmail_question_gets_honest_no_model_reply(monkeypatch) -> None:
    # The exact phrase from Mahdi's 6 Dec phone test. The app's local
    # open-app parser opens Gmail for this; if it ever reaches chat,
    # the reply must still be the honest no-model message, with no
    # key instructions.
    monkeypatch.setattr(pillars, "generate_with_memory", _no_llm)
    monkeypatch.setattr(guidance.gemini, "is_configured", lambda: False)
    reply = _chat("user-a", "می‌تونی جیمیل منو باز کنی")
    assert reply.engine == "guidance"
    assert "مدل وصل نیست" in reply.message
    for forbidden in _FORBIDDEN_IN_NO_MODEL_REPLY:
        assert forbidden not in reply.message


def test_no_model_message_has_no_key_instructions_in_either_language() -> None:
    texts = guidance._MESSAGES["model"]["not_connected"]
    assert "no model is connected" in texts["en"]
    assert "مدل وصل نیست" in texts["fa"]
    for text in texts.values():
        for forbidden in _FORBIDDEN_IN_NO_MODEL_REPLY:
            assert forbidden not in text
    assert "key" not in texts["en"].lower()


def test_english_message_gets_english_guidance(monkeypatch) -> None:
    monkeypatch.setattr(pillars, "generate_with_memory", _no_llm)
    _set_status(monkeypatch, "instagram_connector", {"configured": True, "connected": False})
    reply = _chat("user-a", "look at my latest Instagram post", locale="en")
    assert "Instagram" in reply.message
    assert "Connect" in reply.message
    assert "اینستاگرام" not in reply.message


def test_gemini_configured_skips_guidance(monkeypatch) -> None:
    monkeypatch.setattr(guidance.gemini, "is_configured", lambda: True)
    monkeypatch.setattr(
        pillars,
        "generate_with_memory",
        lambda prompt: {
            "status": "ok",
            "text": "MODEL REPLY",
            "injected": False,
            "model": "gemini-test",
            "prompt_chars": 10,
        },
    )
    reply = _chat("user-a", "برام یه شعر بگو")
    assert "MODEL REPLY" in reply.message
    assert reply.engine != "guidance"


def test_configured_gemini_empty_reply_falls_through_to_the_pack(monkeypatch) -> None:
    # The pack fallback still exists: with the key configured but the
    # model returning nothing, the reply is the pillar pack message.
    monkeypatch.setattr(guidance.gemini, "is_configured", lambda: True)
    monkeypatch.setattr(
        pillars,
        "generate_with_memory",
        lambda prompt: {
            "status": "ok",
            "text": "",
            "injected": False,
            "model": "gemini-test",
            "prompt_chars": 10,
        },
    )
    reply = _chat("user-a", "what is the meaning of life?")
    assert reply.engine == "placeholder"
    assert reply.metadata.get("memory_injected") is True
    assert reply.message


# --- stream endpoint ----------------------------------------------------

def test_stream_instagram_guidance_renders_as_sse(monkeypatch) -> None:
    monkeypatch.setattr(chat_module, "stream_text", _no_llm)
    _set_status(monkeypatch, "instagram_connector", {"configured": True, "connected": False})
    response = client.post(
        "/api/v1/chat/stream",
        json={"message": "برو تو اینستاگرام آخرین چیزمو نگاه کن", "locale": "fa"},
    )
    assert response.status_code == 200
    events = _parse_sse(response.text)
    kinds = [event for event, _ in events]
    assert kinds == ["meta", "delta", "done"]
    delta = next(data for event, data in events if event == "delta")
    assert "اینستاگرام" in delta["text"]
    assert "متصل کن" in delta["text"]
    meta = next(data for event, data in events if event == "meta")
    assert meta["conversation_id"]


def test_stream_open_ended_without_model_gets_guidance_not_503(monkeypatch) -> None:
    monkeypatch.setattr(chat_module, "stream_text", _no_llm)
    monkeypatch.setattr(guidance.gemini, "is_configured", lambda: False)
    response = client.post(
        "/api/v1/chat/stream",
        json={"message": "برام یه شعر بگو", "locale": "fa"},
    )
    assert response.status_code == 200
    events = _parse_sse(response.text)
    delta = next(data for event, data in events if event == "delta")
    assert "مدل وصل نیست" in delta["text"]
    assert "aistudio" not in delta["text"]
    assert "Railway" not in delta["text"]


def test_stream_intent_reply_still_works_without_gemini(monkeypatch) -> None:
    monkeypatch.setattr(chat_module, "stream_text", _no_llm)
    response = client.post("/api/v1/chat/stream", json={"message": "سلام", "locale": "fa"})
    assert response.status_code == 200
    events = _parse_sse(response.text)
    delta = next(data for event, data in events if event == "delta")
    assert "سلام" in delta["text"]


# --- not signed in: the existing honest error is kept -------------------

def test_chat_without_sign_in_returns_401() -> None:
    app.dependency_overrides.pop(require_user, None)
    response = client.post("/api/v1/chat", json={"message": "سلام", "locale": "fa"})
    assert response.status_code == 401
