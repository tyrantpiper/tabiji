import type { PartnerLanguage } from "./types"

const TAIPEI_TIMEZONE = "Asia/Taipei"

const TAIPEI_PARTS_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: TAIPEI_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
})

export interface TaipeiDateTimeParts {
  year: string
  month: string
  day: string
  hour: string
  minute: string
  second: string
}

export function getTaipeiDateTimeParts(date: Date): TaipeiDateTimeParts {
  const parts = TAIPEI_PARTS_FORMATTER.formatToParts(date)
  const map: Record<string, string> = {}
  for (const part of parts) {
    if (part.type !== "literal") {
      map[part.type] = part.value
    }
  }
  const rawHour = map.hour ?? "00"
  return {
    year: map.year ?? "2026",
    month: map.month ?? "01",
    day: map.day ?? "01",
    hour: rawHour === "24" ? "00" : rawHour,
    minute: map.minute ?? "00",
    second: map.second ?? "00",
  }
}

export function formatTaipeiCounterClock(
  date: Date,
  language: PartnerLanguage
): string {
  const { year, month, day, hour, minute, second } =
    getTaipeiDateTimeParts(date)
  return language === "en"
    ? `${year}-${month}-${day} ${hour}:${minute}:${second}`
    : `${year}/${month}/${day} ${hour}:${minute}:${second}`
}

export function formatTaipeiShortTime(date: Date): string {
  const { hour, minute } = getTaipeiDateTimeParts(date)
  return `${hour}:${minute}`
}

export function formatTaipeiCardDate(date: Date): string {
  const { year, month, day } = getTaipeiDateTimeParts(date)
  return `${year}.${month}.${day}`
}
