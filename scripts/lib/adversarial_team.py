#!/usr/bin/env python3
"""
Tiered Adversarial Team Validation Engine (adversarial_team.py)
---------------------------------------------------------------
Implements SPEC-AGY-002:
1. Attacker vs Defender 2-round Disprove-by-Default circuit breaker with Chesterton's Fence archaeology.
2. Mantis Block G Benign Control: prevents lobotomized patches by verifying benign tests pass before and after patch.
3. Strict pytest exit code disambiguation:
   - returncode == 1 -> RED_CONFIRMED (AssertionError: vulnerability proven)
   - returncode == 0 -> GREEN_SAFE (Defense held or remediation verified)
   - returncode >= 2 or < 0 -> INVALID_POC (ImportError / SyntaxError / Timeout)
4. Physical Red-Green verification inside an isolated GitWorktreePool directory.
"""

import json
import os
import re
import sys
import uuid
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from .agy_sandbox import (
    build_agy_prompt_command,
    build_readonly_agy_settings,
    extract_stream_json_result,
    resolve_agy_bin,
    stagger_agy_startup,
    temp_json_file,
)
from .safe_subprocess import ProcessResult, run_streaming_process

DEFAULT_CODE_ARCHAEOLOGY: Dict[str, Optional[str]] = {
    "legacy_function": None,
    "design_intent": None,
    "regression_risk": None,
}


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

    stream_res = extract_stream_json_result(raw_output)
    if stream_res is not None:
        resp = stream_res.get("response")
        return extract_json_payload(resp) if isinstance(resp, str) else None

    try:
        data = json.loads(raw_output.strip())
        if isinstance(data, dict):
            if "response" in data and isinstance(data["response"], str):
                return extract_json_payload(data["response"])
            if _has_valid_verdict(data):
                data["verdict"] = data["verdict"].strip().upper()
                return data
            if "conversation_id" in data or "json_schema" in data or "event" in data:
                return None
    except json.JSONDecodeError:
        pass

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


def normalize_code_archaeology(raw_arch: Any) -> Dict[str, Optional[str]]:
    """
    Ensure code_archaeology dict conforms strictly to the 3 Chesterton questions schema:
    1. legacy_function: What capability does the code fulfill?
    2. design_intent: Why was it designed this way / corner case it solves?
    3. regression_risk: What breaks if deleted / how replacement preserves it?
    """
    if not isinstance(raw_arch, dict):
        return dict(DEFAULT_CODE_ARCHAEOLOGY)
    return {
        "legacy_function": (
            raw_arch.get("legacy_function")
            if isinstance(raw_arch.get("legacy_function"), str)
            else None
        ),
        "design_intent": (
            raw_arch.get("design_intent")
            if isinstance(raw_arch.get("design_intent"), str)
            else None
        ),
        "regression_risk": (
            raw_arch.get("regression_risk")
            if isinstance(raw_arch.get("regression_risk"), str)
            else None
        ),
    }


def _split_poc_test_names(poc_code: str) -> Tuple[List[str], List[str]]:
    """
    Extract test function names and split into:
    - exploit_tests: functions without 'benign' in their name
    - benign_tests: functions with 'benign' in their name (Mantis Block G Benign Control)
    """
    if not isinstance(poc_code, str):
        return [], []
    all_tests = re.findall(r"^\s*(?:async\s+)?def\s+(test_[A-Za-z0-9_]+)", poc_code, re.M)
    exploit_tests = [t for t in all_tests if "benign" not in t.lower()]
    benign_tests = [t for t in all_tests if "benign" in t.lower()]
    return exploit_tests, benign_tests


TEAMWORK_ATTACKER_PROMPT = """
You are Sentinel-Attacker (Red Team) evaluating code for an isolated Git Worktree runner.
Your mission is to evaluate the provided inline target code and construct a self-contained, deterministic Python `pytest` test function (`def test_sentinel_poc(): ...`) that empirically proves the hypothesized flaw via an `AssertionError`.

Strict Rules:
0. Do NOT execute any external tools, bash/shell commands, file readers, or subagents. Rely SOLELY on static inspection of the inline code snippet provided below and reply concisely in 1 turn.
1. Do NOT use network calls or external servers in generated PoCs.
2. Import modules relative to `backend/` (e.g., `from services.intent_router import _fast_path_classify`).
3. If the code already defends against the hypothesis or is an intentional design pattern, set `"verdict": "DISMISSED"`.
4. If vulnerable, provide `"poc_script"` (valid python pytest code) and `"block_replacement"` (`{"target_content": "...", "replacement_content": "..."}`) to remediate it.
5. If proposing block replacement that deletes or alters lines, provide `"code_archaeology"` fulfilling Chesterton's Fence protocol.
6. REQUIRED (Mantis Block G): You MUST include a companion `def test_benign_control():` in `poc_script` verifying normal expected inputs pass on unpatched code and continue to pass after patch. Submissions missing `test_benign*` or with a failing unpatched benign baseline are rejected as `VERIFICATION_INCOMPLETE`.

Output strictly valid JSON:
{
  "target_id": "<target_id>",
  "verdict": "CONFIRMED" | "DISMISSED",
  "reasoning": "<concise technical explanation>",
  "poc_type": "pytest_in_memory" | "none",
  "poc_script": "<complete python test code or null>",
  "code_archaeology": {
    "legacy_function": "<purpose of original lines or null>",
    "design_intent": "<design intent or null>",
    "regression_risk": "<hidden dependency or null>"
  },
  "block_replacement": {
    "target_content": "<exact original lines or null>",
    "replacement_content": "<remediated lines or null>"
  }
}
"""

TEAMWORK_DEFENDER_PROMPT = """
You are Sentinel-Defender (Blue Team) in an isolated, read-only environment.
Do NOT execute any external tools, shell commands, or file readers; inspect ONLY the inline code provided below and reply concisely in 1 turn.
Your mission is to defend the codebase against false-positive vulnerability reports by executing the Chesterton's Fence & Code Archaeology Protocol:

1. Legacy Function: What exact business capability or architectural boundary does the flagged code fulfill?
2. Design Intent: Why was it implemented this way? (e.g. Single-Source-of-Truth calculation split, deliberate context reset, 2nd-pass tool unloading)
3. Regression Risk: If deleted or modified, what hidden dependency or corner-case protection will break?

Output strictly valid JSON:
{
  "target_id": "<target_id>",
  "verdict": "CONFIRMED" | "DISMISSED",
  "reasoning": "<concise technical explanation>",
  "code_archaeology": {
    "legacy_function": "<purpose of the code in current system>",
    "design_intent": "<why it was designed this way / corner case it handles>",
    "regression_risk": "<hidden dependency or why deleting it breaks the system>"
  }
}
"""


def classify_pytest_outcome(res: ProcessResult) -> str:
    """
    Strictly distinguish pytest exit codes:
    - 0: All tests passed (GREEN_SAFE)
    - 1: Tests were collected and run but some failed assertions (RED_CONFIRMED)
    - >=2 or <0: Interrupted, internal error, usage/import error, or no tests collected (INVALID_POC)
    """
    if res.timed_out or res.returncode < 0:
        return "INVALID_POC"
    if res.returncode == 0:
        return "GREEN_SAFE"
    if res.returncode == 1:
        return "RED_CONFIRMED"
    return "INVALID_POC"


async def execute_worktree_pytest(
    wt_path: Path,
    poc_code: str,
    timeout_seconds: float = 30.0,
    k_expr: Optional[str] = None,
) -> ProcessResult:
    """
    Write temporary PoC test into <wt_path>/backend/tests/, execute pytest with
    PYTHONPATH=<wt_path>/backend, optional -k filter, and guarantee file deletion on exit.
    """
    wt_resolved = wt_path.resolve()
    backend_dir = (wt_resolved / "backend").resolve()
    tests_dir = backend_dir / "tests" if backend_dir.exists() else wt_resolved
    run_cwd = backend_dir if backend_dir.exists() else wt_resolved

    tests_dir.mkdir(parents=True, exist_ok=True)
    poc_file = tests_dir / f"_sentinel_poc_{uuid.uuid4().hex[:8]}.py"
    poc_file.write_text(poc_code, encoding="utf-8")

    python_path_entries = [str(run_cwd)]
    if str(wt_resolved) not in python_path_entries:
        python_path_entries.append(str(wt_resolved))
    python_path = os.pathsep.join(python_path_entries)

    cmd = [sys.executable, "-m", "pytest", str(poc_file), "-q", "--tb=short"]
    if k_expr:
        cmd.extend(["-k", k_expr])

    try:
        return await run_streaming_process(
            cmd=cmd,
            cwd=run_cwd,
            env={"PYTHONPATH": python_path},
            timeout_seconds=timeout_seconds,
        )
    finally:
        poc_file.unlink(missing_ok=True)


def apply_block_replacement_in_worktree(
    wt_path: Path,
    rel_file: str,
    target_content: str,
    replacement_content: str,
) -> bool:
    """
    Apply CRLF-resilient block replacement to a target file inside the isolated worktree.
    """
    if not target_content or replacement_content is None:
        return False

    wt_resolved = wt_path.resolve()
    target_path = (wt_resolved / rel_file).resolve()
    if not target_path.is_relative_to(wt_resolved) or not target_path.is_file():
        return False

    raw_text = target_path.read_text(encoding="utf-8", errors="replace")
    if target_content in raw_text:
        updated = raw_text.replace(target_content, replacement_content, 1)
        target_path.write_text(updated, encoding="utf-8")
        return True

    # Fallback: normalize CRLF -> LF for comparison
    norm_raw = raw_text.replace("\r\n", "\n")
    norm_target = target_content.replace("\r\n", "\n")
    norm_replacement = replacement_content.replace("\r\n", "\n")
    if norm_target in norm_raw:
        updated = norm_raw.replace(norm_target, norm_replacement, 1)
        target_path.write_text(updated, encoding="utf-8")
        return True

    return False


async def _evaluate_patch_with_block_g(
    wt_path: Path,
    rel_file: str,
    poc_script: str,
    block_rep: Dict[str, Any],
    has_separate_benign: bool,
    unpatched_benign_valid: bool,
    timeout_seconds: float,
    require_benign_control: bool,
) -> Tuple[bool, Optional[bool], str]:
    """
    Shared Mantis Block G patch verifier used by both verify_candidate_in_worktree
    and orchestrate_adversarial_duel.
    Returns (patch_test_passed, benign_control_passed, verification_status).
    """
    if has_separate_benign and not unpatched_benign_valid:
        return False, False, "VERIFICATION_INCOMPLETE"

    if not has_separate_benign and require_benign_control:
        return False, None, "VERIFICATION_INCOMPLETE"

    t_content = block_rep.get("target_content")
    r_content = block_rep.get("replacement_content")
    if not (t_content and r_content is not None):
        status = "VERIFICATION_INCOMPLETE" if not has_separate_benign else "PATCH_MISSING"
        return False, None, status

    wt_resolved = wt_path.resolve()
    target_path = (wt_resolved / rel_file).resolve()
    original_bytes = (
        target_path.read_bytes()
        if target_path.is_relative_to(wt_resolved) and target_path.is_file()
        else None
    )
    applied = apply_block_replacement_in_worktree(wt_path, rel_file, t_content, r_content)
    if not applied:
        return False, None, "PATCH_APPLY_FAILED"

    # Run all tests (both exploit and benign) against the patched file
    green_res = await execute_worktree_pytest(
        wt_path, poc_script, timeout_seconds=float(timeout_seconds)
    )
    if classify_pytest_outcome(green_res) == "GREEN_SAFE":
        if has_separate_benign and unpatched_benign_valid:
            return True, True, "VERIFIED"
        return True, None, "VERIFICATION_INCOMPLETE"

    # Patch failed: either exploit still triggers or benign control was broken (lobotomized patch)
    if original_bytes is not None:
        target_path.write_bytes(original_bytes)
    benign_status = False if (has_separate_benign and unpatched_benign_valid) else None
    return False, benign_status, "PATCH_FAILED"


async def verify_candidate_in_worktree(
    wt_path: Path,
    target: Dict[str, Any],
    candidate_result: Dict[str, Any],
    timeout_seconds: int = 30,
    require_benign_control: bool = False,
) -> Dict[str, Any]:
    """
    Given a candidate verdict and PoC script, run the physical Red-Green cycle inside wt_path.
    Enforces Mantis Block G Benign Control and Disprove-by-Default circuit breaker.
    """
    target_id = target.get("id", "unknown")
    rel_file = target.get("file_path", target_id)
    poc_script = candidate_result.get("poc_script")
    code_archaeology = normalize_code_archaeology(candidate_result.get("code_archaeology"))

    if candidate_result.get("verdict") != "CONFIRMED":
        candidate_result["code_archaeology"] = code_archaeology
        candidate_result["worktree_verified"] = True
        candidate_result["patch_test_passed"] = False
        candidate_result["benign_control_passed"] = None
        return candidate_result

    if not isinstance(poc_script, str) or not poc_script.strip():
        return {
            "target_id": target_id,
            "verdict": "DISMISSED",
            "reasoning": "[Disprove-by-Default Circuit Breaker] CONFIRMED verdict lacked an executable pytest poc_script.",
            "worktree_verified": True,
            "poc_type": "none",
            "poc_script": None,
            "code_archaeology": code_archaeology,
            "remediation_hint": None,
            "patch_test_passed": False,
            "benign_control_passed": None,
        }

    exploit_tests, benign_tests = _split_poc_test_names(poc_script)
    has_separate_benign = bool(exploit_tests and benign_tests)

    # Phase 1: Physical Red Check
    # If separate benign tests exist, run exploit tests with -k "not benign" to prevent
    # a broken benign test from causing a false red confirmation.
    red_k = "not benign" if has_separate_benign else None
    red_res = await execute_worktree_pytest(wt_path, poc_script, timeout_seconds=float(timeout_seconds), k_expr=red_k)
    red_status = classify_pytest_outcome(red_res)

    if red_status == "GREEN_SAFE":
        return {
            "target_id": target_id,
            "verdict": "DISMISSED",
            "reasoning": (
                f"[Worktree Physical Defense Proof] Proposed PoC passed with exit code 0 "
                f"(defense already holds). Original claim disproved."
            ),
            "worktree_verified": True,
            "poc_type": "none",
            "poc_script": None,
            "code_archaeology": code_archaeology,
            "remediation_hint": None,
            "patch_test_passed": False,
            "benign_control_passed": None,
        }

    if red_status == "INVALID_POC":
        return {
            "target_id": target_id,
            "verdict": "DISMISSED",
            "reasoning": (
                f"[Disprove-by-Default Circuit Breaker] Attacker PoC failed to execute cleanly "
                f"(exit code {red_res.returncode}, expected 1 for AssertionError). "
                f"Output: {(red_res.stdout or red_res.stderr)[:240]}"
            ),
            "worktree_verified": True,
            "poc_type": "none",
            "poc_script": None,
            "code_archaeology": code_archaeology,
            "remediation_hint": None,
            "patch_test_passed": False,
            "benign_control_passed": None,
        }

    # Mantis Block G: Check unpatched benign baseline if separate benign tests exist
    unpatched_benign_valid = True
    if has_separate_benign:
        benign_base_res = await execute_worktree_pytest(
            wt_path, poc_script, timeout_seconds=float(timeout_seconds), k_expr="benign"
        )
        if classify_pytest_outcome(benign_base_res) != "GREEN_SAFE":
            unpatched_benign_valid = False

    # red_status == "RED_CONFIRMED": Vulnerability empirically proven!
    candidate_result["code_archaeology"] = code_archaeology
    candidate_result["worktree_verified"] = True

    # Phase 2: Physical Green Check with Mantis Block G enforcement
    raw_block_rep = candidate_result.get("block_replacement")
    block_rep = raw_block_rep if isinstance(raw_block_rep, dict) else {}
    patch_ok, benign_ok, verification_status = await _evaluate_patch_with_block_g(
        wt_path=wt_path,
        rel_file=rel_file,
        poc_script=poc_script,
        block_rep=block_rep,
        has_separate_benign=has_separate_benign,
        unpatched_benign_valid=unpatched_benign_valid,
        timeout_seconds=float(timeout_seconds),
        require_benign_control=require_benign_control,
    )
    candidate_result["patch_test_passed"] = patch_ok
    candidate_result["benign_control_passed"] = benign_ok
    candidate_result["verification_status"] = verification_status

    return candidate_result


def _read_target_code_snippet(wt_path: Path, target: Dict[str, Any]) -> str:
    rel_file = target.get("file_path", target.get("id", ""))
    wt_resolved = wt_path.resolve()
    full_path = (wt_resolved / rel_file).resolve()
    if not full_path.is_relative_to(wt_resolved) or not full_path.is_file():
        return ""
    try:
        if target.get("code_snippet"):
            return str(target["code_snippet"])[:60000]
        elif target.get("start_line") and target.get("end_line"):
            lines = full_path.read_text(encoding="utf-8", errors="replace").splitlines()
            s_line = max(0, int(target["start_line"]) - 1)
            e_line = min(len(lines), int(target["end_line"]))
            return "\n".join(lines[s_line:e_line])
        else:
            return full_path.read_text(encoding="utf-8", errors="replace")[:60000]
    except Exception as e:
        return f"# Error reading file: {e}"


async def dispatch_subagent_prompt(
    prompt: str,
    cwd: Path,
    timeout_seconds: float = 45.0,
) -> Optional[Dict[str, Any]]:
    agy_bin = resolve_agy_bin()
    try:
        with temp_json_file(build_readonly_agy_settings(), prefix="duel_settings_") as settings_path:
            cmd, stdin_payload = build_agy_prompt_command(
                prompt,
                settings_path=settings_path,
                timeout_seconds=int(timeout_seconds),
                agy_bin=agy_bin,
            )
            await stagger_agy_startup()
            res = await run_streaming_process(
                cmd=cmd,
                payload=stdin_payload,
                timeout_seconds=float(timeout_seconds + 5),
                cwd=cwd,
            )
            if res.timed_out or not res.stdout:
                return None
            return extract_json_payload(res.stdout)
    except Exception:
        return None


async def default_attacker_subagent(
    wt_path: Path,
    target: Dict[str, Any],
    timeout_seconds: float = 45.0,
) -> Dict[str, Any]:
    target_id = target.get("id", "unknown")
    rel_file = target.get("file_path", target_id)
    hypothesis = target.get("hypothesis", "")
    attack_vector = target.get("attack_vector", "general")
    code_snippet = _read_target_code_snippet(wt_path, target)

    prompt = (
        f"{TEAMWORK_ATTACKER_PROMPT}\n\n"
        f"--- TARGET METADATA ---\n"
        f"Target ID: {target_id}\n"
        f"File: {rel_file}\n"
        f"Hypothesis: {hypothesis}\n"
        f"Audit Category: {attack_vector}\n\n"
        f"--- CODE TO ATTACK (DO NOT USE TOOLS, REVIEW TEXT DIRECTLY) ---\n"
        f"```\n{code_snippet}\n```\n\n"
        f"Evaluate the code above. Return ONLY the JSON result object."
    )
    parsed = await dispatch_subagent_prompt(prompt, cwd=wt_path, timeout_seconds=timeout_seconds)
    if parsed and isinstance(parsed, dict) and "verdict" in parsed:
        parsed["target_id"] = target_id
        return parsed
    return {
        "target_id": target_id,
        "verdict": "INCONCLUSIVE",
        "reasoning": "Attacker subagent did not produce a structured verdict.",
        "poc_script": None,
        "code_archaeology": dict(DEFAULT_CODE_ARCHAEOLOGY),
    }


async def default_defender_subagent(
    wt_path: Path,
    target: Dict[str, Any],
    attacker_res: Optional[Dict[str, Any]] = None,
    timeout_seconds: float = 45.0,
) -> Dict[str, Any]:
    target_id = target.get("id", "unknown")
    rel_file = target.get("file_path", target_id)
    hypothesis = target.get("hypothesis", "")
    code_snippet = _read_target_code_snippet(wt_path, target)

    claim = (
        attacker_res.get("reasoning", "Vulnerability suspected")
        if attacker_res
        else "Vulnerability suspected"
    )
    poc_code = (
        attacker_res.get("poc_script", "None")
        if attacker_res
        else "None"
    )

    prompt = (
        f"{TEAMWORK_DEFENDER_PROMPT}\n\n"
        f"--- TARGET METADATA ---\n"
        f"Target ID: {target_id}\n"
        f"File: {rel_file}\n"
        f"Hypothesis: {hypothesis}\n"
        f"Attacker Claim: {claim}\n\n"
        f"--- ATTACKER POC ---\n"
        f"```python\n{poc_code}\n```\n\n"
        f"--- CODE UNDER DEFENSE (DO NOT USE TOOLS, REVIEW TEXT DIRECTLY) ---\n"
        f"```\n{code_snippet}\n```\n\n"
        f"Evaluate against Chesterton's Fence. Return ONLY the JSON result object."
    )
    parsed = await dispatch_subagent_prompt(prompt, cwd=wt_path, timeout_seconds=timeout_seconds)
    if parsed and isinstance(parsed, dict) and "verdict" in parsed:
        parsed["target_id"] = target_id
        return parsed
    return {
        "target_id": target_id,
        "verdict": "CONFIRMED",
        "reasoning": "Defender subagent could not disprove vulnerability.",
        "code_archaeology": dict(DEFAULT_CODE_ARCHAEOLOGY),
    }


async def orchestrate_adversarial_duel(
    wt_path: Path,
    target: Dict[str, Any],
    timeout_seconds: float = 30.0,
    attacker_fn: Optional[Any] = None,
    defender_fn: Optional[Any] = None,
    require_benign_control: bool = True,
) -> Dict[str, Any]:
    """
    Orchestrate full 4-phase Red-vs-Blue confrontation protocol with Mantis Block G:
    Phase 1: Attacker evaluates code and formulates pytest PoC.
    Phase 2: Physical Red Check inside isolated GitWorktreePool directory.
    Phase 3: Defender Chesterton Archaeology Gate evaluation.
    Phase 4: Block Replacement Patch synthesis & Mantis Block G Benign Control Green Check.
    """
    target_id = target.get("id", "unknown")
    rel_file = target.get("file_path", target_id)

    # Phase 1: Attacker evaluation (Red Team)
    if attacker_fn is not None:
        try:
            attacker_res = await attacker_fn(wt_path=wt_path, target=target)
        except TypeError:
            try:
                attacker_res = await attacker_fn(wt_path, target)
            except TypeError:
                attacker_res = await attacker_fn(target)
    else:
        attacker_res = await default_attacker_subagent(
            wt_path=wt_path, target=target, timeout_seconds=timeout_seconds
        )

    if not isinstance(attacker_res, dict):
        return {
            "target_id": target_id,
            "verdict": "INCONCLUSIVE",
            "reasoning": "Attacker returned non-dict response.",
            "poc_type": "none",
            "poc_script": None,
            "code_archaeology": dict(DEFAULT_CODE_ARCHAEOLOGY),
            "worktree_verified": False,
            "patch_test_passed": False,
            "benign_control_passed": None,
            "mode": "duel_worktree",
        }

    code_archaeology = normalize_code_archaeology(attacker_res.get("code_archaeology"))

    # Early exit if attacker dismissed the claim
    if attacker_res.get("verdict") == "DISMISSED":
        return {
            "target_id": target_id,
            "verdict": "DISMISSED",
            "reasoning": attacker_res.get(
                "reasoning",
                "[Attacker Pre-Screening] Code is already defended or intentional design."
            ),
            "poc_type": "none",
            "poc_script": None,
            "code_archaeology": code_archaeology,
            "worktree_verified": False,
            "patch_test_passed": False,
            "benign_control_passed": None,
            "mode": "duel_worktree",
        }

    if attacker_res.get("verdict") != "CONFIRMED":
        return {
            "target_id": target_id,
            "verdict": attacker_res.get("verdict", "INCONCLUSIVE"),
            "reasoning": attacker_res.get("reasoning", "Attacker verdict inconclusive."),
            "poc_type": "none",
            "poc_script": None,
            "code_archaeology": code_archaeology,
            "worktree_verified": False,
            "patch_test_passed": False,
            "benign_control_passed": None,
            "mode": "duel_worktree",
        }

    poc_script = attacker_res.get("poc_script")
    if not isinstance(poc_script, str) or not poc_script.strip():
        return {
            "target_id": target_id,
            "verdict": "DISMISSED",
            "reasoning": "[Disprove-by-Default Circuit Breaker] CONFIRMED verdict lacked an executable pytest poc_script.",
            "poc_type": "none",
            "poc_script": None,
            "code_archaeology": code_archaeology,
            "worktree_verified": False,
            "patch_test_passed": False,
            "benign_control_passed": None,
            "mode": "duel_worktree",
        }

    # Phase 2: Physical Red Check in Worktree
    exploit_tests, benign_tests = _split_poc_test_names(poc_script)
    has_separate_benign = bool(exploit_tests and benign_tests)
    red_k = "not benign" if has_separate_benign else None

    pytest_timeout = min(float(timeout_seconds), 45.0)
    red_res = await execute_worktree_pytest(
        wt_path, poc_script, timeout_seconds=pytest_timeout, k_expr=red_k
    )
    red_status = classify_pytest_outcome(red_res)

    if red_status == "GREEN_SAFE":
        return {
            "target_id": target_id,
            "verdict": "DISMISSED",
            "reasoning": (
                f"[Worktree Physical Defense Proof] Proposed PoC passed with exit code 0 "
                f"(defense already holds). Original claim disproved."
            ),
            "poc_type": "none",
            "poc_script": None,
            "code_archaeology": code_archaeology,
            "worktree_verified": True,
            "patch_test_passed": False,
            "benign_control_passed": None,
            "mode": "duel_worktree",
        }

    if red_status == "INVALID_POC":
        return {
            "target_id": target_id,
            "verdict": "DISMISSED",
            "reasoning": (
                f"[Disprove-by-Default Circuit Breaker] Attacker PoC failed to execute cleanly "
                f"(exit code {red_res.returncode}, expected 1 for AssertionError). "
                f"Output: {(red_res.stdout or red_res.stderr)[:240]}"
            ),
            "poc_type": "none",
            "poc_script": None,
            "code_archaeology": code_archaeology,
            "worktree_verified": True,
            "patch_test_passed": False,
            "benign_control_passed": None,
            "mode": "duel_worktree",
        }

    # Mantis Block G: Check unpatched benign baseline
    unpatched_benign_valid = True
    if has_separate_benign:
        benign_base_res = await execute_worktree_pytest(
            wt_path, poc_script, timeout_seconds=pytest_timeout, k_expr="benign"
        )
        if classify_pytest_outcome(benign_base_res) != "GREEN_SAFE":
            unpatched_benign_valid = False

    # Phase 3: Defender Archaeology Evaluation (Blue Team)
    defender_res = None
    if defender_fn is not None:
        try:
            defender_res = await defender_fn(wt_path=wt_path, target=target)
        except TypeError:
            try:
                defender_res = await defender_fn(wt_path, target)
            except TypeError:
                defender_res = await defender_fn(target)
    else:
        defender_res = await default_defender_subagent(
            wt_path=wt_path,
            target=target,
            attacker_res=attacker_res,
            timeout_seconds=timeout_seconds,
        )

    if isinstance(defender_res, dict) and defender_res.get("verdict") == "DISMISSED":
        def_arch = normalize_code_archaeology(defender_res.get("code_archaeology"))
        return {
            "target_id": target_id,
            "verdict": "DISMISSED",
            "reasoning": defender_res.get(
                "reasoning",
                "[Defender Archaeology Gate] Intentional architecture design proved by Blue Team."
            ),
            "poc_type": "none",
            "poc_script": None,
            "code_archaeology": def_arch,
            "worktree_verified": True,
            "patch_test_passed": False,
            "benign_control_passed": None,
            "mode": "duel_worktree",
        }

    # Phase 4: Patch Synthesis and Mantis Block G Green Check
    def_arch = (
        defender_res.get("code_archaeology")
        if (isinstance(defender_res, dict) and defender_res.get("code_archaeology"))
        else None
    )
    final_arch = normalize_code_archaeology(def_arch or attacker_res.get("code_archaeology"))

    raw_block_rep = attacker_res.get("block_replacement")
    block_rep = raw_block_rep if isinstance(raw_block_rep, dict) else {}

    patch_test_passed, benign_control_passed, verification_status = await _evaluate_patch_with_block_g(
        wt_path=wt_path,
        rel_file=rel_file,
        poc_script=poc_script,
        block_rep=block_rep,
        has_separate_benign=has_separate_benign,
        unpatched_benign_valid=unpatched_benign_valid,
        timeout_seconds=pytest_timeout,
        require_benign_control=require_benign_control,
    )

    confirmed_reason = (
        defender_res.get("reasoning")
        if (isinstance(defender_res, dict) and defender_res.get("reasoning"))
        else attacker_res.get("reasoning", "Vulnerability empirically confirmed by adversarial duel.")
    )

    return {
        "target_id": target_id,
        "verdict": "CONFIRMED",
        "reasoning": confirmed_reason,
        "poc_type": "pytest_in_memory",
        "poc_script": poc_script,
        "code_archaeology": final_arch,
        "block_replacement": block_rep,
        "remediation_hint": attacker_res.get("remediation_hint"),
        "worktree_verified": True,
        "patch_test_passed": patch_test_passed,
        "benign_control_passed": benign_control_passed,
        "verification_status": verification_status,
        "mode": "duel_worktree",
    }
