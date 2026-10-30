import Link from 'next/link'
import { AppShell } from '@/components/app-shell'
import { ChangePassword } from '@/components/change-password'
import { InviteMember } from '@/components/invite-member'
import { PageHead, Panel } from '@/components/ui'
import { requireUser } from '@/lib/auth'
import { can, ROLE_DESCRIPTIONS, ROLE_LABELS } from '@/lib/permissions'
import { accountMailReady } from '@/lib/account-email-server'

export default async function AccountPage() {
  const user = await requireUser({ allowBidding: true })

  return (
    <AppShell user={user}>
      <PageHead title="Your account" meta="Your sign-in details and password." />

      <div className="grid max-w-3xl gap-3 lg:grid-cols-2">
        <Panel title="Details">
          <dl className="space-y-2.5 text-sm">
            <div>
              <dt className="text-xs text-faint">Name</dt>
              <dd>{user.full_name || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-faint">Email</dt>
              <dd>{user.email}</dd>
            </div>
            <div>
              <dt className="text-xs text-faint">Role</dt>
              <dd>
                {ROLE_LABELS[user.role]}
                <span className="mt-0.5 block text-xs text-soft">
                  {ROLE_DESCRIPTIONS[user.role]}
                </span>
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-faint">
            {user.role === 'bidding_only' ? 'Your bidding role is managed by a portal owner in the Bidding workspace.' : 'Your name and role are set by an owner from the Team page.'}
          </p>
          {['owner', 'manager', 'team_lead'].includes(user.role) && (
            <Link href="/team" className="mt-3 inline-block text-sm underline underline-offset-2">Manage WhatsApp number</Link>
          )}
        </Panel>

        <Panel title="Change password" hint="Takes effect immediately.">
          <ChangePassword />
        </Panel>
      </div>
      {can(user, 'roles:manage') && (
        <section className="mt-5 max-w-3xl rounded-[--radius] border bg-surface p-5">
          <h2 className="font-semibold">Portal owners</h2>
          <p className="mb-4 mt-2 text-sm text-soft">Add another owner using their name and email. Owners have full portal access, including managing people and changing roles.</p>
          <InviteMember canCreateOwner ownersOnly leads={[]} managers={[]} emailReady={accountMailReady()} />
          <Link href="/team" className="mt-4 block text-sm underline underline-offset-2">Manage existing accounts and roles</Link>
        </section>
      )}
    </AppShell>
  )
}
