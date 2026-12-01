# Inventory Decision Report Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace decorative Stock Analytics charts with an actionable, evidence-backed inventory decision report.

**Architecture:** Keep aggregation pure and client-side in `stockAnalytics.ts`, extending the existing DataContext inputs. Render a compact decision report in `StockAnalyticsPage.tsx` with Recharts only for trend/composition views and tables as the accessible primary evidence.

**Tech Stack:** React 18, TypeScript, Tailwind CSS, Recharts, Lucide.

**Spec:** `docs/superpowers/specs/2026-12-01-inventory-decision-report-design.md`

## Global Constraints

- Preserve existing MKT/CS role filtering, date controls, data sources and stock-movement semantics.
- No new dependency, API call or stock mutation.
- All risk statuses must also have text, not colour alone.
- Do not infer supplier lead time, reorder quantity or aging from unavailable data.

## Review Focus

- A zero or missing threshold must not mark all SKUs as low stock.
- A zero-demand SKU must not show Infinity/0 days cover or be described as safe.
- Cancelled/reversed ticket movements must remain excluded through `reportableTransactions`.
- Missing unit costs must not silently become trusted monetary values.
- Long Lao SKU names and mobile widths must not obscure the actionable columns.

### Task 1: Add decision-report aggregations

**Files:**
- Modify: `src/lib/stockAnalytics.ts`
- Create: `src/lib/stockAnalytics.test.ts`

**Interfaces:**
- Produces `inventoryHealthReport(args)` with counts, ranked attention rows, slow-stock rows, and evidence text inputs.
- Produces `stockOutTrend(args)` grouped by an explicit day/week bucket.
- Produces `departmentDemandMatrix(args)` for a heatmap plus textual table fallback.

- [ ] Write failing tests for critical/below-threshold classification, no-recent-usage days cover, missing cost, and reportable transaction filtering.
- [ ] Implement the exported aggregation interfaces using `closingQtyAsOf`, `flowOf`, and `reportableTransactions`.
- [ ] Run the focused tests and TypeScript check.

### Task 2: Build the action-first report surface

**Files:**
- Modify: `src/pages/StockAnalyticsPage.tsx`

**Interfaces:**
- Consumes Task 1 report, trend and matrix results.
- Retains current `Wh`, `from`, `to`, loading and error behavior.

- [ ] Replace the current stock-value pie and department pie with attention summary, reorder queue, trend, department heatmap/table and stock-value concentration ranking.
- [ ] Add plain-language calculated insights with valid empty/unknown states.
- [ ] Add tooltip and visually-hidden/table alternatives for chart data; preserve keyboard-visible controls.
- [ ] Run `npm run typecheck` and `npm run build`.

### Task 3: Verify visual behavior and finish

**Files:**
- Modify as required by desktop/mobile inspection.

- [ ] Run the app and capture desktop and mobile report states with populated data, no-transactions range, and long SKU names.
- [ ] Correct material clipping, contrast, misleading copy or status ambiguity in one batch.
- [ ] Run `npm run typecheck`, `npm run build`, and the Impeccable detector once on changed UI files.
