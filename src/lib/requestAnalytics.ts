import type { SKU, TicketWithItems, TicketType } from './types';
import { shiftDay, vientianeDay } from './utils';
import { priorPeriod } from './stockAnalytics';

export interface DemandItem {
  id: string; name: string; unit: string; current: number; previous: number;
  qty: number; value: number; teams: Record<string, number>;
}
export function requestAnalytics(tickets: TicketWithItems[], skus: SKU[], from: string, to: string, type: TicketType | 'all') {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  if (!Number.isFinite(days) || days < 1 || days > 3660) return null;
  const prior = priorPeriod(from, to);
  const step = days > 180 ? 30 : days > 45 ? 7 : 1;
  const trend = Array.from({ length: Math.ceil(days / step) }, (_, i) => ({ date: shiftDay(from, i * step), current: 0, previous: 0 }));
  const items = new Map<string, DemandItem>();
  const teams = new Map<string, { name: string; requests: number; value: number }>();
  const masters = new Map(skus.map(s => [s.id, s]));
  let current = 0, previous = 0, unpriced = 0, undated = 0;
  for (const t of tickets) {
    if (['rejected', 'recalled'].includes(t.status) || (type !== 'all' && t.type !== type)) continue;
    const date = vientianeDay(t.createdAt);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { undated++; continue; }
    const now = date >= from && date <= to;
    if (!now && !(date >= prior.from && date <= prior.to)) continue;
    const bucket = Math.floor((Date.parse(date) - Date.parse(now ? from : prior.from)) / 86400000 / step);
    trend[bucket][now ? 'current' : 'previous']++;
    if (now) current++; else previous++;
    const team = t.department?.trim() || 'Unassigned';
    const department = teams.get(team) || { name: team, requests: 0, value: 0 };
    if (now) department.requests++;
    const seen = new Set<string>();
    for (const line of t.items) {
      const id = line.skuId || line.skuName;
      const sku = masters.get(id);
      const qty = Math.max(0, Number(line.qtyRequested) || 0);
      if (!qty) continue;
      const row = items.get(id) || { id, name: line.skuName || sku?.name || id, unit: line.unit || sku?.unit || '', current: 0, previous: 0, qty: 0, value: 0, teams: {} };
      if (!seen.has(id)) {
        row[now ? 'current' : 'previous']++;
        if (now) row.teams[team] = (row.teams[team] || 0) + 1;
      }
      seen.add(id);
      if (now) {
        row.qty += qty;
        if (sku && sku.costPerUnit > 0) { row.value += qty * sku.costPerUnit; department.value += qty * sku.costPerUnit; }
        else unpriced++;
      }
      items.set(id, row);
    }
    if (now) teams.set(team, department);
  }
  return { current, previous, prior, step, trend, unpriced, undated,
    teams: [...teams.values()].sort((a, b) => b.requests - a.requests || a.name.localeCompare(b.name)),
    items: [...items.values()].sort((a,b) => Math.max(b.current,b.previous) - Math.max(a.current,a.previous) || a.name.localeCompare(b.name)),
  };
}
