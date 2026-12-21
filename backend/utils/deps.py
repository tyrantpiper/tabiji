import base64
import os
import re
import threading
from typing import Optional, Tuple
import httpx
from fastapi import Header, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from supabase import create_client, Client, ClientOptions


async def get_gemini_key(
    x_gemini_api_key: str = Header(None, alias="X-Gemini-API-Key"),
    auth_header: str = Header(None, alias="Authorization")
):
    """
    🔒 BYOK (Bring Your Own Key) 模式
    
    驗證使用者提供的 Gemini API Key。
    支援雙重提取路徑：
    1. 優先從 X-Gemini-API-Key 讀取 (標準)
    2. 回落從 Authorization: Bearer <key> 讀取 (向後相容/相本轉發)
    """
    final_key = x_gemini_api_key
    
    # 🔄 Fallback: 如果標準 Header 為空，試著從 Authorization 提取 (排除 JWT 格式之 session token)
    if not final_key and auth_header:
        parts = auth_header.strip().split(" ", 1)
        token_cand = parts[1].strip() if len(parts) == 2 and parts[0].lower() == "bearer" else auth_header.strip()
        # 🛡️ 嚴格排除 JWT 格式 (典型三個以點分隔之 base64 區段，例如 eyJhbGci...)
        is_jwt = token_cand.count(".") == 2 and token_cand.startswith("ey")
        if token_cand and not is_jwt:
            final_key = token_cand
            print("📡 [Auth] API Key extracted from Authorization header")
            
    # 調試日誌
    if final_key:
        # 🛡️ Security Hardened: Do not print keys in production
        pass
    
    # 🚫 沒有 Key 或格式不對，直接拒絕
    if not final_key or len(final_key) < 39:
        print("❌ API Key 驗證失敗：未提供或格式無效")
        from utils.constants import GEMINI_KEY_REQUIRED_MSG
        raise HTTPException(
            status_code=401, 
            detail=GEMINI_KEY_REQUIRED_MSG
        )
    
    return final_key


import hashlib
import jwt


UUID_V4_REGEX = re.compile(
    r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', 
    re.IGNORECASE
)

# RFC 7515 compact JWS: strictly three non-empty unpadded base64url segments (linear O(n), no backtracking)
_COMPACT_JWS_RE = re.compile(r'^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\Z')
_MAX_COMPACT_JWS_LENGTH = 16384
_MAX_JWT_JSON_DEPTH = 32
_LOCAL_JWT_ISSUERS = frozenset({"tabiji-core", "tabiji-oauth-code"})
_AUTH_401_HEADERS = {"Cache-Control": "no-store"}


def _b64url_decode_segment(segment: str) -> Optional[bytes]:
    """Decode an unpadded base64url JWS segment, returning None on invalid length/padding."""
    rem = len(segment) % 4
    if rem == 1:
        return None
    padded = segment if rem == 0 else f"{segment}{'=' * (4 - rem)}"
    try:
        return base64.urlsafe_b64decode(padded.encode("ascii"))
    except (ValueError, UnicodeEncodeError):
        return None


def _json_nesting_exceeds(raw: bytes, max_depth: int = _MAX_JWT_JSON_DEPTH) -> bool:
    """Linear O(n) UTF-8-safe JSON container nesting depth check (respects quoted strings & escapes)."""
    depth = 0
    in_string = False
    escaped = False
    for b in raw:
        if in_string:
            if escaped:
                escaped = False
            elif b == 0x5C:  # '\\'
                escaped = True
            elif b == 0x22:  # '"'
                in_string = False
        elif b == 0x22:  # '"'
            in_string = True
        elif b in (0x7B, 0x5B):  # '{', '['
            depth += 1
            if depth > max_depth:
                return True
        elif b in (0x7D, 0x5D):  # '}', ']'
            if depth > 0:
                depth -= 1
    return False


def get_session_secret() -> str:
    """
    獲取 JWT 簽章密鑰：
    1. 優先取用 SESSION_SECRET_KEY
    2. 生產環境若缺失直接 Fail-Closed 中斷啟動（嚴禁回落 SUPABASE_KEY）
    3. 非生產環境回落自 SUPABASE_KEY 鹽值衍生雜湊或開發預設鹽值
    """
    secret = os.getenv("SESSION_SECRET_KEY")
    if secret and len(secret) >= 16:
        return secret

    # 🛡️ 生產環境 Fail-Closed 防衛：嚴禁回落 SUPABASE_KEY 或脆弱預設密鑰
    is_prod = os.getenv("ENV") == "production" or os.getenv("NODE_ENV") == "production" or os.getenv("PROD") == "1"
    if is_prod:
        raise RuntimeError("🚨 [CRITICAL SECURITY] SESSION_SECRET_KEY is required in production environment!")

    supabase_key = os.getenv("SUPABASE_KEY", "")
    if supabase_key:
        return hashlib.sha256(f"tabiji-session-salt-{supabase_key}".encode()).hexdigest()

    return hashlib.sha256(b"tabiji-dev-deterministic-salt-2026").hexdigest()


def build_supabase_rest_headers(supabase_key: str, extra: Optional[dict] = None) -> dict:
    """
    Build PostgREST / Supabase REST headers compatible with both legacy JWT keys (eyJ...)
    and new-format keys (sb_secret_... / sb_publishable_...).
    New-format keys are opaque strings (not JWTs) and must only be sent via `apikey`.
    """
    clean_key = (supabase_key or "").strip()
    headers = {"apikey": clean_key}
    if clean_key and not clean_key.startswith("sb_"):
        headers["Authorization"] = f"Bearer {clean_key}"
    if extra:
        headers.update(extra)
    return headers


_FALLBACK_SUPABASE_LOCK = threading.Lock()
_fallback_supabase_client: Optional[Client] = None
_fallback_supabase_http_client: Optional[httpx.Client] = None
_fallback_supabase_signature: Optional[Tuple[str, str]] = None


def create_threadsafe_supabase_client(supabase_url: str, supabase_key: str) -> Tuple[Client, httpx.Client]:
    """Create a thread-safe Supabase client using an HTTP/1.1 httpx.Client pool.

    Avoids httpcore 1.0.9 HTTP2Connection unlocked `_h2_state` multi-thread crashes
    (`StreamIDTooLowError`) under Starlette `run_in_threadpool` concurrency, and
    warms up lazy `.postgrest` on the initializing thread.
    """
    http_client = httpx.Client(
        http2=False,
        follow_redirects=True,
        timeout=httpx.Timeout(120.0, connect=10.0),
        limits=httpx.Limits(max_connections=100, max_keepalive_connections=40),
    )
    try:
        client = create_client(
            supabase_url,
            supabase_key,
            options=ClientOptions(httpx_client=http_client),
        )
        # Warm up lazy PostgREST client before concurrent worker threads access it
        _ = client.postgrest
        return client, http_client
    except Exception:
        try:
            http_client.close()
        except Exception:
            pass
        raise


def close_fallback_supabase_client() -> None:
    """Close and clear the cached fallback Supabase HTTP client (for shutdown / testing)."""
    global _fallback_supabase_client, _fallback_supabase_http_client, _fallback_supabase_signature
    with _FALLBACK_SUPABASE_LOCK:
        old_http = _fallback_supabase_http_client
        _fallback_supabase_client = None
        _fallback_supabase_http_client = None
        _fallback_supabase_signature = None
    if old_http is not None:
        try:
            old_http.close()
        except Exception:
            pass


def __reset_supabase_fallback_for_testing() -> None:
    """Module singleton test reset hook."""
    close_fallback_supabase_client()


def get_supabase(request: Request = None) -> Client:
    """從 app.state 獲取全域 Supabase 客戶端 (使用 Service Role Key)"""
    if request is not None and hasattr(request, "app") and hasattr(request.app.state, "supabase"):
        return request.app.state.supabase
    # 支援未傳遞 request 或 request.app.state 未掛載時之執行緒安全 HTTP/1.1 回落
    global _fallback_supabase_client, _fallback_supabase_http_client, _fallback_supabase_signature
    supabase_url = os.getenv("SUPABASE_URL", "").strip()
    supabase_key = os.getenv("SUPABASE_KEY", "").strip()
    if supabase_url and supabase_key:
        sig = (supabase_url, supabase_key)
        old_http: Optional[httpx.Client] = None
        with _FALLBACK_SUPABASE_LOCK:
            if _fallback_supabase_client is not None and _fallback_supabase_signature == sig:
                return _fallback_supabase_client
            try:
                new_client, new_http = create_threadsafe_supabase_client(supabase_url, supabase_key)
                old_http = _fallback_supabase_http_client
                _fallback_supabase_client = new_client
                _fallback_supabase_http_client = new_http
                _fallback_supabase_signature = sig
            except Exception:
                return None
        if old_http is not None:
            try:
                old_http.close()
            except Exception:
                pass
        return _fallback_supabase_client
    return None


async def get_verified_user(
    request: Request = None,
    auth_header: Optional[str] = Header(None, alias="Authorization")
) -> str:
    """
    🛡️ 嚴格密碼學身分驗證依賴 (JWT-Only)
    強制校驗：
    - Bearer Token 格式
    - iss == "tabiji-core"
    - type == "device_session"
    - sub 必須為合法 UUID
    - exp 有效期限
    """
    # 🛡️ 容錯支援：如果傳入的第一個參數是字串 (例如 direct call: await get_verified_user(authorization))
    if isinstance(request, str):
        auth_header = request
        request = None

    if not auth_header or not isinstance(auth_header, str) or not auth_header.startswith("Bearer "):
        raise HTTPException(
            status_code=401,
            detail="Missing or invalid authentication token",
            headers=_AUTH_401_HEADERS,
        )

    token = auth_header[7:].rstrip(" \t")
    # 🛡️ 快速排除非三段式 RFC 7515 Compact JWS（如 tbj_rec_* 恢復碼、UUID、空區段、尾端夾帶字元、非 base64url/代理字元、超長 token），避免白打 Supabase Auth 403 bad_jwt
    if (
        not token
        or len(token) > _MAX_COMPACT_JWS_LENGTH
        or token.count(".") != 2
        or not _COMPACT_JWS_RE.match(token)
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired token",
            headers=_AUTH_401_HEADERS,
        )
    # 🛡️ 跨 Python 版本（含 3.14 放寬 C-stack 遞迴限制）之 O(n) JSON 巢狀深度守衛，避免深層陣列/物件消耗 GC 並穿透至 Supabase Auth
    header_seg, payload_seg, _ = token.split(".", 2)
    for _seg in (header_seg, payload_seg):
        _raw = _b64url_decode_segment(_seg)
        if _raw is not None and _json_nesting_exceeds(_raw):
            raise HTTPException(
                status_code=401,
                detail="Invalid or expired token",
                headers=_AUTH_401_HEADERS,
            )
    secret = get_session_secret()

    # 1. 本地高速記憶體驗證 (0.05ms)
    try:
        payload = jwt.decode(
            token, 
            secret, 
            algorithms=["HS256"],
            issuer="tabiji-core",
            options={"require": ["sub", "iss", "iat", "exp", "type"]}
        )
        token_type = payload.get("type")
        sub = str(payload.get("sub") or "").strip()

        if token_type == "device_session" and UUID_V4_REGEX.match(sub):
            return sub
    except RecursionError:
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired token",
            headers=_AUTH_401_HEADERS,
        )
    except jwt.PyJWTError:
        pass

    # 1.5 寬容驗證 (容錯相容 MCP OAuth Session 憑證與過渡期 Token)
    try:
        payload = jwt.decode(
            token,
            secret,
            algorithms=["HS256"],
            options={"require": ["sub", "exp"]}
        )
        token_type = payload.get("type")
        sub = str(payload.get("sub") or "").strip()

        if token_type in ["device_session", "session", "mcp_session"] and UUID_V4_REGEX.match(sub):
            return sub
        if not payload.get("iss") or payload.get("iss") in _LOCAL_JWT_ISSUERS:
            raise HTTPException(
                status_code=401,
                detail="Invalid or expired token",
                headers=_AUTH_401_HEADERS,
            )
    except HTTPException:
        raise
    except RecursionError:
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired token",
            headers=_AUTH_401_HEADERS,
        )
    except jwt.PyJWTError:
        pass

    # 2. Supabase 官方 Token 相容校驗 (若未來串接 OAuth)
    # 若為本系統自簽 JWT (iss in _LOCAL_JWT_ISSUERS) 且上方驗簽/效期已失敗，
    # 缺少/使用 alg=none，或無法解析為合法 JWT header/payload JSON（如 foo.bar.baz），直接快速失敗避免衝擊 Supabase Auth
    try:
        unverified_header = jwt.get_unverified_header(token)
        alg = unverified_header.get("alg") if isinstance(unverified_header, dict) else None
        if not isinstance(alg, str) or not alg.strip() or alg.strip().lower() == "none":
            raise HTTPException(
                status_code=401,
                detail="Invalid or expired token",
                headers=_AUTH_401_HEADERS,
            )
        unverified_payload = jwt.decode(
            token,
            options={"verify_signature": False, "verify_exp": False}
        )
        if not isinstance(unverified_payload, dict) or unverified_payload.get("iss") in _LOCAL_JWT_ISSUERS:
            raise HTTPException(
                status_code=401,
                detail="Invalid or expired token",
                headers=_AUTH_401_HEADERS,
            )
    except HTTPException:
        raise
    except (jwt.PyJWTError, RecursionError):
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired token",
            headers=_AUTH_401_HEADERS,
        )

    try:
        supabase: Optional[Client] = get_supabase(request)
        if supabase:
            user_res = await run_in_threadpool(supabase.auth.get_user, token)
            if user_res and user_res.user and UUID_V4_REGEX.match(str(user_res.user.id)):
                return str(user_res.user.id)
    except Exception:
        pass

    raise HTTPException(
        status_code=401,
        detail="Invalid or expired token",
        headers=_AUTH_401_HEADERS,
    )


async def get_optional_verified_user(
    request: Request = None,
    auth_header: Optional[str] = Header(None, alias="Authorization"),
) -> Optional[str]:
    """
    🛡️ 無外網零阻塞之選擇性本地 JWT 驗證依賴（專供 /api/chat/stream 偏好讀取/寫入）
    - 嚴格僅走純記憶體 HS256 驗簽（0.05ms），絕不呼叫同步 `supabase.auth.get_user` 外網驗證。
    - 嚴禁採信 `X-User-ID` 或未驗簽標頭。
    - 套用與 `get_verified_user` 相同之 O(n) RFC 7515 Compact JWS 格式與 JSON 巢狀深度守衛。
    - 任何缺失、畸形、過期、或外部非本地 Token 一律靜默回傳 `None`，不中斷主串流。
    """
    if isinstance(request, str):
        auth_header = request
        request = None
    elif not isinstance(auth_header, str):
        auth_header = None
        if request is not None:
            try:
                auth_header = request.headers.get("authorization")
            except Exception:
                auth_header = None

    if not auth_header or not isinstance(auth_header, str) or not auth_header.startswith("Bearer "):
        return None

    token = auth_header[7:].rstrip(" \t")
    if (
        not token
        or len(token) > _MAX_COMPACT_JWS_LENGTH
        or token.count(".") != 2
        or not _COMPACT_JWS_RE.match(token)
    ):
        return None

    header_seg, payload_seg, _ = token.split(".", 2)
    for _seg in (header_seg, payload_seg):
        _raw = _b64url_decode_segment(_seg)
        if _raw is not None and _json_nesting_exceeds(_raw):
            return None

    try:
        secret = get_session_secret()
    except Exception:
        return None

    # 1. 本地高速記憶體驗證 (tabiji-core device_session)
    try:
        payload = jwt.decode(
            token,
            secret,
            algorithms=["HS256"],
            issuer="tabiji-core",
            options={"require": ["sub", "iss", "iat", "exp", "type"]},
        )
        token_type = payload.get("type")
        sub = str(payload.get("sub") or "").strip()
        if token_type == "device_session" and UUID_V4_REGEX.match(sub):
            return sub
    except (jwt.PyJWTError, RecursionError, ValueError, TypeError):
        pass

    # 1.5 本地寬容驗證 (相容 MCP OAuth / session 過渡憑證；嚴禁任何外部 Supabase Auth 網路請求)
    try:
        payload = jwt.decode(
            token,
            secret,
            algorithms=["HS256"],
            options={"require": ["sub", "exp"]},
        )
        token_type = payload.get("type")
        sub = str(payload.get("sub") or "").strip()
        if token_type in ("device_session", "session", "mcp_session") and UUID_V4_REGEX.match(sub):
            return sub
    except (jwt.PyJWTError, RecursionError, ValueError, TypeError):
        pass

    return None
