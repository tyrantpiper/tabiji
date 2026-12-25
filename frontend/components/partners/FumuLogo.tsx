"use client"

import React from "react"
import {
  FUMU_INK_COLOR,
  FUMU_INK_PATH,
  FUMU_INK_POLYGONS,
  FUMU_SUN_COLOR,
  FUMU_SUN_COORDS,
  FUMU_SUN_PATH,
} from "@/lib/partners/fumu-logo-data"

interface FumuLogoProps {
  className?: string
  decorative?: boolean
  label?: string
}

export function FumuLogo({
  className = "h-8 w-8",
  decorative = true,
  label = "Fumu Coffee",
}: FumuLogoProps) {
  return (
    <svg
      viewBox="0 0 100 100"
      className={className}
      fill="none"
      aria-hidden={decorative ? "true" : undefined}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : label}
    >
      <path d={FUMU_SUN_PATH} fill={FUMU_SUN_COLOR} />
      <path d={FUMU_INK_PATH} fill={FUMU_INK_COLOR} fillRule="evenodd" />
    </svg>
  )
}

function traceFlatPolygon(
  ctx: CanvasRenderingContext2D,
  coords: readonly number[],
  x: number,
  y: number,
  scale: number
) {
  if (coords.length < 6) return
  ctx.moveTo(x + coords[0] * scale, y + coords[1] * scale)
  for (let i = 2; i < coords.length; i += 2) {
    ctx.lineTo(x + coords[i] * scale, y + coords[i + 1] * scale)
  }
  if (typeof ctx.closePath === "function") {
    ctx.closePath()
  }
}

/**
 * Draws the official Fumu Coffee emblem synchronously onto a 2D Canvas (zero external image CORS taint,
 * defensive against minimal headless/jsdom Canvas mocks).
 */
export function drawFumuLogoOnCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number
) {
  const scale = size / 100
  if (typeof ctx.fill !== "function") {
    ctx.strokeStyle = FUMU_INK_COLOR
    ctx.lineWidth = 1.5
    ctx.strokeRect(x, y, size, size)
    return
  }

  ctx.fillStyle = FUMU_SUN_COLOR
  ctx.beginPath()
  traceFlatPolygon(ctx, FUMU_SUN_COORDS, x, y, scale)
  ctx.fill()

  ctx.fillStyle = FUMU_INK_COLOR
  ctx.beginPath()
  for (const poly of FUMU_INK_POLYGONS) {
    traceFlatPolygon(ctx, poly, x, y, scale)
  }
  ctx.fill("evenodd")
}
