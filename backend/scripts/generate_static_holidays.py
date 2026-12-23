# -*- coding: utf-8 -*-
"""
Static Public Holiday JSON Generator for Cloudflare Workers Static Assets
--------------------------------------------------------------------------
Generates 2020..2035 x (all 250 supported countries + GB-ENG/GB-SCT/GB-NIR/GB-WLS)
into `cloudflare/holidays-static/dist/api/travel-data/holidays/{year}/{code}.json`
plus `dist/_headers`.

Strictly refuses to write into `frontend/public/` so Serwist PWA precache is never bloated.
"""

import argparse
import json
from pathlib import Path
import shutil
import sys
import time
from typing import List, Optional, Tuple

import holidays

# CI CWD Isolation: ensure `backend/` is on sys.path regardless of working directory
BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_DIR.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from services.holiday_service import (  # noqa: E402
    MAX_HOLIDAY_YEAR,
    MIN_HOLIDAY_YEAR,
    get_public_holidays,
)

EXTRA_UK_SUBDIVS: Tuple[Tuple[str, str, str], ...] = (
    ("GB", "ENG", "GB-ENG"),
    ("GB", "SCT", "GB-SCT"),
    ("GB", "NIR", "GB-NIR"),
    ("GB", "WLS", "GB-WLS"),
)

CF_HEADERS_CONTENT = """/api/travel-data/holidays/*
  Content-Type: application/json; charset=utf-8
  Cache-Control: public, max-age=2592000, s-maxage=2592000
  X-Content-Type-Options: nosniff
  X-Holiday-Source: cf-static-assets
"""


def _assert_not_frontend_public(out_dir: Path) -> None:
    resolved = out_dir.resolve()
    forbidden = (REPO_ROOT / "frontend" / "public").resolve()
    if resolved == forbidden or forbidden in resolved.parents:
        raise ValueError(
            f"Refusing to write static holidays into frontend/public ({resolved}) — "
            "Serwist precache must stay clean."
        )


def generate_static_holidays(
    out_dir: Path,
    *,
    start_year: int = MIN_HOLIDAY_YEAR,
    end_year: int = MAX_HOLIDAY_YEAR,
) -> Tuple[int, int]:
    _assert_not_frontend_public(out_dir)

    holidays_root = out_dir / "api" / "travel-data" / "holidays"
    if holidays_root.exists():
        shutil.rmtree(holidays_root)
    holidays_root.mkdir(parents=True, exist_ok=True)

    supported_codes: List[str] = sorted(
        code.upper()
        for code in holidays.list_supported_countries(include_aliases=False).keys()
        if isinstance(code, str) and len(code) == 2 and code.isalpha()
    )

    targets: List[Tuple[str, Optional[str], str]] = [
        (code, "ENG" if code == "GB" else None, code) for code in supported_codes
    ]
    targets.extend(EXTRA_UK_SUBDIVS)

    file_count = 0
    total_bytes = 0

    for year in range(start_year, end_year + 1):
        year_dir = holidays_root / str(year)
        year_dir.mkdir(parents=True, exist_ok=True)
        for country, subdiv, file_stem in targets:
            payload = get_public_holidays(year, country, subdiv)
            raw_json = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
            raw_bytes = raw_json.encode("utf-8")
            out_file = year_dir / f"{file_stem}.json"
            out_file.write_bytes(raw_bytes)
            file_count += 1
            total_bytes += len(raw_bytes)

    headers_path = out_dir / "_headers"
    headers_bytes = CF_HEADERS_CONTENT.encode("utf-8")
    headers_path.write_bytes(headers_bytes)

    return file_count, total_bytes


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate static public holiday JSON assets for Cloudflare Workers.")
    parser.add_argument(
        "--out",
        default=str(REPO_ROOT / "cloudflare" / "holidays-static" / "dist"),
        help="Target output directory (default: cloudflare/holidays-static/dist)",
    )
    parser.add_argument("--start-year", type=int, default=MIN_HOLIDAY_YEAR)
    parser.add_argument("--end-year", type=int, default=MAX_HOLIDAY_YEAR)
    args = parser.parse_args()

    out_dir = Path(args.out)
    t0 = time.perf_counter()
    file_count, total_bytes = generate_static_holidays(
        out_dir,
        start_year=args.start_year,
        end_year=args.end_year,
    )
    elapsed = time.perf_counter() - t0
    print(
        f"[holidays-static] Generated {file_count} JSON files + _headers "
        f"({total_bytes:,} bytes, {total_bytes / (1024 * 1024):.2f} MiB) "
        f"in {elapsed:.2f}s -> {out_dir.resolve()}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
