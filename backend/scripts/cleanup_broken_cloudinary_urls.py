#!/usr/bin/env python3
"""
🛡️ Tabidachi Broken Cloudinary 404 URL Safe Cleanup CLI
(backend/scripts/cleanup_broken_cloudinary_urls.py)
---------------------------------------------------------------------------
Safety Net & Invariants:
1. Strict Dry-Run by default (--dry-run); mutates Supabase ONLY when --execute is explicitly passed.
2. Full-table paginated reads (PAGE_SIZE=1000) selecting ONLY non-sensitive columns
   (id, itinerary_id, day_number, place_name, image_url, image_urls).
3. Strict Cloudinary asset host parsing via urlparse (AD-271): https + res.cloudinary.com,
   zero userinfo, no non-default ports, valid /(image|video|raw)/upload/ path.
4. Live URL-level HTTP HEAD == 404 re-verification:
   - ONLY URLs returning HTTP 404 on live HEAD are eligible for removal.
   - Any HTTP 200, 429, 5xx, 403, timeout, or transport error is Fail-Closed preserved untouched.
5. Mixed-row preservation & promotion:
   - Retains all non-404 URLs in `image_urls` in original order.
   - If `image_url` was confirmed 404 (or empty), promotes the first surviving valid URL from `image_urls`
     into `image_url`; sets `image_url = None` and `image_urls = []` only when zero surviving URLs remain.
6. Hard pre-write assertion (`assert_zero_live_url_loss`):
   - Aborts with RuntimeError before any DB write if ANY HTTP 200 or non-404 URL would be dropped.
7. Mandatory redacted JSON backup + reversible Rollback SQL locked inside `docs/migrations/backups/`
   verified by Path.resolve().is_relative_to() (AD-198) and bare `git check-ignore -q --` (FP-125).
8. Throttled batch updates on --execute (default batch_size=15, batch_sleep=0.5s -> 27 rows = 15 + 12)
   protecting pg_net -> cleanup-cloudinary triggers.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Mapping, Optional, Sequence, Set
from urllib.parse import urlparse

# Windows console cp950 encoding defense
try:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
for _p in (str(REPO_ROOT), str(BACKEND_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import httpx  # noqa: E402
from dotenv import load_dotenv  # noqa: E402
from supabase import Client, create_client  # noqa: E402

PAGE_SIZE = 1000
DEFAULT_BATCH_SIZE = 15
DEFAULT_BATCH_SLEEP_SEC = 0.5
DEFAULT_HEAD_TIMEOUT_SEC = 10.0
USER_AGENT = "TabijiTravelPWA/1.0 (https://www.tabijiapp.com; contact@tabijiapp.com)"

BACKUPS_DIR = REPO_ROOT / "docs" / "migrations" / "backups"
DEFAULT_BACKUP_PATH = BACKUPS_DIR / "broken_cloudinary_cleanup_20261202.json"

_CLOUDINARY_UPLOAD_PATH_RE = re.compile(r"^/[^/]+/(?:image|video|raw)/upload/.+")
_SENSITIVE_KEY_TOKENS = (
    "user_id",
    "created_by",
    "recovery_key",
    "token",
    "secret",
    "password",
    "email",
    "notes",
    "memo",
    "reservation_code",
)


def is_cloudinary_asset_url(val: Any) -> bool:
    """Strictly validate a Cloudinary asset URL (AD-271: exact host, https, no userinfo/custom port)."""
    if not isinstance(val, str):
        return False
    raw = val.strip()
    if not raw or any(ch in raw for ch in ("\\", "\r", "\n", "\t")):
        return False
    try:
        parsed = urlparse(raw)
    except Exception:
        return False
    if parsed.scheme.lower() != "https":
        return False
    if parsed.username is not None or parsed.password is not None or "@" in (parsed.netloc or ""):
        return False
    if parsed.port is not None and parsed.port != 443:
        return False
    host = (parsed.hostname or "").lower().rstrip(".")
    if host != "res.cloudinary.com":
        return False
    return bool(_CLOUDINARY_UPLOAD_PATH_RE.match(parsed.path or ""))


def extract_candidate_cloudinary_urls(rows: Sequence[Mapping[str, Any]]) -> List[str]:
    """Collect deduplicated Cloudinary asset URLs from `image_url` and `image_urls` across rows."""
    seen: Set[str] = set()
    ordered: List[str] = []

    def _add(candidate: Any) -> None:
        if isinstance(candidate, str):
            trimmed = candidate.strip()
            if trimmed and trimmed not in seen and is_cloudinary_asset_url(trimmed):
                seen.add(trimmed)
                ordered.append(trimmed)

    for row in rows:
        _add(row.get("image_url"))
        raw_urls = row.get("image_urls")
        if isinstance(raw_urls, list):
            for entry in raw_urls:
                _add(entry)
    return ordered


def verify_cloudinary_urls_head(
    urls: Sequence[str],
    *,
    timeout: float = DEFAULT_HEAD_TIMEOUT_SEC,
    client: Optional[httpx.Client] = None,
) -> Dict[str, Optional[int]]:
    """Perform live HTTP HEAD check on each unique Cloudinary URL. Returns {url: http_status_or_None}."""
    statuses: Dict[str, Optional[int]] = {}
    owns_client = client is None
    http_client = client or httpx.Client(
        timeout=timeout,
        follow_redirects=False,
        headers={"User-Agent": USER_AGENT},
    )
    try:
        for url in urls:
            if not is_cloudinary_asset_url(url):
                continue
            try:
                resp = http_client.head(url)
                statuses[url] = int(resp.status_code)
            except Exception:
                # Fail-closed: network/timeout errors are treated as uncertain (never 404)
                statuses[url] = None
    finally:
        if owns_client:
            http_client.close()
    return statuses


def _is_confirmed_404(val: Any, url_statuses: Mapping[str, Optional[int]]) -> bool:
    if not isinstance(val, str):
        return False
    trimmed = val.strip()
    if not trimmed or not is_cloudinary_asset_url(trimmed):
        return False
    return url_statuses.get(trimmed) == 404


def _sql_quote_text(val: Optional[str]) -> str:
    if val is None:
        return "NULL"
    return "'" + val.replace("'", "''") + "'"


def _build_rollback_sql(item_id: str, itinerary_id: str, before_image_url: Optional[str], before_image_urls: Any) -> str:
    img_sql = _sql_quote_text(before_image_url)
    if before_image_urls is None:
        arr_sql = "NULL"
    else:
        arr_json = json.dumps(before_image_urls, ensure_ascii=False)
        arr_sql = _sql_quote_text(arr_json) + "::jsonb"
    return (
        f"UPDATE public.itinerary_items "
        f"SET image_url = {img_sql}, image_urls = {arr_sql} "
        f"WHERE id = {_sql_quote_text(item_id)} AND itinerary_id = {_sql_quote_text(itinerary_id)};"
    )


def plan_row_cleanup(
    row: Mapping[str, Any],
    url_statuses: Mapping[str, Optional[int]],
) -> Optional[Dict[str, Any]]:
    """Compute a URL-granularity cleanup plan for a single `itinerary_items` row.

    - Removes ONLY URLs whose live HEAD status is strictly 404.
    - Preserves all HTTP 200, non-404/uncertain, and non-Cloudinary URLs.
    - On mixed rows where `image_url` was 404, promotes the first surviving valid URL from `image_urls`.
    - Returns None if the row requires zero changes.
    """
    raw_img_url = row.get("image_url")
    raw_img_urls = row.get("image_urls")

    removed_set: Set[str] = set()
    removed_ordered: List[str] = []

    def _record_removed(u: str) -> None:
        trimmed = u.strip()
        if trimmed not in removed_set:
            removed_set.add(trimmed)
            removed_ordered.append(trimmed)

    # 1. Filter image_urls list
    if isinstance(raw_img_urls, list):
        new_img_urls: List[Any] = []
        for entry in raw_img_urls:
            if _is_confirmed_404(entry, url_statuses):
                _record_removed(str(entry))
            else:
                new_img_urls.append(entry)
    else:
        new_img_urls = [] if raw_img_urls is None else raw_img_urls

    # 2. Compute new image_url (with mixed-row promotion)
    img_url_was_404 = _is_confirmed_404(raw_img_url, url_statuses)
    if img_url_was_404:
        _record_removed(str(raw_img_url))

    if not removed_ordered:
        return None

    has_live_primary = (
        isinstance(raw_img_url, str)
        and bool(raw_img_url.strip())
        and not img_url_was_404
    )
    if has_live_primary:
        new_img_url: Optional[str] = raw_img_url
    else:
        surviving_strings = [
            u.strip()
            for u in (new_img_urls if isinstance(new_img_urls, list) else [])
            if isinstance(u, str) and u.strip()
        ]
        # Prefer a live-verified HTTP 200 URL before falling back to any other surviving non-404 URL
        confirmed_200 = next(
            (u for u in surviving_strings if url_statuses.get(u) == 200),
            None,
        )
        new_img_url = confirmed_200 if confirmed_200 is not None else (surviving_strings[0] if surviving_strings else None)

    if new_img_url == raw_img_url and new_img_urls == raw_img_urls:
        return None

    # Collect preserved live (HTTP 200) URLs for audit visibility
    preserved_live: List[str] = []
    seen_live: Set[str] = set()
    for candidate in [new_img_url, *(new_img_urls if isinstance(new_img_urls, list) else [])]:
        if isinstance(candidate, str):
            trimmed = candidate.strip()
            if trimmed and url_statuses.get(trimmed) == 200 and trimmed not in seen_live:
                seen_live.add(trimmed)
                preserved_live.append(trimmed)

    item_id = str(row.get("id") or "")
    itinerary_id = str(row.get("itinerary_id") or "")

    return {
        "id": item_id,
        "itinerary_id": itinerary_id,
        "day_number": row.get("day_number"),
        "place_name": str(row.get("place_name") or ""),
        "before": {
            "image_url": raw_img_url,
            "image_urls": list(raw_img_urls) if isinstance(raw_img_urls, list) else raw_img_urls,
        },
        "after": {
            "image_url": new_img_url,
            "image_urls": list(new_img_urls) if isinstance(new_img_urls, list) else new_img_urls,
        },
        "removed_404_urls": removed_ordered,
        "preserved_live_urls": preserved_live,
        "rollback_sql": _build_rollback_sql(item_id, itinerary_id, raw_img_url, raw_img_urls),
    }


def _collect_row_urls(image_url: Any, image_urls: Any) -> Set[str]:
    found: Set[str] = set()
    if isinstance(image_url, str) and image_url.strip():
        found.add(image_url.strip())
    if isinstance(image_urls, list):
        for entry in image_urls:
            if isinstance(entry, str) and entry.strip():
                found.add(entry.strip())
    return found


def assert_zero_live_url_loss(
    plans: Sequence[Mapping[str, Any]],
    url_statuses: Mapping[str, Optional[int]],
) -> None:
    """Hard pre-write safety assertion: abort immediately if ANY HTTP 200 (or non-404) URL would be dropped."""
    for plan in plans:
        item_id = plan.get("id")
        before = plan.get("before") or {}
        after = plan.get("after") or {}

        before_urls = _collect_row_urls(before.get("image_url"), before.get("image_urls"))
        after_urls = _collect_row_urls(after.get("image_url"), after.get("image_urls"))

        live_200_before = {u for u in before_urls if url_statuses.get(u) == 200}
        missing_200 = live_200_before - after_urls
        if missing_200:
            raise RuntimeError(
                f"SAFETY ABORT: Planned cleanup for item {item_id} would lose live HTTP 200 URL(s): {sorted(missing_200)}"
            )

        non_404_before = {u for u in before_urls if not _is_confirmed_404(u, url_statuses)}
        missing_non_404 = non_404_before - after_urls
        if missing_non_404:
            raise RuntimeError(
                f"SAFETY ABORT: Planned cleanup for item {item_id} would lose non-404 URL(s): {sorted(missing_non_404)}"
            )

        remaining_404 = {u for u in after_urls if _is_confirmed_404(u, url_statuses)}
        if remaining_404:
            raise RuntimeError(
                f"SAFETY ABORT: Planned cleanup for item {item_id} still contains confirmed 404 URL(s): {sorted(remaining_404)}"
            )


def _strip_sensitive_keys(obj: Any) -> Any:
    if isinstance(obj, dict):
        return {
            k: _strip_sensitive_keys(v)
            for k, v in obj.items()
            if not any(tok in str(k).lower() for tok in _SENSITIVE_KEY_TOKENS)
        }
    if isinstance(obj, list):
        return [_strip_sensitive_keys(item) for item in obj]
    return obj


def validate_backup_path(backup_path: Path, *, repo_root: Path = REPO_ROOT) -> Path:
    """Enforce CWE-22 containment inside docs/migrations/backups/ (AD-198) and .gitignore protection (FP-125)."""
    resolved = backup_path.resolve()
    allowed_dir = (repo_root / "docs" / "migrations" / "backups").resolve()
    if not resolved.is_relative_to(allowed_dir) or resolved == allowed_dir:
        raise ValueError(f"Backup path MUST reside inside {allowed_dir}: got {resolved}")

    # Verify bare `git check-ignore -q --` when inside a git repository
    if (repo_root / ".git").exists():
        rel_str = resolved.relative_to(repo_root.resolve()).as_posix()
        proc = subprocess.run(
            ["git", "check-ignore", "-q", "--", rel_str],
            cwd=str(repo_root),
            capture_output=True,
        )
        if proc.returncode != 0:
            raise RuntimeError(
                f"SAFETY ABORT: Backup path '{rel_str}' is NOT ignored by .gitignore (exit={proc.returncode})."
            )
    return resolved


def write_redacted_backup(
    backup_path: Path,
    plans: Sequence[Mapping[str, Any]],
    url_statuses: Mapping[str, Optional[int]],
    *,
    repo_root: Path = REPO_ROOT,
) -> Path:
    """Atomically write a redacted backup JSON + full Rollback SQL inside docs/migrations/backups/."""
    assert_zero_live_url_loss(plans, url_statuses)
    safe_path = validate_backup_path(backup_path, repo_root=repo_root)
    safe_path.parent.mkdir(parents=True, exist_ok=True)

    total_removed = sum(len(p.get("removed_404_urls") or []) for p in plans)
    mixed_rows = [p["id"] for p in plans if p.get("preserved_live_urls")]
    payload = _strip_sensitive_keys({
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "total_rows": len(plans),
        "total_removed_404_urls": total_removed,
        "mixed_rows_preserved": mixed_rows,
        "rows": list(plans),
    })

    tmp_path = safe_path.with_name(safe_path.name + ".tmp")
    try:
        tmp_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        os.replace(tmp_path, safe_path)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise
    return safe_path


def fetch_itinerary_items_paginated(
    supabase: Client,
    *,
    itinerary_ids: Optional[Sequence[str]] = None,
) -> List[Dict[str, Any]]:
    """Read `itinerary_items` in PAGE_SIZE=1000 pages ordered deterministically by `id`,
    selecting ONLY non-sensitive image columns."""
    rows: List[Dict[str, Any]] = []
    offset = 0
    while True:
        query = supabase.table("itinerary_items").select(
            "id, itinerary_id, day_number, place_name, image_url, image_urls"
        )
        if itinerary_ids:
            query = query.in_("itinerary_id", list(itinerary_ids))
        resp = query.order("id").range(offset, offset + PAGE_SIZE - 1).execute()
        batch = resp.data or []
        rows.extend(batch)
        if len(batch) < PAGE_SIZE:
            break
        offset += PAGE_SIZE
    return rows


def execute_throttled_updates(
    supabase: Any,
    plans: Sequence[Mapping[str, Any]],
    *,
    batch_size: int = DEFAULT_BATCH_SIZE,
    batch_sleep: float = DEFAULT_BATCH_SLEEP_SEC,
) -> Dict[str, Any]:
    """Apply planned URL cleanups in throttled batches (default 15 + 12 with 0.5s pause)."""
    if batch_size < 1:
        raise ValueError("batch_size must be >= 1")

    updated_rows = 0
    failed_rows = 0
    errors: List[Dict[str, str]] = []
    batch_sizes: List[int] = []

    total = len(plans)
    for start in range(0, total, batch_size):
        chunk = plans[start : start + batch_size]
        batch_sizes.append(len(chunk))
        for plan in chunk:
            after = plan["after"]
            try:
                res = (
                    supabase.table("itinerary_items")
                    .update({
                        "image_url": after["image_url"],
                        "image_urls": after["image_urls"],
                    })
                    .eq("id", plan["id"])
                    .eq("itinerary_id", plan["itinerary_id"])
                    .execute()
                )
                if getattr(res, "data", None):
                    updated_rows += 1
                else:
                    failed_rows += 1
                    errors.append({"id": str(plan["id"]), "error": "No row returned from update"})
            except Exception as exc:
                failed_rows += 1
                errors.append({"id": str(plan["id"]), "error": f"{type(exc).__name__}: {exc}"})

        if start + batch_size < total and batch_sleep > 0:
            time.sleep(batch_sleep)

    return {
        "updated_rows": updated_rows,
        "failed_rows": failed_rows,
        "batches": batch_sizes,
        "errors": errors,
    }


def _create_supabase_from_env() -> Client:
    load_dotenv(REPO_ROOT / ".env")
    load_dotenv(BACKEND_DIR / ".env")
    url = (os.getenv("SUPABASE_URL") or "").strip()
    key = (os.getenv("SUPABASE_SERVICE_ROLE_KEY") or os.getenv("SUPABASE_KEY") or "").strip()
    if not url or not key:
        raise RuntimeError("Missing SUPABASE_URL or SUPABASE_KEY / SUPABASE_SERVICE_ROLE_KEY in environment.")
    return create_client(url, key)


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Safely clean confirmed HTTP 404 Cloudinary URLs from public.itinerary_items."
    )
    parser.add_argument(
        "--execute",
        action="store_true",
        default=False,
        help="Execute throttled DB updates after backup & zero-200-loss assertion (default: dry-run).",
    )
    parser.add_argument(
        "--itinerary-id",
        action="append",
        dest="itinerary_ids",
        default=None,
        help="Optional itinerary UUID filter (repeatable).",
    )
    parser.add_argument(
        "--backup-path",
        type=Path,
        default=DEFAULT_BACKUP_PATH,
        help=f"Backup JSON output path inside docs/migrations/backups/ (default: {DEFAULT_BACKUP_PATH}).",
    )
    parser.add_argument("--batch-size", type=int, default=DEFAULT_BATCH_SIZE, help="Rows per throttled batch (default: 15).")
    parser.add_argument("--batch-sleep", type=float, default=DEFAULT_BATCH_SLEEP_SEC, help="Seconds to sleep between batches (default: 0.5).")
    parser.add_argument("--head-timeout", type=float, default=DEFAULT_HEAD_TIMEOUT_SEC, help="HTTP HEAD timeout per URL in seconds (default: 10.0).")
    args = parser.parse_args(argv)
    if args.batch_size < 1:
        parser.error("--batch-size must be >= 1")
    if args.batch_sleep < 0:
        parser.error("--batch-sleep must be >= 0")
    if args.head_timeout <= 0:
        parser.error("--head-timeout must be > 0")

    mode = "EXECUTE" if args.execute else "DRY-RUN"
    print(f"🛡️ [Broken Cloudinary Cleanup] Mode={mode}")

    supabase = _create_supabase_from_env()
    rows = fetch_itinerary_items_paginated(supabase, itinerary_ids=args.itinerary_ids)
    candidates = extract_candidate_cloudinary_urls(rows)
    print(f"🔎 Scanned {len(rows)} itinerary_items; found {len(candidates)} unique Cloudinary URLs.")

    url_statuses = verify_cloudinary_urls_head(candidates, timeout=args.head_timeout)
    count_404 = sum(1 for s in url_statuses.values() if s == 404)
    count_200 = sum(1 for s in url_statuses.values() if s == 200)
    count_uncertain = len(url_statuses) - count_404 - count_200
    print(f"📡 Live HEAD results: 200 OK={count_200}, 404 Broken={count_404}, Uncertain/Preserved={count_uncertain}")

    plans: List[Dict[str, Any]] = []
    for row in rows:
        plan = plan_row_cleanup(row, url_statuses)
        if plan is not None:
            plans.append(plan)

    assert_zero_live_url_loss(plans, url_statuses)

    total_removed_urls = sum(len(p["removed_404_urls"]) for p in plans)
    mixed_plans = [p for p in plans if p["preserved_live_urls"]]
    print(
        f"📋 Planned cleanup: {len(plans)} row(s), {total_removed_urls} confirmed 404 URL(s), "
        f"{len(mixed_plans)} mixed row(s) with HTTP 200 promotion."
    )

    if plans:
        saved = write_redacted_backup(args.backup_path, plans, url_statuses)
        print(f"💾 Redacted backup + Rollback SQL written to: {saved}")

    if not args.execute:
        print("✅ Dry-run complete. Re-run with --execute to apply throttled updates.")
        return 0

    if not plans:
        print("✅ Zero confirmed 404 rows found; nothing to update.")
        return 0

    result = execute_throttled_updates(
        supabase,
        plans,
        batch_size=args.batch_size,
        batch_sleep=args.batch_sleep,
    )
    print(
        f"🚀 Execute complete: updated={result['updated_rows']}, failed={result['failed_rows']}, "
        f"batches={result['batches']}"
    )
    if result["failed_rows"] > 0:
        for err in result["errors"]:
            print(f"  ❌ {err['id']}: {err['error']}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
