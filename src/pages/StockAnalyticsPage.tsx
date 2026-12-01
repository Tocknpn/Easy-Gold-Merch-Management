import { useMemo, useState } from 'react';
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid } from 'recharts';
import { AlertTriangle, CircleDollarSign, PackageSearch, TrendingDown } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useData } from '@/contexts/DataContext';
import { EmptyState, ErrorBanner, Spinner, StatCard } from '@/components/ui/primitives';
import { cn, fmt, money, todayStr } from '@/lib/utils';
import { reportableTransactions } from '@/lib/stockMovement';
import { inventoryAttention, stockOutTrend, stockOutValueComparison, stockRemainAsOf } from '@/lib/stockAnalytics';
import type { CS_SKU, SKU, StockTransaction } from '@/lib/types';

type Wh = 'mkt' | 'cs' | 'all';
const Panel = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="card card-pad"><h2 className="mb-2 text-base font-bold text-slate-800">{title}</h2>{children}</section>;

export function StockAnalyticsPage() {
  const { user } = useAuth(); const { skus, csSkus, transactions, csTransactions, tickets, loading, error, refresh } = useData();
  const isWarehouse = user?.role === 'warehouse'; const [wh, setWh] = useState<Wh>(isWarehouse ? 'mkt' : 'all');
  const [from, setFrom] = useState(() => todayStr().slice(0, 7) + '-01'); const [to, setTo] = useState(todayStr);
  const merged = useMemo(() => {
    if (wh === 'mkt') return { list: skus as (SKU | CS_SKU)[], tx: reportableTransactions(transactions as StockTransaction[], tickets), label: 'MKT Warehouse' };
    if (wh === 'cs') return { list: csSkus, tx: reportableTransactions(csTransactions as StockTransaction[], tickets), label: 'CS Warehouse' };
    const map = new Map<string, SKU | CS_SKU>(); [...skus, ...csSkus].forEach(s => { if (!map.has(s.id)) map.set(s.id, s); });
    return { list: [...map.values()], tx: reportableTransactions([...transactions, ...csTransactions] as StockTransaction[], tickets), label: 'MKT and CS' };
  }, [wh, skus, csSkus, transactions, csTransactions, tickets]);
  const attention = useMemo(() => inventoryAttention({ skus: merged.list, transactions: merged.tx, tickets, from, to }), [merged, tickets, from, to]);
  const trend = useMemo(() => stockOutTrend({ skus: merged.list, transactions: merged.tx, tickets, from, to }), [merged, tickets, from, to]);
  const remain = useMemo(() => stockRemainAsOf({ skus: merged.list, transactions: merged.tx, tickets, asOf: to }), [merged, tickets, to]);
  const comparison = useMemo(() => stockOutValueComparison({ skus: merged.list, transactions: merged.tx, tickets, from, to }), [merged, tickets, from, to]);
  if (loading) return <Spinner label="Loading inventory report…" />; if (error) return <ErrorBanner msg={error} retry={refresh} />;
  const critical = attention.filter(r => r.status === 'critical'), below = attention.filter(r => r.status === 'below_threshold');
  const riskValue = [...critical, ...below].reduce((n, r) => n + (r.value || 0), 0);
  const change = comparison.pctChange == null ? 'No prior-period baseline' : (comparison.pctChange >= 0 ? '+' : '') + comparison.pctChange.toFixed(1) + '% vs prior period';
  return <div className="space-y-5">
    <div><h1 className="text-xl font-bold text-slate-900">Inventory decision report</h1><p className="mt-0.5 text-sm text-slate-500">What needs attention, what demand is doing, and where stock value is tied up — {merged.label}.</p></div>
    <div className="flex flex-wrap items-end gap-2">
      {!isWarehouse && <div><label className="label">Warehouse</label><div className="inline-flex rounded-xl bg-slate-100 p-1">{(['all','mkt','cs'] as Wh[]).map(w => <button key={w} onClick={() => setWh(w)} className={cn('rounded-lg px-3 py-1.5 text-xs font-bold', wh === w ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500')}>{w === 'all' ? 'All' : w.toUpperCase()}</button>)}</div></div>}
      <div><label className="label">Date from</label><input className="input w-40" type="date" value={from} onChange={e => setFrom(e.target.value)} /></div><div><label className="label">Date to</label><input className="input w-40" type="date" value={to} onChange={e => setTo(e.target.value)} /></div>
    </div>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard label="Critical stock" value={fmt(critical.length)} sub="At or below zero on hand" icon={<AlertTriangle className="h-4.5 w-4.5" />} tone={critical.length ? 'rose' : 'blue'} />
      <StatCard label="Below threshold" value={fmt(below.length)} sub="Positive stock; review replenishment" icon={<PackageSearch className="h-4.5 w-4.5" />} tone={below.length ? 'amber' : 'blue'} />
      <StatCard label="Value at risk" value={money(riskValue)} sub="Current value of critical/below-threshold stock" icon={<CircleDollarSign className="h-4.5 w-4.5" />} tone="blue" />
      <StatCard label="Issued in period" value={money(comparison.currentValue)} sub={change} icon={<TrendingDown className="h-4.5 w-4.5" />} tone={comparison.deltaValue > 0 ? 'amber' : 'blue'} />
    </div>
    <Panel title="Attention queue"><p className="mb-3 text-sm text-slate-500">Ranked by urgency. Days of cover uses selected-period demand; “No recent usage” deliberately makes no forecast.</p><div className="overflow-x-auto"><table className="w-full min-w-[820px] text-sm"><thead className="border-b border-slate-200 text-left text-xs text-slate-500"><tr><th className="p-2">SKU</th><th className="p-2 text-right">On hand</th><th className="p-2 text-right">Threshold</th><th className="p-2 text-right">Avg/day</th><th className="p-2 text-right">Days cover</th><th className="p-2 text-right">Value</th><th className="p-2">Action</th></tr></thead><tbody>{attention.slice(0,18).map(r => { const action = r.status === 'critical' ? 'Critical — verify and replenish' : r.status === 'below_threshold' ? 'Below threshold — plan replenishment' : r.status === 'watch' ? 'Watch demand closely' : 'Healthy'; return <tr key={r.skuId} className="border-b border-slate-100"><td className="p-2 font-medium">{r.skuName}</td><td className="p-2 text-right tabular-nums">{fmt(r.onHand)} {r.unit}</td><td className="p-2 text-right tabular-nums">{r.threshold ? fmt(r.threshold) : 'Not set'}</td><td className="p-2 text-right tabular-nums">{r.avgDailyIssue ? r.avgDailyIssue.toFixed(1) : '—'}</td><td className="p-2 text-right tabular-nums">{r.daysCover == null ? 'No recent usage' : r.daysCover.toFixed(1)}</td><td className="p-2 text-right tabular-nums">{r.value == null ? 'Unavailable' : money(r.value)}</td><td className={cn('p-2 font-medium', r.status === 'critical' ? 'text-rose-700' : r.status === 'healthy' ? 'text-emerald-700' : 'text-amber-700')}>{action}</td></tr> })}</tbody></table></div></Panel>
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2"><Panel title="Demand trend"><p className="mb-3 text-sm text-slate-500">{change}. Use this to see whether demand is accelerating.</p>{trend.length < 2 ? <EmptyState icon={<TrendingDown className="h-6 w-6" />} title="Not enough stock-out activity for a trend" /> : <ResponsiveContainer width="100%" height={270}><LineChart data={trend}><CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" /><XAxis dataKey="date" tick={{fontSize:11}} /><YAxis tick={{fontSize:11}} /><Tooltip formatter={(v: any) => money(v)} /><Line dataKey="value" name="Issued value" stroke="#0c53ac" strokeWidth={2.5} dot={false} /></LineChart></ResponsiveContainer>}</Panel><Panel title="Capital tied in stock"><p className="mb-3 text-sm text-slate-500">Top inventory-value concentration. High value is exposure, not an automatic reason to reduce stock.</p><div className="space-y-2">{remain.bySku.slice(0,8).map(r => <div key={r.skuId} className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2 text-sm"><span className="font-medium text-slate-700">{r.skuName}</span><span className="whitespace-nowrap tabular-nums">{money(r.value)} <span className="text-slate-400">{r.pct.toFixed(1)}%</span></span></div>)}</div></Panel></div>
    <Panel title="What the report is telling you"><div className="grid gap-3 md:grid-cols-3 text-sm"><p className="rounded-lg bg-slate-50 p-3 text-slate-700"><strong>{critical.length ? critical[0].skuName + ' is the highest-priority SKU.' : 'No SKU is at or below zero.'}</strong><br />{critical.length ? 'Verify the physical count and start replenishment review.' : 'Continue reviewing configured threshold items.'}</p><p className="rounded-lg bg-slate-50 p-3 text-slate-700"><strong>{attention.find(r => r.avgDailyIssue > 0)?.skuName || 'No recent demand signal'} drives the strongest current usage signal.</strong><br />Use the demand trend before committing replenishment.</p><p className="rounded-lg bg-slate-50 p-3 text-slate-700"><strong>{remain.bySku[0] ? remain.bySku[0].skuName + ' holds the largest visible stock value.' : 'No value concentration available.'}</strong><br />Review high-value stock alongside its demand signal.</p></div></Panel>
  </div>;
}
