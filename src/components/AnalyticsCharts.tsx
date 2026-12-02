import type { ReactNode } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { fmt, money } from '@/lib/utils';

export const chartColors = ['#165DAB', '#138579', '#8B5CC7', '#D07713', '#C34465', '#407DA6', '#6B7280'];
export const compact = (n: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
export function ChartPanel({ title, caption, children, action }: { title: string; caption: string; children: ReactNode; action?: ReactNode }) {
  return <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"><div className="mb-3 flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-base font-bold text-slate-900">{title}</h2><p className="mt-1 text-xs text-slate-600">{caption}</p></div>{action}</div>{children}</section>;
}
export function NoChart({ children = 'No matching requests. Try a wider date range.' }: { children?: ReactNode }) {
  return <div className="flex min-h-64 items-center justify-center text-center text-sm text-slate-500">{children}</div>;
}
export function ChartData({ headers, rows }: { headers: string[]; rows: (string | number)[][] }) {
  return <details className="mt-3 text-xs text-slate-600"><summary className="cursor-pointer py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600">View chart data</summary><div className="max-h-64 overflow-auto"><table className="w-full text-left"><thead><tr>{headers.map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead><tbody>{rows.map((r,i) => <tr key={i} className="border-t border-slate-100">{r.map((v,j) => <td key={j} className="p-2 tabular-nums">{v}</td>)}</tr>)}</tbody></table></div></details>;
}
export function Distribution({ rows, monetary = false, label }: { rows: { name: string; value: number }[]; monetary?: boolean; label: string }) {
  const sorted = rows.filter(r => r.value > 0).sort((a,b) => b.value-a.value);
  const total = sorted.reduce((n,r) => n+r.value,0);
  const visible = sorted.length > 6 ? [...sorted.slice(0,6), { name: 'Other (' + (sorted.length-6) + ')', value: sorted.slice(6).reduce((n,r) => n+r.value,0) }] : sorted;
  if (!total) return <NoChart>No positive values for this selection.</NoChart>;
  return <><div className="grid items-center gap-3 sm:grid-cols-[44%_1fr]"><div className="relative h-64 min-w-0"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={visible} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="85%" paddingAngle={2} isAnimationActive={false}>{visible.map((r,i) => <Cell key={r.name} fill={chartColors[i]} />)}</Pie><Tooltip formatter={v => monetary ? money(Number(v)) : fmt(Number(v))}/></PieChart></ResponsiveContainer><div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><strong className="text-xl tabular-nums text-slate-900">{monetary ? '₭' : ''}{compact(total)}</strong><span className="text-xs text-slate-500">{label}</span></div></div><ul className="space-y-3">{visible.map((r,i)=><li key={r.name} className="grid grid-cols-[10px_1fr_auto] items-start gap-2 text-xs"><span className="mt-1 h-2.5 w-2.5 rounded-sm" style={{background:chartColors[i]}}/><span className="min-w-0 break-words text-slate-700">{r.name}<span className="mt-0.5 block text-slate-500">{monetary ? money(r.value) : fmt(r.value)+' requests'}</span></span><strong className="tabular-nums text-slate-900">{(r.value/total*100).toFixed(1)}%</strong></li>)}</ul></div><ChartData headers={['Name', monetary ? 'LAK' : 'Requests', 'Share']} rows={sorted.map(r=>[r.name,r.value,(r.value/total*100).toFixed(1)+'%'])}/></>;
}
