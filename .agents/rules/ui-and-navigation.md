---
trigger: glob
globs: "src/views/**,src/components/**,src/App.tsx"
---

# UI, Navigation & Accessibility Rules

- **1-to-1 Dedicated Sidebar Routes:** Every item in `NAV_ITEMS` (`src/lib/navigation.ts`) must map to its own distinct view inside `ROUTE_VIEW_MAP` (`src/App.tsx`) wrapped with `data-testid="page-<route>"`, synced with `window.location.hash` and guarded by `isRouteAllowedForRole()`.
- **Enterprise Payroll Design Tokens:** Use CSS variables from `src/index.css` (`--bg-topbar`, `--bg-app`, `--bg-surface`, `--bg-sidebar`, `--border-color`, `--accent`). Ensure every view remains readable across **Light**, **Dark**, and **High-Contrast** themes.
- **Tabular Numerals:** Apply `font-mono tabular-nums` to all currency, quantity, rate, count, and chart readouts.
- **i18n & Legal:** Route navigation and core UI labels through `t(...)` (`src/lib/i18n.ts`, supporting `en` and `hi`). Never remove the non-tax-filing disclaimer or `/privacy` and `/terms` links.
- **Exports & Print:** Preserve A4, A5, and 80mm thermal payslip layouts (`src/utils/export.ts`, `PayslipPreviewModal.tsx`) and zero-cost `wa.me` share links.
