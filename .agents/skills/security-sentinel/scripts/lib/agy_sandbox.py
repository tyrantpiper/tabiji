#!/usr/bin/env python3
"""
Single Source of Truth Re-export for Antigravity Sandbox Helper (scripts.lib.agy_sandbox)
"""

import sys
from pathlib import Path

_REPO_ROOT = Path(__file__).resolve().parents[5]
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

from scripts.lib.agy_sandbox import (
    LARGE_PROMPT_STDIN_THRESHOLD,
    READONLY_DENY_TOOLS,
    SELF_TEST_OUTPUT_JSON_SCHEMA,
    VALIDATOR_OUTPUT_JSON_SCHEMA,
    build_agy_prompt_command,
    build_readonly_agy_settings,
    extract_stream_json_result,
    resolve_agy_bin,
    run_sandbox_self_test,
    stagger_agy_startup,
    temp_json_file,
)

__all__ = [
    "LARGE_PROMPT_STDIN_THRESHOLD",
    "READONLY_DENY_TOOLS",
    "SELF_TEST_OUTPUT_JSON_SCHEMA",
    "VALIDATOR_OUTPUT_JSON_SCHEMA",
    "build_agy_prompt_command",
    "build_readonly_agy_settings",
    "extract_stream_json_result",
    "resolve_agy_bin",
    "run_sandbox_self_test",
    "stagger_agy_startup",
    "temp_json_file",
]
