#!/usr/bin/env python3
"""
scripts/agent_hook_guard.py
===========================
Deterministic PreToolUse guard for Antigravity file write/edit tools
(`edit_file`, `write_file`).

Safety Guarantees:
1. Blocks writes to secret environment files (.env, .env.local, *.env) while
   allowing safe templates (.env.example, .env.sample, .env.template).
2. Blocks bare repository-root `implementation_plan.md` (enforcing IDE
   artifact directory hygiene) while allowing plans outside repo root.
3. Blocks modification of the 5 protected research/spec files guarded by
   `scripts/neural_seam_harness.py`.
4. Complies with Antigravity PreToolUse protojson contract: always exits 0 and
   emits strict JSON (`{"decision": "deny", "reason": "..."}` or
   `{"decision": "allow"}`) on stdout, failing open on unreadable/malformed
   stdin or unexpected runtime exceptions so IDE workflows are never bricked.
"""

from __future__ import annotations

import ctypes
import json
import os
import re
import sys
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

REPO_ROOT = Path(__file__).resolve().parent.parent

PROTECTED_RESEARCH_FILES = {
    "docs/research/offline_pwa/2026-10-17-interoperability-first-byok-zero-marginal-architecture-deep-research.md",
    "docs/research/offline_pwa/2026-10-17-pwa-avant-garde-kill-native-app-movement-deep-research.md",
    "docs/research/offline_pwa/2026-10-17-pwa-permission-sandbox-and-interoperability-matrix.md",
    "docs/research/offline_pwa/2026-10-18-calendar-and-maps-interoperability-deep-research.md",
    "docs/specs/features/universal-travel-interoperability-hub-spec.md",
}

ALLOWED_ENV_TEMPLATES = {
    ".env.example",
    ".env.sample",
    ".env.template",
}


def _extract_candidate_paths(payload: Any, _depth: int = 0) -> List[str]:
    """Recursively collect file path arguments from Antigravity protojson and legacy hook payloads."""
    paths: List[str] = []
    if _depth > 8 or not isinstance(payload, dict):
        return paths

    path_keys = ("Path", "path", "file_path", "target_file", "TargetFile", "filePath")
    for key in path_keys:
        val = payload.get(key)
        if isinstance(val, str) and val.strip():
            paths.append(val.strip())

    for nested_key in (
        "toolCall",
        "tool_call",
        "args",
        "tool_input",
        "toolInput",
        "input",
        "arguments",
        "params",
    ):
        nested = payload.get(nested_key)
        if isinstance(nested, dict):
            paths.extend(_extract_candidate_paths(nested, _depth + 1))
        elif isinstance(nested, str) and nested.strip().startswith("{"):
            try:
                parsed = json.loads(nested)
                paths.extend(_extract_candidate_paths(parsed, _depth + 1))
            except json.JSONDecodeError:
                pass

    return list(dict.fromkeys(paths))


def _normalize_segment(segment: str) -> str:
    """Strip Windows NTFS ADS suffixes and trailing Win32 dots/spaces, then lowercase."""
    return segment.split(":", 1)[0].rstrip(". ").lower()


def _strip_win_device_prefix(raw_path: str) -> str:
    """
    Strip Windows extended-length/device prefixes (\\?\\, \\.\\, //?/, \\?\\UNC\\)
    and normalize loopback admin-share UNC paths (\\\\localhost\\d$\\... -> d:\\...).
    No-op (other than whitespace strip) on non-Windows platforms so POSIX paths
    are never rewritten with backslashes.
    """
    s = raw_path.strip()
    if os.name != "nt":
        return s
    norm_slashes = s.replace("/", "\\")
    upper = norm_slashes.upper()
    if upper.startswith("\\\\?\\UNC\\") or upper.startswith("\\\\.\\UNC\\"):
        s = "\\\\" + norm_slashes[8:].lstrip("\\")
    elif norm_slashes.startswith("\\\\?\\") or norm_slashes.startswith("\\\\.\\"):
        s = norm_slashes[4:].lstrip("\\")

    # Normalize local loopback administrative share UNC (e.g. \\localhost\d$\foo -> d:\foo)
    m = re.match(r"^(?:\\\\|//)(?:localhost|127\.0\.0\.1)[\\/]([A-Za-z])\$(?:[\\/](.*))?$", s, re.IGNORECASE)
    if m:
        drive = m.group(1)
        rest = (m.group(2) or "").replace("/", "\\")
        return f"{drive}:\\{rest}" if rest else f"{drive}:\\"
    return s


def _expand_win_short_path(path_obj: Path) -> Path:
    """Best-effort expansion of Windows 8.3 short names (e.g. IMPLEM~1.MD) for existing paths/ancestors."""
    if os.name != "nt":
        return path_obj
    try:
        kernel32 = ctypes.windll.kernel32  # type: ignore[attr-defined]
        parts_to_reattach: List[str] = []
        probe = path_obj
        while True:
            probe_str = str(probe)
            buf = ctypes.create_unicode_buffer(32768)
            length = kernel32.GetLongPathNameW(probe_str, buf, len(buf))
            if length and length < len(buf):
                expanded = Path(buf.value)
                for tail in reversed(parts_to_reattach):
                    expanded = expanded / tail
                return expanded
            parent = probe.parent
            if parent == probe:
                return path_obj
            parts_to_reattach.append(probe.name)
            probe = parent
    except Exception:
        return path_obj


def _is_forbidden_env_file(name_lower: str) -> bool:
    normalized = _normalize_segment(name_lower)
    if normalized in ALLOWED_ENV_TEMPLATES:
        return False
    if normalized == ".env" or normalized.startswith(".env.") or normalized.endswith(".env"):
        return True
    return False


def evaluate_target_path(
    raw_path: str,
    repo_root: Path = REPO_ROOT,
    base_dir: Optional[Path] = None,
) -> Tuple[bool, str]:
    """
    Validate a single target write/edit path.
    Relative paths resolve against `base_dir` (e.g. Antigravity `payload["cwd"]`)
    when supplied, otherwise against `repo_root`.
    Returns (allowed: bool, reason: str).
    """
    if not raw_path or not isinstance(raw_path, str):
        return True, "empty path ignored"

    if "\x00" in raw_path:
        return False, "Blocked path containing NUL byte."

    cleaned = _strip_win_device_prefix(raw_path)
    if not cleaned:
        return True, "blank path ignored"

    root_resolved = _expand_win_short_path(Path(_strip_win_device_prefix(str(repo_root.resolve()))))
    anchor_dir = (
        _expand_win_short_path(Path(_strip_win_device_prefix(str(base_dir.resolve()))))
        if base_dir is not None
        else root_resolved
    )
    p = Path(cleaned)
    try:
        resolved_raw = p.resolve() if p.is_absolute() else (anchor_dir / p).resolve()
    except (OSError, ValueError):
        return False, f"Blocked invalid or malformed path '{raw_path}'."
    resolved = _expand_win_short_path(Path(_strip_win_device_prefix(str(resolved_raw))))
    name_lower = _normalize_segment(resolved.name)

    # 1. Secret .env guard (applies regardless of directory)
    if _is_forbidden_env_file(name_lower):
        return (
            False,
            f"Blocked write/edit to secret environment file '{resolved.name}'. "
            "Use .env.example or ask human to edit secrets manually.",
        )

    # 2. Check repository-scoped rules only when target falls inside repo_root
    # Normalize case via os.path.normcase so drive-letter casing differences on Windows
    # never falsely classify an in-repo target as outside repository root.
    try:
        rel_parts = Path(os.path.normcase(str(resolved))).relative_to(
            Path(os.path.normcase(str(root_resolved)))
        ).parts
    except ValueError:
        return True, "outside repository root"

    rel_posix = "/".join(rel_parts)
    rel_posix_norm = "/".join(_normalize_segment(part) for part in rel_parts)

    # 2a. Bare repo-root implementation_plan.md guard
    if rel_posix_norm == "implementation_plan.md":
        return (
            False,
            "Blocked bare root 'implementation_plan.md'. "
            "Store plans strictly inside the IDE artifact directory.",
        )

    # 2b. Protected research/spec files guard (case & Win32/NTFS ADS normalized)
    protected_norm = {
        "/".join(_normalize_segment(part) for part in Path(item).parts)
        for item in PROTECTED_RESEARCH_FILES
    }
    if rel_posix_norm in protected_norm:
        return (
            False,
            f"Blocked modification of protected research/spec file '{rel_posix}'.",
        )

    return True, "allowed"


def _resolve_payload_cwd(payload: Dict[str, Any], repo_root: Path) -> Optional[Path]:
    """Extract Antigravity `cwd` metadata for resolving relative tool paths."""
    raw_cwd = payload.get("cwd")
    if not isinstance(raw_cwd, str) or not raw_cwd.strip() or "\x00" in raw_cwd:
        return None
    cleaned = _strip_win_device_prefix(raw_cwd)
    if not cleaned:
        return None
    try:
        cwd_path = Path(cleaned)
        return cwd_path.resolve() if cwd_path.is_absolute() else (repo_root.resolve() / cwd_path).resolve()
    except (OSError, ValueError):
        return None


def evaluate_hook_payload(
    payload: Any,
    repo_root: Path = REPO_ROOT,
) -> Tuple[bool, str]:
    """Evaluate an Antigravity PreToolUse hook JSON payload."""
    if not isinstance(payload, dict):
        return True, "non-dict payload ignored"

    base_dir = _resolve_payload_cwd(payload, repo_root)
    candidate_paths: Iterable[str] = _extract_candidate_paths(payload)
    for raw_path in candidate_paths:
        allowed, reason = evaluate_target_path(raw_path, repo_root=repo_root, base_dir=base_dir)
        if not allowed:
            return False, reason
    return True, "ok"


def _emit_decision(decision: str, reason: Optional[str] = None) -> None:
    """Emit strict Antigravity PreToolUse protojson decision on stdout."""
    out: Dict[str, str] = {"decision": decision}
    if reason:
        out["reason"] = reason
    sys.stdout.write(json.dumps(out, ensure_ascii=True) + "\n")
    sys.stdout.flush()


def _read_stdin_utf8() -> str:
    """Read stdin strictly as UTF-8 (stripping optional BOM) to prevent Windows cp950/cp1252 decode bypasses."""
    if sys.stdin is None or sys.stdin.isatty():
        return ""
    buf = getattr(sys.stdin, "buffer", None)
    if buf is not None:
        raw_bytes = buf.read()
        if not raw_bytes:
            return ""
        return raw_bytes.decode("utf-8-sig", errors="replace")
    raw_text = sys.stdin.read()
    return raw_text.lstrip("\ufeff") if raw_text else ""


def main() -> int:
    try:
        raw_stdin = _read_stdin_utf8()
        if not raw_stdin or not raw_stdin.strip():
            _emit_decision("allow")
            return 0

        try:
            payload = json.loads(raw_stdin)
        except json.JSONDecodeError:
            # Fail-open on unexpected non-JSON stdin to avoid breaking IDE tool calls
            _emit_decision("allow")
            return 0

        allowed, reason = evaluate_hook_payload(payload, repo_root=REPO_ROOT)
        if not allowed:
            _emit_decision("deny", f"[Agent Hook Guard] {reason}")
            return 0
        _emit_decision("allow")
        return 0
    except Exception:
        # Top-level fail-open guarantee: always exit 0 with valid protojson
        try:
            _emit_decision("allow")
        except Exception:
            pass
        return 0


if __name__ == "__main__":
    sys.exit(main())

