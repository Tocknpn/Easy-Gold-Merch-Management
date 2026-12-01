# Inventory Decision Report — Design

## Intent

Turn Stock Analytics into the daily decision surface for Warehouse and Admin users. It must answer: what needs attention, when stock may run out, what demand is changing, and where money is tied up.

## Goals

- Prioritize operational action over decorative visualisation.
- Use only data already available in the client: SKU balances, unit costs, thresholds, transactions, tickets, department, warehouse and selected period.
- Make all calculations explainable and drill-down-friendly.
- Preserve existing warehouse scope and date filters.

## Non-goals

- Do not create purchasing orders or mutate stock from this page.
- Do not claim supplier lead times, reorder quantities, or stock aging when the data cannot support them.
- Do not replace the product's established navigation, authentication or stock-management workflow.

## Chosen approach

An action-first report rather than an executive-only summary or a new control-tower subsystem. It addresses the daily warehouse task immediately while allowing the existing Manage Stock and Request views to remain the action destinations.

## Page structure

1. **Header and filters** — warehouse (All/MKT/CS, role-aware), date range, and an explicit period comparison note.
2. **Attention summary** — four compact measures: Critical (at/below zero), Below threshold, Stock value at risk, and stock-out value versus the equal prior period. Each measure explains what it counts.
3. **Reorder / attention queue** — the primary report. Rows are ranked: critical, below threshold, then lowest days of cover. Columns: SKU, on hand, threshold, average daily issue, days of cover, value on hand, status and recommended action. A row with no selected-period usage reports `No recent usage`, never a fictitious days-cover number.
4. **Demand and depletion** — a time-series of stock-out value by day/week, plus a compact ranking of the fastest-moving SKUs. The visual answers whether demand is rising, falling or concentrated.
5. **Request-demand heatmap** — department by week/day, based on reportable issued stock. It exposes recurring departments and demand spikes; a text/table fallback preserves the information without colour alone.
6. **Capital tied in stock** — horizontal ranked bar of inventory value concentration (top SKUs plus Other), followed by a slow/no-recent-usage list. This replaces the SKU pie chart.
7. **Narrated insights** — a small evidence-backed summary of the highest-risk SKU, largest demand driver, and stock-value concentration. Each statement is derived from the visible numbers and remains silent when the dataset is insufficient.

## Definitions

- **On hand:** closing quantity as of the selected end date.
- **Threshold:** SKU `lowStockThreshold`.
- **Critical:** on hand <= 0.
- **Below threshold:** on hand > 0 and on hand <= threshold. SKUs with threshold <= 0 are excluded from this label.
- **Average daily issue:** total reportable stock-out quantity over the selected inclusive days divided by day count.
- **Days of cover:** on hand / average daily issue, displayed to one decimal. Omit when average daily issue is zero.
- **Stock value at risk:** total current value of critical/below-threshold SKUs; it is a value-exposure measure, not a purchasing recommendation.
- **Slow/no recent usage:** positive on-hand SKUs without reportable stock-out in the selected date range.

## Visual and interaction direction

- Maintain the established blue, white and slate interface; semantic amber means watch, red means critical and green means healthy. Meaning is always also conveyed in text/iconography.
- Use a dense, readable table as the report’s centre of gravity; charts supply trend and composition context only.
- Avoid pie charts, truncation-only labels, uppercase-heavy decoration, and identical metric-card grids.
- Use familiar filters, sortable/ranked data and visible empty states. At narrow widths, the queue becomes horizontally scrollable with its SKU/status columns retained.
- Tooltips include value, period and definition; charts have tabular textual equivalents.

## Important states

- No transactions in range: show stock-health results and a clear no-demand state rather than an empty report.
- No SKU has a threshold: state that replenishment risk cannot be assessed and point to SKU Setup.
- Missing unit cost: calculate quantities but label value as unavailable, rather than presenting zero as a known value.
- Selected range is a single day or dates are reversed: normalize/reject safely and preserve a valid comparison window.

## Acceptance checks

- A warehouse user sees only MKT scope; admin can switch All/MKT/CS.
- A SKU at zero stock appears first in the attention queue and is labelled Critical.
- A SKU with stock <= a positive threshold appears as Below threshold.
- A SKU with no issues in the selected range is not assigned days of cover.
- The demand trend totals match the selected-range stock-out value.
- Every chart’s conclusion is understandable from nearby labels/table data, without relying on colour.
