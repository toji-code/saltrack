---
name: enterprise-payroll-ui
description: SalTrack enterprise payroll shell, multi-page sidebar IA, tabular-nums currency alignment, Light/Dark/High-Contrast themes, A4/A5/80mm payslips, and en/hi i18n.
---

# Enterprise Payroll UI Skill

Use this skill when modifying `src/App.tsx`, `src/index.css`, `src/lib/navigation.ts`, `src/lib/i18n.ts`, `src/views/**`, or `src/components/**`.

## Design & Layout Tokens (`src/index.css`)
- **Shell:** Full-width `h-14` dark top utility bar (`--bg-topbar: #0b0c0e` in Light mode) + crisp light collapsible left sidebar rail (`--bg-sidebar: #f8f9fa`, `w-60` / `w-16`) + soft off-white canvas (`--bg-app: #f4f5f7`) + hairline borders (`--border-color: #e5e7eb`).
- **Themes:** Always verify readability with CSS variables across **Light**, **Dark**, and **High-Contrast** (`[data-theme="..."]`).
- **Typography:** Enforce `font-mono tabular-nums` on every currency, quantity, rate, KPI figure, and chart tooltip readout.

## Multi-Page IA & Personalization
- Keep every route in `NAV_ITEMS` (`src/lib/navigation.ts`) mapped 1-to-1 in `ROUTE_VIEW_MAP` (`src/App.tsx`) with `data-testid="page-<route>"`.
- Preserve `window.location.hash` sync, legacy aliases (`#/worklog`, `#/ledger`), RBAC filtering (`isRouteAllowedForRole`), breadcrumbs, and `NavigationPreferencesCard` customization (label overrides, ordering, visibility with core safety pages locked).

## Exports, Charts & Localization
- **Charts (`src/components/charts/`):** Zero heavy chart library dependencies. Use `ratioPercent()` from `chartScale.ts` strictly for SVG/CSS geometry — never for displayed monetary labels.
- **Payslips & ESS:** Maintain **A4**, **A5**, and **80mm Thermal Receipt** layouts (`PayslipPreviewModal.tsx`, `src/utils/export.ts`), offline self-contained HTML employee statements (`buildEmployeeStatementHtml`), and zero-cost `wa.me` deep links.
- **i18n:** Add new navigation/UI labels to both `src/lib/i18n.ts` (`en`) and `src/lib/locales/hi.ts` (`hi`).
- **E2E Sync:** Update `e2e/smoke.spec.ts` whenever renaming routes, headings, or `data-testid` attributes.
