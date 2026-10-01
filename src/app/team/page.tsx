import Link from 'next/link'
import { redirect } from 'next/navigation'

import { AppShell } from '@/components/app-shell'
import { InviteMember } from '@/components/invite-member'
import { MemberActions } from '@/components/member-actions'
import { MemberPhone } from '@/components/member-phone'
import { ProfileAvatar } from '@/components/profile-avatar'
import { RoleSelect } from '@/components/role-select'
import { ReportingSelect } from '@/components/reporting-select'
import { Badge, Empty, Notice, PageHead, buttonClass } from '@/components/ui'
import { requireUser } from '@/lib/auth'
import { can, ROLE_DESCRIPTIONS, ROLE_LABELS } from '@/lib/permissions'
import { createClient } from '@/lib/supabase/server'
import type { AppRole } from '@/lib/database.types'

type Member = {
  id: string
  email: string
  full_name: string | null
  role: AppRole
  is_active: boolean
}

/**
 * The roster.
 *
 * The old "Upwork connected?" column is gone: under central profiles a member
 * never authenticates to Upwork, so whether they personally hold a token is
 * neither true nor useful. What matters is which of the agency's profiles they
 * have been granted, which is what this shows instead.
 */
export default async function TeamPage() {
  const user = await requireUser()
  if (!can(user, 'team:manage') && user.role !== 'team_lead') redirect('/?error=forbidden')
  const supabase = await createClient()

  if (user.role === 'team_lead') {
    const { data: contact, error } = await supabase.from('member_contacts')
      .select('whatsapp_phone').eq('user_id', user.id).maybeSingle()
    return (
      <AppShell user={user}>
        <PageHead title="My contact number" meta="Add your WhatsApp number for work-related contact. Owners and managers can also manage it. Changes are recorded in Activity." />
        {error ? <Notice tone="stop">Could not load your number. Refresh before editing.</Notice> : (
          <div className="max-w-md rounded-[--radius] border bg-surface p-5">
            <h2 className="mb-3 font-medium">{user.full_name || user.email}</h2>
            <MemberPhone userId={user.id} phone={contact?.whatsapp_phone ?? null} />
          </div>
        )}
      </AppShell>
    )
  }

  const [{ data, error }, { data: grants }, { data: profiles }, { data: assignments }, { data: contacts, error: contactsError }, { data: reporting, error: reportingError }] =
    await Promise.all([
    supabase
      .from('app_users')
      .select('id, email, full_name, role, is_active')
      .order('is_active', { ascending: false })
      .order('email', { ascending: true }),
    supabase.from('profile_grants').select('user_id, profile_id, can_send'),
    supabase.from('v_profiles').select('id, label'),
    supabase.from('assignments').select('assigned_to, target_id').eq('target_type', 'room'),
    supabase.from('member_contacts').select('user_id, whatsapp_phone'),
    supabase.from('team_workload_settings').select('user_id, lead_id, manager_id'),
  ])

  const members = (data ?? []) as Member[]
  const leads = members.filter((m) => m.is_active && m.role === 'team_lead').map((m) => ({ id: m.id, name: m.full_name || m.email }))
  const managers = members.filter((m) => m.is_active && m.role === 'manager').map((m) => ({ id: m.id, name: m.full_name || m.email }))
  const reportingById = new Map((reporting ?? []).map((r) => [r.user_id, r]))
  const phoneByUser = new Map((contacts ?? []).map((c) => [c.user_id, c.whatsapp_phone]))
  const profileLabel = new Map((profiles ?? []).map((p) => [p.id, p.label]))

  const accessByUser = new Map<string, { id: string; label: string; canSend: boolean }[]>()
  for (const g of grants ?? []) {
    const list = accessByUser.get(g.user_id) ?? []
    list.push({
      id: g.profile_id,
      label: profileLabel.get(g.profile_id) ?? 'profile',
      canSend: g.can_send,
    })
    accessByUser.set(g.user_id, list)
  }

  const withoutAccess = members.filter(
    (m) =>
      m.is_active &&
      (accessByUser.get(m.id) ?? []).length === 0 &&
      !(assignments ?? []).some((a) => a.assigned_to === m.id),
  )

  return (
    <AppShell user={user}>
      <PageHead
        title="Team"
        meta="Members sign into the portal and work through the profiles you grant them. Nobody connects an Upwork account of their own."
      >
        <Link href="/workload" className={buttonClass()}>Team workload</Link>
        <Link href="/projects" className={buttonClass()}>Assign projects</Link>
      </PageHead>
      <div className="mb-5 min-w-0"><InviteMember canCreateOwner={can(user, 'roles:manage')} leads={leads} managers={managers} /></div>
      {!reportingError && <details className="mb-4 rounded border bg-surface p-4">
        <summary className="cursor-pointer font-medium">Reporting hierarchy · Manager → Team lead → Team member</summary>
        <p className="mt-2 text-xs text-soft">Reporting relationships only. Changing a team does not move projects or grant chat access.</p>
        {managers.map((manager) => <div key={manager.id} className="mt-3 border-l-2 pl-3">
          <p className="font-medium">{manager.name} · Manager</p>
          {leads.filter((lead) => reportingById.get(lead.id)?.manager_id === manager.id).map((lead) => <div key={lead.id} className="ml-3 mt-2 border-l pl-3 text-sm">
            <p>{lead.name} · Team lead</p>
            <p className="mt-1 text-xs text-soft">{members.filter((m) => m.is_active && m.role === 'team_member' && reportingById.get(m.id)?.lead_id === lead.id).map((m) => m.full_name || m.email).join(', ') || 'No team members assigned'}</p>
          </div>)}
          {!leads.some((lead) => reportingById.get(lead.id)?.manager_id === manager.id) && <p className="mt-1 text-xs text-soft">No team leads assigned</p>}
        </div>)}
        <p className="mt-3 text-xs text-warn">{leads.filter((l) => !managers.some((m) => m.id === reportingById.get(l.id)?.manager_id)).length} team leads need a manager · {members.filter((m) => m.is_active && m.role === 'team_member' && !leads.some((l) => l.id === reportingById.get(m.id)?.lead_id)).length} team members need a team lead. Assign them in the table below.</p>
      </details>}

      {error && <Notice tone="stop">Could not load the roster: {error.message}</Notice>}

      {withoutAccess.length > 0 && (
        <div className="mb-4">
          <Notice>
            <span className="tabular">{withoutAccess.length}</span> member
            {withoutAccess.length === 1 ? ' has' : 's have'} no profile access yet, so their inbox
            is empty. Grant them a profile — or an individual chat — under{' '}
            <Link href="/profiles" className="underline underline-offset-2">
              Profiles
            </Link>
            .
          </Notice>
        </div>
      )}

      {contactsError ? (
        <Notice tone="stop">Could not load member contact details. Refresh before editing members.</Notice>
      ) : members.length === 0 ? (
        <Empty title="No members yet">The first person to sign in becomes the owner.</Empty>
      ) : (
        <div className="overflow-x-auto rounded-[--radius] border border-line bg-surface">
          <table className="w-full text-sm">
            <thead className="border-b border-line bg-sunk text-left">
              <tr className="text-[11px] uppercase tracking-[0.1em] text-faint">
                <th className="px-4 py-2.5 font-medium">Member</th>
                <th className="px-4 py-2.5 font-medium">Role</th>
                <th className="px-4 py-2.5 font-medium">WhatsApp</th>
                <th className="px-4 py-2.5 font-medium">Reports to</th>
                <th className="px-4 py-2.5 font-medium">Conversation access</th>
                <th className="px-4 py-2.5 font-medium">Manage</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const access = accessByUser.get(m.id) ?? []
                const phone = phoneByUser.get(m.id) ?? null
                const assignedCount = (assignments ?? []).filter(
                  (a) => a.assigned_to === m.id,
                ).length
                return (
                  <tr
                    key={m.id}
                    className={`border-b border-line last:border-b-0 ${m.is_active ? '' : 'opacity-55'}`}
                  >
                    <td className="px-4 py-3 align-top">
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{m.full_name || '—'}</span>
                        {!m.is_active && <Badge tone="stop">deactivated</Badge>}
                      </div>
                      <div className="mt-0.5 text-xs text-soft">{m.email}</div>
                    </td>

                    <td className="px-4 py-3 align-top">
                      {can(user, 'roles:manage') && m.id !== user.id ? (
                        <RoleSelect userId={m.id} role={m.role} />
                      ) : (
                        <span className="text-soft" title={ROLE_DESCRIPTIONS[m.role]}>
                          {ROLE_LABELS[m.role]}
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3 align-top">
                      <MemberPhone userId={m.id} phone={phone} />
                    </td>

                    <td className="px-4 py-3 align-top">
                      {reportingError ? <span className="text-xs text-stop">Reporting unavailable. Refresh.</span> : m.role === 'team_member' || m.role === 'team_lead' ? (
                        <ReportingSelect key={`${m.id}:${m.role}:${reportingById.get(m.id)?.lead_id}:${reportingById.get(m.id)?.manager_id}`} userId={m.id} role={m.role} currentId={(m.role === 'team_member' ? reportingById.get(m.id)?.lead_id : reportingById.get(m.id)?.manager_id) ?? null} options={m.role === 'team_member' ? leads : managers} disabled={!m.is_active} />
                      ) : <span className="text-xs text-faint">{m.role === 'manager' ? 'Manages team leads' : '—'}</span>}
                    </td>

                    <td className="px-4 py-3 align-top">
                      {m.role === 'team_member' ? (
                        <span className="text-xs text-soft">
                          <span className="tabular font-medium text-ink">{assignedCount}</span>{' '}
                          assigned client thread{assignedCount === 1 ? '' : 's'} · approval required
                        </span>
                      ) : access.length === 0 ? (
                        <Link
                          href="/profiles"
                          className="text-xs text-warn underline underline-offset-2"
                        >
                          None yet — grant one
                        </Link>
                      ) : (
                        <ul className="flex flex-wrap gap-1.5">
                          {access.map((a) => (
                            <li key={a.id} className="flex items-center gap-1.5">
                              <ProfileAvatar profileId={a.id} label={a.label} size="xs" />
                              <span className="text-xs">
                                {a.label}
                                {!a.canSend && <span className="text-faint"> · read</span>}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>

                    <td className="px-4 py-3 align-top">
                      <MemberActions
                        userId={m.id}
                        fullName={m.full_name}
                        email={m.email}
                        whatsappPhone={phone}
                        isActive={m.is_active}
                        canDelete={can(user, 'roles:manage')}
                        isSelf={m.id === user.id}
                      />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="mt-4 text-xs text-faint">
        Deactivating a member ends their sessions and strips every grant. Reactivating does not
        restore access — grant it again deliberately.{' '}
        <Link href="/profiles" className={buttonClass('quiet', 'sm') + ' ml-1 align-middle'}>
          Manage profiles
        </Link>
      </p>
    </AppShell>
  )
}
