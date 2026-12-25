#!/usr/bin/env python3
"""
scripts/partner_brand_kit.py
============================
Reusable zero-public-bloat brand asset generator for Tabiji & Partner Portals (/pt/[slug]).

Why this exists (AD-312 & AD-326):
- Never dump partner logos/images into `frontend/public/`, which gets swept into the
  global Serwist Precache and bloats iOS Safari PWA storage.
- Instead, trace clean partner logos into a pure server+client-safe TypeScript vector
  data module (`frontend/lib/partners/<slug>-logo-data.ts`) shared synchronously across:
    1. React SVG header emblems
    2. 2D Canvas keepsake PNG exports (zero external image CORS taint)
    3. Next.js SSG `opengraph-image.tsx` (1200x630) & `icon.tsx` (64x64)
- Also generates 4x supersampled anti-aliased rounded multi-resolution `favicon.ico`
  files while keeping `public/icon.png` and `apple-touch-icon` square for OS masking.

Subcommands:
  1. vectorize        Trace a raster logo PNG/JPG into a TS vector geometry module.
  2. rounded-favicon  Build a 4x supersampled rounded-corner multi-size `.ico` file.

Examples:
  python scripts/partner_brand_kit.py vectorize ^
    --input logo.jpg --prefix FUMU ^
    --output frontend/lib/partners/fumu-logo-data.ts ^
    --accent-color "#FA8301" --accent-rgb 170,55,190,75

  python scripts/partner_brand_kit.py rounded-favicon ^
    --input frontend/public/icon.png ^
    --output frontend/app/favicon.ico --radius-ratio 0.22
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Iterable, List, Optional, Sequence, Tuple

if sys.stdout and hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass


def _poly_to_svg_d(pts: Sequence[Sequence[float]]) -> str:
    if not pts:
        return ""
    head = f"M{pts[0][0]},{pts[0][1]}"
    body = "".join(f"L{p[0]},{p[1]}" for p in pts[1:])
    return f"{head}{body}Z"


def _parse_rgb_bounds(spec: str) -> Tuple[int, int, int, int]:
    parts = [int(x.strip()) for x in spec.split(",")]
    if len(parts) != 4:
        raise ValueError("--accent-rgb must have 4 comma-separated ints: min_r,min_g,max_g,max_b")
    return parts[0], parts[1], parts[2], parts[3]


def _parse_sizes(spec: str) -> List[int]:
    sizes = [int(x.strip()) for x in spec.split(",") if x.strip()]
    if not sizes or any(s <= 0 or s > 512 for s in sizes):
        raise ValueError("--sizes must contain positive integers <= 512")
    return sorted(set(sizes))


def _load_rgba_on_white(image_path: Path):
    import cv2
    import numpy as np

    raw = cv2.imread(str(image_path), cv2.IMREAD_UNCHANGED)
    if raw is None:
        raise FileNotFoundError(f"Unable to read image: {image_path}")

    if raw.ndim == 2:
        bgr = cv2.cvtColor(raw, cv2.COLOR_GRAY2BGR)
        return bgr, None

    if raw.shape[2] == 4:
        alpha = raw[:, :, 3].astype(np.float32) / 255.0
        bg = np.full_like(raw[:, :, :3], 255, dtype=np.float32)
        fg = raw[:, :, :3].astype(np.float32)
        composited = (fg * alpha[:, :, None] + bg * (1.0 - alpha[:, :, None])).astype(np.uint8)
        return composited, raw[:, :, 3]

    return raw[:, :, :3], None


def cmd_vectorize(args: argparse.Namespace) -> int:
    try:
        import cv2
        import numpy as np
    except ImportError as exc:
        sys.stderr.write(
            f"Missing dependency ({exc}). Install opencv-python and numpy in your active venv.\n"
        )
        return 1

    input_path = Path(args.input).resolve()
    output_path = Path(args.output).resolve()
    prefix = args.prefix.strip().upper()
    if not prefix or not prefix.replace("_", "").isalnum():
        raise ValueError("--prefix must be a non-empty alphanumeric/underscore identifier (e.g. FUMU)")

    bgr, alpha = _load_rgba_on_white(input_path)
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)

    # Optional chromatic accent mask (e.g., orange sun fill tucked cleanly under ink strokes)
    accent_mask = np.zeros(gray.shape, dtype=np.uint8)
    has_accent = bool(args.accent_rgb)
    if has_accent:
        min_r, min_g, max_g, max_b = _parse_rgb_bounds(args.accent_rgb)
        raw_accent = (
            (rgb[:, :, 0] > min_r)
            & (rgb[:, :, 1] > min_g)
            & (rgb[:, :, 1] < max_g)
            & (rgb[:, :, 2] < max_b)
        )
        if alpha is not None:
            raw_accent &= alpha > 32
        accent_mask = raw_accent.astype(np.uint8) * 255
        accent_mask = cv2.morphologyEx(accent_mask, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))

    # Ink / foreground stroke mask
    raw_ink = (gray < args.ink_threshold) & (accent_mask == 0)
    if alpha is not None:
        raw_ink &= alpha > 32
    ink_mask = raw_ink.astype(np.uint8) * 255

    combined = cv2.bitwise_or(ink_mask, accent_mask)
    ys, xs = np.where(combined > 0)
    if len(xs) == 0 or len(ys) == 0:
        raise RuntimeError("No foreground pixels detected. Adjust --ink-threshold or --accent-rgb.")

    x_min, x_max = int(xs.min()), int(xs.max())
    y_min, y_max = int(ys.min()), int(ys.max())
    cx = (x_min + x_max) / 2.0
    cy = (y_min + y_max) / 2.0
    base_span = max(float(x_max - x_min), float(y_max - y_min), 1.0)
    span = base_span * (1.0 + 2.0 * args.padding_ratio)
    x0 = cx - span / 2.0
    y0 = cy - span / 2.0

    def normalize(pt: Sequence[float]) -> List[float]:
        return [
            round((float(pt[0]) - x0) * 100.0 / span, 2),
            round((float(pt[1]) - y0) * 100.0 / span, 2),
        ]

    accent_polys: List[List[List[float]]] = []
    if has_accent and np.any(accent_mask):
        dilated = cv2.dilate(accent_mask, np.ones((5, 5), np.uint8))
        cnts_a, _ = cv2.findContours(dilated, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        for cnt in sorted(cnts_a, key=cv2.contourArea, reverse=True):
            if cv2.contourArea(cnt) >= args.min_area:
                approx = cv2.approxPolyDP(cnt, args.epsilon, True).reshape(-1, 2)
                accent_polys.append([normalize(p) for p in approx])

    cnts_ink, _ = cv2.findContours(ink_mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    ink_polys: List[List[List[float]]] = []
    for cnt in cnts_ink:
        if cv2.contourArea(cnt) >= args.min_area:
            approx = cv2.approxPolyDP(cnt, args.epsilon, True).reshape(-1, 2)
            ink_polys.append([normalize(p) for p in approx])

    if not ink_polys and not accent_polys:
        raise RuntimeError("No polygons survived --min-area filter.")

    ink_d = " ".join(_poly_to_svg_d(poly) for poly in ink_polys)
    ink_flats = [[coord for pt in poly for coord in pt] for poly in ink_polys]

    ts_lines = [
        f"// Pure server & client safe vector geometry generated by scripts/partner_brand_kit.py (viewBox 0 0 100 100)",
        f'export const {prefix}_INK_COLOR = "{args.ink_color}"',
    ]
    if accent_polys:
        accent_d = " ".join(_poly_to_svg_d(poly) for poly in accent_polys)
        accent_flats = [[coord for pt in poly for coord in pt] for poly in accent_polys]
        ts_lines.append(f'export const {prefix}_ACCENT_COLOR = "{args.accent_color}"')
        ts_lines.append("")
        ts_lines.append(f'export const {prefix}_ACCENT_PATH = "{accent_d}"')
        ts_lines.append(
            f"export const {prefix}_ACCENT_POLYGONS: readonly (readonly number[])[] = "
            f"{json.dumps(accent_flats, separators=(',', ':'))}"
        )

    ts_lines.extend(
        [
            "",
            f'export const {prefix}_INK_PATH = "{ink_d}"',
            "",
            f"export const {prefix}_INK_POLYGONS: readonly (readonly number[])[] = "
            f"{json.dumps(ink_flats, separators=(',', ':'))}",
            "",
        ]
    )

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text("\n".join(ts_lines), encoding="utf-8")
    print(
        f"Vectorized {input_path.name} -> {output_path} "
        f"(ink_polys={len(ink_polys)}, accent_polys={len(accent_polys)}, "
        f"bytes={output_path.stat().st_size})"
    )

    if args.preview:
        _render_vector_preview(
            Path(args.preview).resolve(),
            bgr,
            x0,
            y0,
            span,
            accent_polys,
            ink_polys,
            args.accent_color,
            args.ink_color,
        )

    return 0


def _hex_to_bgr(color: str) -> Tuple[int, int, int]:
    clean = color.lstrip("#")
    if len(clean) != 6:
        return (24, 27, 28)
    r, g, b = int(clean[0:2], 16), int(clean[2:4], 16), int(clean[4:6], 16)
    return (b, g, r)


def _render_vector_preview(
    preview_path: Path,
    bgr,
    x0: float,
    y0: float,
    span: float,
    accent_polys: Sequence[Sequence[Sequence[float]]],
    ink_polys: Sequence[Sequence[Sequence[float]]],
    accent_hex: str,
    ink_hex: str,
) -> None:
    import cv2
    import numpy as np

    canvas_size = 512
    # Left: original crop; Right: vectorized render on Tabiji Washi (#F6F5EE -> BGR 238,245,246)
    out = np.full((canvas_size, canvas_size * 2, 3), (238, 245, 246), dtype=np.uint8)

    h, w = bgr.shape[:2]
    src_x0 = max(0, int(round(x0)))
    src_y0 = max(0, int(round(y0)))
    src_x1 = min(w, int(round(x0 + span)))
    src_y1 = min(h, int(round(y0 + span)))
    crop = bgr[src_y0:src_y1, src_x0:src_x1]
    if crop.size > 0:
        out[:, :canvas_size] = cv2.resize(crop, (canvas_size, canvas_size), interpolation=cv2.INTER_AREA)

    right = out[:, canvas_size:]
    scale = canvas_size / 100.0
    if accent_polys:
        accent_bgr = _hex_to_bgr(accent_hex)
        for poly in accent_polys:
            pts = np.array([[int(round(p[0] * scale)), int(round(p[1] * scale))] for p in poly], dtype=np.int32)
            cv2.fillPoly(right, [pts], accent_bgr, lineType=cv2.LINE_AA)

    if ink_polys:
        # Even-odd fill via XOR parity mask
        parity = np.zeros((canvas_size, canvas_size), dtype=np.uint8)
        for poly in ink_polys:
            layer = np.zeros_like(parity)
            pts = np.array([[int(round(p[0] * scale)), int(round(p[1] * scale))] for p in poly], dtype=np.int32)
            cv2.fillPoly(layer, [pts], 255)
            parity = cv2.bitwise_xor(parity, layer)
        right[parity > 0] = _hex_to_bgr(ink_hex)

    preview_path.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(preview_path), out)
    print(f"Saved side-by-side vector preview -> {preview_path}")


def cmd_rounded_favicon(args: argparse.Namespace) -> int:
    try:
        from PIL import Image, ImageDraw
    except ImportError as exc:
        sys.stderr.write(f"Missing dependency ({exc}). Install Pillow in your active venv.\n")
        return 1

    input_path = Path(args.input).resolve()
    output_path = Path(args.output).resolve()
    sizes = _parse_sizes(args.sizes)
    supersample = max(1, min(8, int(args.supersample)))
    radius_ratio = float(args.radius_ratio)
    if not (0.0 <= radius_ratio <= 0.5):
        raise ValueError("--radius-ratio must be between 0.0 and 0.5")

    src = Image.open(input_path).convert("RGBA")
    work_size = max(sizes) * supersample
    scaled = src.resize((work_size, work_size), Image.Resampling.LANCZOS)

    mask = Image.new("L", (work_size, work_size), 0)
    draw = ImageDraw.Draw(mask)
    radius = int(round(work_size * radius_ratio))
    draw.rounded_rectangle([(0, 0), (work_size - 1, work_size - 1)], radius=radius, fill=255)

    # Preserve any existing transparency while rounding the outer boundary
    combined_alpha = Image.new("L", (work_size, work_size), 0)
    src_alpha = scaled.getchannel("A")
    combined_alpha.paste(src_alpha, (0, 0), mask)
    rounded_hi = scaled.copy()
    rounded_hi.putalpha(combined_alpha)

    max_size = max(sizes)
    master = rounded_hi.resize((max_size, max_size), Image.Resampling.LANCZOS)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    master.save(output_path, format="ICO", sizes=[(s, s) for s in sizes])
    print(
        f"Generated rounded favicon {output_path} "
        f"(sizes={sizes}, radius_ratio={radius_ratio}, supersample={supersample}x, "
        f"bytes={output_path.stat().st_size})"
    )

    if args.preview:
        preview_path = Path(args.preview).resolve()
        sheet = Image.new("RGBA", (320, 140), (242, 244, 247, 255))
        draw_sheet = ImageDraw.Draw(sheet)
        # Simulated light & dark browser tab strips
        draw_sheet.rectangle([(0, 0), (160, 140)], fill=(238, 241, 245, 255))
        draw_sheet.rectangle([(160, 0), (320, 140)], fill=(32, 33, 36, 255))
        icon_64 = rounded_hi.resize((64, 64), Image.Resampling.LANCZOS)
        icon_32 = rounded_hi.resize((32, 32), Image.Resampling.LANCZOS)
        sheet.alpha_composite(icon_64, (24, 38))
        sheet.alpha_composite(icon_32, (104, 54))
        sheet.alpha_composite(icon_64, (184, 38))
        sheet.alpha_composite(icon_32, (264, 54))
        preview_path.parent.mkdir(parents=True, exist_ok=True)
        sheet.save(preview_path)
        print(f"Saved light/dark tab favicon preview -> {preview_path}")

    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Tabiji Partner Brand Asset Kit (Vector Logo Tracer & Rounded Favicon Generator)"
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_vec = sub.add_parser(
        "vectorize",
        help="Trace a clean raster logo into a zero-public-bloat TypeScript vector data module",
    )
    p_vec.add_argument("--input", required=True, help="Source PNG/JPG logo path")
    p_vec.add_argument("--output", required=True, help="Destination .ts file path")
    p_vec.add_argument("--prefix", required=True, help="Exported constant prefix (e.g. FUMU)")
    p_vec.add_argument("--ink-color", default="#1C1B18", help="Primary stroke/ink hex color")
    p_vec.add_argument("--ink-threshold", type=int, default=115, help="Grayscale threshold for dark ink (0-255)")
    p_vec.add_argument("--accent-color", default="#FA8301", help="Optional accent fill hex color")
    p_vec.add_argument(
        "--accent-rgb",
        default="",
        help="Optional RGB mask bounds 'min_r,min_g,max_g,max_b' (e.g. '170,55,190,75' for orange sun)",
    )
    p_vec.add_argument("--epsilon", type=float, default=1.35, help="cv2.approxPolyDP simplification epsilon")
    p_vec.add_argument("--min-area", type=float, default=120.0, help="Minimum contour pixel area to retain")
    p_vec.add_argument("--padding-ratio", type=float, default=0.03, help="Square crop padding ratio around emblem")
    p_vec.add_argument("--preview", default="", help="Optional side-by-side comparison PNG path")
    p_vec.set_defaults(func=cmd_vectorize)

    p_ico = sub.add_parser(
        "rounded-favicon",
        help="Generate a 4x supersampled rounded-corner multi-resolution favicon.ico",
    )
    p_ico.add_argument("--input", required=True, help="Source square master icon PNG")
    p_ico.add_argument("--output", required=True, help="Destination .ico path (e.g. frontend/app/favicon.ico)")
    p_ico.add_argument("--radius-ratio", type=float, default=0.22, help="Corner radius ratio (0.0-0.5)")
    p_ico.add_argument("--supersample", type=int, default=4, help="Supersampling factor (default 4x)")
    p_ico.add_argument("--sizes", default="16,24,32,48,64,128,256", help="Comma-separated ICO icon sizes")
    p_ico.add_argument("--preview", default="", help="Optional light/dark browser tab preview PNG path")
    p_ico.set_defaults(func=cmd_rounded_favicon)

    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    sys.exit(main())
