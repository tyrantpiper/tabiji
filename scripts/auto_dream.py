#!/usr/bin/env python3
"""
scripts/auto_dream.py
=====================
Tabidachi Auto Dream 3.0 (O(1) Mem0 Lifecycle Engine & Hot/Cold Memory Sharder)
Inspired by Google Research Harness2 (library.py), Google Mantis (bounded memory),
and Mem0 lifecycle transitions (ADD / UPDATE / ARCHIVE / DELETE).

Features:
1. Deterministic-First Router: Extracts '## 🧬 Machine-Executable Invariant Rules'
   and applies ADD / UPDATE (supersedes) / ARCHIVE / DELETE with 0ms LLM cost.
2. True Garbage Collection & CI Offloading: Moves RESOLVED / ARCHIVED / CI-enforced
   entries out of Active Tier 2 into `.agents/domains/archive/<domain>_archive.md`
   so Active files strictly shrink instead of growing forever.
3. Hard UTF-8 Byte Budget Eviction: Automatically evicts oldest active bullets to
   Tier 3 archive whenever an Active domain exceeds `TIER2_ACTIVE_MAX_BYTES` (15,000 B).
4. Atomic UTF-8 Writes & Auto FTS5 Index Rebuild via `scripts/memory_index.py`.
5. Tier 1 Micro-Core Fallback Synchronization enforcing `<= 4,000` UTF-8 bytes.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import shutil
import sys
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple


def safe_print(*args: Any, **kwargs: Any) -> None:
    """Safely print messages, ignoring errors if sys.stdout is detached."""
    if sys.stdout and hasattr(sys.stdout, "write"):
        try:
            print(*args, **kwargs)
        except Exception:
            pass


# Fix Windows cp950 encoding issues with emojis
if (
    sys.stdout
    and hasattr(sys.stdout, "encoding")
    and sys.stdout.encoding
    and sys.stdout.encoding.lower() != "utf-8"
):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

try:
    from scripts.lib.safe_subprocess import run_streaming_process
except ImportError:
    run_streaming_process = None

AGENTS_DIR = os.path.join(PROJECT_ROOT, ".agents")
DOMAINS_DIR = os.path.join(AGENTS_DIR, "domains")
ARCHIVE_DIR = os.path.join(DOMAINS_DIR, "archive")
HISTORY_LOG_PATH = os.path.join(AGENTS_DIR, "session_history.log")
MICRO_CORE_MEMORY_PATH = os.path.join(AGENTS_DIR, "memory.md")
IDLE_THRESHOLD_SECONDS = 15 * 60  # 15 minutes
MIN_CONTENT_CHARS = 50

TIER1_MAX_BYTES = 4000
TIER1_MAX_LINE_CHARS = 350
TIER2_ACTIVE_MAX_BYTES = 15000
MAX_ENTRY_CHARS = 450

DECISIONS_HEADER = "## 🏛️ 架構決策 (Decisions)"
FAILED_PATHS_HEADER = "## 🛡️ 踩坑記錄 (Failed Paths)"

VALID_DOMAINS = {
    "map_webgl",
    "state_cache",
    "ios_ui",
    "offline_pwa",
    "backend_concurrency",
    "devops_security",
}

# Resolve agy CLI path
AGY_CMD = os.environ.get("AGY_BIN", "agy")
if not shutil.which(AGY_CMD):
    local_app_data = os.environ.get("LOCALAPPDATA", "")
    fallback_agy = os.path.join(local_app_data, "agy", "bin", "agy.exe")
    if os.path.exists(fallback_agy):
        AGY_CMD = fallback_agy


def _atomic_write_text(path: Path, text: str) -> None:
    """Write UTF-8 (no BOM, LF normalized) atomically via unique temp file + Windows-safe retry."""
    path.parent.mkdir(parents=True, exist_ok=True)
    normalized = text.replace("\r\n", "\n")
    tmp_path = path.with_name(f".{path.name}.tmp.{os.getpid()}.{uuid.uuid4().hex[:8]}")
    try:
        with open(tmp_path, "w", encoding="utf-8", newline="\n") as f:
            f.write(normalized)
            f.flush()
        last_err: Optional[Exception] = None
        for attempt in range(5):
            try:
                os.replace(str(tmp_path), str(path))
                last_err = None
                break
            except PermissionError as exc:
                last_err = exc
                time.sleep(0.05 * (attempt + 1))
        if last_err is not None:
            raise last_err
    finally:
        if tmp_path.exists():
            try:
                tmp_path.unlink(missing_ok=True)
            except OSError:
                pass


def _ensure_archive_file(archive_path: Path, domain: str) -> None:
    if not archive_path.is_file():
        header = (
            f"# {domain} 領域冷封存記憶庫 (Tier 3 Cold Archive)\n\n"
            f"> **檢索方式**: `python scripts/memory_index.py --query \"<keywords>\" --domain {domain}`\n\n"
            f"{DECISIONS_HEADER}\n\n"
            f"{FAILED_PATHS_HEADER}\n"
        )
        _atomic_write_text(archive_path, header)


def _append_to_archive(archive_path: Path, domain: str, lines: List[str], section_header: str) -> None:
    if not lines:
        return
    _ensure_archive_file(archive_path, domain)
    existing = archive_path.read_text(encoding="utf-8", errors="replace").replace("\r\n", "\n")
    block = "\n".join(line.rstrip() for line in lines if line.strip()) + "\n"
    if section_header in existing:
        before, after = existing.split(section_header, 1)
        updated = before + section_header + "\n" + block + after.lstrip("\n")
    else:
        updated = existing.rstrip() + f"\n\n{section_header}\n{block}"
    _atomic_write_text(archive_path, updated)


def _extract_bullet_title(line: str) -> str:
    m = re.match(r"^-\s*\*\*(.+?)\*\*", line.strip())
    return m.group(1).strip() if m else ""


def _strip_trailing_paren_id(heading: str) -> str:
    """Strip a trailing '(ID)' suffix (e.g. 'MapLibre Worker (AD-291)' -> 'MapLibre Worker')."""
    return re.sub(r"\s*\([^()]+\)\s*$", "", heading).strip()


def _normalize_supersedes(raw: Any) -> List[str]:
    if isinstance(raw, str):
        s = raw.strip()
        return [s] if s else []
    if isinstance(raw, list):
        return [str(x).strip() for x in raw if str(x).strip()]
    return []


def _bullet_matches_keys(
    line: str,
    keys: List[str],
    *,
    exact_titles: Optional[List[str]] = None,
) -> bool:
    if not line.lstrip().startswith("- "):
        return False
    heading = _extract_bullet_title(line)
    target = heading if heading else line.lstrip()[2:].strip()

    if exact_titles:
        base_heading = _strip_trailing_paren_id(heading) if heading else ""
        for t in exact_titles:
            t_clean = t.strip()
            if not t_clean:
                continue
            if t_clean == target or (base_heading and t_clean == base_heading):
                return True

    for key in keys:
        k = key.strip()
        if not k:
            continue
        if k == target:
            return True
        if re.search(rf"(?<![\w-]){re.escape(k)}(?![\w-])", target):
            return True
    return False


def _remove_matching_bullets(
    domain_text: str,
    match_keys: List[str],
    *,
    exact_titles: Optional[List[str]] = None,
) -> Tuple[str, List[str]]:
    """Remove bullet lines matching `match_keys` (ID/token boundary) or `exact_titles` (full heading match)."""
    removed: List[str] = []
    kept_lines: List[str] = []
    for line in domain_text.replace("\r\n", "\n").splitlines():
        if _bullet_matches_keys(line, match_keys, exact_titles=exact_titles):
            removed.append(line.strip())
        else:
            kept_lines.append(line)
    # Collapse excessive blank lines created by removal
    cleaned = re.sub(r"\n{3,}", "\n\n", "\n".join(kept_lines)).rstrip() + "\n"
    return cleaned, removed


def _remove_matching_bullets_with_sections(
    domain_text: str,
    match_keys: List[str],
    *,
    exact_titles: Optional[List[str]] = None,
) -> Tuple[str, List[Tuple[str, str]]]:
    """Like _remove_matching_bullets, also returning each removed bullet's original section header."""
    removed: List[Tuple[str, str]] = []
    kept_lines: List[str] = []
    current_sec = DECISIONS_HEADER
    for line in domain_text.replace("\r\n", "\n").splitlines():
        if line.startswith("## "):
            current_sec = line.strip()
        if _bullet_matches_keys(line, match_keys, exact_titles=exact_titles):
            sec = FAILED_PATHS_HEADER if ("踩坑" in current_sec or "Failed" in current_sec) else DECISIONS_HEADER
            removed.append((line.strip(), sec))
        else:
            kept_lines.append(line)
    cleaned = re.sub(r"\n{3,}", "\n\n", "\n".join(kept_lines)).rstrip() + "\n"
    return cleaned, removed


def _format_bullet(item: Dict[str, Any], max_chars: int = MAX_ENTRY_CHARS) -> str:
    """
    Format a structured invariant rule (supports both Harness2/Mantis 3-field
    `(cue, lesson, evidence)` and legacy `(title, content/rule)` schemas).
    """
    rule_id = str(item.get("id") or "").strip()
    title = str(item.get("title") or "").strip()
    cue = str(item.get("cue") or "").strip()
    lesson = str(item.get("lesson") or "").strip()
    evidence = str(item.get("evidence") or "").strip()
    legacy_content = str(item.get("content") or item.get("rule") or "").strip()

    if title and rule_id and rule_id not in title:
        heading = f"{title} ({rule_id})"
    else:
        heading = title or rule_id or "Invariant"

    if cue or lesson or evidence:
        parts = []
        if cue:
            parts.append(f"Cue: {cue}")
        if lesson:
            parts.append(f"Lesson: {lesson}")
        if evidence:
            parts.append(f"Evidence: `{evidence}`")
        body = " | ".join(parts)
    else:
        body = legacy_content

    body = re.sub(r"\s+", " ", body).strip()
    line = f"- **{heading}**: {body}"
    if len(line) > max_chars:
        line = line[: max_chars - 1].rstrip() + "…"
    return line


def _insert_bullet_into_section(domain_text: str, section_header: str, bullet_line: str) -> str:
    normalized = domain_text.replace("\r\n", "\n")
    if section_header in normalized:
        before, after = normalized.split(section_header, 1)
        return before + section_header + "\n" + bullet_line + "\n" + after.lstrip("\n")
    return normalized.rstrip() + f"\n\n{section_header}\n{bullet_line}\n"


def enforce_domain_budget(
    domain_file: Path,
    archive_file: Path,
    domain: str,
    max_bytes: int = TIER2_ACTIVE_MAX_BYTES,
    protected_bullets: Optional[Set[str]] = None,
) -> int:
    """
    If `domain_file` exceeds `max_bytes` (UTF-8), evict the oldest (bottom-most)
    bullet entries into `archive_file` until strictly <= `max_bytes`.
    Protects newly inserted/updated bullets in the current batch and selects the
    oldest bullet from the largest section first so new Failed Paths are never
    starved or immediately evicted ahead of older Decisions.
    Returns the number of evicted bullets.
    """
    text = domain_file.read_text(encoding="utf-8", errors="replace").replace("\r\n", "\n")
    if len(text.encode("utf-8")) <= max_bytes:
        return 0

    protected = {b.strip() for b in (protected_bullets or set()) if b and b.strip()}
    lines = text.splitlines()
    evicted_decisions: List[str] = []
    evicted_failed: List[str] = []
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    while len(("\n".join(lines).rstrip() + "\n").encode("utf-8")) > max_bytes:
        # Group bullet indices by section in file order (bottom of each section is oldest)
        current_sec = DECISIONS_HEADER
        sec_bullets: Dict[str, List[Tuple[int, str, bool]]] = {}
        for idx, line in enumerate(lines):
            if line.startswith("## "):
                current_sec = line.strip()
            elif line.lstrip().startswith("- "):
                is_prot = line.strip() in protected
                sec_bullets.setdefault(current_sec, []).append((idx, current_sec, is_prot))

        if not sec_bullets:
            break

        # Prefer evicting the oldest (bottom-most) non-protected bullet from the largest section
        unprotected_by_sec = {
            sec: [entry for entry in items if not entry[2]]
            for sec, items in sec_bullets.items()
        }
        non_empty_unprot = {sec: items for sec, items in unprotected_by_sec.items() if items}
        if non_empty_unprot:
            chosen_sec = max(non_empty_unprot, key=lambda s: (len(sec_bullets[s]), len(non_empty_unprot[s])))
            evict_idx, sec_header, _ = non_empty_unprot[chosen_sec][-1]
        else:
            chosen_sec = max(sec_bullets, key=lambda s: len(sec_bullets[s]))
            evict_idx, sec_header, _ = sec_bullets[chosen_sec][-1]

        evicted_line = lines.pop(evict_idx).strip()
        stamped = f"{evicted_line} [AUTO-EVICTED {stamp}]"
        if "踩坑" in sec_header or "Failed" in sec_header:
            evicted_failed.append(stamped)
        else:
            evicted_decisions.append(stamped)

    cleaned = re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).rstrip() + "\n"
    _atomic_write_text(domain_file, cleaned)

    if evicted_decisions:
        _append_to_archive(archive_file, domain, evicted_decisions, DECISIONS_HEADER)
    if evicted_failed:
        _append_to_archive(archive_file, domain, evicted_failed, FAILED_PATHS_HEADER)

    return len(evicted_decisions) + len(evicted_failed)


def extract_machine_invariants(report_text: str) -> List[Dict[str, Any]]:
    """Extract structured Machine-Executable Invariant Rules from report markdown."""
    pattern = r"##\s*🧬\s*Machine-Executable Invariant Rules[\s\S]*?```(?:json)?\s*([\s\S]*?)\s*```"
    match = re.search(pattern, report_text)
    if match:
        try:
            parsed = json.loads(match.group(1))
            if isinstance(parsed, list):
                return [x for x in parsed if isinstance(x, dict)]
        except json.JSONDecodeError as e:
            safe_print(f"⚠️ [Auto Dream 3.0] Failed to parse JSON invariants: {e}")
    return []


def _resolve_operation(item: Dict[str, Any]) -> str:
    explicit_op = str(item.get("op") or "").strip().upper()
    if explicit_op in {"ADD", "UPDATE", "ARCHIVE", "DELETE"}:
        return explicit_op
    rule_type = str(item.get("type") or "INVARIANT_RULE").strip().upper()
    status = str(item.get("status") or "").strip().upper()
    if rule_type == "TECHNICAL_DEBT_RESOLUTION" and status == "RESOLVED":
        return "ARCHIVE"
    if item.get("supersedes"):
        return "UPDATE"
    return "ADD"


def apply_invariants_deterministically(
    invariants: List[Dict[str, Any]],
    *,
    domains_dir: Optional[Path] = None,
    archive_dir: Optional[Path] = None,
    repo_root: Optional[Path] = None,
    max_active_bytes: int = TIER2_ACTIVE_MAX_BYTES,
    rebuild_search_index: bool = True,
) -> int:
    """
    Route invariants using Mem0 lifecycle actions (ADD / UPDATE / ARCHIVE / DELETE),
    enforce hard byte budgets via automatic cold archival, and rebuild the FTS5 index.
    Returns the number of successfully processed rules.
    """
    eff_domains_dir = Path(domains_dir) if domains_dir is not None else Path(DOMAINS_DIR)
    eff_archive_dir = Path(archive_dir) if archive_dir is not None else (eff_domains_dir / "archive")
    eff_repo_root = Path(repo_root) if repo_root is not None else Path(PROJECT_ROOT)

    eff_domains_dir.mkdir(parents=True, exist_ok=True)
    eff_archive_dir.mkdir(parents=True, exist_ok=True)

    applied_count = 0
    touched_domains: set[str] = set()
    fresh_bullets_by_domain: Dict[str, Set[str]] = {}
    today_stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    for item in invariants:
        domain = str(item.get("domain") or "").strip()
        if domain not in VALID_DOMAINS:
            safe_print(f"⚠️ [Auto Dream 3.0] Unknown domain '{domain}', skipping.")
            continue

        domain_file = eff_domains_dir / f"{domain}.md"
        if not domain_file.is_file():
            safe_print(f"⚠️ [Auto Dream 3.0] Domain file {domain_file} not found, skipping.")
            continue

        archive_file = eff_archive_dir / f"{domain}_archive.md"
        op = _resolve_operation(item)
        rule_type = str(item.get("type") or "INVARIANT_RULE").strip().upper()
        rule_id = str(item.get("id") or "").strip()
        title = str(item.get("title") or "").strip()
        target_section = FAILED_PATHS_HEADER if rule_type == "FAILED_PATH" else DECISIONS_HEADER

        domain_text = domain_file.read_text(encoding="utf-8", errors="replace").replace("\r\n", "\n")

        if op == "ARCHIVE":
            id_keys = [k for k in [rule_id] if k] + _normalize_supersedes(item.get("supersedes"))
            exact_titles = [title] if title else []
            if not id_keys and not exact_titles:
                continue

            updated_text, removed_with_sec = _remove_matching_bullets_with_sections(
                domain_text, id_keys, exact_titles=exact_titles
            )
            if removed_with_sec:
                _atomic_write_text(domain_file, updated_text)
                commit = str(item.get("commit") or "latest").strip()
                resolution_note = str(item.get("resolution") or "").strip()
                suffix = f" [RESOLVED in {commit}" + (f": {resolution_note}" if resolution_note else "") + f" @ {today_stamp}]"
                by_section: Dict[str, List[str]] = {}
                for line_text, orig_sec in removed_with_sec:
                    sec = FAILED_PATHS_HEADER if rule_type == "FAILED_PATH" else orig_sec
                    by_section.setdefault(sec, []).append(f"{line_text}{suffix}")
                for sec, archived_lines in by_section.items():
                    _append_to_archive(archive_file, domain, archived_lines, sec)
                safe_print(f"🧹 [Auto Dream 3.0 ARCHIVE] Moved {len(removed_with_sec)} item(s) out of {domain}.md -> archive")
                applied_count += 1
                touched_domains.add(domain)
            continue

        if op == "DELETE":
            id_keys = [k for k in [rule_id] if k] + _normalize_supersedes(item.get("supersedes"))
            exact_titles = [title] if title else []
            if not id_keys and not exact_titles:
                continue
            updated_text, removed = _remove_matching_bullets(
                domain_text, id_keys, exact_titles=exact_titles
            )
            if removed:
                _atomic_write_text(domain_file, updated_text)
                safe_print(f"🗑️ [Auto Dream 3.0 DELETE] Removed {len(removed)} item(s) from {domain}.md")
                applied_count += 1
                touched_domains.add(domain)
            continue

        bullet_line = _format_bullet(item)
        ci_enforced_by = str(item.get("ci_enforced_by") or "").strip()
        ci_offload_ready = False
        if ci_enforced_by:
            ci_test_path = (eff_repo_root / ci_enforced_by).resolve()
            ci_offload_ready = (
                ci_test_path.is_relative_to(eff_repo_root.resolve())
                and ci_test_path.is_file()
            )

        # CI Offloading: if an existing automated test enforces this rule, archive full detail directly
        if op == "ADD" and ci_offload_ready:
            stamped = f"{bullet_line} [CI-ENFORCED: {ci_enforced_by} @ {today_stamp}]"
            _append_to_archive(archive_file, domain, [stamped], target_section)
            safe_print(f"📦 [Auto Dream 3.0 CI-OFFLOAD] Archived CI-enforced rule '{rule_id or title}' -> {domain}_archive.md")
            applied_count += 1
            touched_domains.add(domain)
            continue

        if op == "UPDATE":
            supersedes_list = _normalize_supersedes(item.get("supersedes"))
            id_keys = list(supersedes_list)
            if rule_id and rule_id not in id_keys:
                id_keys.append(rule_id)

            new_heading = _extract_bullet_title(bullet_line)
            exact_titles: List[str] = []
            if new_heading:
                exact_titles.append(new_heading)
            # Only match bare title by exact heading when neither supersedes nor rule_id was supplied
            if title and not supersedes_list and not rule_id and title not in exact_titles:
                exact_titles.append(title)

            updated_text, removed = _remove_matching_bullets(
                domain_text, id_keys, exact_titles=exact_titles
            )
            if removed:
                archived_lines = [
                    f"{line} [SUPERSEDED by {rule_id or title or 'update'} @ {today_stamp}]"
                    for line in removed
                ]
                _append_to_archive(archive_file, domain, archived_lines, target_section)

            if ci_offload_ready:
                _atomic_write_text(domain_file, updated_text)
                stamped = f"{bullet_line} [CI-ENFORCED: {ci_enforced_by} @ {today_stamp}]"
                _append_to_archive(archive_file, domain, [stamped], target_section)
                safe_print(
                    f"📦 [Auto Dream 3.0 UPDATE+CI-OFFLOAD] Replaced {len(removed)} rule(s) "
                    f"and archived CI-enforced rule -> {domain}_archive.md"
                )
            else:
                final_text = _insert_bullet_into_section(updated_text, target_section, bullet_line)
                _atomic_write_text(domain_file, final_text)
                fresh_bullets_by_domain.setdefault(domain, set()).add(bullet_line.strip())
                safe_print(f"🔄 [Auto Dream 3.0 UPDATE] Replaced {len(removed)} old rule(s) in {domain}.md")
            applied_count += 1
            touched_domains.add(domain)
            continue

        # Default: ADD (ID token-boundary + exact heading dedup so short titles never collide with other IDs)
        new_title = _extract_bullet_title(bullet_line)
        dup_id_keys = [rule_id] if rule_id else []
        dup_exact_titles = [new_title] if new_title else []
        if title and not rule_id and title not in dup_exact_titles:
            dup_exact_titles.append(title)
        if any(
            _bullet_matches_keys(existing_line, dup_id_keys, exact_titles=dup_exact_titles)
            for existing_line in domain_text.splitlines()
        ):
            safe_print(f"ℹ️ [Auto Dream 3.0] Invariant '{new_title or rule_id}' already exists in {domain}.md, skipping duplicate.")
            continue

        updated_text = _insert_bullet_into_section(domain_text, target_section, bullet_line)
        _atomic_write_text(domain_file, updated_text)
        fresh_bullets_by_domain.setdefault(domain, set()).add(bullet_line.strip())
        safe_print(f"🧬 [Auto Dream 3.0 ADD] Ingested '{new_title or rule_id}' -> {domain}.md")
        applied_count += 1
        touched_domains.add(domain)

    # Enforce hard UTF-8 byte ceiling on every touched domain
    for domain in touched_domains:
        domain_file = eff_domains_dir / f"{domain}.md"
        archive_file = eff_archive_dir / f"{domain}_archive.md"
        evicted = enforce_domain_budget(
            domain_file,
            archive_file,
            domain,
            max_bytes=max_active_bytes,
            protected_bullets=fresh_bullets_by_domain.get(domain),
        )
        if evicted > 0:
            safe_print(f"📦 [Auto Dream 3.0 BUDGET] Evicted {evicted} oldest bullet(s) from {domain}.md -> archive")

    # Best-effort rebuild of FTS5 index so newly archived/updated entries are immediately queryable
    if applied_count > 0 and rebuild_search_index:
        try:
            from scripts.memory_index import rebuild_index

            rebuild_index(repo_root=eff_repo_root)
        except Exception as exc:
            safe_print(f"⚠️ [Auto Dream 3.0] Skipped FTS5 index rebuild: {exc}")

    return applied_count


def validate_tier1_memory_output(text: str) -> Tuple[bool, str]:
    """Validate Tier 1 memory.md against CI byte, line-length, section, and routing parity contracts."""
    if not text or not text.strip():
        return False, "empty output"
    normalized = text.strip() + "\n"
    byte_len = len(normalized.encode("utf-8"))
    if byte_len > TIER1_MAX_BYTES:
        return False, f"exceeded {TIER1_MAX_BYTES} B budget ({byte_len} B)"
    for required_section in ("[Core Invariants]", "[Domain Routing Map]", "[Core Vocabulary]"):
        if required_section not in normalized:
            return False, f"missing required section {required_section}"
    for domain in sorted(VALID_DOMAINS):
        ref = f".agents/domains/{domain}.md"
        if ref not in normalized:
            return False, f"missing routing reference {ref}"
    for idx, line in enumerate(normalized.splitlines(), start=1):
        if len(line) > TIER1_MAX_LINE_CHARS:
            return False, f"line {idx} exceeded {TIER1_MAX_LINE_CHARS} chars ({len(line)} chars)"
    return True, "ok"


async def trigger_llm_compaction(history_content: str) -> bool:
    """Fallback LLM Recombination when no structured invariants are present."""
    safe_print(f"[{datetime.now()}] 🧠 [Auto Dream 3.0] 啟動 LLM 備援神經融合...")

    old_memory = ""
    if os.path.exists(MICRO_CORE_MEMORY_PATH):
        with open(MICRO_CORE_MEMORY_PATH, "r", encoding="utf-8") as f:
            old_memory = f.read()

    prompt = f"""
你現在處於 Auto Dream 3.0 狀態。請執行 [Experience Reflection]。
輸入 1 (現有微核心記憶):
{old_memory}

輸入 2 (今日新增日誌):
{history_content}

請將兩者融合，產出精煉的 Markdown 記憶，嚴格維持在 {TIER1_MAX_BYTES} UTF-8 bytes 以內（單行不超過 {TIER1_MAX_LINE_CHARS} 字元），必須包含：
1. ## 🏛️ [Core Invariants] 最高工程鐵律
2. ## 🗺️ [Domain Routing Map] 領域知識庫路由表（保留全部 6 個 `.agents/domains/<domain>.md` 路由）
3. ## 📖 [Core Vocabulary] 全域核心術語

請只輸出 Markdown 內容，不要包含任何開場白。
    """

    try:
        from scripts.lib.agy_sandbox import (
            build_agy_prompt_command,
            build_readonly_agy_settings,
            extract_stream_json_result,
            temp_json_file,
        )

        with temp_json_file(build_readonly_agy_settings(), prefix="autodream_settings_") as settings_path:
            cmd, stdin_payload = build_agy_prompt_command(
                prompt,
                settings_path=settings_path,
                timeout_seconds=90,
                agy_bin=AGY_CMD,
                force_stdin=True,
            )
            if run_streaming_process:
                res = await run_streaming_process(
                    cmd=cmd,
                    payload=stdin_payload,
                    timeout_seconds=95.0,
                    cwd=Path(PROJECT_ROOT),
                )
                stdout = res.stdout
                returncode = res.returncode
            else:
                process = await asyncio.create_subprocess_exec(
                    *cmd,
                    stdin=asyncio.subprocess.PIPE,
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.PIPE,
                )
                stdout_bytes, _ = await asyncio.wait_for(
                    process.communicate(input=(stdin_payload or "").encode("utf-8")), timeout=95
                )
                stdout = stdout_bytes.decode("utf-8", errors="replace") if stdout_bytes else ""
                returncode = process.returncode

        if returncode != 0 or not stdout.strip():
            return False

        # Unwrap stream-json or json CLI envelope if present
        extracted_text = stdout.strip()
        stream_res = extract_stream_json_result(stdout)
        if stream_res is not None:
            if str(stream_res.get("status", "")).upper() != "SUCCESS":
                return False
            extracted_text = str(stream_res.get("response") or "").strip()
        elif extracted_text.startswith("{"):
            try:
                env_obj = json.loads(extracted_text)
                if isinstance(env_obj, dict) and isinstance(env_obj.get("response"), str):
                    if str(env_obj.get("status", "SUCCESS")).upper() != "SUCCESS":
                        return False
                    extracted_text = env_obj["response"].strip()
            except json.JSONDecodeError:
                pass

        valid, reason = validate_tier1_memory_output(extracted_text)
        if not valid:
            safe_print(f"[{datetime.now()}] ⚠️ Auto Dream 3.0 rejected invalid Tier 1 output ({reason}).")
            return False

        _atomic_write_text(Path(MICRO_CORE_MEMORY_PATH), extracted_text + "\n")
        safe_print(f"[{datetime.now()}] 💾 Auto Dream 3.0 完成！微核心已同步至 {MICRO_CORE_MEMORY_PATH}")
        return True
    except Exception as e:
        safe_print(f"[{datetime.now()}] ⚠️ Auto Dream 3.0 LLM 調用異常: {e}")
        return False


def _try_deterministic_processing(content: str) -> Optional[bool]:
    """
    Synchronous pre-check and deterministic invariant routing.
    Returns:
      - False if content is shorter than MIN_CONTENT_CHARS
      - True if structured invariants were found and applied deterministically
      - None if no structured invariants were found (caller should invoke LLM fallback)
    """
    if not isinstance(content, str) or len(content.strip()) < MIN_CONTENT_CHARS:
        safe_print(f"[{datetime.now()}] ℹ️ 內容不足 {MIN_CONTENT_CHARS} 字元，跳過夢境處理。")
        return False

    invariants = extract_machine_invariants(content)
    if invariants:
        safe_print(f"[{datetime.now()}] ⚡ 偵測到 {len(invariants)} 筆結構化不變量，啟動確定性直通分流...")
        applied = apply_invariants_deterministically(invariants)
        safe_print(f"[{datetime.now()}] 🟢 確定性分流完成！成功處理 {applied} 筆不變量與 GC。")
        return True

    return None


async def process_report_or_history_async(content: str) -> bool:
    """
    Async processing entrypoint safe inside an active event loop (e.g. daemon_loop).
    Prioritizes deterministic extraction; awaits LLM compaction fallback without nested asyncio.run().
    """
    deterministic = _try_deterministic_processing(content)
    if deterministic is not None:
        return deterministic

    safe_print(f"[{datetime.now()}] ℹ️ 未發現結構化不變量區塊，轉入 LLM 語意備援通道...")
    return await trigger_llm_compaction(content)


def process_report_or_history(content: str) -> bool:
    """
    Main synchronous processing entrypoint.
    Prioritizes deterministic extraction; only calls asyncio.run() on LLM compaction fallback.
    """
    deterministic = _try_deterministic_processing(content)
    if deterministic is not None:
        return deterministic

    try:
        asyncio.get_running_loop()
    except RuntimeError:
        pass
    else:
        raise RuntimeError(
            "process_report_or_history() cannot run LLM fallback inside an active event loop; "
            "await process_report_or_history_async() instead."
        )

    safe_print(f"[{datetime.now()}] ℹ️ 未發現結構化不變量區塊，轉入 LLM 語意備援通道...")
    return asyncio.run(trigger_llm_compaction(content))


def get_last_interaction_time() -> Optional[float]:
    if not os.path.exists(HISTORY_LOG_PATH):
        return None
    return os.path.getmtime(HISTORY_LOG_PATH)


def read_history(path: Optional[str] = None) -> str:
    target_path = HISTORY_LOG_PATH if path is None else path
    if not os.path.exists(target_path):
        return ""
    with open(target_path, "r", encoding="utf-8") as f:
        return f.read()


async def daemon_loop() -> None:
    safe_print(f"[{datetime.now()}] 🌙 Auto Dream 3.0 守護進程已啟動。監控路徑: {HISTORY_LOG_PATH}")
    while True:
        try:
            last_time = get_last_interaction_time()
            if last_time:
                idle_time = time.time() - last_time
                if idle_time >= IDLE_THRESHOLD_SECONDS:
                    history_content = read_history()
                    if len(history_content.strip()) >= MIN_CONTENT_CHARS:
                        success = await process_report_or_history_async(history_content)
                        if success:
                            with open(HISTORY_LOG_PATH, "w", encoding="utf-8") as f:
                                f.write("")
        except Exception as exc:
            safe_print(f"[{datetime.now()}] ⚠️ Auto Dream 3.0 守護迴圈異常（保留日誌待下輪重試）: {exc}")
        await asyncio.sleep(60)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Tabidachi Auto Dream 3.0")
    parser.add_argument("--trigger", help="手動觸發名稱 (例如 'Daily Wrap-up')")
    parser.add_argument("--inject-report", help="實體報告路徑 (注入神經)")
    parser.add_argument("--daemon", action="store_true", help="強制啟動背景監控")

    args = parser.parse_args()

    try:
        if args.trigger or args.inject_report:
            safe_print(f"[{datetime.now()}] 🚀 接收到神經注入觸發: {args.trigger or 'Report Injection'}")
            content_to_inject = ""
            if args.inject_report:
                if os.path.exists(args.inject_report):
                    with open(args.inject_report, "r", encoding="utf-8") as f:
                        content_to_inject = f.read()
                else:
                    safe_print(f"[{datetime.now()}] ❌ 找不到指定的注入報告: {args.inject_report}")
                    sys.exit(1)
            else:
                content_to_inject = read_history()

            success = process_report_or_history(content_to_inject)
            if success and not args.inject_report:
                with open(HISTORY_LOG_PATH, "w", encoding="utf-8") as f:
                    f.write("")
        else:
            asyncio.run(daemon_loop())
    except KeyboardInterrupt:
        safe_print("\nAuto Dream 3.0 進程已手動停止。")
