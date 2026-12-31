---
name: "ui-optimize"
description: "Tabidachi UI component architecture, Tailwind v4 dark mode, PWA touch/a11y audit, and Dry-Run structural refactoring gateway."
version: "2.1.0"
triggers:
  - "/ui-optimize"
  - "/component"
  - "UI 優化"
  - "樣式優化"
  - "建立組件"
  - "元件建立"
  - "重構"
  - "refactor"
  - "dark mode"
  - "深色模式"
  - "PWA 審核"
---

# UI Optimization, Component Architecture & PWA Audit (/ui-optimize)

> **Principle**: Dry-Run First, Apply Later. Zero CSS, Dark Mode, WebKit, or Accessibility Regression.
> **Templates**: Load `references/TEMPLATES.md` on demand when scaffolding new UI components.

---

## 🏛️ Tabidachi UI Gold Standards
1. **Tailwind CSS v4 & Dark Mode**: Always pair light utilities with `dark:` equivalents (`bg-white dark:bg-slate-900`, `text-slate-900 dark:text-slate-100`, `border-slate-200 dark:border-slate-800`).
2. **Accessibility & Touch Targets**: Minimum interactive touch target `44px x 44px` (`min-h-11 min-w-11`), focus rings (`focus-visible:ring-2 focus-visible:ring-primary`), and Radix ARIA semantics (`DialogDescription`, `aria-label`).
3. **Motion & CSS Performance**: Use `framer-motion` with `whileTap={{ scale: 0.98 }}`, respect `prefers-reduced-motion`, preserve `overscroll-behavior`, and avoid heavy reflows.
4. **i18n Compliance**: Zero hardcoded zh-TW/en UI copy; consume translation dictionaries in `frontend/lib/i18n/`.
5. **WebKit Text-Node Isolation**: Inside `flex items-center` alongside Badge/Button siblings (`shrink-0`), wrap truncating text in `<span className="truncate">`.
6. **Decoupled Button DOM**: Never nest `<button>` inside `<button>`; keep card action controls as sibling nodes.
7. **WebGL Canvas Hardware Compositing**: Floating draggable overlays over MapLibre MUST use `transform-gpu` with dynamic `willChange: isDragging ? "right, bottom" : "auto"`.
8. **Virtuoso Deep-Link Addressing**: Never call `document.getElementById(...).scrollIntoView()` on virtualized lists; reset conflicting UI filters and invoke `virtuosoRef.current.scrollToIndex(...)`.
9. **IME Composition Guard**: Multi-line inputs MUST guard `if (e.nativeEvent.isComposing) return` in `onKeyDown` to protect CJK input composition.

---

## 🎨 Dark Mode Token Reference

| Element | Light Mode | Dark Mode |
| :--- | :--- | :--- |
| **Surface / Card** | `bg-white` | `dark:bg-slate-900` / `dark:bg-slate-800` |
| **Subtle Canvas** | `bg-slate-50` / `bg-stone-50` | `dark:bg-slate-950` / `dark:bg-slate-900` |
| **Primary Text** | `text-slate-900` | `dark:text-slate-50` |
| **Secondary Text** | `text-slate-600` / `text-slate-500` | `dark:text-slate-400` |
| **Border / Divider** | `border-slate-200` / `border-stone-200` | `dark:border-slate-800` |
| **Input Surface** | `bg-slate-50 border-slate-200` | `dark:bg-slate-800 dark:border-slate-700` |
| **Highlight / Brand** | `bg-amber-50 text-amber-900` | `dark:bg-amber-950/40 dark:text-amber-300` |

---

## 🔄 Execution Workflow

### Phase 1: PWA & Dark Mode Audit (Windows PowerShell 5.1 / AST-Grep)
Inspect target files for missing `dark:` variants, sub-44px buttons (`h-8`/`h-9` without `min-h-11`), low-contrast borders (`border-slate-100`), or nested buttons using `ast_grep_search` or PowerShell `Select-String`:
```powershell
Get-ChildItem frontend\components -Recurse -Filter "*.tsx" | Select-String -Pattern "bg-white" | Where-Object { $_.Line -notmatch "dark:" }
```

### Phase 2: Dry-Run Refactor Plan
- For refactors touching > 3 files or public component props, present a concise before/after impact plan and obtain user confirmation before editing.
- For new components (`PascalCase`, placed in `frontend/components/ui/` or `frontend/components/views/`), load `references/TEMPLATES.md` on demand and import `cn` from `@/lib/utils`.

### Phase 3: Static & Test Verification Gate
```powershell
Push-Location frontend
npx tsc --noEmit; if ($LASTEXITCODE -ne 0) { Pop-Location; exit 1 }
npm run lint; if ($LASTEXITCODE -ne 0) { Pop-Location; exit 1 }
npx vitest run; if ($LASTEXITCODE -ne 0) { Pop-Location; exit 1 }
Pop-Location
```
