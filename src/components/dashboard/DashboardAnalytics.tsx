import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ArrowRight, Loader2 } from 'lucide-react'
import { adminService } from '@/services/admin.service'
import type { PlanSummary } from '@/services/admin.service'
import type { TransactionItem } from '@/types'
import { attentionReason } from '@/lib/plan'
import { formatCompactINR, formatINR } from '@/lib/utils'

interface Dairy {
  did: string
  dairyName: string
  customerCount: number
  activeCustomerCount?: number
  plan?: PlanSummary
}

const card = 'rounded-2xl border border-[#EAE9F2] bg-white p-5 shadow-sm'
// Status palette: each segment also carries a text label + count.
const MIX = [
  { key: 'active', label: 'Paid', color: '#1E8E42' },
  { key: 'trial', label: 'Trial', color: '#C28416' },
  { key: 'expired', label: 'Expired', color: '#DE3C4B' },
] as const

/** Cash received per calendar month (by received date), last `n` months, oldest first. */
export function monthlyCollections(tx: Pick<TransactionItem, 'receivedDate' | 'receivedAmount'>[], now = new Date(), n = 6) {
  const months = Array.from({ length: n }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (n - 1 - i), 1)
    return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, label: d.toLocaleString('en-IN', { month: 'short' }), total: 0 }
  })
  const byKey = new Map(months.map((m) => [m.key, m]))
  for (const t of tx) {
    const m = byKey.get(String(t.receivedDate).slice(0, 7))
    if (m) m.total += Number(t.receivedAmount || 0)
  }
  return months
}

export function DashboardAnalytics() {
  const [dairies, setDairies] = useState<Dairy[] | null>(null)
  const [tx, setTx] = useState<TransactionItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.allSettled([adminService.getDistributors(), adminService.getTransactions()]).then(([d, t]) => {
      setDairies(d.status === 'fulfilled' ? d.value : [])
      setTx(t.status === 'fulfilled' ? t.value.transactions : [])
      if (d.status === 'rejected' || t.status === 'rejected') setError('Some analytics could not be loaded.')
    })
  }, [])

  if (!dairies || !tx) {
    return (
      <div className={`${card} flex h-40 items-center justify-center`}>
        <Loader2 className="h-6 w-6 animate-spin text-[#4768E8]" />
      </div>
    )
  }

  const paid = dairies.filter((d) => d.plan?.status === 'active')
  const mrr = paid.reduce((s, d) => s + (d.plan?.price ?? 0), 0)
  const margin = paid.reduce((s, d) => s + (d.plan?.margin ?? 0), 0)
  const mix = MIX.map((m) => ({ ...m, count: dairies.filter((d) => d.plan?.status === m.key).length }))
  const mixTotal = mix.reduce((s, m) => s + m.count, 0)
  const conversion = mixTotal ? Math.round((mix[0].count / mixTotal) * 100) : 0
  const attention = dairies.map((d) => ({ d, reason: attentionReason(d) })).filter((x) => x.reason)
  const months = monthlyCollections(tx)
  const max = Math.max(1, ...months.map((m) => m.total))
  const last = months[months.length - 1].total
  const prev = months[months.length - 2].total
  const change = prev ? Math.round(((last - prev) / prev) * 100) : null
  const top = [...dairies].sort((a, b) => b.customerCount - a.customerCount).slice(0, 5)

  return (
    <div className="space-y-4">
      {error && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-[#B45309]">{error}</div>}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Subscription revenue + plan mix */}
        <div className={card}>
          <h2 className="text-sm font-bold text-[#192342]">Subscription revenue</h2>
          <div className="mt-3 text-3xl font-bold text-[#192342]">{formatINR(mrr)}<span className="text-sm font-medium text-slate-500"> /month</span></div>
          <p className="mt-1 text-xs text-slate-500">
            Margin {formatINR(margin)} · {conversion}% of dairies on a paid plan
          </p>
          <div className="mt-4 flex h-3 w-full gap-[2px] overflow-hidden rounded-full bg-slate-100" role="img" aria-label={mix.map((m) => `${m.label} ${m.count}`).join(', ')}>
            {mix.filter((m) => m.count).map((m) => (
              <div key={m.key} title={`${m.label}: ${m.count}`} style={{ width: `${(m.count / mixTotal) * 100}%`, background: m.color }} />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
            {mix.map((m) => (
              <span key={m.key} className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ background: m.color }} />
                {m.label} <b className="text-[#192342]">{m.count}</b>
              </span>
            ))}
          </div>
        </div>

        {/* Collections trend */}
        <div className={`${card} lg:col-span-2`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#192342]">Payments collected, last 6 months</h2>
              <p className="text-xs text-slate-500">
                This month {formatCompactINR(last)}
                {change !== null && (
                  <span className={change >= 0 ? 'text-[#1E8E42]' : 'text-[#DE3C4B]'}>
                    {' '}{change >= 0 ? '▲' : '▼'} {Math.abs(change)}% vs last month
                  </span>
                )}
              </p>
            </div>
            <Link to="/transactions" className="text-xs font-semibold text-[#4768E8] hover:underline">Details</Link>
          </div>
          <div className="mt-4 flex h-36 items-end gap-3 border-b border-[#EAE9F2]">
            {months.map((m) => (
              <div key={m.key} className="group relative flex h-full flex-1 flex-col justify-end" title={`${m.label}: ${formatINR(m.total)}`}>
                <span className="pointer-events-none absolute -top-1 left-1/2 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded bg-[#192342] px-1.5 py-0.5 text-[10px] text-white opacity-0 transition group-hover:opacity-100">
                  {formatINR(m.total)}
                </span>
                <div className="mx-auto w-full max-w-10 rounded-t bg-[#4768E8] transition group-hover:bg-[#3a58d0]" style={{ height: `${(m.total / max) * 100}%`, minHeight: m.total ? 2 : 0 }} />
              </div>
            ))}
          </div>
          <div className="mt-1.5 flex gap-3">
            {months.map((m) => (
              <div key={m.key} className="flex-1 text-center text-[11px] text-slate-500">{m.label}</div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Needs attention */}
        <div className={card}>
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-bold text-[#192342]">
              <AlertTriangle className="h-4 w-4 text-[#C28416]" /> Needs attention
              <span className="rounded-full bg-[#FFF7E6] px-2 text-[11px] text-[#B45309]">{attention.length}</span>
            </h2>
            <Link to="/subscriptions" className="inline-flex items-center gap-1 text-xs font-semibold text-[#4768E8] hover:underline">
              Manage plans <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          {attention.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">All dairies are on track.</p>
          ) : (
            <ul className="mt-3 divide-y divide-[#EAE9F2]">
              {attention.slice(0, 6).map(({ d, reason }) => (
                <li key={d.did} className="flex items-center justify-between gap-3 py-2 text-xs">
                  <Link to={`/distributors/${d.did}`} className="font-semibold text-[#192342] hover:text-[#4768E8]">{d.dairyName}</Link>
                  <span className="text-right text-[#B45309]">{reason}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Top dairies */}
        <div className={card}>
          <h2 className="text-sm font-bold text-[#192342]">Largest dairies</h2>
          <table className="mt-3 w-full text-left text-xs">
            <thead className="text-slate-500">
              <tr>
                <th className="py-1.5 font-semibold">Dairy</th>
                <th className="py-1.5 text-right font-semibold">Customers</th>
                <th className="py-1.5 text-right font-semibold">Messages used</th>
                <th className="py-1.5 text-right font-semibold">Plan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAE9F2]">
              {top.map((d) => (
                <tr key={d.did}>
                  <td className="py-2"><Link to={`/distributors/${d.did}`} className="font-semibold text-[#192342] hover:text-[#4768E8]">{d.dairyName}</Link></td>
                  <td className="py-2 text-right tabular-nums">{d.customerCount}</td>
                  <td className="py-2 text-right tabular-nums text-slate-600">{d.plan ? `${d.plan.used}/${d.plan.quota}` : '—'}</td>
                  <td className="py-2 text-right text-slate-600">{d.plan?.status === 'active' ? `${formatINR(d.plan.price)}/mo` : d.plan?.status ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
