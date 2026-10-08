import Link from 'next/link'
import { canReadBilling } from '@/lib/billing-data'
export async function BillingNav({compact=false}:{compact?:boolean}) {
  if (!await canReadBilling()) return null
  return compact ? <Link href="/billing/weekly" className="px-3 text-sm underline">Billing</Link> : <div className="mt-4"><Link href="/billing" className="block px-3 py-2 text-xs font-semibold uppercase tracking-widest text-faint">Billing</Link><Link href="/billing/weekly" className="block px-3 py-2 text-sm text-soft hover:text-ink">Weekly billing</Link></div>
}
