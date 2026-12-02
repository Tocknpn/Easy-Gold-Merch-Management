# Visual stock and request analytics

Supersedes the December 1 attention-queue design following the user's feedback and approval on December 2.

## Delivered direction

Retain the app's blue operating interface. Remove the attention queue, risk cards and narrative insight cards. Lead with visual analysis; tables are collapsed chart evidence except for the numeric heatmap.

Six visualizations:
1. Team contribution donut, switchable between ticket count and requested value, with explicit percentages.
2. Request trend with zero-filled dates and equal-length preceding period; daily / 7-day / 30-day buckets by range.
3. Item-by-team heatmap using request frequency, a shared colour scale, exact cell counts, search and top-12/all-items control.
4. Grouped item bars comparing current and preceding request frequency, ranked by the larger period count.
5. Stock value donut with top six plus Other; All/MKT/CS selector affects stock charts only.
6. Scatter plot of requested value versus inventory value; tooltip and accessible data show quantities and units.

## Metric boundaries

Request tickets originate against MKT stock. CS transfers and borrow requests have explicit type filters; default is item requests. Request dates are creation dates in Laos time. Rejected/recalled tickets do not count; pending tickets are demand, not fulfillment. Each ticket counts once per item. Department names are preserved from tickets.

Requested value uses requested quantities and current MKT costs. Stock balances use the existing reporting cut-off helper with independently indexed warehouse ledgers. Unknown/zero costs are not presented as known value and their coverage counts are disclosed. Negative balances are retained in totals and scatter; donuts include positive values only.

No purchasing advice, automatic dead-stock classification, stock writes, deployment or new dependencies.

## Verification

Regression script: `npx tsx scripts/request-analytics-test.ts`.
Local browser checks: `node scripts/verify-stock-analytics.mjs` against port 8091 with the app's demo dataset and connected backend disabled in that browser only. Screenshots in `.impeccable/review/`.
Build and type checking required. Desktop 1440 and mobile 390 inspected; empty and invalid date ranges exercised.
