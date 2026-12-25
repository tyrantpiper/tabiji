import { describe, it, expect, vi } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { runAsyncTask, runAsyncResult } from "@/lib/async-utils"

const require = createRequire(import.meta.url)
const babel = require("@babel/core") as {
  transformSync: (
    code: string,
    opts: Record<string, unknown>
  ) => { code?: string | null } | null
}
const reactCompilerPlugin = require("babel-plugin-react-compiler")

interface CompilerEvent {
  kind: string
  fnName?: string | null
  detail?: {
    category?: string
    reason?: string
    loc?: { start?: { line?: number } }
  }
}

function compileWithReactCompiler(relPath: string) {
  const frontendRoot = path.resolve(__dirname, "..")
  const fullPath = path.join(frontendRoot, relPath)
  const source = fs.readFileSync(fullPath, "utf-8")
  const okFns: string[] = []
  const errors: Array<{ kind: string; category?: string; reason?: string; line?: number }> = []

  const result = babel.transformSync(source, {
    filename: fullPath,
    parserOpts: { plugins: ["typescript", "jsx"] },
    plugins: [
      [
        reactCompilerPlugin,
        {
          logger: {
            logEvent(_filename: string | null, event: CompilerEvent) {
              if (event.kind === "CompileSuccess") {
                okFns.push(event.fnName || "<anonymous>")
              } else if (
                event.kind === "CompileError" ||
                event.kind === "CompileDiagnostic" ||
                event.kind === "PipelineError"
              ) {
                errors.push({
                  kind: event.kind,
                  category: event.detail?.category,
                  reason: event.detail?.reason,
                  line: event.detail?.loc?.start?.line,
                })
              }
            },
          },
        },
      ],
    ],
    babelrc: false,
    configFile: false,
  })

  return { okFns, errors, transformed: Boolean(result?.code) }
}

describe("Slice A3: React Compiler 1.0 Core Components & Baselines Sentinel", () => {
  const TARGETS: Array<{ relPath: string; expectedFns: string[] }> = [
    // 4 Newly Unlocked Heavy Core Components
    {
      relPath: "components/itinerary/EditableDailyChecklist.tsx",
      expectedFns: ["EditableDailyChecklist"],
    },
    {
      relPath: "components/itinerary/EditableDailyTips.tsx",
      expectedFns: ["IconPicker", "CurrencyPillSelector", "PrivacyTogglePill", "EditableDailyTips"],
    },
    {
      relPath: "components/chat-widget.tsx",
      expectedFns: ["ChatWidget"],
    },
    {
      relPath: "components/views/itinerary-view.tsx",
      expectedFns: ["ItineraryView"],
    },
    // 4 Existing Clean Holiday/UI Baselines
    {
      relPath: "components/itinerary/CalendarRangeSheet.tsx",
      expectedFns: ["CalendarRangeSheet"],
    },
    {
      relPath: "components/itinerary/ItineraryHeader.tsx",
      expectedFns: ["ItineraryHeader"],
    },
    {
      relPath: "components/itinerary/TripMasterOverview.tsx",
      expectedFns: ["TripMasterOverview"],
    },
    {
      relPath: "lib/hooks/useTripHolidays.ts",
      expectedFns: ["useTripHolidays"],
    },
  ]

  for (const target of TARGETS) {
    it(`compiles ${target.relPath} with zero React Compiler bailouts`, () => {
      const { okFns, errors, transformed } = compileWithReactCompiler(target.relPath)
      expect(transformed).toBe(true)
      expect(errors).toEqual([])
      for (const fnName of target.expectedFns) {
        expect(okFns).toContain(fnName)
      }
      expect(okFns.length).toBeGreaterThanOrEqual(target.expectedFns.length)
    })
  }

  it("runAsyncTask & runAsyncResult preserve exact try/catch/finally semantics including async onError ordering", async () => {
    const order: string[] = []
    await runAsyncTask(
      async () => {
        order.push("fn")
        throw new Error("boom")
      },
      async () => {
        await Promise.resolve()
        order.push("onError")
      },
      () => {
        order.push("onFinally")
      }
    )
    expect(order).toEqual(["fn", "onError", "onFinally"])

    // When onError is omitted, runAsyncTask rethrows AFTER running onFinally
    const finallySpy = vi.fn()
    await expect(
      runAsyncTask(
        async () => {
          throw new Error("unhandled")
        },
        undefined,
        finallySpy
      )
    ).rejects.toThrow("unhandled")
    expect(finallySpy).toHaveBeenCalledTimes(1)

    // runAsyncResult returns resolved value on success and fallback on error while running onFinally
    const resOrder: string[] = []
    const okVal = await runAsyncResult(
      async () => 42,
      0,
      undefined,
      () => resOrder.push("okFinally")
    )
    expect(okVal).toBe(42)

    const errVal = await runAsyncResult(
      async () => {
        throw new Error("fail")
      },
      false,
      async () => {
        await Promise.resolve()
        resOrder.push("errCatch")
      },
      () => resOrder.push("errFinally")
    )
    expect(errVal).toBe(false)
    expect(resOrder).toEqual(["okFinally", "errCatch", "errFinally"])

    // Minimal utility line budget (< 35 lines)
    const asyncUtilsSrc = fs.readFileSync(path.resolve(__dirname, "..", "lib", "async-utils.ts"), "utf-8")
    expect(asyncUtilsSrc.trimEnd().split(/\r?\n/).length).toBeLessThan(35)
  })
})
