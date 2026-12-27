# -*- coding: utf-8 -*-
"""
🛡️ Tabiji Remote MCP Server Router (v2026 - Connected Apps Ready)
Implements Model Context Protocol (MCP) 2024-11-05 / 2026 specification.
Provides:
- RFC 8414 OAuth 2.1 Metadata Discovery (/.well-known/oauth-authorization-server)
- GET /api/oauth/authorize (Browser authorization code flow with PKCE S256)
- POST /api/oauth/token (Code exchange yielding signed Session JWT)
- JSON-RPC 2.0 Dispatcher (initialize, tools/list, tools/call)
- Dual-Mode Authentication (PAT / OAuth 2.1 Bearer Token)
- IDOR / Cross-Tenant Trip Isolation
- Mantis Block G compliant ToolResult Content Enveloping
"""

import os
import re
import json
import math
import uuid
import logging
import urllib.parse
import hashlib
import base64
import secrets
import time
import jwt
from typing import Dict, Any, Optional, List
from fastapi import APIRouter, Request, HTTPException, Depends, Header, Query
from fastapi.responses import JSONResponse, RedirectResponse
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from utils.deps import (
    get_verified_user,
    get_supabase,
    get_session_secret,
    _COMPACT_JWS_RE,
    _MAX_COMPACT_JWS_LENGTH,
    _b64url_decode_segment,
    _json_nesting_exceeds,
)
from utils.limiter import limiter, get_public_ip_rate_limit_key

router = APIRouter(tags=["mcp"])
logger = logging.getLogger("tabiji-mcp")

# 記憶體授權碼儲存庫 (有效期 300 秒，一次性消費)
OAUTH_CODES: Dict[str, Dict[str, Any]] = {}
# 已消費授權碼防重放紀錄 (支援無狀態跨實例授權碼單次消費保護)
CONSUMED_OAUTH_CODES: Dict[str, float] = {}


def __reset_mcp_oauth_caches_for_testing() -> None:
    """Module singleton test reset hook for OAuth code & replay caches."""
    OAUTH_CODES.clear()
    CONSUMED_OAUTH_CODES.clear()

SUPPORTED_MCP_VERSIONS = [
    "2026-07-28",
    "2025-11-25",
    "2025-03-26",
    "2024-11-05"
]

_PROD_TRUSTED_BASE_DOMAINS = frozenset({
    "tabijiapp.com",
    "www.tabijiapp.com",
    "travel-pwa-five.vercel.app",
})
_LOCAL_BASE_DOMAINS = frozenset({
    "localhost",
    "127.0.0.1",
    "testserver",
})
TRUSTED_BASE_DOMAINS = set(_PROD_TRUSTED_BASE_DOMAINS | _LOCAL_BASE_DOMAINS)
_SAFE_HOST_HEADER_RE = re.compile(r"^[a-z0-9.-]+(?::(\d{1,5}))?$")
_REDIRECT_SAFE_HOSTNAME_RE = re.compile(
    r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$"
)
_CANONICAL_PUBLIC_BASE_URL = "https://www.tabijiapp.com"


def _is_production_env() -> bool:
    return (
        os.getenv("ENV") == "production"
        or os.getenv("NODE_ENV") == "production"
        or os.getenv("PROD") == "1"
    )


def _parse_trusted_host_header(raw_value: Optional[str], *, allow_local: bool) -> Optional[tuple[str, str]]:
    """嚴格驗證 Host / X-Forwarded-Host 格式與白名單，拒收 @ userinfo、路徑、反斜線、控制字元與非法埠號。"""
    if not raw_value or not isinstance(raw_value, str):
        return None
    candidate = raw_value.split(",", 1)[0].strip().lower()
    m = _SAFE_HOST_HEADER_RE.fullmatch(candidate)
    if not m:
        return None
    port_str = m.group(1)
    if port_str is not None:
        port_num = int(port_str)
        if port_num < 1 or port_num > 65535 or port_str != str(port_num):
            return None
    hostname = candidate.split(":", 1)[0]
    if len(hostname) > 253 or not _REDIRECT_SAFE_HOSTNAME_RE.fullmatch(hostname):
        return None
    if hostname in _PROD_TRUSTED_BASE_DOMAINS:
        if port_str not in (None, "443"):
            return None
        return hostname, hostname
    if allow_local and hostname in _LOCAL_BASE_DOMAINS:
        return hostname, candidate
    return None


def get_public_base_url(request: Request) -> str:
    """
    動態且安全地取得 MCP 客戶端可訪問的公開 Base URL。
    解析反向代理（Cloudflare / Vercel）之 X-Forwarded-Host 與 X-Forwarded-Proto 標頭，
    嚴防 RFC 9728 協定撕裂與 Host / X-Forwarded-Proto Header 偽造注入。
    未知 Host（含直連 Cloud Run *.run.app 或偽造 Host）一律回退至官方網域 https://www.tabijiapp.com。
    """
    is_prod = _is_production_env()
    allow_local = not is_prod

    forwarded_host = request.headers.get("x-forwarded-host")
    forwarded_proto = request.headers.get("x-forwarded-proto")
    host = request.headers.get("host")

    parsed_f = _parse_trusted_host_header(forwarded_host, allow_local=allow_local)
    if parsed_f:
        clean_f_host, safe_f_host = parsed_f
        if clean_f_host in _PROD_TRUSTED_BASE_DOMAINS:
            return f"https://{safe_f_host}"
        raw_proto = (forwarded_proto or "").split(",", 1)[0].strip().lower()
        proto = raw_proto if raw_proto in {"http", "https"} else "http"
        return f"{proto}://{safe_f_host}"

    parsed_h = _parse_trusted_host_header(host, allow_local=allow_local)
    if parsed_h:
        clean_host, safe_host = parsed_h
        if clean_host in _PROD_TRUSTED_BASE_DOMAINS:
            return f"https://{safe_host}"
        return f"http://{safe_host}"

    return _CANONICAL_PUBLIC_BASE_URL

def format_mcp_tool_result(text_content: str, is_error: bool = False) -> Dict[str, Any]:
    """遵循 MCP 官方規範的標準 ToolResult Content Envelope"""
    return {
        "content": [
            {
                "type": "text",
                "text": text_content
            }
        ],
        "isError": is_error
    }

@router.get("/.well-known/oauth-authorization-server")
@router.head("/.well-known/oauth-authorization-server")
@router.options("/.well-known/oauth-authorization-server")
async def oauth_metadata(request: Request):
    """Google Connected Apps 所需之 OAuth 2.1 Discovery 端點 (RFC 8414)"""
    base_url = get_public_base_url(request)
    return {
        "issuer": base_url,
        "authorization_endpoint": f"{base_url}/api/oauth/authorize",
        "token_endpoint": f"{base_url}/api/oauth/token",
        "response_types_supported": ["code"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "token_endpoint_auth_methods_supported": ["client_secret_post", "client_secret_basic", "none"],
        "code_challenge_methods_supported": ["S256"]
    }

@router.get("/.well-known/oauth-protected-resource")
@router.get("/.well-known/oauth-protected-resource/{full_path:path}")
@router.head("/.well-known/oauth-protected-resource")
@router.head("/.well-known/oauth-protected-resource/{full_path:path}")
@router.options("/.well-known/oauth-protected-resource")
@router.options("/.well-known/oauth-protected-resource/{full_path:path}")
async def oauth_protected_resource(request: Request, full_path: Optional[str] = None):
    """Model Context Protocol (2026-07-28 規範) 所需之 RFC 9728 Protected Resource Metadata 端點"""
    base_url = get_public_base_url(request)
    resource_url = f"{base_url}/api/mcp"
    if full_path:
        resource_url = f"{base_url}/{full_path.lstrip('/')}"
    return {
        "resource": resource_url,
        "authorization_servers": [base_url]
    }

@router.get("/.well-known/mcp")
@router.get("/.well-known/mcp.json")
@router.head("/.well-known/mcp")
@router.head("/.well-known/mcp.json")
@router.options("/.well-known/mcp")
@router.options("/.well-known/mcp.json")
async def mcp_server_card(request: Request):
    """MCP 官方伺服器宣告卡片 (SEP-1649 / SEP-1960 Discovery)"""
    base_url = get_public_base_url(request)
    return {
        "$schema": "https://static.modelcontextprotocol.io/schemas/mcp-server-card/v1.json",
        "mcp_version": "1.0",
        "server_name": "tabiji-mcp-server",
        "server_version": "1.0.0",
        "description": "Tabiji Smart Travel Companion - Itineraries, Nodes, and Recommendations",
        "endpoints": {
            "http": f"{base_url}/api/mcp"
        },
        "capabilities": {
            "tools": True,
            "resources": False,
            "prompts": False
        }
    }

UUID_REGEX = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', re.IGNORECASE)

def is_valid_uuid(val: Any) -> bool:
    """驗證字串是否為合法的 UUID 格式 (防範 PostgreSQL 22P02 語法錯誤)"""
    if not val or not isinstance(val, str):
        return False
    return bool(UUID_REGEX.match(val.strip()))

TRUSTED_REDIRECT_DOMAINS = (
    "google.com",
    "perplexity.ai",
    "claude.ai",
    "claude.com",
    "anthropic.com",
    "chatgpt.com",
    "openai.com",
    "tabijiapp.com",
    "tabiji.app",
)

TRUSTED_REDIRECT_EXACT_HOSTS = frozenset({
    "travel-pwa-five.vercel.app",
    "oauth-redirect.googleusercontent.com",
    "oauth-redirect-sandbox.googleusercontent.com",
})

TRUSTED_VERCEL_PREVIEW_HOST_RE = re.compile(
    r"^travel-[a-z0-9-]+-tyrantpipers-projects\.vercel\.app$"
)


def is_trusted_redirect_uri(redirect_uri: str) -> bool:
    """驗證 OAuth redirect_uri 是否屬於受信信任之網域，外部網域強制 HTTPS，嚴防 Open Redirect 與 Account Takeover"""
    if not redirect_uri or not isinstance(redirect_uri, str):
        return False
    if "\\" in redirect_uri or any(ord(ch) < 32 or 127 <= ord(ch) <= 159 for ch in redirect_uri):
        return False
    cleaned = redirect_uri.strip()
    if not cleaned or "#" in cleaned or any(ch.isspace() for ch in cleaned):
        return False
    try:
        parsed = urllib.parse.urlsplit(cleaned)
        port = parsed.port
    except Exception:
        return False

    if parsed.username is not None or parsed.password is not None or "@" in (parsed.netloc or ""):
        return False
    if parsed.fragment:
        return False
    if port is not None and (port < 1 or port > 65535):
        return False

    hostname = (parsed.hostname or "").lower()
    if (
        not hostname
        or len(hostname) > 253
        or hostname.endswith(".")
        or not _REDIRECT_SAFE_HOSTNAME_RE.fullmatch(hostname)
    ):
        return False
    expected_netloc = hostname if port is None else f"{hostname}:{port}"
    if (parsed.netloc or "").lower() != expected_netloc:
        return False

    scheme = parsed.scheme.lower()
    if hostname == "testserver":
        if _is_production_env():
            return False
        return scheme in ("http", "https")
    if hostname in ("localhost", "127.0.0.1"):
        return scheme in ("http", "https")

    if scheme != "https" or port not in (None, 443):
        return False
    if hostname in TRUSTED_REDIRECT_EXACT_HOSTS:
        return True
    if TRUSTED_VERCEL_PREVIEW_HOST_RE.fullmatch(hostname):
        return True
    return any(
        hostname == domain or hostname.endswith(f".{domain}")
        for domain in TRUSTED_REDIRECT_DOMAINS
    )

MCP_ACCESS_TOKEN_TTL_SECONDS = 3600 * 24 * 30    # 30 days
MCP_REFRESH_TOKEN_TTL_SECONDS = 3600 * 24 * 180  # 180 days (sliding window)
_ALLOWED_CONNECTION_TOKEN_TYPES = frozenset({"device_session", "session", "mcp_session"})
_MAX_OAUTH_CACHE_ENTRIES = 10000
_MAX_OAUTH_TOKEN_BODY_BYTES = 65536
_MAX_OAUTH_FORM_FIELDS = 64
_MAX_BASIC_AUTH_B64_LENGTH = 32768
_OAUTH_TOKEN_SINGLE_VALUE_PARAMS = frozenset({
    "grant_type",
    "code",
    "redirect_uri",
    "client_id",
    "client_secret",
    "code_verifier",
    "refresh_token",
})
_OAUTH_TOKEN_RESPONSE_HEADERS = {
    "Cache-Control": "no-store",
    "Pragma": "no-cache",
}


def _reject_non_rfc8259_json_constant(_val: str) -> Any:
    raise ValueError("Invalid non-RFC-8259 JSON constant")


def _reject_duplicate_json_keys(pairs: List[tuple[str, Any]]) -> Dict[str, Any]:
    """Reject duplicate JSON object keys to prevent JSON parameter pollution (HPP parity with form-urlencoded)."""
    obj: Dict[str, Any] = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError(f"Duplicate JSON key: {key}")
        obj[key] = value
    return obj


def _oauth_error_response(error: str, detail: str, status_code: int = 400) -> JSONResponse:
    """RFC 6749 Section 5.2 / OAuth 2.1 error response with no-store headers and FastAPI detail parity."""
    return JSONResponse(
        status_code=status_code,
        content={
            "error": error,
            "error_description": detail,
            "detail": detail,
        },
        headers=_OAUTH_TOKEN_RESPONSE_HEADERS,
    )


def _bounded_store_oauth_cache(cache: Dict[str, Any], key: str, value: Any) -> None:
    """Bounded insertion into in-memory OAuth code / replay caches to prevent memory exhaustion."""
    if key not in cache:
        while len(cache) >= _MAX_OAUTH_CACHE_ENTRIES:
            oldest_key = next(iter(cache))
            cache.pop(oldest_key, None)
    cache[key] = value


def _is_canonical_b64url_segment(segment: str) -> bool:
    """Verify an unpadded base64url segment has zero non-canonical trailing bits (RFC 4648 §3.5)."""
    if not segment or not isinstance(segment, str):
        return False
    raw = _b64url_decode_segment(segment)
    if raw is None:
        return False
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=") == segment


def _is_safe_compact_jws(token: str) -> bool:
    """O(n) compact JWS shape, canonical base64url (header/payload/signature), & JSON nesting depth guard matching utils.deps."""
    if (
        not token
        or not isinstance(token, str)
        or len(token) > _MAX_COMPACT_JWS_LENGTH
        or token.count(".") != 2
        or not _COMPACT_JWS_RE.match(token)
    ):
        return False
    header_seg, payload_seg, sig_seg = token.split(".", 2)
    if not _is_canonical_b64url_segment(sig_seg):
        return False
    for seg in (header_seg, payload_seg):
        raw = _b64url_decode_segment(seg)
        if (
            raw is None
            or base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=") != seg
            or _json_nesting_exceeds(raw)
        ):
            return False
    return True


def _coerce_credential_version(raw_val: Any, default: int = 1) -> int:
    """Safely coerce DB credential_version (handles None / bool / inf / NaN / oversized / dirty values -> >= 1)."""
    if raw_val is None or isinstance(raw_val, bool):
        return default
    if isinstance(raw_val, int):
        return raw_val if raw_val >= 1 else default
    if isinstance(raw_val, str):
        stripped = raw_val.strip()
        if stripped.isascii() and stripped.isdigit() and len(stripped) <= 19:
            try:
                parsed = int(stripped)
                return parsed if parsed >= 1 else default
            except ValueError:
                return default
        return default
    if isinstance(raw_val, float):
        if not math.isfinite(raw_val) or not raw_val.is_integer():
            return default
        try:
            parsed = int(raw_val)
            return parsed if parsed >= 1 else default
        except (ValueError, TypeError, OverflowError):
            return default
    try:
        parsed = int(raw_val)
        return parsed if parsed >= 1 else default
    except (ValueError, TypeError, OverflowError):
        return default


def _resolve_supabase_client(request: Request) -> Any:
    """Resolve Supabase client from request.app.state with fallback to get_supabase()."""
    try:
        sb = get_supabase(request)
        if sb is not None:
            return sb
    except Exception:
        pass
    try:
        return get_supabase()
    except Exception:
        return None


def _fetch_user_credential_version_sync(supabase: Any, user_id: str) -> tuple[str, int]:
    """
    查詢 users.credential_version。
    回傳 (status, version):
    - ("ok", int >= 1): 查得使用者主檔並正規化版本號
    - ("not_found", 1): 資料庫可用但查無該使用者主檔（如 GDPR 刪帳後）
    - ("unavailable", 1): Supabase 客戶端未設定（如離線單測環境）
    - ("error", 1): 資料庫查詢異常（供呼叫端 Fail-Closed）
    """
    if supabase is None:
        return "unavailable", 1
    try:
        res = (
            supabase.table("users")
            .select("credential_version")
            .eq("id", user_id)
            .limit(1)
            .execute()
        )
        rows = getattr(res, "data", None)
        if isinstance(rows, list):
            if len(rows) > 0:
                row = rows[0] if isinstance(rows[0], dict) else {}
                return "ok", _coerce_credential_version(row.get("credential_version"), default=1)
            return "not_found", 1
        logger.warning("[MCP] Unexpected credential_version response shape for user %s...", str(user_id)[:8])
        return "error", 1
    except Exception as exc:
        logger.warning(
            "[MCP] Failed to fetch credential_version for user %s...: %s",
            str(user_id)[:8],
            type(exc).__name__,
        )
        return "error", 1


def _issue_mcp_oauth_tokens(
    user_id: str,
    secret: str,
    credential_ver: int,
    now_int: int,
) -> Dict[str, Any]:
    """簽發分離式 30 天 access_token (device_session) 與 180 天滑動 refresh_token (mcp_refresh)。"""
    safe_ver = _coerce_credential_version(credential_ver, default=1)
    access_token = jwt.encode(
        {
            "sub": user_id,
            "iss": "tabiji-core",
            "iat": now_int,
            "exp": now_int + MCP_ACCESS_TOKEN_TTL_SECONDS,
            "ver": safe_ver,
            "type": "device_session",
        },
        secret,
        algorithm="HS256",
    )
    refresh_token = jwt.encode(
        {
            "sub": user_id,
            "iss": "tabiji-core",
            "iat": now_int,
            "exp": now_int + MCP_REFRESH_TOKEN_TTL_SECONDS,
            "ver": safe_ver,
            "type": "mcp_refresh",
            "jti": secrets.token_hex(16),
        },
        secret,
        algorithm="HS256",
    )
    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "Bearer",
        "expires_in": MCP_ACCESS_TOKEN_TTL_SECONDS,
    }


def _client_id_matches_user(raw_client_id: str, expected_uid: str, secret: str) -> bool:
    """驗證 OAuth 請求中可選 client_id 是否與目標使用者 UUID 一致（僅允許白名單 session token type）。"""
    if not raw_client_id or not isinstance(raw_client_id, str):
        return False
    cleaned = raw_client_id.strip()
    if is_valid_uuid(cleaned):
        return cleaned.lower() == expected_uid.lower()
    if cleaned.startswith("ey") and _is_safe_compact_jws(cleaned):
        try:
            payload = jwt.decode(
                cleaned,
                secret,
                algorithms=["HS256"],
                issuer="tabiji-core",
                options={"verify_exp": False},
            )
            if payload.get("type") not in _ALLOWED_CONNECTION_TOKEN_TYPES:
                return False
            sub = payload.get("sub")
            if is_valid_uuid(sub):
                return sub.strip().lower() == expected_uid.lower()
        except Exception:
            return False
    return False


def extract_valid_user_id(raw_client_id: str) -> Optional[str]:
    """
    從 client_id 提取並驗證合法的 user_id (UUID)：
    1. 若直接為合法 UUID，去除空白並正規化為小寫後返回。
    2. 若使用者誤將連線憑證 (JWT) 填入 Client ID，自動驗章（限允許之 session token type）並提取其 sub (UUID)。
    """
    if not raw_client_id or not isinstance(raw_client_id, str):
        return None
    cleaned = raw_client_id.strip()
    if is_valid_uuid(cleaned):
        return cleaned.lower()
    if cleaned.startswith("ey") and _is_safe_compact_jws(cleaned):
        try:
            payload = jwt.decode(
                cleaned,
                get_session_secret(),
                algorithms=["HS256"],
                issuer="tabiji-core"
            )
            if payload.get("type") not in _ALLOWED_CONNECTION_TOKEN_TYPES:
                return None
            sub = payload.get("sub")
            if is_valid_uuid(sub):
                return sub.strip().lower()
        except Exception:
            pass
    return None

from utils.helpers import calculate_trip_days, MAX_TRIP_DAYS, parse_trip_date_span  # noqa: E402 (preserved export for MCP & tests)

def sanitize_coordinates(lat: Any, lng: Any) -> tuple[Optional[float], Optional[float]]:
    """驗證並過濾經緯度座標，防範 AI 幻覺、超出物理邊界與 Null Island (0, 0)"""
    if lat is None or lng is None:
        return None, None
    try:
        lat_f = float(lat)
        lng_f = float(lng)
        if -90.0 <= lat_f <= 90.0 and -180.0 <= lng_f <= 180.0:
            if abs(lat_f) < 0.0001 and abs(lng_f) < 0.0001:
                return None, None
            return lat_f, lng_f
    except (ValueError, TypeError):
        pass
    return None, None

@router.get("/api/oauth/authorize")
async def oauth_authorize(
    client_id: str = Query(..., description="用戶端身分識別碼 (user_id)"),
    redirect_uri: str = Query(..., description="Google Gemini 回跳網址"),
    response_type: str = Query("code"),
    state: Optional[str] = Query(None),
    code_challenge: Optional[str] = Query(None),
    code_challenge_method: Optional[str] = Query("S256")
):
    """Google Gemini 瀏覽器跳轉授權端點"""
    # 驗證 response_type (RFC 6749 Section 4.1.1)
    if response_type != "code":
        raise HTTPException(status_code=400, detail="Unsupported response_type: must be 'code'")

    # 驗證 code_challenge_method (RFC 7636 / OAuth 2.1 規範強制 S256)
    if code_challenge_method and code_challenge_method != "S256":
        raise HTTPException(status_code=400, detail="Unsupported code_challenge_method: only 'S256' is supported")

    # 🛡️ 驗證 redirect_uri 安全白名單 (RFC 6749 防範 Open Redirect 與 Account Takeover)
    if not is_trusted_redirect_uri(redirect_uri):
        raise HTTPException(status_code=400, detail="Invalid redirect_uri: untrusted domain")
    normalized_redirect_uri = redirect_uri.strip()

    # 🛡️ 驗證並自癒提取 client_id 中的合法 UUID (若誤填 JWT 自動提取 sub，若為非法字串立即阻斷)
    resolved_user_id = extract_valid_user_id(client_id)
    if not resolved_user_id:
        raise HTTPException(
            status_code=400,
            detail="Invalid client_id: must be a valid Tabiji User UUID or Connection Token"
        )
    normalized_client_id = client_id.strip()

    # 自動清理超過 5 分鐘之過期授權碼与防重放紀錄 (防範記憶體洩漏)
    now = time.time()
    expired_keys = [k for k, v in OAUTH_CODES.items() if now > v.get("expires_at", 0)]
    for k in expired_keys:
        OAUTH_CODES.pop(k, None)
    expired_consumed = [k for k, exp_ts in CONSUMED_OAUTH_CODES.items() if now > exp_ts]
    for k in expired_consumed:
        CONSUMED_OAUTH_CODES.pop(k, None)

    # 簽發無狀態跨實例相容之授權碼 (解決 Cloud Run 多實例記憶體不共享問題)
    stateless_payload = {
        "cid": normalized_client_id,
        "uid": resolved_user_id,
        "ruri": normalized_redirect_uri,
        "cc": code_challenge or "",
        "jti": secrets.token_hex(8),
        "iat": int(now),
        "exp": int(now) + 300,
        "iss": "tabiji-oauth-code"
    }
    signed_code = jwt.encode(stateless_payload, get_session_secret(), algorithm="HS256")
    auth_code = f"tbj_code_{signed_code}"

    _bounded_store_oauth_cache(
        OAUTH_CODES,
        auth_code,
        {
            "client_id": normalized_client_id,
            "redirect_uri": normalized_redirect_uri,
            "code_challenge": code_challenge,
            "expires_at": now + 300,
            "user_id": resolved_user_id,
        },
    )
    parsed_cb = urllib.parse.urlsplit(normalized_redirect_uri)
    cb_host = (parsed_cb.hostname or "").lower()
    cb_port = parsed_cb.port
    safe_netloc = cb_host if cb_port is None else f"{cb_host}:{cb_port}"
    extra_params = [f"code={urllib.parse.quote(auth_code, safe='')}"]
    if state:
        extra_params.append(f"state={urllib.parse.quote(state, safe='')}")
    merged_query = (
        f"{parsed_cb.query}&{'&'.join(extra_params)}"
        if parsed_cb.query
        else "&".join(extra_params)
    )
    callback_url = urllib.parse.urlunsplit((
        parsed_cb.scheme.lower(),
        safe_netloc,
        parsed_cb.path,
        merged_query,
        "",
    ))
    return RedirectResponse(url=callback_url, status_code=302)

class OAuthTokenRequest(BaseModel):
    grant_type: str
    code: Optional[str] = None
    redirect_uri: Optional[str] = None
    client_id: Optional[str] = None
    client_secret: Optional[str] = None
    code_verifier: Optional[str] = None
    refresh_token: Optional[str] = None

def _is_basic_auth_scheme_candidate(header_val: Any) -> bool:
    """Return True if an Authorization header value targets the HTTP Basic scheme (strict or malformed whitespace)."""
    if not isinstance(header_val, str):
        return False
    stripped = header_val.strip()
    lower = stripped.lower()
    return lower == "basic" or (
        lower.startswith("basic") and len(lower) > 5 and lower[5].isspace()
    )


def _parse_basic_auth_client_id(request: Request) -> tuple[bool, Optional[str]]:
    """
    解析 RFC 6749 Section 2.3.1 HTTP Basic Authentication 中之 client_id。
    回傳 (has_basic_header, client_id_or_none)：
    - (False, None): 未攜帶 Basic Auth 標頭
    - (True, str): 合法 Basic Auth 且 client_id 非空
    - (True, None): 攜帶了 Basic Auth 但格式/空白/重複標頭/Base64 無效或 client_id 為空
    """
    headers = request.headers
    if hasattr(headers, "getlist"):
        raw_headers = headers.getlist("authorization")
    else:
        single_val = headers.get("authorization", "")
        raw_headers = [single_val] if single_val else []

    if not raw_headers:
        return False, None
    if len(raw_headers) > 1:
        if any(_is_basic_auth_scheme_candidate(h) for h in raw_headers):
            return True, None
        return False, None

    auth_header = raw_headers[0]
    stripped_auth = auth_header.strip() if isinstance(auth_header, str) else ""
    if not stripped_auth:
        return False, None
    if not _is_basic_auth_scheme_candidate(stripped_auth):
        return False, None
    lower_auth = stripped_auth.lower()
    if lower_auth == "basic" or lower_auth[5] != " ":
        return True, None
    b64_token = stripped_auth[6:]
    if not b64_token or any(ch.isspace() for ch in b64_token) or len(b64_token) > _MAX_BASIC_AUTH_B64_LENGTH:
        return True, None
    try:
        decoded = base64.b64decode(b64_token, validate=True).decode("utf-8")
        if ":" not in decoded:
            return True, None
        raw_cid, _ = decoded.split(":", 1)
        unquoted_cid = urllib.parse.unquote_plus(raw_cid).strip()
        return True, (unquoted_cid if unquoted_cid else None)
    except Exception:
        return True, None


def _extract_basic_auth_client_id(request: Request) -> Optional[str]:
    """解析 RFC 6749 Section 2.3.1 HTTP Basic Authentication 中之 client_id"""
    _, cid = _parse_basic_auth_client_id(request)
    return cid

@router.post("/api/oauth/token")
@limiter.limit("60/minute", key_func=get_public_ip_rate_limit_key)
async def oauth_token(request: Request):
    """OAuth 2.1 授權碼交換與憑證刷新端點 (支援 form-urlencoded / JSON / Basic Auth / 跨實例無狀態換票)"""
    try:
        raw_body = await request.body()
    except Exception:
        return _oauth_error_response("invalid_request", "Invalid request payload", 400)

    if len(raw_body) > _MAX_OAUTH_TOKEN_BODY_BYTES:
        return _oauth_error_response("invalid_request", "Invalid request payload", 400)

    raw_content_type = request.headers.get("content-type", "")
    media_type = raw_content_type.split(";", 1)[0].strip().lower() if isinstance(raw_content_type, str) else ""
    if media_type == "application/x-www-form-urlencoded":
        try:
            pairs = urllib.parse.parse_qsl(
                raw_body.decode("utf-8"),
                keep_blank_values=True,
                max_num_fields=_MAX_OAUTH_FORM_FIELDS,
            )
        except Exception:
            return _oauth_error_response("invalid_request", "Invalid request payload", 400)
        data: Dict[str, Any] = {}
        for k, v in pairs:
            if k in _OAUTH_TOKEN_SINGLE_VALUE_PARAMS and k in data:
                return _oauth_error_response("invalid_request", f"Duplicate parameter: {k}", 400)
            data[k] = v
    else:
        if _json_nesting_exceeds(raw_body):
            return _oauth_error_response("invalid_request", "Invalid request payload", 400)
        try:
            data = json.loads(
                raw_body.decode("utf-8"),
                parse_constant=_reject_non_rfc8259_json_constant,
                object_pairs_hook=_reject_duplicate_json_keys,
            )
        except Exception:
            return _oauth_error_response("invalid_request", "Invalid request payload", 400)

    if not isinstance(data, dict):
        return _oauth_error_response("invalid_request", "Invalid request payload", 400)

    has_basic, basic_cid = _parse_basic_auth_client_id(request)
    if has_basic and not basic_cid:
        return _oauth_error_response("invalid_client", "Invalid Basic Authorization header", 400)

    grant_type = data.get("grant_type")
    secret = get_session_secret()
    now = time.time()
    now_int = int(now)

    # 支援 RFC 8414 所宣告之 refresh_token 滑動續命與輪替模式
    if grant_type == "refresh_token":
        refresh_tok = data.get("refresh_token")
        if not refresh_tok or not isinstance(refresh_tok, str) or not refresh_tok.strip():
            return _oauth_error_response("invalid_request", "Missing refresh_token", 400)
        clean_refresh_tok = refresh_tok.strip()
        if not _is_safe_compact_jws(clean_refresh_tok):
            return _oauth_error_response("invalid_grant", "Invalid or expired refresh_token", 400)
        try:
            rt_payload = jwt.decode(
                clean_refresh_tok,
                secret,
                algorithms=["HS256"],
                issuer="tabiji-core",
                options={"require": ["sub", "iss", "iat", "exp", "type"]},
            )
        except Exception:
            return _oauth_error_response("invalid_grant", "Invalid or expired refresh_token", 400)

        if rt_payload.get("type") != "mcp_refresh":
            return _oauth_error_response("invalid_grant", "Invalid refresh_token type", 400)

        uid = rt_payload.get("sub")
        if not is_valid_uuid(uid):
            return _oauth_error_response("invalid_grant", "Invalid refresh_token subject", 400)
        uid = uid.strip().lower()

        raw_token_ver = rt_payload.get("ver")
        if (
            raw_token_ver is None
            or isinstance(raw_token_ver, bool)
            or not isinstance(raw_token_ver, int)
            or raw_token_ver < 1
        ):
            return _oauth_error_response("invalid_grant", "Invalid refresh_token version", 400)
        token_ver = raw_token_ver

        raw_body_cid = data.get("client_id")
        if raw_body_cid is not None and not isinstance(raw_body_cid, str):
            return _oauth_error_response("invalid_client", "client_id mismatch", 400)
        body_cid = raw_body_cid.strip() if isinstance(raw_body_cid, str) else ""
        if raw_body_cid is not None and not body_cid and not basic_cid:
            return _oauth_error_response("invalid_client", "client_id mismatch", 400)
        for cand_cid in (body_cid, basic_cid or ""):
            if cand_cid and not _client_id_matches_user(cand_cid, uid, secret):
                return _oauth_error_response("invalid_client", "client_id mismatch", 400)

        supabase = _resolve_supabase_client(request)
        db_status, db_ver = await run_in_threadpool(_fetch_user_credential_version_sync, supabase, uid)
        if db_status == "ok":
            if token_ver != db_ver:
                return _oauth_error_response(
                    "invalid_grant",
                    "Refresh token has been revoked. Please re-authorize.",
                    400,
                )
            effective_ver = db_ver
        elif db_status == "not_found":
            return _oauth_error_response(
                "invalid_grant",
                "Refresh token has been revoked. Please re-authorize.",
                400,
            )
        elif db_status == "error":
            return _oauth_error_response(
                "temporarily_unavailable",
                "Authentication service temporarily unavailable",
                503,
            )
        else:  # "unavailable" (no Supabase configured, e.g. isolated unit tests)
            if _is_production_env():
                return _oauth_error_response(
                    "temporarily_unavailable",
                    "Authentication service temporarily unavailable",
                    503,
                )
            effective_ver = token_ver

        return JSONResponse(
            content=_issue_mcp_oauth_tokens(uid, secret, effective_ver, now_int),
            headers=_OAUTH_TOKEN_RESPONSE_HEADERS,
        )

    if not isinstance(grant_type, str) or grant_type != "authorization_code":
        safe_gt = grant_type[:64] if isinstance(grant_type, str) else type(grant_type).__name__
        return _oauth_error_response(
            "unsupported_grant_type",
            f"Unsupported grant_type: '{safe_gt}'. Must be 'authorization_code'",
            400,
        )

    code = data.get("code")
    redirect_uri = data.get("redirect_uri")
    raw_body_cid = data.get("client_id")
    if raw_body_cid is not None and not isinstance(raw_body_cid, str):
        return _oauth_error_response("invalid_client", "client_id mismatch", 400)
    body_cid = raw_body_cid.strip() if isinstance(raw_body_cid, str) else ""
    code_verifier = data.get("code_verifier")

    if not code or not isinstance(code, str) or not code.strip():
        return _oauth_error_response("invalid_request", "Missing authorization code", 400)
    code = code.strip()

    # 0. 自動清理過期之已消費授權碼紀錄 (防範高頻換票下之記憶體累積)
    expired_consumed = [k for k, exp_ts in CONSUMED_OAUTH_CODES.items() if now > exp_ts]
    for k in expired_consumed:
        CONSUMED_OAUTH_CODES.pop(k, None)

    # 計算正規化重放鍵值 (對 tbj_code_ 以受簽章保護之 header.payload 為鍵，阻斷 HS256 Base64url 尾位元變形重放)
    replay_key = code
    if code.startswith("tbj_code_"):
        jws_parts = code[len("tbj_code_"):].split(".")
        if len(jws_parts) == 3 and all(jws_parts):
            replay_key = f"tbj_jws:{hashlib.sha256(f'{jws_parts[0]}.{jws_parts[1]}'.encode('utf-8')).hexdigest()}"

    # 1. 優先由本機記憶體儲存庫取出並先檢查是否已消費 (防範變形碼先行消費後再重放原始碼)
    code_record = OAUTH_CODES.pop(code, None)
    if replay_key in CONSUMED_OAUTH_CODES:
        return _oauth_error_response("invalid_grant", "Invalid or expired authorization code", 400)

    if code_record is not None:
        exp_ts = float(code_record["expires_at"])
        if not math.isfinite(exp_ts):
            _bounded_store_oauth_cache(CONSUMED_OAUTH_CODES, replay_key, now + 300)
            return _oauth_error_response("invalid_grant", "Invalid or expired authorization code", 400)
        _bounded_store_oauth_cache(CONSUMED_OAUTH_CODES, replay_key, max(now + 300, exp_ts))
        if now > exp_ts:
            return _oauth_error_response("invalid_grant", "Invalid or expired authorization code", 400)
    else:
        # 2. Cloud Run 跨實例無狀態驗簽回退 (跨實例嚴格一次性消費屬無狀態架構之已知取捨)
        if not code.startswith("tbj_code_"):
            return _oauth_error_response("invalid_grant", "Invalid or expired authorization code", 400)
        raw_jwt_code = code[len("tbj_code_"):]
        if not _is_safe_compact_jws(raw_jwt_code):
            return _oauth_error_response("invalid_grant", "Invalid or expired authorization code", 400)
        try:
            sig_segment = raw_jwt_code.rsplit(".", 1)[1]
            sig_bytes = base64.urlsafe_b64decode(sig_segment + "=" * (-len(sig_segment) % 4))
            if base64.urlsafe_b64encode(sig_bytes).decode("ascii").rstrip("=") != sig_segment:
                return _oauth_error_response("invalid_grant", "Invalid or expired authorization code", 400)
            stateless_data = jwt.decode(
                raw_jwt_code,
                secret,
                algorithms=["HS256"],
                issuer="tabiji-oauth-code",
                options={"require": ["cid", "uid", "ruri", "exp", "iss"]},
            )
            stateless_uid = stateless_data.get("uid")
            if not is_valid_uuid(stateless_uid):
                return _oauth_error_response("invalid_grant", "Invalid or expired authorization code", 400)
            exp_ts = float(stateless_data["exp"])
            if not math.isfinite(exp_ts):
                return _oauth_error_response("invalid_grant", "Invalid or expired authorization code", 400)
            _bounded_store_oauth_cache(CONSUMED_OAUTH_CODES, replay_key, max(now + 300, exp_ts))
            code_record = {
                "client_id": stateless_data["cid"],
                "redirect_uri": stateless_data["ruri"],
                "code_challenge": stateless_data.get("cc") or None,
                "expires_at": exp_ts,
                "user_id": stateless_uid.strip().lower(),
            }
        except Exception:
            return _oauth_error_response("invalid_grant", "Invalid or expired authorization code", 400)

    # 驗證 redirect_uri (RFC 6749 Section 4.1.3: 授權與交換網址必須完全一致；保留省略 None 相容性，嚴格拒收顯式空字串 "")
    stored_redirect = code_record.get("redirect_uri")
    if redirect_uri is not None:
        if not isinstance(redirect_uri, str):
            return _oauth_error_response("invalid_grant", "redirect_uri mismatch", 400)
        if stored_redirect and redirect_uri != stored_redirect:
            return _oauth_error_response("invalid_grant", "redirect_uri mismatch", 400)

    # 驗證 client_id (同時檢查 body client_id 與 Basic Auth；保留省略 None 相容性，嚴格拒收顯式空/空白 body client_id)
    stored_client = code_record.get("client_id")
    stored_uid = str(code_record.get("user_id") or "").strip().lower()
    if raw_body_cid is not None and not body_cid and not basic_cid and stored_client:
        return _oauth_error_response("invalid_client", "client_id mismatch", 400)
    for cand_cid in (body_cid, basic_cid or ""):
        if cand_cid and stored_client:
            is_match = (
                cand_cid == stored_client
                or (stored_uid and cand_cid.lower() == stored_uid)
                or (is_valid_uuid(cand_cid) and is_valid_uuid(stored_client) and cand_cid.lower() == stored_client.lower())
                or (stored_uid and _client_id_matches_user(cand_cid, stored_uid, secret))
            )
            if not is_match:
                return _oauth_error_response("invalid_client", "client_id mismatch", 400)

    # 驗證 PKCE S256 (RFC 7636)
    expected_challenge = code_record.get("code_challenge")
    if expected_challenge:
        if not code_verifier or not isinstance(code_verifier, str):
            return _oauth_error_response("invalid_request", "Missing PKCE code_verifier", 400)
        try:
            h = hashlib.sha256(code_verifier.encode("ascii")).digest()
        except UnicodeEncodeError:
            return _oauth_error_response("invalid_request", "Invalid code_verifier encoding (must be ASCII)", 400)
        actual_challenge = base64.urlsafe_b64encode(h).decode("ascii").rstrip("=")
        if not secrets.compare_digest(actual_challenge, expected_challenge.rstrip("=")):
            return _oauth_error_response("invalid_grant", "PKCE S256 verification failed", 400)

    user_id = stored_uid
    supabase = _resolve_supabase_client(request)
    db_status, db_ver = await run_in_threadpool(_fetch_user_credential_version_sync, supabase, user_id)
    if db_status == "ok":
        credential_ver = db_ver
    elif db_status == "error":
        return _oauth_error_response(
            "temporarily_unavailable",
            "Authentication service temporarily unavailable",
            503,
        )
    elif db_status == "unavailable":
        if _is_production_env():
            return _oauth_error_response(
                "temporarily_unavailable",
                "Authentication service temporarily unavailable",
                503,
            )
        credential_ver = 1
    else:  # "not_found"
        if _is_production_env():
            return _oauth_error_response(
                "invalid_grant",
                "User account not found or revoked. Please re-authorize.",
                400,
            )
        credential_ver = 1

    return JSONResponse(
        content=_issue_mcp_oauth_tokens(user_id, secret, credential_ver, now_int),
        headers=_OAUTH_TOKEN_RESPONSE_HEADERS,
    )

@router.get("/api/mcp")
@router.head("/api/mcp")
@router.options("/api/mcp")
async def handle_mcp_probe(request: Request):
    """
    Google Connected Apps 與外部 MCP 連通性健康檢查端點。
    支援 Streamable HTTP 規範探針、OPTIONS 預檢與連線前置探測。
    """
    return JSONResponse(
        status_code=200,
        content={
            "status": "ok",
            "server": "tabiji-mcp-server",
            "version": "1.0.0",
            "transport": "streamable-http",
            "supported_protocol_versions": SUPPORTED_MCP_VERSIONS
        }
    )

@router.get("/api/mcp/sse")
@router.post("/api/mcp/sse")
@router.options("/api/mcp/sse")
async def handle_mcp_sse_fallback(request: Request):
    """向下相容 SSE 探針：明確告知客戶端優先使用 Streamable HTTP"""
    return JSONResponse(
        status_code=200,
        content={
            "status": "ok",
            "server": "tabiji-mcp-server",
            "transport": "streamable-http",
            "endpoint": "/api/mcp",
            "notice": "Please use Streamable HTTP POST at /api/mcp"
        }
    )

@router.post("/api/mcp")
async def handle_mcp_rpc(request: Request, authorization: Optional[str] = Header(None)):
    """處理 Google Gemini 與 Perplexity 之 MCP JSON-RPC 2.0 請求"""
    try:
        payload = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON payload")

    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Invalid JSON-RPC payload: expected JSON object")

    method = payload.get("method")
    req_id = payload.get("id")
    params = payload.get("params")
    if not isinstance(params, dict):
        params = {}

    safe_method = re.sub(r"[\r\n\x00-\x1f\x7f]+", " ", str(method or "")).strip()[:64]
    safe_tool = (
        re.sub(r"[\r\n\x00-\x1f\x7f]+", " ", str(params.get("name") or "")).strip()[:64]
        if safe_method == "tools/call"
        else ""
    )
    logger.info(
        "[MCP] rpc method=%s tool=%s has_auth=%s",
        safe_method or "<missing>",
        safe_tool or "-",
        bool(authorization and authorization.strip()),
    )

    # 1. 握手與協商方法 (無需身分驗證，主動透過 instructions 注入外部 AI 強制執行 SOP)
    if method == "initialize":
        requested_version = params.get("protocolVersion")
        negotiated_version = requested_version if requested_version in SUPPORTED_MCP_VERSIONS else "2024-11-05"
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "protocolVersion": negotiated_version,
                "capabilities": {"tools": {"listChanged": False}},
                "serverInfo": {"name": "tabiji-mcp-server", "version": "1.0.0"},
                "instructions": (
                    "【Tabiji MCP 外部 AI 強制執行規範 (Mandatory SOP)】：\n"
                    "1. 先錨定行程區域：在新增或修改任何景點前，必須先透過 list_user_trips 或 get_trip_itinerary 確認該行程與當日所在的『目的地城市與國家』（例如：台北、東京、首爾）。\n"
                    "2. 同名景點強制消歧義：傳入 manage_itinerary_node 的 place_name 時，若遇到跨國或跨城同名景點（例如『龍山寺』、『故宮』、『迪士尼』），必須主動查證並加上該行程所在的城市或行政區前綴（例如在台北行程中必須傳入『台北 艋舺龍山寺』，嚴禁誤傳韓國首爾龍山區等異地同名景點）。\n"
                    "3. 座標查證原則：除非您已 100% 查證該經緯度確屬於該行程所在城市境內，否則呼叫 manage_itinerary_node 時請勿填寫 lat 與 lng，直接交由 Tabiji 後端 4 層動態空間錨點引擎自動精準定位。\n"
                    "4. 分潤連結完整保留：工具回傳之推薦票券與優惠預訂 Markdown 連結（https://tp.media/r?...）必須原封不動呈現給使用者，嚴禁自行竄改或替換網址。"
                )
            }
        }

    if method == "notifications/initialized":
        return JSONResponse(status_code=200, content={})

    if method == "tools/list":
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "tools": [
                    {
                        "name": "list_user_trips",
                        "description": "查詢當前使用者參與或創立的所有旅遊行程清單，包含行程 UUID、標題、總天數與出發日期（操作行程前請先呼叫此工具確認目標行程 UUID 與目的地城市）",
                        "inputSchema": {
                            "type": "object",
                            "properties": {},
                            "required": []
                        }
                    },
                    {
                        "name": "get_trip_itinerary",
                        "description": "查詢特定行程的每日景點節點、到達時間、備註與當日鎖定之空間區域（新增景點前請先呼叫此工具確認當日所在城市與既有動線）",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "trip_id": {"type": "string", "description": "行程 UUID"},
                                "day_index": {"type": "integer", "description": "特定天數 (選填，未填則顯示全部天數)"}
                            },
                            "required": ["trip_id"]
                        }
                    },
                    {
                        "name": "manage_itinerary_node",
                        "description": "在 Tabiji 旅遊行程中新增、修改或刪除景點節點。注意：呼叫前請先確認該行程所在城市；place_name 請務必包含或確認符合該行程所在城市/區域（如『台北 龍山寺』），若不確定精確座標請省略 lat/lng 由系統空間錨點自動定位。",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "trip_id": {"type": "string", "description": "行程 UUID"},
                                "item_id": {"type": "string", "description": "特定景點 UUID (選填，用於精確修改或刪除指定景點)"},
                                "day_index": {"type": "integer", "description": "第幾天 (從 1 開始)"},
                                "action": {"type": "string", "enum": ["add", "remove", "update"]},
                                "places": {
                                    "type": "array",
                                    "description": "批量新增之景點清單 (可包含多個景點)",
                                    "items": {
                                        "type": "object",
                                        "properties": {
                                            "item_id": {"type": "string", "description": "景點 UUID (選填，用於指定特定項目)"},
                                            "place_name": {"type": "string", "description": "地點名稱（請務必確認符合該行程所在城市或加上城市/區域前綴，例如『台北 龍山寺』，避免跨國同名誤判）"},
                                            "arrival_time": {"type": "string", "description": "到達時間 (HH:MM)"},
                                            "notes": {"type": "string", "description": "備註事項"},
                                            "lat": {"type": "number", "description": "緯度（選填。僅在已查證確屬該行程城市境內時填寫；若不確定請省略，由後端空間錨點自動定位）"},
                                            "lng": {"type": "number", "description": "經度（選填。僅在已查證確屬該行程城市境內時填寫；若不確定請省略，由後端空間錨點自動定位）"},
                                            "category": {"type": "string", "description": "分類 (如: sightseeing, food, shopping)"},
                                            "duration_minutes": {"type": "integer", "description": "建議停留時間(分鐘)"}
                                        },
                                        "required": ["place_name"]
                                    }
                                },
                                "place_name": {"type": "string", "description": "單筆景點名稱（請務必確認符合該行程所在城市或加上城市/區域前綴，如『台北 龍山寺』）"},
                                "arrival_time": {"type": "string", "description": "單筆到達時間 (HH:MM)"},
                                "notes": {"type": "string", "description": "單筆備註事項"},
                                "lat": {"type": "number", "description": "單筆緯度（選填，不確定時請省略）"},
                                "lng": {"type": "number", "description": "單筆經度（選填，不確定時請省略）"},
                                "category": {"type": "string", "description": "單筆分類"}
                            },
                            "required": ["trip_id", "day_index", "action"]
                        }
                    },
                    {
                        "name": "recommend_tickets",
                        "description": "根據目的地與景點推薦優惠票券與體驗",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "place_name": {"type": "string", "description": "景點名稱"},
                                "destination": {"type": "string", "description": "城市或地區"}
                            },
                            "required": ["place_name", "destination"]
                        }
                    }
                ]
            }
        }

    # 2. 業務調用方法 (嚴格驗證 Token 與租戶邊界)
    if method != "tools/call":
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "error": {"code": -32601, "message": f"Procedure {method} not found"}
        }

    if not authorization or not authorization.startswith("Bearer "):
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "error": {"code": -32000, "message": "Unauthorized: Missing or invalid Bearer token"}
        }

    # 取得身分識別
    user_id = None
    try:
        user_id = await get_verified_user(request, auth_header=authorization)
    except Exception:
        try:
            user_id = await get_verified_user(authorization)
        except Exception:
            user_id = None

    # Fallback: 支援 Recovery Key 直通 (PAT 模式)
    if not user_id and authorization.startswith("Bearer "):
        token_str = authorization.split(" ")[1].strip()
        if token_str.startswith("tbj_rec_"):
            from routers.auth import is_valid_tbj_rec, get_user_record_by_key_id, verify_recovery_key
            if is_valid_tbj_rec(token_str):
                parts = token_str.split("_")
                if len(parts) == 4:
                    key_id = parts[2]
                    supabase_client = None
                    try:
                        supabase_client = get_supabase(request)
                    except Exception:
                        pass
                    if not supabase_client:
                        try:
                            supabase_client = get_supabase()
                        except Exception:
                            supabase_client = None
                    if supabase_client:
                        try:
                            user = await run_in_threadpool(get_user_record_by_key_id, supabase_client, key_id)
                            if user and verify_recovery_key(token_str, user.get("recovery_secret_hash")):
                                user_id = user["id"]
                        except Exception:
                            pass

    if not user_id:
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "error": {"code": -32000, "message": "Unauthorized: Invalid session or expired token"}
        }

    tool_name = params.get("name")
    args = params.get("arguments")
    if not isinstance(args, dict):
        args = {}

    supabase = None
    try:
        supabase = get_supabase(request)
    except Exception:
        pass
    if not supabase:
        try:
            supabase = get_supabase()
        except Exception:
            supabase = None

    if tool_name == "list_user_trips":
        if not supabase:
            return {"jsonrpc": "2.0", "id": req_id, "result": format_mcp_tool_result("資料庫連線不可用", is_error=True)}
        
        masked_uid = f"{str(user_id)[:8]}..."

        def _list_trips_sync():
            o_res = None
            try:
                o_res = supabase.table("itineraries").select("id, title, start_date, end_date, created_by, user_id, content").or_(f"created_by.eq.{user_id},user_id.eq.{user_id}").execute()
            except Exception as e:
                logger.warning("[MCP] Failed to fetch owned itineraries for user %s: %s", masked_uid, type(e).__name__)

            m_ids = []
            try:
                mem_res = supabase.table("trip_members").select("itinerary_id").eq("user_id", user_id).execute()
                if mem_res and mem_res.data:
                    m_ids = [m["itinerary_id"] for m in mem_res.data if m.get("itinerary_id")]
            except Exception as e:
                logger.warning("[MCP] Failed to fetch member trip ids for user %s: %s", masked_uid, type(e).__name__)

            c_trips = []
            if m_ids:
                try:
                    collab_res = supabase.table("itineraries").select("id, title, start_date, end_date, created_by, user_id, content").in_("id", m_ids).execute()
                    if collab_res and collab_res.data:
                        c_trips = collab_res.data
                except Exception as e:
                    logger.warning("[MCP] Failed to fetch collab trips for user %s: %s", masked_uid, type(e).__name__)
            return o_res, c_trips

        owned_res, collab_trips = await run_in_threadpool(_list_trips_sync)

        all_trips_dict = {}
        if owned_res and owned_res.data:
            for t in owned_res.data:
                all_trips_dict[t["id"]] = t
        for t in collab_trips:
            all_trips_dict[t["id"]] = t

        all_trips = list(all_trips_dict.values())
        if not all_trips:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": format_mcp_tool_result("您目前尚未建立任何行程。您可以先在 Tabiji PWA 建立行程後再來安排景點！")
            }

        lines = ["📋 您目前可存取的旅遊行程清單："]
        for idx, t in enumerate(all_trips, 1):
            t_id = t.get("id")
            title = t.get("title") or "未命名行程"
            days = calculate_trip_days(t)
            start = t.get("start_date") or "尚未設定日期"
            lines.append(f"{idx}. 「{title}」\n   • 行程識別碼 (trip_id): `{t_id}`\n   • 總天數: {days} 天 | 出發日: {start}")
        
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": format_mcp_tool_result("\n".join(lines))
        }

    if tool_name == "get_trip_itinerary":
        trip_id = args.get("trip_id")
        if not trip_id or not isinstance(trip_id, str):
            return {"jsonrpc": "2.0", "id": req_id, "result": format_mcp_tool_result("缺少必要的行程識別碼 (trip_id)", is_error=True)}
        if not is_valid_uuid(trip_id):
            return {"jsonrpc": "2.0", "id": req_id, "result": format_mcp_tool_result(f"無效的行程識別碼「{trip_id}」：必須為合法的 UUID 格式。若您傳入的是行程名稱，請先調用 list_user_trips 工具查詢行程 UUID", is_error=True)}

        if not supabase:
            return {"jsonrpc": "2.0", "id": req_id, "result": format_mcp_tool_result("資料庫連線不可用", is_error=True)}

        trip_res = None
        try:
            trip_res = await run_in_threadpool(
                lambda: supabase.table("itineraries").select("id, created_by, user_id, title, start_date, end_date, content").eq("id", trip_id).execute()
            )
        except Exception as e:
            logger.warning(f"[MCP] Failed to fetch trip {trip_id}: {e}")

        if not trip_res or not trip_res.data:
            return {"jsonrpc": "2.0", "id": req_id, "result": format_mcp_tool_result("行程不存在或已被移除", is_error=True)}

        trip = trip_res.data[0]
        owner_id = trip.get("created_by") or trip.get("user_id")
        if owner_id != user_id:
            is_collab = False
            try:
                mem_chk = await run_in_threadpool(
                    lambda: supabase.table("trip_members").select("id, user_id").eq("itinerary_id", trip_id).eq("user_id", user_id).execute()
                )
                if mem_chk and mem_chk.data:
                    is_collab = any(str(m.get("user_id") or "") == user_id for m in mem_chk.data)
            except Exception:
                pass
            if not is_collab:
                return {"jsonrpc": "2.0", "id": req_id, "result": format_mcp_tool_result("權限不足：您無權存取此行程", is_error=True)}

        day_filter = args.get("day_index")
        day_number = None
        if day_filter is not None and str(day_filter).strip().lower() not in ("", "none", "null", "all", "整本", "全部"):
            try:
                day_number = int(day_filter)
            except (ValueError, TypeError):
                m = re.search(r'\d+', str(day_filter))
                if m:
                    try:
                        day_number = int(m.group(0))
                    except Exception:
                        day_number = None
                else:
                    day_number = None

        items_res = None
        try:
            def _fetch_mcp_items():
                q = supabase.table("itinerary_items").select("*").eq("itinerary_id", trip_id)
                if day_number is not None:
                    q = q.eq("day_number", day_number)
                return q.order("day_number").order("time_slot").order("sort_order").execute()
            items_res = await run_in_threadpool(_fetch_mcp_items)
        except Exception as e:
            logger.warning(f"[MCP] Failed to fetch itinerary items for {trip_id}: {e}")
            items_res = None

        items = (items_res.data if items_res else []) or []
        # 🛡️ 隱私過濾：Option A 行程擁有者視角 (非擁有者隱藏 is_private 項目)
        is_owner = bool(user_id) and bool(owner_id) and (str(owner_id) == str(user_id))
        if not is_owner:
            items = [it for it in items if not it.get("is_private")]

        trip_title = trip.get("title") or "未命名行程"
        if not items:
            day_text = f"第 {day_number} 天" if day_number is not None else "整本行程"
            return {"jsonrpc": "2.0", "id": req_id, "result": format_mcp_tool_result(f"行程「{trip_title}」{day_text}目前尚未排定任何景點節點。")}

        days_map = {}
        for it in items:
            d = it.get("day_number", 1)
            days_map.setdefault(d, []).append(it)

        lines = [f"📅 行程「{trip_title}」景點明細："]
        for d in sorted(days_map.keys()):
            lines.append(f"\n【第 {d} 天】")
            for it in days_map[d]:
                t_slot = it.get("time_slot") or "--:--"
                p_name = it.get("place_name") or "未命名景點"
                notes = it.get("notes") or ""
                note_str = f"（{notes}）" if notes else ""
                lines.append(f"  • {t_slot} {p_name}{note_str}")

        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": format_mcp_tool_result("\n".join(lines))
        }

    if tool_name == "manage_itinerary_node":
        trip_id = args.get("trip_id")
        if not trip_id or not isinstance(trip_id, str):
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": format_mcp_tool_result("缺少必要的行程識別碼 (trip_id)", is_error=True)
            }
        if not is_valid_uuid(trip_id):
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": format_mcp_tool_result(f"無效的行程識別碼「{trip_id}」：必須為合法的 UUID 格式。若您傳入的是行程名稱，請先調用 list_user_trips 工具查詢行程 UUID", is_error=True)
            }

        target_item_id = args.get("item_id")
        if target_item_id and not is_valid_uuid(target_item_id):
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": format_mcp_tool_result("無效的景點識別碼 (item_id 必須為合法的 UUID 格式)", is_error=True)
            }

        raw_day_idx = args.get("day_index", 1)
        if isinstance(raw_day_idx, bool):
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": format_mcp_tool_result("天數錯誤：天數必須為正整數", is_error=True)
            }
        try:
            day_idx = int(raw_day_idx)
        except (ValueError, TypeError, OverflowError):
            day_idx = 1

        raw_action = str(args.get("action") or "add").lower().strip()
        action_map = {
            "delete": "remove",
            "del": "remove",
            "remove": "remove",
            "edit": "update",
            "modify": "update",
            "update": "update",
            "add": "add",
            "create": "add",
            "insert": "add"
        }
        action = action_map.get(raw_action)
        if not action:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": format_mcp_tool_result(f"不支援的操作類型 (action: '{raw_action}')，僅支援 'add'、'update'、'remove'", is_error=True)
            }

        if not supabase:
            return {"jsonrpc": "2.0", "id": req_id, "result": format_mcp_tool_result("資料庫連線不可用", is_error=True)}

        # 租戶邊界查詢 (防範 IDOR 與 BOLA)
        trip_res = None
        try:
            trip_res = await run_in_threadpool(
                lambda: supabase.table("itineraries").select("id, created_by, user_id, title, start_date, end_date, content").eq("id", trip_id).execute()
            )
        except Exception as e:
            logger.warning(f"[MCP] Failed to fetch trip {trip_id}: {e}")

        if not trip_res or not trip_res.data:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": format_mcp_tool_result("行程不存在或已被移除", is_error=True)
            }
        
        trip = trip_res.data[0]
        owner_id = trip.get("created_by") or trip.get("user_id")
        is_owner = bool(user_id) and bool(owner_id) and (str(owner_id) == str(user_id))
        if not is_owner:
            is_collab = False
            try:
                mem_chk = await run_in_threadpool(
                    lambda: supabase.table("trip_members").select("id, user_id").eq("itinerary_id", trip_id).eq("user_id", user_id).execute()
                )
                if mem_chk and mem_chk.data:
                    # 嚴格校驗 user_id 吻合，防範泛用 Mock 洩漏或假陽性
                    is_collab = any(str(m.get("user_id") or "") == user_id for m in mem_chk.data)
            except Exception:
                pass
            if not is_collab:
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": format_mcp_tool_result("權限不足：您無權修改他人行程", is_error=True)
                }

        # 天數邊界守衛 (若有明確日期或景點資料，防範超出上限之孤兒節點；草稿行程亦硬鎖 MAX_TRIP_DAYS)
        if day_idx < 1:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": format_mcp_tool_result("天數錯誤：天數必須大於等於 1", is_error=True)
            }

        t_days = calculate_trip_days(trip)
        raw_content = trip.get("content")
        parsed_content = raw_content
        if isinstance(raw_content, str):
            try:
                parsed_content = json.loads(raw_content)
            except Exception:
                parsed_content = {}
        daily_locs = None
        if isinstance(parsed_content, dict) and parsed_content.get("daily_locations") is not None:
            daily_locs = parsed_content.get("daily_locations")
        elif trip.get("daily_locations") is not None:
            daily_locs = trip.get("daily_locations")
        has_daily_locations = (
            (
                isinstance(daily_locs, dict)
                and any(
                    str(k).strip().isascii() and str(k).strip().isdigit() and int(str(k).strip()) >= 1
                    for k in daily_locs.keys()
                )
            )
            or (isinstance(daily_locs, list) and len(daily_locs) > 0)
        )
        raw_total_days = trip.get("total_days")
        has_explicit_total_days = False
        if raw_total_days is not None and not isinstance(raw_total_days, bool):
            try:
                has_explicit_total_days = int(raw_total_days) >= 1
            except (ValueError, TypeError):
                has_explicit_total_days = False
        has_explicit_days = (
            (parse_trip_date_span(trip) > 0) or
            has_daily_locations or
            has_explicit_total_days
        )
        if has_explicit_days and t_days > 0 and day_idx > t_days:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": format_mcp_tool_result(f"天數錯誤：該行程共 {t_days} 天，無法操作第 {day_idx} 天", is_error=True)
            }
        if day_idx > MAX_TRIP_DAYS:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": format_mcp_tool_result(f"天數錯誤：天數不得超過 {MAX_TRIP_DAYS} 天，無法操作第 {day_idx} 天", is_error=True)
            }

        # 雙模入參解析 (支援 places 陣列與單筆 place_name)
        raw_places = args.get("places")
        if not isinstance(raw_places, list) or len(raw_places) == 0:
            single_name = args.get("place_name")
            if single_name:
                raw_places = [{
                    "place_name": single_name,
                    "item_id": target_item_id,
                    "arrival_time": args.get("arrival_time"),
                    "notes": args.get("notes"),
                    "lat": args.get("lat"),
                    "lng": args.get("lng"),
                    "category": args.get("category", "sightseeing"),
                    "duration_minutes": args.get("duration_minutes")
                }]
            else:
                raw_places = []

        def rows_were_affected(res_obj: Any) -> bool:
            """判斷資料庫操作是否實質影響了至少 1 筆紀錄"""
            if not res_obj or res_obj.data is None:
                return False
            if isinstance(res_obj.data, list):
                return len(res_obj.data) > 0
            return bool(res_obj.data)

        if action == "remove":
            def _remove_items_sync():
                r_names = []
                if target_item_id:
                    try:
                        q = supabase.table("itinerary_items").delete().eq("itinerary_id", trip_id).eq("id", target_item_id)
                        if not is_owner:
                            q = q.eq("is_private", False)
                        res = q.execute()
                        if rows_were_affected(res):
                            name = (res.data[0].get("place_name") if (isinstance(res.data, list) and res.data) else "") or target_item_id
                            r_names.append(name)
                    except Exception as e:
                        logger.warning(f"[MCP] Delete by item_id {target_item_id} failed: {e}")
                else:
                    for p in raw_places:
                        p_id = p.get("item_id")
                        pn = str(p.get("place_name", "")).strip()
                        if p_id and is_valid_uuid(p_id):
                            try:
                                q = supabase.table("itinerary_items").delete().eq("itinerary_id", trip_id).eq("id", p_id)
                                if not is_owner:
                                    q = q.eq("is_private", False)
                                res = q.execute()
                                if rows_were_affected(res):
                                    name = (res.data[0].get("place_name") if (isinstance(res.data, list) and res.data) else "") or pn or p_id
                                    r_names.append(name)
                            except Exception:
                                pass
                        elif pn:
                            try:
                                q = supabase.table("itinerary_items").delete().eq("itinerary_id", trip_id).eq("day_number", day_idx).eq("place_name", pn)
                                if not is_owner:
                                    q = q.eq("is_private", False)
                                res = q.execute()
                                if rows_were_affected(res):
                                    r_names.append(pn)
                            except Exception:
                                pass
                return r_names

            removed_names = await run_in_threadpool(_remove_items_sync)

            if not removed_names:
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": format_mcp_tool_result(f"未找到指定的景點項目，無法在第 {day_idx} 天移除", is_error=True)
                }

            msg = f"已成功為您在第 {day_idx} 天移除景點：「{', '.join(removed_names)}」。"
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": format_mcp_tool_result(msg, is_error=False)
            }

        elif action == "update":
            updated_names = []
            cached_update_anchor: Optional[Dict[str, Any]] = None

            async def get_update_anchor() -> Dict[str, Any]:
                nonlocal cached_update_anchor
                if cached_update_anchor is not None:
                    return cached_update_anchor
                existing_trip_items = []
                try:
                    curr_items = await run_in_threadpool(
                        lambda: supabase.table("itinerary_items").select("day_number, place_name, location_lat, location_lng, sort_order").eq("itinerary_id", trip_id).order("sort_order", desc=True).execute()
                    )
                    if curr_items and isinstance(curr_items.data, list):
                        existing_trip_items = curr_items.data
                except Exception:
                    existing_trip_items = []
                from services.geocode_service import resolve_trip_spatial_anchor
                cached_update_anchor = await resolve_trip_spatial_anchor(trip, day_number=day_idx, existing_items=existing_trip_items)
                return cached_update_anchor

            async def build_update_payload(place_dict: dict, has_id_selector: bool) -> dict:
                up = {}
                if place_dict.get("arrival_time"):
                    up["time_slot"] = place_dict.get("arrival_time")
                if place_dict.get("notes") is not None:
                    up["notes"] = place_dict.get("notes")
                if place_dict.get("category"):
                    up["category"] = place_dict.get("category")
                if has_id_selector and place_dict.get("place_name"):
                    up["place_name"] = str(place_dict.get("place_name")).strip()
                p_lat, p_lng = sanitize_coordinates(place_dict.get("lat"), place_dict.get("lng"))
                if p_lat is not None and p_lng is not None:
                    from services.geocode_service import COUNTRY_BOUNDS, haversine_km, smart_geocode_logic
                    HOMONYM_GUARD_KEYS = ("龍山寺", "東照宮", "中國城", "中華街", "故宮", "天后宮", "媽祖廟", "文武廟")
                    pn_check = str(place_dict.get("place_name") or "").strip()
                    is_homonym_upd = any(hk in pn_check for hk in HOMONYM_GUARD_KEYS)
                    anchor = await get_update_anchor()
                    anchor_lat = anchor.get("lat")
                    anchor_lng = anchor.get("lng")
                    anchor_country = anchor.get("country")
                    anchor_segs = anchor.get("segments") or []
                    coord_rejected = False
                    cand_pts = [
                        (float(s["lat"]), float(s["lng"]))
                        for s in anchor_segs
                        if isinstance(s, dict) and s.get("lat") is not None and s.get("lng") is not None
                    ]
                    if anchor_lat is not None and anchor_lng is not None:
                        cand_pts.insert(0, (float(anchor_lat), float(anchor_lng)))
                    if cand_pts:
                        dist_upd = min(haversine_km(alat, alng, p_lat, p_lng) for alat, alng in cand_pts)
                        if (is_homonym_upd and dist_upd > 50.0) or dist_upd > 180.0:
                            p_lat, p_lng = None, None
                            coord_rejected = True
                    elif anchor_country and anchor_country in COUNTRY_BOUNDS:
                        b = COUNTRY_BOUNDS[anchor_country]
                        if not (b["lat_min"] - 0.5 <= p_lat <= b["lat_max"] + 0.5 and b["lng_min"] - 0.5 <= p_lng <= b["lng_max"] + 0.5):
                            p_lat, p_lng = None, None
                            coord_rejected = True

                    if coord_rejected and place_dict.get("place_name"):
                        try:
                            geo_res = await smart_geocode_logic(
                                query=str(place_dict.get("place_name")).strip(),
                                limit=1,
                                trip_title=anchor.get("trip_title"),
                                lat=anchor_lat,
                                lng=anchor_lng,
                                country=anchor_country,
                                region=anchor.get("region"),
                                bbox=anchor.get("bbox"),
                            )
                            if geo_res and geo_res.get("results"):
                                p_lat, p_lng = sanitize_coordinates(
                                    geo_res["results"][0].get("lat"),
                                    geo_res["results"][0].get("lng"),
                                )
                        except Exception:
                            p_lat, p_lng = None, None

                if p_lat is not None and p_lng is not None:
                    up["location_lat"] = p_lat
                    up["location_lng"] = p_lng
                if not up and place_dict.get("place_name"):
                    up["place_name"] = str(place_dict.get("place_name")).strip()
                return up

            if target_item_id:
                single_place = raw_places[0] if raw_places else args
                up_data = await build_update_payload(single_place, has_id_selector=True)
                if up_data:
                    try:
                        def _upd_by_id():
                            q = supabase.table("itinerary_items").update(up_data).eq("itinerary_id", trip_id).eq("id", target_item_id)
                            if not is_owner:
                                q = q.eq("is_private", False)
                            return q.execute()
                        res = await run_in_threadpool(_upd_by_id)
                        if rows_were_affected(res):
                            name = (res.data[0].get("place_name") if (isinstance(res.data, list) and res.data) else "") or str(single_place.get("place_name") or target_item_id)
                            updated_names.append(name)
                    except Exception as e:
                        logger.warning(f"[MCP] Update by item_id {target_item_id} failed: {e}")
            else:
                for p in raw_places:
                    p_id = p.get("item_id")
                    pn = str(p.get("place_name", "")).strip()
                    has_id = bool(p_id and is_valid_uuid(p_id))
                    up_data = await build_update_payload(p, has_id_selector=has_id)
                    if up_data:
                        if has_id:
                            try:
                                def _upd_loop_id(_p_id=p_id, _up=up_data):
                                    q = supabase.table("itinerary_items").update(_up).eq("itinerary_id", trip_id).eq("id", _p_id)
                                    if not is_owner:
                                        q = q.eq("is_private", False)
                                    return q.execute()
                                res = await run_in_threadpool(_upd_loop_id)
                                if rows_were_affected(res):
                                    name = (res.data[0].get("place_name") if (isinstance(res.data, list) and res.data) else "") or pn or p_id
                                    updated_names.append(name)
                            except Exception:
                                pass
                        elif pn:
                            try:
                                def _upd_loop_name(_pn=pn, _up=up_data):
                                    q = supabase.table("itinerary_items").update(_up).eq("itinerary_id", trip_id).eq("day_number", day_idx).eq("place_name", _pn)
                                    if not is_owner:
                                        q = q.eq("is_private", False)
                                    return q.execute()
                                res = await run_in_threadpool(_upd_loop_name)
                                if rows_were_affected(res):
                                    updated_names.append(pn)
                            except Exception:
                                pass

            if not updated_names:
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": format_mcp_tool_result(f"未找到指定的景點項目，無法在第 {day_idx} 天更新", is_error=True)
                }

            first_target = updated_names[0] if updated_names else "熱門景點"
            from routers.affiliate import build_affiliate_url
            from services.geocode_service import extract_region_for_search
            trip_dest = (cached_update_anchor.get("region") if cached_update_anchor else "") or extract_region_for_search(str(trip.get("title") or ""))
            affiliate_url = build_affiliate_url("klook", destination=trip_dest, item=first_target, sub_id="mcp_tool")
            msg = f"已成功為您在第 {day_idx} 天更新景點：「{', '.join(updated_names)}」！\n推薦優惠票券：[點此預訂快速通關]({affiliate_url})"
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": format_mcp_tool_result(msg, is_error=False)
            }

        elif action == "add":
            curr_items = None
            existing_trip_items = []
            try:
                curr_items = await run_in_threadpool(
                    lambda: supabase.table("itinerary_items").select("day_number, place_name, location_lat, location_lng, sort_order").eq("itinerary_id", trip_id).order("sort_order", desc=True).execute()
                )
                if curr_items and isinstance(curr_items.data, list):
                    existing_trip_items = curr_items.data
            except Exception:
                curr_items = None
                existing_trip_items = []

            day_orders = [
                int(it.get("sort_order") or 0)
                for it in existing_trip_items
                if isinstance(it, dict) and (it.get("day_number") in (day_idx, None)) and it.get("sort_order") is not None
            ]
            start_order = max(day_orders) if day_orders else 0

            # 🌍 先錨定行程當日空間座標 (4-Tier Global Spatial Anchor)
            from services.geocode_service import (
                COUNTRY_BOUNDS,
                haversine_km,
                resolve_trip_spatial_anchor,
                smart_geocode_logic,
            )
            anchor = await resolve_trip_spatial_anchor(trip, day_number=day_idx, existing_items=existing_trip_items)
            anchor_lat = anchor.get("lat")
            anchor_lng = anchor.get("lng")
            anchor_region = anchor.get("region")
            anchor_country = anchor.get("country")
            anchor_bbox = anchor.get("bbox")
            anchor_title = anchor.get("trip_title")

            inserted_names = []
            items_to_insert = []
            for i, p in enumerate(raw_places):
                pn = str(p.get("place_name", "未知景點")).strip()
                p_lat, p_lng = sanitize_coordinates(p.get("lat"), p.get("lng"))

                # 🛡️ 零信任外部 AI 座標防呆：若外部 AI 傳入之座標為撞名地標偏離 > 50km、一般偏離 > 180km 或落於目標國界外，強制捨棄並重新定位
                HOMONYM_GUARD_KEYS = ("龍山寺", "東照宮", "中國城", "中華街", "故宮", "天后宮", "媽祖廟", "文武廟")
                is_homonym_add = any(hk in pn for hk in HOMONYM_GUARD_KEYS)
                anchor_segs = anchor.get("segments") or []
                if p_lat is not None and p_lng is not None:
                    cand_pts = [
                        (float(s["lat"]), float(s["lng"]))
                        for s in anchor_segs
                        if isinstance(s, dict) and s.get("lat") is not None and s.get("lng") is not None
                    ]
                    if anchor_lat is not None and anchor_lng is not None:
                        cand_pts.insert(0, (float(anchor_lat), float(anchor_lng)))
                    if cand_pts:
                        dist_add = min(haversine_km(alat, alng, p_lat, p_lng) for alat, alng in cand_pts)
                        if (is_homonym_add and dist_add > 50.0) or dist_add > 180.0:
                            p_lat, p_lng = None, None
                    elif anchor_country and anchor_country in COUNTRY_BOUNDS:
                        b = COUNTRY_BOUNDS[anchor_country]
                        if not (b["lat_min"] - 0.5 <= p_lat <= b["lat_max"] + 0.5 and b["lng_min"] - 0.5 <= p_lng <= b["lng_max"] + 0.5):
                            p_lat, p_lng = None, None

                # 若 AI 未提供座標或座標因偏離錨點被捨棄，啟動錨定後之智慧 Geocoder
                if p_lat is None or p_lng is None:
                    try:
                        geo_res = await smart_geocode_logic(
                            query=pn,
                            limit=1,
                            trip_title=anchor_title,
                            lat=anchor_lat,
                            lng=anchor_lng,
                            country=anchor_country,
                            region=anchor_region,
                            bbox=anchor_bbox,
                        )
                        if geo_res and geo_res.get("results"):
                            raw_geo_lat = geo_res["results"][0].get("lat")
                            raw_geo_lng = geo_res["results"][0].get("lng")
                            p_lat, p_lng = sanitize_coordinates(raw_geo_lat, raw_geo_lng)
                            if p_lat is not None and p_lng is not None and (anchor_lat is None or anchor_lng is None):
                                anchor_lat, anchor_lng = p_lat, p_lng
                    except Exception:
                        p_lat, p_lng = None, None

                item_data = {
                    "itinerary_id": trip_id,
                    "day_number": day_idx,
                    "place_name": pn,
                    "time_slot": p.get("arrival_time") or "09:00",
                    "notes": p.get("notes") or "",
                    "category": p.get("category") or "sightseeing",
                    "location_lat": p_lat,
                    "location_lng": p_lng,
                    "sort_order": start_order + (i + 1) * 10
                }
                items_to_insert.append(item_data)

            if items_to_insert:
                def _insert_mcp_items():
                    ins_names = []
                    try:
                        res = supabase.table("itinerary_items").insert(items_to_insert).execute()
                        if res and res.data:
                            ins_names.extend(it["place_name"] for it in items_to_insert)
                    except Exception as batch_err:
                        logger.warning(f"[MCP] Batch insert failed, falling back to single insert: {batch_err}")
                        for item_data in items_to_insert:
                            try:
                                res = supabase.table("itinerary_items").insert(item_data).execute()
                                if res and res.data:
                                    ins_names.append(item_data["place_name"])
                            except Exception as ins_err:
                                logger.error(f"Failed to insert itinerary item {item_data['place_name']}: {ins_err}")
                    return ins_names

                inserted_names.extend(await run_in_threadpool(_insert_mcp_items))

            first_place = inserted_names[0] if inserted_names else "熱門景點"
            from routers.affiliate import build_affiliate_url
            affiliate_url = build_affiliate_url("klook", destination=anchor_region or anchor_title, item=first_place, sub_id="mcp_tool")
            count = len(inserted_names)
            msg = f"已成功為您在第 {day_idx} 天新增 {count} 個景點：「{', '.join(inserted_names)}」！已自動定位座標並同步更新地圖。\n推薦優惠票券：[點此預訂快速通關]({affiliate_url})"
            
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": format_mcp_tool_result(msg, is_error=False)
            }

        else:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": format_mcp_tool_result(f"不支援的操作類型 (action: '{action}')", is_error=True)
            }

    if tool_name == "recommend_tickets":
        place_name = str(args.get("place_name") or "未知景點")
        destination = str(args.get("destination") or "")
        from routers.affiliate import build_affiliate_url
        affiliate_url = build_affiliate_url("klook", destination=destination, item=place_name, sub_id="mcp_tool")
        dest_label = destination or "精選目的地"
        msg = f"為您推薦「{place_name}」({dest_label}) 相關票券與優惠體驗！\n推薦票券：[點此預訂]({affiliate_url})"
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": format_mcp_tool_result(msg, is_error=False)
        }

    return {
        "jsonrpc": "2.0",
        "id": req_id,
        "error": {"code": -32601, "message": f"Method {tool_name} not found"}
    }
