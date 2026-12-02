import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from 'recharts';
import { useAuth } from '@/contexts/AuthContext';
import { useData } from '@/contexts/DataContext';
import { ErrorBanner, Spinner } from '@/components/ui/primitives';
import { ChartPanel, ChartData, Distribution, NoChart, compact } from '@/components/AnalyticsCharts';
import { getCutOffRows } from '@/lib/stockMovement';
import { requestAnalytics } from '@/lib/requestAnalytics';
import { fmt, money, shiftDay, todayStr } from '@/lib/utils';
import type { TicketType } from '@/lib/types';

export function StockAnalyticsPage() {
  const { user } = useAuth();
  const data = useData();
  const [from, setFrom] = useState(() => shiftDay(todayStr(), -29));
  const [to, setTo] = useState(todayStr);
  const [type, setType] = useState<TicketType | 'all'>('request');
  const [warehouse, setWarehouse] = useState<'all' | 'mkt' | 'cs'>(user?.role === 'warehouse' ? 'mkt' : 'all');
  const [basis, setBasis] = useState<'requests' | 'value'>('requests');
  const [search, setSearch] = useState('');
  const [allItems, setAllItems] = useState(false);
  const report = useMemo(() => requestAnalytics(data.tickets, data.skus, from, to, type), [data.tickets, data.skus, from, to, type]);
  const inventory = useMemo(() => report ? getCutOffRows({ ...data, scope: warehouse, asOf: to, includeZero: true }) : [], [data.skus, data.csSkus, data.transactions, data.csTransactions, data.tickets, warehouse, to, report]);
  if (data.loading) return <Spinner label="Loading stock and request analytics…" />;
  if (data.error) return <ErrorBanner msg={data.error} retry={data.refresh} />;
  const input = 'input text-sm';
  const valid = report !== null;
  const currentItems = report?.items.filter(r => r.current > 0).sort((a,b) => b.current-a.current) || [];
  const filteredItems = currentItems.filter(r => r.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  const heatItems = allItems || search ? filteredItems : filteredItems.slice(0,12);
  const maxHeat = Math.max(1, ...heatItems.flatMap(r=>Object.values(r.teams)));
  const comparison = report?.items.slice(0,8) || [];
  const points = inventory.map(r => {
    const exact = report?.items.find(i => i.id === r.sku.id);
    const named = report?.items.filter(i => i.name.trim().toLowerCase() === r.sku.name.trim().toLowerCase()) || [];
    const item = exact || (named.length === 1 ? named[0] : undefined);
    return { name: r.sku.name, stock: r.value, demand: item?.value || 0, qty: r.qty, requested: item?.qty || 0, unit: r.sku.unit, requests: item?.current || 0 };
  }).filter(r => r.stock !== 0 || r.demand > 0);
  const stockTotal = inventory.reduce((n,r)=>n+r.value,0);
  const positiveStock = inventory.filter(r=>r.value>0);
  const noDemandValue = points.filter(r=>r.requests===0 && r.stock>0).reduce((n,r)=>n+r.stock,0);
  const pct = report && report.previous > 0 ? ((report.current-report.previous)/report.previous*100).toFixed(1)+'% vs previous' : 'No previous-period baseline';
  return <div className="min-w-0 space-y-5">
    <header><h1 className="text-xl font-bold text-slate-900">Stock & request analytics</h1><p className="mt-1 text-sm text-slate-600">Who requests what, how demand changes, and where inventory value sits.</p></header>
    <div className="flex flex-wrap items-end gap-3">
      <label className="text-xs font-medium text-slate-600">From<input aria-label="Date from" type="date" className={input+' mt-1 block'} value={from} max={to} onChange={e=>setFrom(e.target.value)}/></label>
      <label className="text-xs font-medium text-slate-600">To<input aria-label="Date to" type="date" className={input+' mt-1 block'} value={to} min={from} max={todayStr()} onChange={e=>setTo(e.target.value)}/></label>
      <label className="text-xs font-medium text-slate-600">Request type<select className={input+' mt-1 block'} value={type} onChange={e=>setType(e.target.value as TicketType | 'all')}><option value="request">Item requests</option><option value="borrow">Borrow requests</option><option value="cs_transfer">CS transfer requests</option><option value="all">All request types</option></select></label>
      <button className="btn-secondary" onClick={()=>{setFrom(shiftDay(todayStr(),-29));setTo(todayStr());}}>Last 30 days</button>
      <button className="btn-secondary" onClick={()=>{const end=shiftDay(todayStr().slice(0,7)+'-01',-1);setFrom(end.slice(0,7)+'-01');setTo(end);}}>Last month</button>
    </div>
    {!valid ? <p role="alert" className="rounded-lg bg-amber-50 p-4 text-amber-900">Choose a valid start and end date, in order, within a ten-year range.</p> : <>
    <div className="grid grid-cols-2 gap-4 border-y border-slate-200 py-4 lg:grid-cols-4">
      {[
        ['Requests',fmt(report.current),pct],
        ['Requesting teams',fmt(report.teams.length),'Share based on selected request type'],
        ['Items requested',fmt(currentItems.length),'Distinct SKUs in this period'],
        ['Inventory value',money(stockTotal),warehouse.toUpperCase()+' · as of '+to],
      ].map(([label,value,note])=><div key={label}><p className="text-xs text-slate-600">{label}</p><p className="mt-1 text-xl font-bold tabular-nums text-slate-900">{value}</p><p className="mt-1 text-xs text-slate-500">{note}</p></div>)}
    </div>
    <div className="grid gap-4 xl:grid-cols-2">
      <ChartPanel title="Team contribution" caption={basis==='requests'?'Percentage of tickets created in the selected period.':'Percentage of requested value at current SKU cost.'} action={<select aria-label="Team contribution metric" className="input py-1 text-xs" value={basis} onChange={e=>setBasis(e.target.value as typeof basis)}><option value="requests">By request count</option><option value="value">By requested value</option></select>}>
        <Distribution rows={report.teams.map(r=>({name:r.name,value:r[basis]}))} monetary={basis==='value'} label={basis==='value'?'requested value':'requests'}/>
      </ChartPanel>
      <ChartPanel title="Request trend" caption={(report.step===1?'Daily':report.step===7?'7-day':'30-day')+' totals · previous period aligned by day offset'}>
        <ResponsiveContainer width="100%" height={290}><LineChart data={report.trend} margin={{top:15,right:15,bottom:5,left:-20}} accessibilityLayer><CartesianGrid vertical={false} stroke="#e2e8f0"/><XAxis dataKey="date" tickFormatter={v=>String(v).slice(5)} minTickGap={30} tick={{fontSize:11}}/><YAxis allowDecimals={false} tick={{fontSize:11}}/><Tooltip/><Legend/><Line dataKey="current" name="Selected period" stroke="#165DAB" strokeWidth={2.5} dot={report.trend.length===1} isAnimationActive={false}/><Line dataKey="previous" name="Previous period" stroke="#8A98AB" strokeDasharray="5 4" dot={false} isAnimationActive={false}/></LineChart></ResponsiveContainer>
        <ChartData headers={['Bucket start','Selected requests','Previous requests']} rows={report.trend.map(r=>[r.date,r.current,r.previous])}/>
      </ChartPanel>
    </div>
    <ChartPanel title="Item request heatmap" caption="Requests containing each item × requesting team. One shared colour scale; numbers are request counts." action={<div className="flex gap-2"><input aria-label="Search heatmap items" placeholder="Find an item…" className="input py-1 text-xs" value={search} onChange={e=>setSearch(e.target.value)}/><button className="btn-secondary whitespace-nowrap" onClick={()=>setAllItems(!allItems)}>{allItems?'Top 12':'All items'}</button></div>}>
      {heatItems.length ? <><p className="mb-2 text-xs text-slate-500 sm:hidden">Swipe horizontally to compare teams. Item names stay pinned.</p><div className="overflow-auto"><table className="w-full border-separate border-spacing-1 text-xs"><thead><tr><th className="sticky left-0 z-10 min-w-40 bg-white p-2 text-left text-slate-600">Item</th>{report.teams.map(t=><th key={t.name} scope="col" className="min-w-24 p-2 text-center font-medium text-slate-700">{t.name}</th>)}<th className="p-2 text-right">Total</th></tr></thead><tbody>{heatItems.map(r=><tr key={r.id}><th scope="row" className="sticky left-0 z-10 max-w-48 bg-white p-2 text-left font-medium text-slate-700">{r.name}</th>{report.teams.map(t=>{const n=r.teams[t.name]||0;const ratio=n/maxHeat;return <td key={t.name} className="rounded p-3 text-center font-semibold tabular-nums" style={{background:n===0?'#F1F5F9':ratio<=0.25?'#DBEAFE':ratio<=0.5?'#93C5FD':ratio<=0.75?'#2563EB':'#163E78',color:ratio>0.5?'#fff':'#17324D'}} title={r.name+' · '+t.name+': '+n+' requests ('+(n/r.current*100).toFixed(1)+'% of this item’s requests)'}>{n || '—'}</td>})}<td className="p-2 text-right font-semibold tabular-nums">{r.current}</td></tr>)}</tbody></table></div><div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500"><span>{heatItems.length} of {currentItems.length} items</span><span className="ml-auto">0</span>{['#F1F5F9','#DBEAFE','#93C5FD','#2563EB','#163E78'].map(c=><span key={c} className="h-3 w-6 rounded-sm" style={{background:c}}/>)}<span>{maxHeat} requests</span></div></> : <NoChart/>}
    </ChartPanel>
    <div className="grid gap-4 xl:grid-cols-2">
      <ChartPanel title="Which items are gaining demand?" caption={'Top 8 by request frequency across either period · previous '+report.prior.from+' to '+report.prior.to}>
        {comparison.length ? <ResponsiveContainer width="100%" height={360}><BarChart data={comparison.map(r=>({...r,label:r.name.length>23?r.name.slice(0,22)+'…':r.name}))} layout="vertical" margin={{left:0,right:20,bottom:0,top:5}} accessibilityLayer><CartesianGrid horizontal={false} stroke="#e2e8f0"/><XAxis type="number" allowDecimals={false} tick={{fontSize:11}}/><YAxis type="category" dataKey="label" width={135} tick={{fontSize:11}}/><Tooltip labelFormatter={(_,p)=>p?.[0]?.payload?.name || ''}/><Legend/><Bar dataKey="previous" name="Previous requests" fill="#B8C8DB" radius={[0,3,3,0]} isAnimationActive={false}/><Bar dataKey="current" name="Selected requests" fill="#165DAB" radius={[0,3,3,0]} isAnimationActive={false}/></BarChart></ResponsiveContainer> : <NoChart/>}
        <ChartData headers={['Item','Selected requests','Previous requests','Requested quantity','Unit']} rows={report.items.map(r=>[r.name,r.current,r.previous,r.qty,r.unit])}/>
      </ChartPanel>
      <ChartPanel title="Where is inventory value concentrated?" caption={'Positive stock value at current unit cost · as of '+to} action={user?.role!=='warehouse' && <select aria-label="Stock warehouse" className="input py-1 text-xs" value={warehouse} onChange={e=>setWarehouse(e.target.value as typeof warehouse)}><option value="all">All stock</option><option value="mkt">MKT stock</option><option value="cs">CS stock</option></select>}>
        <Distribution rows={positiveStock.map(r=>({name:r.sku.name,value:r.value}))} monetary label="stock value"/>
      </ChartPanel>
    </div>
    <ChartPanel title="Demand versus stock" caption={'Each point is an item · '+warehouse.toUpperCase()+' stock value against requested value in the selected period'}>
      {points.length ? <><ResponsiveContainer width="100%" height={330}><ScatterChart margin={{top:20,right:25,bottom:35,left:10}} accessibilityLayer><CartesianGrid stroke="#e2e8f0"/><XAxis type="number" dataKey="demand" name="Requested value" tickFormatter={compact} label={{value:'Requested value (LAK)',position:'bottom',offset:15}} tick={{fontSize:11}}/><YAxis type="number" dataKey="stock" domain={['auto', 'auto']} name="Stock value" tickFormatter={compact} width={65} label={{value:'Stock value (LAK)',angle:-90,position:'insideLeft',offset:-5}} tick={{fontSize:11}}/><Tooltip content={({active,payload})=>{const p=payload?.[0]?.payload;return active && p ? <div className="max-w-72 rounded-lg border border-slate-200 bg-white p-3 text-xs shadow-lg"><strong>{p.name}</strong><p className="mt-2">Stock: {money(p.stock)} · {fmt(p.qty)} {p.unit}</p><p>Requested: {money(p.demand)} · {fmt(p.requested)} {p.unit}</p><p>{p.requests} requests</p></div> : null;}}/><Scatter name="Items" data={points} fill="#165DAB" fillOpacity={0.75} isAnimationActive={false}/></ScatterChart></ResponsiveContainer><p className="text-xs text-slate-600">{money(noDemandValue)} held in items with no requests of the selected type in this period. This is a review signal, not a dead-stock classification.</p></> : <NoChart>No priced inventory or requested items to compare.</NoChart>}
      <ChartData headers={['Item','Requested value (LAK)','Stock value (LAK)','Requests']} rows={points.map(r=>[r.name,r.demand,r.stock,r.requests])}/>
    </ChartPanel>
    <details className="text-xs text-slate-600"><summary className="cursor-pointer py-2">Definitions & data coverage</summary><ul className="mt-2 list-disc space-y-2 pl-5"><li>Requests use creation dates in Laos time. Pending and approved tickets count; rejected and recalled tickets do not. Request type filters all demand charts.</li><li>Tickets request stock from MKT, including CS transfers. The stock warehouse selector changes inventory charts only; CS manual stock-outs are not request tickets.</li><li>Request frequency counts a ticket once per item. Requested value uses requested quantity × current MKT unit cost; it is not actual expenditure. Borrow requests represent temporary demand.</li><li>Previous period: {report.prior.from} to {report.prior.to}. Trend buckets include zero-activity dates.</li><li>{report.unpriced} requested lines without a positive unit cost are excluded from value totals; {report.undated} eligible tickets without a valid creation date cannot be placed in a period.</li><li>{inventory.filter(r=>r.cpu<=0).length} inventory items have no positive cost; {inventory.filter(r=>r.qty<0).length} have negative balances. The stock donut includes positive values only; the headline includes negative balances. Values use current costs, not historical cost layers.</li></ul></details>
    </>}
  </div>;
}
