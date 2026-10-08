import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireUser } from '@/lib/auth'
import { canReadBilling } from '@/lib/billing-data'
import { AppShell } from '@/components/app-shell'
import { PageHead,Panel } from '@/components/ui'
export default async function BillingPage() {
  const user=await requireUser()
  if (!await canReadBilling()) redirect('/?error=forbidden')
  return <AppShell user={user}><PageHead title="Billing dashboard" meta="Contract hours, weekly payments and milestones. Reporting only—no automatic charges or contract changes."/>
    <Link href="/billing/weekly"><Panel title="Weekly billing" hint="Day-by-day Upwork hours, weekly limits, remaining hours and TL recommendations."><span className="text-sm font-medium text-action">Open weekly dashboard →</span></Panel></Link>
  </AppShell>
}
