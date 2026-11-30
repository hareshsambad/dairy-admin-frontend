import type { PlanSummary } from '@/services/admin.service'

const DAY = 86_400_000

/** Why a dairy's subscription needs the admin's attention, or null. */
export function attentionReason(r: { customerCount: number; plan?: PlanSummary }, now = Date.now()): string | null {
  const p = r.plan
  if (!p) return null
  if (p.status === 'expired') return 'Trial ended, no plan'
  if (p.status === 'trial' && new Date(p.trialEndsAt).getTime() - now < 7 * DAY) return 'Trial ends within 7 days'
  if (p.status === 'active' && p.customers !== null && r.customerCount > p.customers)
    return `Over plan: ${r.customerCount}/${p.customers} customers`
  if (p.quota > 0 && p.used / p.quota >= 0.8) return `${Math.round((p.used / p.quota) * 100)}% of messages used`
  if (p.renewsAt && new Date(p.renewsAt).getTime() - now < 7 * DAY) return 'Renewal due within 7 days'
  return null
}
