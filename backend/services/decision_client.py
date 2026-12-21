"""
Shared Gemini Decision API Client (v1beta, Zero Speakeasy Retries)
------------------------------------------------------------------
Centralizes all `/v1beta/decisions` calls across intent routing, geocode country
inference, and day-review 5-dimension rubric scoring.

Invariants:
- MUST receive caller-resolved `genai_client` (never calls `get_cached_client`
  internally, preserving unit-test `patch.object(..., "get_cached_client")` hooks).
- MUST disable Speakeasy default 4-attempt exponential backoff (up to 30s).
- MUST NEVER call `record_model_error` (zero generative circuit-breaker pollution).
- MUST propagate confirmed API key authentication failures (`auth_failed=True`).
"""

from collections.abc import Mapping
from dataclasses import dataclass
import asyncio
import inspect
import json
import math
from typing import Any, Dict, Optional

from services.model_manager import _MODEL_API_ERRORS, is_confirmed_key_auth_failure
from utils.ai_config import get_decision_model


def emit_decision_fallback_log(
    component: str,
    *,
    model: Optional[str],
    reason: str,
    error: Optional[Exception] = None,
    extra: Optional[Dict[str, Any]] = None,
) -> None:
    """Emit a single-line RFC 8259 structured JSON warning with zero PII, zero user text, and zero secrets."""
    try:
        payload: Dict[str, Any] = {
            "severity": "WARNING",
            "event": "decision_fallback",
            "component": str(component or "unknown")[:64],
            "model": str(model or get_decision_model())[:64],
            "reason": str(reason or "unknown")[:64],
        }
        if error is not None:
            payload["error_type"] = type(error).__name__[:64]
            raw_code = getattr(error, "code", None)
            if raw_code is None:
                raw_code = getattr(error, "status_code", None)
            if isinstance(raw_code, int) and not isinstance(raw_code, bool):
                payload["http_status"] = raw_code
        if isinstance(extra, dict):
            for k, v in extra.items():
                if v is None or isinstance(v, (bool, int, str)):
                    payload[str(k)[:48]] = v[:64] if isinstance(v, str) else v
                elif isinstance(v, float):
                    payload[str(k)[:48]] = v if math.isfinite(v) else None
        print(json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False), flush=True)
    except Exception:
        pass


@dataclass(frozen=True)
class DecisionCallResult:
    answers: Optional[Mapping[str, Any]]
    status: str  # "ok" | "unsupported_client" | "sync_mock_client" | "invalid_response" | "timeout" | "auth_failed" | "error"
    model: str
    auth_failed: bool = False
    error: Optional[Exception] = None


def clamp_unit_prob(val: Any) -> Optional[float]:
    """Parse and clamp a finite probability value into [0.0, 1.0]; reject bool/None/NaN/Inf."""
    return clamp_finite_float(val, 0.0, 1.0)


def clamp_finite_float(val: Any, low: float, high: float) -> Optional[float]:
    """Parse and clamp a finite float into [low, high]; reject bool/None/NaN/Inf."""
    if val is None or isinstance(val, bool):
        return None
    try:
        parsed = float(val)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(parsed):
        return None
    if parsed < low:
        return low
    if parsed > high:
        return high
    return parsed


def _disable_speakeasy_retries(decisions_res: Any) -> None:
    """Disable Speakeasy default retry backoff on `aio.decisions.sdk_configuration.retry_config`.

    Handles both live `RetryConfig` instances (mutated in-place for existing unit test
    assertions) and `UNSET` sentinels across google-genai 3.x minor versions.
    """
    sdk_cfg = getattr(decisions_res, "sdk_configuration", None)
    if sdk_cfg is None:
        return
    rc = getattr(sdk_cfg, "retry_config", None)
    rc_type_name = type(rc).__name__
    if rc is not None and rc_type_name == "RetryConfig":
        rc.strategy = "none"
        rc.max_retries = 0
        rc.retry_connection_errors = False
        return
    if rc is not None and "unset" in rc_type_name.lower():
        try:
            from google.genai._gaos.utils.retries import RetryConfig

            sdk_cfg.retry_config = RetryConfig("none", None, False, max_retries=0)
        except Exception:
            pass


async def call_decision(
    genai_client: Any,
    *,
    input_payload: Any,
    questions: Dict[str, Any],
    timeout_sec: float = 1.8,
    outer_timeout_sec: Optional[float] = None,
    model: Optional[str] = None,
) -> DecisionCallResult:
    """Invoke `genai_client.aio.decisions.create` with strict v1beta, 0 retries, and bounded timeout."""
    resolved_model = (model or get_decision_model()).strip() or "gemini-decision-2"
    decisions_res = getattr(getattr(genai_client, "aio", None), "decisions", None)
    create_fn = getattr(decisions_res, "create", None)
    if not callable(create_fn):
        return DecisionCallResult(
            answers=None,
            status="unsupported_client",
            model=resolved_model,
        )

    _disable_speakeasy_retries(decisions_res)
    effective_outer = outer_timeout_sec if outer_timeout_sec is not None else (timeout_sec + 0.4)

    try:
        maybe_coro = create_fn(
            model=resolved_model,
            input=input_payload,
            questions=questions,
            api_version="v1beta",
            timeout=timeout_sec,
        )
        if not inspect.isawaitable(maybe_coro):
            return DecisionCallResult(
                answers=None,
                status="sync_mock_client",
                model=resolved_model,
            )

        resp = await asyncio.wait_for(maybe_coro, timeout=effective_outer)
        answers = getattr(resp, "answers", None)
        if not isinstance(answers, Mapping):
            return DecisionCallResult(
                answers=None,
                status="invalid_response",
                model=resolved_model,
            )
        return DecisionCallResult(
            answers=answers,
            status="ok",
            model=resolved_model,
        )
    except asyncio.TimeoutError as exc:
        return DecisionCallResult(
            answers=None,
            status="timeout",
            model=resolved_model,
            error=exc,
        )
    except _MODEL_API_ERRORS as exc:
        if is_confirmed_key_auth_failure(exc):
            return DecisionCallResult(
                answers=None,
                status="auth_failed",
                model=resolved_model,
                auth_failed=True,
                error=exc,
            )
        return DecisionCallResult(
            answers=None,
            status="error",
            model=resolved_model,
            error=exc,
        )
    except Exception as exc:
        if is_confirmed_key_auth_failure(exc):
            return DecisionCallResult(
                answers=None,
                status="auth_failed",
                model=resolved_model,
                auth_failed=True,
                error=exc,
            )
        return DecisionCallResult(
            answers=None,
            status="error",
            model=resolved_model,
            error=exc,
        )
