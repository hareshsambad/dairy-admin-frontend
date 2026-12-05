import { useCallback, useEffect, useMemo, useState } from 'react'
import { adminService } from '@/services/admin.service'
import type { PlanSummary, PlanUpdate } from '@/services/admin.service'
import { Breadcrumbs } from '@/components/layout/Breadcrumbs'
import { StatCard } from '@/components/dashboard/StatCard'
import { attentionReason } from '@/lib/plan'
import { CreditCard, IndianRupee, Loader2, MessageSquare, RefreshCw, Search, TrendingUp } from 'lucide-react'

// Keep in sync with dairy-backend/src/distributors/plan.ts (backend recomputes on save).
const MAX_CUSTOMERS = 100_000
const RATES = {
  monthly: { label: 'Monthly', price: 99, messages: 100 },
  biweekly: { label: 'Bi-weekly', price: 39, messages: 100 },
  weekly: { label: 'Weekly', price: 99, messages: 300 },
  daily: { label: 'Daily', price: 899, messages: 3000 },
  qr: { label: 'QR (month-end)', price: 100, messages: 0 },
} as const
// Billing period (months) -> discount; quota stays per month.
const PERIODS = [
  { months: 1, label: 'Monthly', discount: 0 },
  { months: 3, label: 'Quarterly (5% off)', discount: 0.05 },
  { months: 6, label: '6 months (10% off)', discount: 0.1 },
  { months: 12, label: 'Yearly (2 months free)', discount: 2 / 12 },
]
type Addon = 'biweekly' | 'weekly' | 'daily' | 'qr'
const ADDONS: Addon[] = ['biweekly', 'weekly', 'daily', 'qr']

interface Row {
  did: string
  dairyName: string
  customerCount: number
  user: { name: string; phoneNumber: string }
  plan?: PlanSummary
}

const rupee = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

function preview(draft: PlanUpdate) {
  if (!draft.customers) return null
  const keys = ['monthly', ...ADDONS.filter((k) => draft[k])] as (keyof typeof RATES)[]
  const blocks = draft.customers / 100
  const price = keys.reduce((s, k) => s + RATES[k].price, 0) * blocks
  const quota = Math.ceil(keys.reduce((s, k) => s + RATES[k].messages, 0) * blocks)
  const cost = quota * 0.15 + (draft.qr ? draft.customers * 0.6 : 0)
  const months = draft.periodMonths
  const discount = PERIODS.find((p) => p.months === months)?.discount ?? 0
  const total = Math.round(price * months * (1 - discount))
  const monthly = total / months
  return {
    monthly,
    quota,
    cost,
    months,
    total,
    savings: price * months - total,
    periodMargin: total - cost * months,
    pct: monthly ? Math.round(((monthly - cost) / monthly) * 100) : 0,
  }
}

function draftFrom(plan?: PlanSummary): PlanUpdate {
  const paid = plan?.status === 'active'
  return {
    customers: paid ? plan!.customers : null,
    biweekly: paid && plan!.features.biweekly,
    weekly: paid && plan!.features.weekly,
    daily: paid && plan!.features.daily,
    qr: paid && plan!.features.qr,
    periodMonths: plan?.periodMonths ?? 1,
  }
}

const validCustomers = (n: number | null) => n === null || (Number.isInteger(n) && n >= 1 && n <= MAX_CUSTOMERS)
type Filter = 'all' | 'active' | 'trial' | 'expired' | 'attention'
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Paid' },
  { key: 'trial', label: 'Trial' },
  { key: 'expired', label: 'Expired' },
  { key: 'attention', label: 'Needs attention' },
]

function StatusPill({ plan }: { plan?: PlanSummary }) {
  if (!plan) return null
  const map = {
    // Starter/Standard are bought in the app; saving here turns the dairy into a Custom plan.
    active: ['bg-[#EBF7EE] text-[#1E8E42]', ({ starter: 'Starter plan', standard: 'Standard plan' } as Record<string, string>)[plan.tier ?? ''] ?? 'Custom plan'],
    trial: ['bg-[#FFF7E6] text-[#B45309]', `Trial till ${plan.trialEndsAt.slice(0, 10)}`],
    expired: ['bg-[#FEECEE] text-[#DE3C4B]', 'Trial ended'],
  } as const
  const [cls, text] = map[plan.status]
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${cls}`}>{text}</span>
}

export function SubscriptionsPage() {
  const [rows, setRows] = useState<Row[]>([])
  const [drafts, setDrafts] = useState<Record<string, PlanUpdate>>({})
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      const data: Row[] = await adminService.getDistributors()
      setRows(Array.isArray(data) ? data : [])
      setDrafts(Object.fromEntries((data || []).map((d) => [d.did, draftFrom(d.plan)])))
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || 'Failed to load subscriptions')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const save = async (row: Row) => {
    setSavingId(row.did)
    setRowErrors((e) => ({ ...e, [row.did]: '' }))
    try {
      const res = await adminService.updateDistributorPlan(row.did, drafts[row.did])
      setRows((list) => list.map((r) => (r.did === row.did ? { ...r, plan: res.plan } : r)))
      setDrafts((d) => ({ ...d, [row.did]: draftFrom(res.plan) }))
    } catch (err: any) {
      setRowErrors((e) => ({ ...e, [row.did]: err?.response?.data?.message || 'Failed to save plan' }))
    } finally {
      setSavingId(null)
    }
  }

  const matches = (r: Row, f: Filter) =>
    f === 'all' ? true : f === 'attention' ? !!attentionReason(r) : r.plan?.status === f
  const visible = rows.filter((r) => {
    const q = search.trim().toLowerCase()
    if (!matches(r, filter)) return false
    return !q || r.dairyName.toLowerCase().includes(q) || r.user?.name?.toLowerCase().includes(q) || r.user?.phoneNumber?.includes(q)
  })

  const totals = useMemo(() => {
    const paid = rows.filter((r) => r.plan?.status === 'active')
    return {
      paid: paid.length,
      trial: rows.filter((r) => r.plan?.status === 'trial').length,
      revenue: paid.reduce((s, r) => s + (r.plan?.price ?? 0), 0),
      margin: paid.reduce((s, r) => s + (r.plan?.margin ?? 0), 0),
      // What trial/expired dairies would pay on the base plan sized to their current customers.
      potential: rows
        .filter((r) => r.plan?.status !== 'active' && r.customerCount > 0)
        .reduce((s, r) => s + RATES.monthly.price * (r.customerCount / 100), 0),
    }
  }, [rows])

  return (
    <div className="space-y-6">
      <Breadcrumbs items={[{ label: 'Subscription Management' }]} />

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#192342] sm:text-3xl">Subscription Management</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Type how many customers each dairy pays for and pick message types; price, quota and margin update as you type. Rates are per 100 customers, charged pro-rata.
          </p>
        </div>
        <button
          onClick={load}
          disabled={isLoading}
          className="inline-flex items-center gap-2 rounded-xl border border-[#EAE9F2] bg-white px-4 py-2 text-xs font-semibold text-[#192342] shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard title="Paid Plans" value={String(totals.paid)} subtitle={`${totals.trial} on free trial`} icon={<CreditCard className="h-5 w-5" />} iconColor="blue" />
        <StatCard title="Monthly Revenue" value={rupee(totals.revenue)} subtitle="From paid plans" icon={<IndianRupee className="h-5 w-5" />} iconColor="green" />
        <StatCard title="Monthly Margin" value={rupee(Math.round(totals.margin))} subtitle={totals.revenue ? `${Math.round((totals.margin / totals.revenue) * 100)}% after max WhatsApp cost` : 'After max WhatsApp cost'} icon={<TrendingUp className="h-5 w-5" />} iconColor="teal" />
        <StatCard title="Upsell Potential" value={rupee(Math.round(totals.potential))} subtitle="/month if every unpaid dairy took the base plan" icon={<MessageSquare className="h-5 w-5" />} iconColor="amber" />
      </div>

      <div className="space-y-3 rounded-2xl border border-[#EAE9F2] bg-white p-4 shadow-sm">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter by plan status">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              role="tab"
              aria-selected={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                filter === f.key ? 'bg-[#4768E8] text-white' : 'bg-[#F8F7FB] text-slate-600 hover:bg-slate-100'
              }`}
            >
              {f.label} <span className="opacity-70">{rows.filter((r) => matches(r, f.key)).length}</span>
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search by dairy, owner or mobile..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-xl border border-[#EAE9F2] bg-[#F8F7FB] py-2 pl-10 pr-4 text-xs text-[#192342] placeholder-slate-400 focus:border-[#4768E8] focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-medium text-[#DE3C4B]">{error}</div>}

      <div className="overflow-hidden rounded-2xl border border-[#EAE9F2] bg-white shadow-sm">
        {isLoading && rows.length === 0 ? (
          <div className="flex h-48 items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-[#4768E8]" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#EAE9F2] bg-[#F8F7FB] font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Dairy</th>
                  <th className="px-5 py-3.5">Status & usage</th>
                  <th className="px-5 py-3.5">Customer plan & billing</th>
                  <th className="px-5 py-3.5">Messages</th>
                  <th className="px-5 py-3.5">Price / quota / margin</th>
                  <th className="px-5 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAE9F2]">
                {visible.map((row) => {
                  const draft = drafts[row.did] ?? draftFrom(row.plan)
                  const p = preview(draft)
                  const dirty = JSON.stringify(draft) !== JSON.stringify(draftFrom(row.plan))
                  const set = (patch: Partial<PlanUpdate>) => setDrafts((d) => ({ ...d, [row.did]: { ...draft, ...patch } }))
                  const tooSmall = !!draft.customers && draft.customers < row.customerCount
                  const invalid = !validCustomers(draft.customers)
                  const reason = attentionReason(row)
                  return (
                    <tr key={row.did} className="align-top">
                      <td className="px-5 py-4">
                        <div className="font-bold text-[#192342]">{row.dairyName}</div>
                        <div className="text-[11px] text-slate-500">{row.user?.name}</div>
                        <div className="text-[11px] text-slate-400">{row.customerCount} customers now</div>
                        {reason && <div className="mt-1 inline-flex rounded-md bg-[#FFF7E6] px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309]">⚠ {reason}</div>}
                      </td>
                      <td className="px-5 py-4 space-y-1.5">
                        <StatusPill plan={row.plan} />
                        {row.plan && (
                          <div className="text-[11px] text-slate-500">
                            {row.plan.used} / {row.plan.quota} msgs this month
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-4">
                        <label className="block text-[11px] font-semibold text-slate-500" htmlFor={`cust-${row.did}`}>
                          Customers in plan
                        </label>
                        <div className="mt-1 flex items-center gap-2">
                          <input
                            id={`cust-${row.did}`}
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={MAX_CUSTOMERS}
                            step={1}
                            placeholder="Trial"
                            value={draft.customers ?? ''}
                            onChange={(e) => set({ customers: e.target.value === '' ? null : Number(e.target.value) })}
                            className={`w-28 rounded-xl border bg-[#F8F7FB] px-3 py-1.5 text-xs font-semibold text-[#192342] focus:bg-white focus:outline-none ${
                              invalid ? 'border-[#DE3C4B]' : 'border-[#EAE9F2] focus:border-[#4768E8]'
                            }`}
                          />
                          {row.customerCount > 0 && draft.customers !== row.customerCount && (
                            <button
                              type="button"
                              onClick={() => set({ customers: row.customerCount })}
                              className="text-[11px] font-semibold text-[#4768E8] hover:underline"
                            >
                              Use {row.customerCount}
                            </button>
                          )}
                          {draft.customers !== null && (
                            <button type="button" onClick={() => set({ customers: null })} className="text-[11px] text-slate-400 hover:underline">
                              Clear
                            </button>
                          )}
                        </div>
                        {invalid && <div className="mt-1 text-[11px] text-[#DE3C4B]">Enter a whole number from 1 to {MAX_CUSTOMERS.toLocaleString('en-IN')}</div>}
                        <select
                          aria-label={`Billing period for ${row.dairyName}`}
                          value={draft.periodMonths}
                          disabled={!draft.customers}
                          onChange={(e) => set({ periodMonths: Number(e.target.value) })}
                          className="mt-2 block rounded-xl border border-[#EAE9F2] bg-[#F8F7FB] px-3 py-1.5 text-xs font-semibold text-[#192342] focus:border-[#4768E8] focus:bg-white focus:outline-none disabled:opacity-40"
                        >
                          {PERIODS.map((p) => (
                            <option key={p.months} value={p.months}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                        {row.plan?.renewsAt && (
                          <div className="mt-1 text-[11px] text-slate-500">Renews {row.plan.renewsAt.slice(0, 10)}</div>
                        )}
                        {tooSmall && <div className="mt-1 text-[11px] text-[#DE3C4B]">Smaller than current {row.customerCount} customers</div>}
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex flex-wrap gap-1.5">
                          <span className="rounded-lg bg-[#EFF2FE] px-2 py-1 text-[11px] font-semibold text-[#4768E8]" title="Compulsory">
                            ✓ Monthly
                          </span>
                          {ADDONS.map((k) => (
                            <label
                              key={k}
                              className={`cursor-pointer rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                                draft[k] ? 'border-[#4768E8] bg-[#4768E8] text-white' : 'border-[#EAE9F2] bg-white text-slate-600 hover:bg-slate-50'
                              } ${!draft.customers ? 'pointer-events-none opacity-40' : ''}`}
                            >
                              <input
                                type="checkbox"
                                className="sr-only"
                                checked={draft[k]}
                                disabled={!draft.customers}
                                onChange={(e) => set({ [k]: e.target.checked })}
                              />
                              {RATES[k].label} +{rupee(RATES[k].price)}
                            </label>
                          ))}
                        </div>
                      </td>
                      <td className="px-5 py-4">
                        {p && !invalid ? (
                          <div className="space-y-0.5">
                            <div className="text-sm font-bold text-[#192342]">
                              {rupee(p.total)}
                              <span className="text-[11px] font-medium text-slate-500">
                                {p.months === 1 ? ' /month' : ` for ${p.months} months`}
                              </span>
                            </div>
                            {p.months > 1 && (
                              <div className="text-[11px] text-slate-500">
                                {rupee(Math.round(p.monthly))}/mo · saves {rupee(p.savings)}
                              </div>
                            )}
                            <div className="text-[11px] text-slate-500">
                              {p.quota.toLocaleString('en-IN')} msgs/month · cost {rupee(p.cost * p.months)}
                            </div>
                            <div className="text-[11px] font-semibold text-[#1E8E42]">
                              Margin {rupee(p.periodMargin)} ({p.pct}%)
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">Trial: 300 msgs, all features</span>
                        )}
                      </td>
                      <td className="px-5 py-4 text-right">
                        <button
                          onClick={() => save(row)}
                          disabled={!dirty || invalid || savingId === row.did}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#4768E8] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#3a58d0] disabled:opacity-40"
                        >
                          {savingId === row.did && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          Save
                        </button>
                        {dirty && !invalid && <div className="mt-1 text-[10px] font-semibold text-[#B45309]">Unsaved</div>}
                        {rowErrors[row.did] && <div className="mt-1 ml-auto max-w-[160px] text-[11px] text-[#DE3C4B]">{rowErrors[row.did]}</div>}
                      </td>
                    </tr>
                  )
                })}
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-xs text-slate-500">
                      No dairies match this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
