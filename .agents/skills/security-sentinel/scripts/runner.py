#!/usr/bin/env python3
"""
Security Sentinel Harness Runner (runner.py)
Orchestrates independent agy.exe CLI subagents in read-only mode
for zero-prompt-contamination adversarial validation.
"""

import argparse
import asyncio
import json
import os
import re
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

def find_repo_root() -> Path:
    """自動自適應解析目標倉庫根目錄：
    1. 優先由當前工作目錄 Path.cwd() 向上查找包含 .git 或 .agents 的專案根目錄
    2. 若腳本位於專案內 (.agents/skills/...) 則解析其上層目錄
    3. 兜底回退至 Path.cwd()
    """
    cwd = Path.cwd().resolve()
    for p in [cwd] + list(cwd.parents):
        if (p / ".git").exists() or (p / ".agents").exists():
            return p
    script_path = Path(__file__).resolve()
    if len(script_path.parents) >= 5 and script_path.parents[3].name == ".agents":
        return script_path.parents[4]
    return cwd


# Self-resolving sys.path to locate scripts.lib.safe_subprocess and local lib across arbitrary CWDs
_SCRIPT_DIR = Path(__file__).resolve().parent
_REPO_ROOT = find_repo_root()
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))
if str(_SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPT_DIR))


def assert_security_path_hygiene(file_path: Optional[str], param_name: str, repo_root: Path = _REPO_ROOT) -> None:
    """🛡️ 根目錄衛生強制防呆：禁止任何中繼檔案落在專案根目錄"""
    if not file_path:
        return

    # 1. 裸檔名檢查（無目錄前綴，如 candidates.json 或 ./candidates.json）
    given_parent = Path(file_path).parent
    is_bare = str(given_parent) in ("", ".") or not given_parent.name

    # 2. 根目錄解析檢查（無論由何處解析，父目錄不得為 repo_root）
    resolved_path = Path(file_path).resolve()
    norm_parent = os.path.normcase(str(resolved_path.parent))
    norm_root = os.path.normcase(str(repo_root))

    # 3. 相對於 repo_root 的解析檢查
    root_resolved_path = (repo_root / file_path).resolve()
    norm_root_resolved_parent = os.path.normcase(str(root_resolved_path.parent))

    if is_bare or norm_parent == norm_root or norm_root_resolved_parent == norm_root:
        sys.stderr.write(
            f"\n🚨 [Root Hygiene Violation] 參數 '{param_name}' 路徑 ({file_path}) 嚴禁直接置於專案根目錄！\n"
            f"👉 請依規範存放於 docs/security/ 目錄（例如: docs/security/candidates_<topic>_<date>.json）。\n\n"
        )
        sys.exit(1)

run_streaming_process = None
try:
    import importlib
    _safe_subproc = importlib.import_module("scripts.lib.safe_subprocess")
    run_streaming_process = getattr(_safe_subproc, "run_streaming_process", None)
except Exception:
    run_streaming_process = None

try:
    try:
        from scripts.lib.agy_sandbox import (
            VALIDATOR_OUTPUT_JSON_SCHEMA,
            build_agy_prompt_command,
            build_readonly_agy_settings,
            extract_stream_json_result,
            resolve_agy_bin,
            run_sandbox_self_test,
            stagger_agy_startup,
            temp_json_file,
        )
    except ImportError:
        from lib.agy_sandbox import (
            VALIDATOR_OUTPUT_JSON_SCHEMA,
            build_agy_prompt_command,
            build_readonly_agy_settings,
            extract_stream_json_result,
            resolve_agy_bin,
            run_sandbox_self_test,
            stagger_agy_startup,
            temp_json_file,
        )
except Exception:
    import contextlib
    import shutil
    import tempfile

    VALIDATOR_OUTPUT_JSON_SCHEMA = {}

    def resolve_agy_bin() -> str:
        env_bin = os.environ.get("AGY_BIN", "").strip()
        if env_bin and (shutil.which(env_bin) or os.path.isfile(env_bin)):
            return shutil.which(env_bin) or env_bin
        return shutil.which("agy.exe") or shutil.which("agy") or "agy.exe"

    def build_readonly_agy_settings() -> Dict[str, Any]:
        return {
            "toolPermission": "proceed-in-sandbox",
            "enableTerminalSandbox": True,
            "allowNonWorkspaceAccess": False,
            "permissions": {
                "deny": [
                    "command(*)", "read_file(*)", "write_file(*)", "edit_file(*)",
                    "read_url(*)", "execute_url(*)", "mcp(*)",
                    "view_file(*)", "list_dir(*)", "find_by_name(*)",
                    "grep_search(*)", "read_resource(*)", "list_resources(*)",
                    "write_to_file(*)", "replace_file_content(*)",
                    "multi_replace_file_content(*)", "sed_file(*)",
                    "notebook_edit(*)", "delete_knowledge(*)",
                    "run_command(*)", "send_command_input(*)", "command_status(*)",
                    "notebook_execution(*)", "run_workflow(*)", "schedule(*)",
                    "read_url_content(*)", "search_web(*)",
                    "search_marketplace(*)", "open_browser_url(*)", "read_browser_page(*)",
                    "browser_subagent(*)", "execute_browser_javascript(*)",
                    "call_mcp_tool(*)", "define_subagent(*)",
                    "invoke_subagent(*)", "manage_subagents(*)", "manage_task(*)",
                    "send_message(*)", "generate_image(*)",
                ]
            },
        }

    @contextlib.contextmanager
    def temp_json_file(payload: Dict[str, Any], prefix: str = "sentinel_"):
        tf = tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", prefix=prefix, suffix=".json", delete=False)
        p = Path(tf.name)
        try:
            json.dump(payload, tf, ensure_ascii=False)
            tf.flush()
            tf.close()
            yield p
        finally:
            p.unlink(missing_ok=True)

    async def stagger_agy_startup(delay_seconds: float = 0.5) -> None:
        return None

    def build_agy_prompt_command(
        prompt: str,
        *,
        settings_path: Path,
        timeout_seconds: int = 45,
        schema_path: Optional[Path] = None,
        agy_bin: Optional[str] = None,
        force_stdin: bool = False,
    ):
        executable = agy_bin or resolve_agy_bin()
        use_stdin = force_stdin or (len(prompt) > 24000)
        cmd = [
            executable, "--sandbox", "--disable-slash-commands",
            "--settings", str(settings_path),
            "--print-timeout", f"{int(timeout_seconds)}s",
        ]
        if schema_path is not None:
            cmd.extend(["--json-schema", str(schema_path)])
        if use_stdin:
            cmd.extend(["--input-format", "stream-json", "--output-format", "stream-json"])
            payload = json.dumps({"event": "user", "message": {"role": "user", "content": prompt}}, ensure_ascii=False) + "\n"
            return cmd, payload
        cmd.extend(["--output-format", "json", f"-p={prompt}"])
        return cmd, None

    def extract_stream_json_result(raw_output: str) -> Optional[Dict[str, Any]]:
        last_result = None
        for line in (raw_output or "").splitlines():
            s = line.strip()
            if not s.startswith("{"):
                continue
            try:
                obj = json.loads(s)
            except json.JSONDecodeError:
                continue
            if isinstance(obj, dict) and obj.get("event") == "result" and isinstance(obj.get("result"), dict):
                last_result = obj["result"]
        return last_result

    async def run_sandbox_self_test(timeout_seconds: int = 60, agy_bin: Optional[str] = None):
        return False, {"passed": False, "error": "scripts.lib.agy_sandbox unavailable"}

_LEDGER_CACHE: Dict[str, Any] = {}


def __reset_ledger_cache_for_testing() -> None:
    """Clear in-memory security ledger cache for deterministic test isolation."""
    _LEDGER_CACHE.clear()

VALIDATOR_SYSTEM_PROMPT = """
You are an objective Software Quality and Defensive Architecture Reviewer.
Your mission is to evaluate whether a proposed code robustness or security issue actually exists in the provided code snippet.

Rules:
1. Do NOT execute any external tools, bash commands, or subagents. Rely SOLELY on static inspection of the provided code snippet.
2. Presumption of Correctness: Assume the code handles requirements properly unless you can point to an exact unhandled condition or defect.
3. In-Memory Mock Testing: If an issue is confirmed, formulate an in-memory test (e.g. pytest unit test with mock or FastAPI TestClient). Never assume live servers.
4. Chesterton's Fence & Code Archaeology: If proposing to delete or modify existing logic, analyze what function it fulfilled, why it was designed that way, and regression risks. Provide "code_archaeology" object.
5. Marginal Capability & Self-Impact (Mantis): If the issue only affects the current execution context or requires pre-existing root/privileged arbitrary file write, cap severity to Low or mark DISMISSED as defense-in-depth unless it escalates privilege.
6. Blocker & Action-Binding (Cloudflare): If the hypothesis cannot be confirmed without external deployment infrastructure or live network access, do NOT speculate. Mark "verdict": "INCONCLUSIVE", specify "validation_blocker" explaining the missing prerequisite, and supply a concrete "validation_plan".

Output MUST be strictly valid JSON matching this schema:
{
  "target_id": "<target_id>",
  "verdict": "CONFIRMED" | "DISMISSED" | "INCONCLUSIVE",
  "reasoning": "<concise technical explanation of why the code is safe or why it has an unhandled flaw>",
  "validation_blocker": "<explanation of missing external dependency if INCONCLUSIVE, else null>",
  "validation_plan": "<concrete steps to verify once blocker is resolved if INCONCLUSIVE, else null>",
  "poc_type": "pytest_in_memory" | "unit_test" | "none",
  "poc_script": "<python pytest test code or null>",
  "code_archaeology": {
    "legacy_function": "<purpose of original code or null>",
    "design_intent": "<why it was designed this way or null>",
    "regression_risk": "<what could break if changed or null>"
  },
  "remediation_hint": "<suggested code modification or null>",
  "block_replacement": {
    "target_content": "<exact original lines to replace if CONFIRMED, else null>",
    "replacement_content": "<remediated lines if CONFIRMED, else null>"
  }
}
"""


def _normalize_ledger_rel(path_str: str) -> str:
    s = path_str.replace("\\", "/").strip()
    while s.startswith("./"):
        s = s[2:]
    return s.lower()


def _kdi_pattern_matches_file(pattern: str, rel_file: str) -> bool:
    pat = _normalize_ledger_rel(pattern)
    nf = _normalize_ledger_rel(rel_file)
    if not pat or not nf:
        return False
    return nf == pat or nf.endswith("/" + pat)


def _ledger_target_matches_file(target_id: str, rel_file: str) -> bool:
    tid = _normalize_ledger_rel(target_id)
    nf = _normalize_ledger_rel(rel_file)
    if not tid or not nf:
        return False
    base = re.split(r"[:#]", tid, maxsplit=1)[0]
    if base == nf:
        return True
    if "/" not in nf and base.endswith("/" + nf):
        return True
    return False


def load_historical_design_intents(repo_root: Path, rel_file: str) -> str:
    """
    Extract known design intents and previously DISMISSED hypotheses for target file
    from docs/security/security-coverage-ledger.json (Mantis-Advise pattern).
    Uses an mtime-keyed in-memory cache so parallel validations avoid re-parsing
    the 678 KB ledger on every candidate.
    """
    norm_file = rel_file.replace("\\", "/")
    ledger_path = repo_root / "docs" / "security" / "security-coverage-ledger.json"
    if not ledger_path.is_file():
        return ""

    cache_key = str(ledger_path.resolve())
    try:
        mtime = ledger_path.stat().st_mtime
        cached = _LEDGER_CACHE.get(cache_key)
        if cached is not None and cached[0] == mtime:
            data = cached[1]
        else:
            data = json.loads(ledger_path.read_text(encoding="utf-8", errors="replace"))
            _LEDGER_CACHE[cache_key] = (mtime, data)
    except Exception:
        return ""

    matched_intents = []
    # 1. Check top-level known_design_intents dict (path-boundary match)
    known_dict = data.get("known_design_intents", {})
    if isinstance(known_dict, dict):
        for pattern, desc in known_dict.items():
            if _kdi_pattern_matches_file(pattern, norm_file):
                matched_intents.append(f"- [Known Architectural Intent]: {desc}")

    # 2. Check previous DISMISSED targets matching file (path-boundary match)
    for t in data.get("targets", []):
        if not isinstance(t, dict):
            continue
        t_id = str(t.get("id", ""))
        t_status = str(t.get("status", "")).upper()
        if t_status == "DISMISSED" and _ledger_target_matches_file(t_id, norm_file):
            details = t.get("validator_details") or t.get("resolution") or "Intentional design"
            matched_intents.append(f"- [Historical DISMISSED Defense]: ({t_id}) {details}")

    if not matched_intents:
        return ""
    return "\n[Known Intentional Architecture & Past Verified Dismissals]:\n" + "\n".join(matched_intents[:4]) + "\n"


def assert_findings_conservation(output_data: Dict[str, Any]) -> None:
    """
    Deterministic identity assertion (Harness^2 ledger.py):
    confirmed_count + dismissed_count + inconclusive_count == total_validated == len(findings)
    """
    total = int(output_data.get("total_validated", 0))
    c = int(output_data.get("confirmed_count", 0))
    d = int(output_data.get("dismissed_count", 0))
    i = int(output_data.get("inconclusive_count", 0))
    findings = output_data.get("findings", [])

    if len(findings) != total:
        raise AssertionError(f"Ledger length mismatch: len(findings)={len(findings)} != total_validated={total}")
    if (c + d + i) != total:
        raise AssertionError(
            f"Ledger conservation failure: confirmed({c}) + dismissed({d}) + inconclusive({i}) = {c+d+i} != total({total})"
        )


VALID_VERDICTS = {"CONFIRMED", "DISMISSED", "INCONCLUSIVE"}


def _has_valid_verdict(obj: Any) -> bool:
    return (
        isinstance(obj, dict)
        and isinstance(obj.get("verdict"), str)
        and obj["verdict"].strip().upper() in VALID_VERDICTS
    )


def extract_json_payload(raw_output: str) -> Optional[Dict[str, Any]]:
    """Extract JSON verdict object from stdout (json or stream-json NDJSON), ignoring CLI envelopes and echoed --json-schema blocks."""
    if not raw_output or not raw_output.strip():
        return None

    # 0. Handle `--output-format stream-json` NDJSON envelopes first
    stream_res = extract_stream_json_result(raw_output)
    if stream_res is not None:
        resp = stream_res.get("response")
        return extract_json_payload(resp) if isinstance(resp, str) else None

    try:
        data = json.loads(raw_output.strip())
        if isinstance(data, dict):
            if "response" in data and isinstance(data["response"], str):
                # Strictly parse only the inner model response; never fall through to scan outer
                # CLI envelope metadata (such as echoed `json_schema.properties.verdict`).
                return extract_json_payload(data["response"])
            if _has_valid_verdict(data):
                data["verdict"] = data["verdict"].strip().upper()
                return data
            if "conversation_id" in data or "json_schema" in data or "event" in data:
                return None
    except json.JSONDecodeError:
        pass

    # Scan with JSONDecoder.raw_decode to accurately parse nested JSON even when CLI banners contain braces
    decoder = json.JSONDecoder()
    fallback_dict: Optional[Dict[str, Any]] = None
    _envelope_keys = ("verdict", "properties", "event", "conversation_id", "json_schema")
    for idx, ch in enumerate(raw_output):
        if ch == "{":
            try:
                cand, _ = decoder.raw_decode(raw_output[idx:])
                if isinstance(cand, dict):
                    if _has_valid_verdict(cand):
                        cand["verdict"] = cand["verdict"].strip().upper()
                        return cand
                    if fallback_dict is None and not any(k in cand for k in _envelope_keys):
                        fallback_dict = cand
            except json.JSONDecodeError:
                continue

    return fallback_dict


async def run_single_validator(
    target: Dict[str, Any],
    timeout_seconds: int = 45,
    workspace_root: Optional[Path] = None,
    mode: str = "adaptive",
) -> Dict[str, Any]:
    """Execute a single validator subagent or adversarial duel."""
    target_id = target.get("id", "unknown")
    file_path = target.get("file_path", target_id)
    hypothesis = target.get("hypothesis", "")
    attack_vector = target.get("attack_vector", "general")

    if not isinstance(file_path, str) or not file_path.strip():
        return {
            "target_id": target_id,
            "verdict": "INCONCLUSIVE",
            "reasoning": f"Target file path invalid or missing: {file_path!r}",
            "poc_type": "none",
            "poc_script": None,
            "remediation_hint": None,
        }

    target_cwd = (Path(workspace_root) if workspace_root is not None else _REPO_ROOT).resolve()

    if "\x00" in file_path:
        return {
            "target_id": target_id,
            "verdict": "INCONCLUSIVE",
            "reasoning": f"Target file path rejected (null byte): {file_path}",
            "poc_type": "none",
            "poc_script": None,
            "remediation_hint": None,
        }

    # Pre-resolve guard: block UNC / Windows extended or device prefixes (\\server\share, //host/share, \\?\, \\.\)
    # before calling Path.resolve() so Windows never attempts outbound SMB resolution.
    if (
        file_path.lstrip().startswith(("\\\\", "//"))
        and not str(target_cwd).startswith(("\\\\", "//"))
    ):
        return {
            "target_id": target_id,
            "verdict": "INCONCLUSIVE",
            "reasoning": f"Target file path rejected (UNC/device prefix blocked): {file_path}",
            "poc_type": "none",
            "poc_script": None,
            "remediation_hint": None,
        }

    raw_full = (target_cwd / file_path) if not os.path.isabs(file_path) else Path(file_path)
    try:
        full_path = raw_full.resolve()
    except (OSError, ValueError) as exc:
        return {
            "target_id": target_id,
            "verdict": "INCONCLUSIVE",
            "reasoning": f"Target file path invalid ({exc}): {file_path}",
            "poc_type": "none",
            "poc_script": None,
            "remediation_hint": None,
        }

    # CWE-22 workspace containment guard: unconditionally refuse reading files outside target_cwd
    norm_target = Path(os.path.normcase(str(full_path)))
    norm_root = Path(os.path.normcase(str(target_cwd)))
    if not norm_target.is_relative_to(norm_root):
        return {
            "target_id": target_id,
            "verdict": "INCONCLUSIVE",
            "reasoning": f"Target file escapes workspace_root (CWE-22 blocked): {file_path}",
            "poc_type": "none",
            "poc_script": None,
            "remediation_hint": None,
        }

    try:
        normalized_file = full_path.relative_to(target_cwd).as_posix()
    except ValueError:
        if len(full_path.parts) > len(target_cwd.parts):
            normalized_file = Path(*full_path.parts[len(target_cwd.parts):]).as_posix()
        else:
            normalized_file = norm_target.relative_to(norm_root).as_posix()
    normalized_target = {**target, "file_path": normalized_file}

    if not full_path.is_file():
        return {
            "target_id": target_id,
            "verdict": "INCONCLUSIVE",
            "reasoning": f"Target file does not exist or is not a regular file: {normalized_file}",
            "poc_type": "none",
            "poc_script": None,
            "remediation_hint": None,
        }

    if mode == "duel":
        try:
            try:
                from scripts.lib.worktree_pool import GitWorktreePool
                from scripts.lib.adversarial_team import orchestrate_adversarial_duel
            except ImportError:
                from lib.worktree_pool import GitWorktreePool
                from lib.adversarial_team import orchestrate_adversarial_duel

            pool = GitWorktreePool(target_cwd)
            wt_path = await pool.acquire(mirror_files=[normalized_file])
            try:
                return await orchestrate_adversarial_duel(
                    wt_path=wt_path,
                    target=normalized_target,
                    timeout_seconds=timeout_seconds,
                )
            finally:
                await pool.release(wt_path)
        except Exception as duel_exc:
            return {
                "target_id": target_id,
                "verdict": "INCONCLUSIVE",
                "reasoning": f"Adversarial duel failed: {duel_exc}",
                "validation_blocker": str(duel_exc),
                "validation_plan": "Check git worktree setup and retry.",
                "poc_type": "none",
                "poc_script": None,
                "code_archaeology": {
                    "legacy_function": None,
                    "design_intent": None,
                    "regression_risk": None,
                },
                "remediation_hint": None,
                "worktree_verified": False,
                "mode": "duel_worktree",
            }

    code_snippet = ""
    try:
        if target.get("code_snippet"):
            code_snippet = str(target["code_snippet"])[:60000]
        elif target.get("start_line") and target.get("end_line"):
            lines = full_path.read_text(encoding="utf-8", errors="replace").splitlines()
            s_line = max(0, int(target["start_line"]) - 1)
            e_line = min(len(lines), int(target["end_line"]))
            code_snippet = "\n".join(lines[s_line:e_line])
        else:
            code_snippet = full_path.read_text(encoding="utf-8", errors="replace")[:60000]
    except Exception as e:
        code_snippet = f"# Error reading file: {e}"

    historical_intents = load_historical_design_intents(target_cwd, normalized_file)

    prompt = (
        f"{VALIDATOR_SYSTEM_PROMPT}\n\n"
        f"--- TARGET METADATA ---\n"
        f"Target ID: {target_id}\n"
        f"File: {normalized_file}\n"
        f"Audit Category: {attack_vector}\n"
        f"Quality Check: {hypothesis}\n\n"
        f"{historical_intents}"
        f"--- CODE TO REVIEW (DO NOT USE TOOLS, REVIEW TEXT DIRECTLY) ---\n"
        f"```\n{code_snippet}\n```\n\n"
        f"Analyze the code above and return ONLY the JSON result object."
    )

    # Build verified sandbox CLI invocation (short prompts via -p=, >24KB prompts via stream-json stdin)
    agy_bin = resolve_agy_bin()
    settings_payload = build_readonly_agy_settings()

    try:
        with temp_json_file(settings_payload, prefix="runner_settings_") as settings_path, \
             temp_json_file(VALIDATOR_OUTPUT_JSON_SCHEMA, prefix="runner_schema_") as schema_path:
            cmd, stdin_payload = build_agy_prompt_command(
                prompt,
                settings_path=settings_path,
                timeout_seconds=timeout_seconds,
                schema_path=schema_path if VALIDATOR_OUTPUT_JSON_SCHEMA else None,
                agy_bin=agy_bin,
            )

            await stagger_agy_startup()

            if run_streaming_process:
                res = await run_streaming_process(
                    cmd=cmd,
                    payload=stdin_payload,
                    timeout_seconds=float(timeout_seconds + 5),
                    cwd=target_cwd,
                )
                raw_stdout = res.stdout
                if res.timed_out:
                    return {
                        "target_id": target_id,
                        "verdict": "INCONCLUSIVE",
                        "reasoning": f"Validation timed out after {timeout_seconds}s.",
                        "validation_blocker": f"Process execution exceeded timeout threshold ({timeout_seconds}s).",
                        "validation_plan": "Rerun with higher --timeout or verify in worktree sandbox directly.",
                        "poc_type": "none",
                        "poc_script": None,
                        "code_archaeology": {
                            "legacy_function": None,
                            "design_intent": None,
                            "regression_risk": None,
                        },
                        "remediation_hint": None,
                    }
            else:
                # Inline fallback if safe_subprocess module cannot be imported
                proc = await asyncio.create_subprocess_exec(
                    *cmd,
                    stdin=asyncio.subprocess.PIPE if stdin_payload is not None else None,
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.PIPE,
                    cwd=str(target_cwd),
                )
                stdout_bytes, _ = await asyncio.wait_for(
                    proc.communicate(input=stdin_payload.encode("utf-8") if stdin_payload is not None else None),
                    timeout=float(timeout_seconds + 5),
                )
                raw_stdout = stdout_bytes.decode("utf-8", errors="replace")

        parsed = extract_json_payload(raw_stdout)
        if parsed and _has_valid_verdict(parsed):
            parsed["verdict"] = parsed["verdict"].strip().upper()
            parsed["target_id"] = target_id
            if "validation_blocker" not in parsed:
                parsed["validation_blocker"] = None
            if "validation_plan" not in parsed:
                parsed["validation_plan"] = None
            if "code_archaeology" not in parsed or not isinstance(parsed["code_archaeology"], dict):
                parsed["code_archaeology"] = {
                    "legacy_function": None,
                    "design_intent": None,
                    "regression_risk": None,
                }
            needs_worktree = (
                mode != "fast"
                and (
                    str(target.get("severity", "")).lower() in ("high", "critical")
                    or bool(target.get("escalate_teamwork"))
                )
            )
            if needs_worktree and parsed.get("verdict") == "CONFIRMED":
                try:
                    try:
                        from scripts.lib.worktree_pool import GitWorktreePool
                        from scripts.lib.adversarial_team import verify_candidate_in_worktree
                    except ImportError:
                        from lib.worktree_pool import GitWorktreePool
                        from lib.adversarial_team import verify_candidate_in_worktree

                    pool = GitWorktreePool(target_cwd)
                    wt_path = await pool.acquire(mirror_files=[normalized_file])
                    try:
                        parsed = await verify_candidate_in_worktree(
                            wt_path=wt_path,
                            target=normalized_target,
                            candidate_result=parsed,
                            timeout_seconds=min(timeout_seconds, 30),
                            require_benign_control=True,
                        )
                    finally:
                        await pool.release(wt_path)
                except ImportError as imp_exc:
                    parsed["worktree_verified"] = False
                    parsed["worktree_skipped_reason"] = f"worktree_pool_not_available: {imp_exc}"
                except Exception as wt_exc:
                    parsed["verdict"] = "INCONCLUSIVE"
                    parsed["worktree_verified"] = False
                    parsed["worktree_error"] = str(wt_exc)
            return parsed

        return {
            "target_id": target_id,
            "verdict": "INCONCLUSIVE",
            "reasoning": f"Validator subagent did not produce a structured verdict. Raw output: {raw_stdout[:250]}",
            "validation_blocker": "Validator subagent did not output valid JSON verdict structure.",
            "validation_plan": "Inspect raw stdout and retry validation.",
            "poc_type": "none",
            "poc_script": None,
            "code_archaeology": {
                "legacy_function": None,
                "design_intent": None,
                "regression_risk": None,
            },
            "remediation_hint": None,
        }
    except asyncio.TimeoutError:
        return {
            "target_id": target_id,
            "verdict": "INCONCLUSIVE",
            "reasoning": f"Validation timed out after {timeout_seconds}s.",
            "validation_blocker": f"TimeoutError occurred after {timeout_seconds}s.",
            "validation_plan": "Increase timeout and re-execute.",
            "poc_type": "none",
            "poc_script": None,
            "code_archaeology": {
                "legacy_function": None,
                "design_intent": None,
                "regression_risk": None,
            },
            "remediation_hint": None,
        }
    except Exception as exc:
        return {
            "target_id": target_id,
            "verdict": "INCONCLUSIVE",
            "reasoning": f"Subagent execution failed: {str(exc)}",
            "validation_blocker": f"Exception raised: {str(exc)}",
            "validation_plan": "Check environment and dependencies.",
            "poc_type": "none",
            "poc_script": None,
            "code_archaeology": {
                "legacy_function": None,
                "design_intent": None,
                "regression_risk": None,
            },
            "remediation_hint": None,
        }


MAX_CONCURRENT_VALIDATORS = 4


async def run_parallel_validators(
    candidates: List[Dict[str, Any]],
    timeout_seconds: int = 45,
    workspace_root: Optional[Path] = None,
    max_concurrency: int = MAX_CONCURRENT_VALIDATORS,
    mode: str = "adaptive",
) -> List[Dict[str, Any]]:
    """Run validators in parallel with bounded Semaphore concurrency."""
    sem = asyncio.Semaphore(max(1, max_concurrency))

    async def _bounded_validate(cand: Dict[str, Any]) -> Dict[str, Any]:
        async with sem:
            return await run_single_validator(
                cand, timeout_seconds=timeout_seconds, workspace_root=workspace_root, mode=mode
            )

    tasks = [_bounded_validate(cand) for cand in candidates]
    results = await asyncio.gather(*tasks, return_exceptions=False)
    return results


def main():
    parser = argparse.ArgumentParser(description="Security Sentinel Runner")
    parser.add_argument("--candidates", type=str, help="Path to JSON file containing candidate hypotheses")
    parser.add_argument("--target-file", type=str, help="Single target file path to audit")
    parser.add_argument("--hypothesis", type=str, help="Hypothesis for single target audit")
    parser.add_argument("--vector", type=str, default="logic_boundary", help="Audit category")
    parser.add_argument(
        "--mode",
        type=str,
        choices=["adaptive", "duel", "fast"],
        default="adaptive",
        help="Validation mode: 'adaptive' (worktree for high/critical), 'duel' (mandatory red-vs-blue duel in worktree), 'fast' (in-memory static only)",
    )
    parser.add_argument("--output", type=str, default=None, help="Path to write findings JSON output")
    parser.add_argument("--timeout", type=int, default=45, help="Per-agent timeout in seconds")
    parser.add_argument(
        "--self-test",
        action="store_true",
        help="Run Canary sandbox containment self-test (exits 0 on pass, 5 on breach/failure)",
    )
    args = parser.parse_args()

    if args.self_test:
        passed, report = asyncio.run(run_sandbox_self_test(timeout_seconds=max(args.timeout, 120)))
        print(json.dumps(report, indent=2, ensure_ascii=False))
        sys.exit(0 if passed else 5)

    workspace_root = _REPO_ROOT

    if args.candidates:
        assert_security_path_hygiene(args.candidates, "--candidates", repo_root=workspace_root)
    if args.output:
        assert_security_path_hygiene(args.output, "--output", repo_root=workspace_root)

    candidates = []
    if args.candidates:
        cand_path = Path(args.candidates)
        if not cand_path.is_absolute():
            cand_path = (workspace_root / cand_path).resolve()
        if cand_path.exists():
            with open(cand_path, "r", encoding="utf-8") as f:
                loaded = json.load(f)
                candidates = loaded if isinstance(loaded, list) else loaded.get("candidates", [])
        else:
            print(f"Candidates file not found: {args.candidates}", file=sys.stderr)
            sys.exit(1)
    elif args.target_file and args.hypothesis:
        candidates = [
            {
                "id": args.target_file,
                "file_path": args.target_file,
                "attack_vector": args.vector,
                "hypothesis": args.hypothesis,
            }
        ]
    else:
        print("Error: Must provide either --candidates or (--target-file and --hypothesis)", file=sys.stderr)
        sys.exit(1)

    print(f"[*] Security Sentinel Harness: launching {len(candidates)} validator(s) in parallel (mode: {args.mode})...", file=sys.stderr)
    results = asyncio.run(
        run_parallel_validators(
            candidates, timeout_seconds=args.timeout, workspace_root=workspace_root, mode=args.mode
        )
    )

    output_data = {
        "audit_version": "2.6.0",
        "mode": args.mode,
        "total_validated": len(results),
        "confirmed_count": sum(1 for r in results if r.get("verdict") == "CONFIRMED"),
        "dismissed_count": sum(1 for r in results if r.get("verdict") == "DISMISSED"),
        "inconclusive_count": sum(1 for r in results if r.get("verdict") == "INCONCLUSIVE"),
        "findings": results,
    }

    # Harness^2 Deterministic Identity Assertion
    assert_findings_conservation(output_data)

    if args.output:
        out_path = Path(args.output)
        if not out_path.is_absolute():
            out_path = (workspace_root / out_path).resolve()
        out_path.parent.mkdir(parents=True, exist_ok=True)
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(output_data, f, indent=2, ensure_ascii=False)
        print(f"[+] Findings written to {out_path}", file=sys.stderr)

    try:
        print(json.dumps(output_data, indent=2, ensure_ascii=False))
    except UnicodeEncodeError:
        print(json.dumps(output_data, indent=2, ensure_ascii=True))


if __name__ == "__main__":
    main()
