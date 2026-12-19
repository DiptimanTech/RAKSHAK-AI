import asyncio
import json
import logging
import os
import re
from functools import lru_cache
from pathlib import Path
from threading import Lock

import torch
import torch.nn.functional as functional
from transformers import AutoModel, AutoModelForSequenceClassification, AutoTokenizer


logger = logging.getLogger(__name__)
ROOT = Path(__file__).resolve().parents[3]
DEFAULT_CHECKPOINT = "backend/models/modernbert"
MODEL_NAME = "ModernBERT"
MODEL_TIMEOUT = 6

# Short reference messages allow the installed base encoder to compare the
# meaning of a message with known categories without a random classifier head.
REFERENCE_MESSAGES = {
    "safe": (
        "Can we move our team meeting to tomorrow afternoon?",
        "Here are the notes from the project meeting we just attended.",
        "I will be home at six. Would you like me to pick up dinner?",
        "Thanks for your help. I have finished the draft as we discussed.",
        "Your appointment is confirmed for Friday. No action is required.",
    ),
    "phishing": (
        "Your bank account will be suspended. Verify your password and one-time code immediately.",
        "We detected unusual account activity. Click the link to restore your access.",
        "Your mailbox is full. Sign in with your email password to keep your account active.",
        "Send the verification code from your phone so we can unlock your account.",
        "Your payment failed. Enter your card details again to avoid account suspension.",
    ),
    "spam": (
        "Congratulations! You won a free prize. Claim your reward today.",
        "Exclusive offer for new customers. Buy now to save on every order.",
        "Earn extra money from home with this limited time promotion.",
        "Get a free gift now. This special sale ends tonight.",
        "Sign up today for unsolicited discounts and special offers.",
    ),
    "suspicious": (
        "I need you to buy gift cards right now and send me the codes. Keep this between us.",
        "Our payment details have changed. Send the invoice amount to a new bank account.",
        "Pay a small fee before we can release your delivery.",
        "I am your new manager. Transfer the money today and do not call me to confirm.",
        "Install this unexpected attachment so I can help fix your computer remotely.",
    ),
}

EXPLANATIONS = {
    "safe": "The wording resembles an ordinary message. Verify the sender if it arrived unexpectedly.",
    "phishing": "The wording resembles messages that try to obtain passwords, codes, or payment details.",
    "spam": "The wording resembles unsolicited promotions or prize offers.",
    "suspicious": "The wording resembles messages that pressure people into payments, downloads, or other risky actions.",
}
LABELS = {
    "benign": "safe", "legitimate": "safe", "ham": "safe",
    "malicious": "phishing", "fraud": "suspicious",
    **{category: category for category in EXPLANATIONS},
}
VERDICTS = {"safe": "safe", "phishing": "malicious", "spam": "suspicious", "suspicious": "suspicious"}
# These cutoffs are similarity checks for reference matching, not probabilities.
MIN_SIMILARITY = 0.33
MIN_MARGIN = 0.06
SAFE_SIMILARITY = 0.50
SAFE_MARGIN = 0.12
SENSITIVE_CONTENT = re.compile(
    r"https?://|\b(?:password|passcode|otp|verification code|one[- ]time code|bank details|"
    r"card details|gift cards?|wire transfer|send money|download|attachment)\b",
    re.IGNORECASE,
)
load_lock = Lock()


def checkpoint_path() -> Path:
    path = Path(os.getenv("LOCAL_MODEL_PATH") or DEFAULT_CHECKPOINT)
    if path.is_absolute():
        return path
    # Resolve paths consistently from both the repository and backend launch directories.
    root_relative = ROOT / path
    return root_relative if root_relative.is_dir() else ROOT / "backend" / path


def checkpoint_mode(path: Path) -> str | None:
    try:
        config = json.loads((path / "config.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(config, dict) or config.get("model_type") != "modernbert":
        return None
    if not any((path / name).is_file() for name in ("model.safetensors", "model.safetensors.index.json")):
        return None
    if not (path / "tokenizer.json").is_file():
        return None
    architectures = config.get("architectures") or []
    if "ModernBertForSequenceClassification" in architectures:
        labels = config.get("id2label", {})
        return "classifier" if isinstance(labels, dict) and labels and all(
            str(label).lower() in LABELS for label in labels.values()
        ) else None
    if "ModernBertForMaskedLM" in architectures or "ModernBertModel" in architectures:
        return "encoder"
    return None


def local_model_configured() -> bool:
    return checkpoint_mode(checkpoint_path()) is not None


class ModelRuntime:
    def __init__(self, path: Path, mode: str):
        self.mode = mode
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        self.tokenizer = AutoTokenizer.from_pretrained(path, local_files_only=True, trust_remote_code=False)
        model_type = AutoModelForSequenceClassification if mode == "classifier" else AutoModel
        self.model, loading = model_type.from_pretrained(
            path, local_files_only=True, trust_remote_code=False, use_safetensors=True,
            output_loading_info=True,
        )
        if loading["missing_keys"] or loading.get("mismatched_keys"):
            raise ValueError("The local checkpoint does not contain all required model weights.")
        self.model.to(self.device).eval()
        self.lock = Lock()
        self.references = None

    def tokens(self, texts: list[str]):
        return self.tokenizer(
            texts, return_tensors="pt", truncation=True, max_length=512, padding=True,
        ).to(self.device)

    @torch.inference_mode()
    def embed(self, texts: list[str]) -> torch.Tensor:
        inputs = self.tokens(texts)
        encoder = self.model.base_model if self.mode == "classifier" else self.model
        states = encoder(**inputs).last_hidden_state
        mask = inputs["attention_mask"].unsqueeze(-1)
        pooled = (states * mask).sum(dim=1) / mask.sum(dim=1).clamp_min(1)
        return functional.normalize(pooled, dim=1)

    @torch.inference_mode()
    def classify(self, text: str) -> tuple[str | None, float | None]:
        with self.lock:
            if self.mode == "classifier":
                probs = self.model(**self.tokens([text])).logits.softmax(dim=-1)[0]
                label = str(self.model.config.id2label[int(probs.argmax())]).lower()
                return LABELS.get(label), float(probs.max())
            if self.references is None:
                rows = self.embed([sample for samples in REFERENCE_MESSAGES.values() for sample in samples])
                center = rows.mean(dim=0)
                self.references = (center, functional.normalize(rows - center, dim=1))
            center, references = self.references
            query = functional.normalize(self.embed([text]) - center, dim=1)
            similarities = (query @ references.T)[0]
            scores = {}
            offset = 0
            for category, samples in REFERENCE_MESSAGES.items():
                scores[category] = float(similarities[offset:offset + len(samples)].max())
                offset += len(samples)
            ordered = sorted(scores, key=scores.__getitem__, reverse=True)
            category, second = ordered[:2]
            minimum = SAFE_SIMILARITY if category == "safe" else MIN_SIMILARITY
            margin = SAFE_MARGIN if category == "safe" else MIN_MARGIN
            if scores[category] < minimum or scores[category] - scores[second] < margin:
                return None, None
            return category, None

    def choose(self, context: str, options: dict[str, str]) -> str:
        with self.lock:
            rows = self.embed([context, *options.values()])
            similarities = rows[1:] @ rows[0]
            return list(options)[int(similarities.argmax())]


@lru_cache(maxsize=1)
def load_runtime(path: Path) -> ModelRuntime:
    mode = checkpoint_mode(path)
    if not mode:
        raise ValueError("No compatible ModernBERT checkpoint is configured.")
    return ModelRuntime(path, mode)


def runtime() -> ModelRuntime:
    # Initialize once per backend process, including during concurrent fallbacks.
    with load_lock:
        return load_runtime(checkpoint_path())


class LocalModelProvider:
    """Offline ModernBERT message analysis with conservative result handling."""

    def _predict(self, text: str) -> dict:
        engine = runtime()
        # A base text encoder has no evidence about the reputation of a bare URL.
        if engine.mode == "encoder" and len(text.split()) < 4:
            return self._unknown("The offline model needs message text to assess it. URL reputation could not be verified offline.")
        category, confidence = engine.classify(text)
        if engine.mode == "encoder" and category == "safe" and (
            len(text) > 1200 or SENSITIVE_CONTENT.search(text)
        ):
            category = None
        if category is None:
            return self._unknown("ModernBERT could not classify this message confidently. Verify it through a trusted source.")
        verdict = VERDICTS[category]
        risk_score = None
        if confidence is not None:
            risk_score = (1.0 - confidence) if verdict == "safe" else confidence
        return {
            "success": True,
            "status": "success",
            "provider": "local",
            "model": MODEL_NAME,
            "category": category,
            "verdict": verdict,
            "risk_score": risk_score,
            "confidence": confidence,
            "explanation": EXPLANATIONS[category],
            "reasons": [],
        }

    @staticmethod
    def _unknown(message: str, *, available: bool = True) -> dict:
        return {
            "success": False,
            "status": "success" if available else "unavailable",
            "provider": "local",
            "model": MODEL_NAME,
            "category": None,
            "verdict": "unknown",
            "risk_score": None,
            "confidence": None,
            "explanation": message,
            "reasons": [],
        }

    async def analyze(self, text: str) -> dict:
        try:
            return await asyncio.to_thread(self._predict, text)
        except Exception as error:
            logger.warning("Local ModernBERT unavailable (%s).", type(error).__name__)
            return self._unknown("The offline model could not complete this check.", available=False)

    async def choose_guidance(self, context: str, options: dict[str, str]) -> str:
        def choose():
            return runtime().choose(context, options)

        return await asyncio.wait_for(asyncio.to_thread(choose), timeout=MODEL_TIMEOUT)
