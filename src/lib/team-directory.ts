import type { AppRole } from './database.types'

export type DirectoryMember = {
  id: string; email: string; full_name: string | null; role: AppRole; is_active: boolean
  phone: string | null; reportingId: string | null; assignedCount: number
  profiles: { id: string; label: string; canSend: boolean }[]
}
export type DirectoryFilters = { query: string; role: string; status: string; reporting: string }

export function needsReporting(member: DirectoryMember, members: DirectoryMember[]) {
  const parentRole = member.role === 'team_member' ? 'team_lead' : member.role === 'team_lead' ? 'manager' : null
  return member.is_active && parentRole !== null && !members.some((m) => m.id === member.reportingId && m.is_active && m.role === parentRole)
}

export function filterTeam(members: DirectoryMember[], filters: DirectoryFilters) {
  const query = filters.query.trim().toLocaleLowerCase()
  const phoneQuery = query.replace(/[\s()+.-]/g,'')
  return members.filter((m) => {
    if (filters.status === 'active' && !m.is_active || filters.status === 'inactive' && m.is_active) return false
    if (filters.role && m.role !== filters.role) return false
    if (filters.reporting === 'missing' && !needsReporting(m,members)) return false
    if (filters.reporting && filters.reporting !== 'missing' && m.reportingId !== filters.reporting &&
      !(m.role === 'team_member' && members.some((lead) => lead.id === m.reportingId && lead.role === 'team_lead' && lead.reportingId === filters.reporting))) return false
    return !query || `${m.full_name ?? ''} ${m.email}`.toLocaleLowerCase().includes(query) ||
      Boolean(phoneQuery && /^[0-9]+$/.test(phoneQuery) && m.phone?.replace(/\D/g,'').includes(phoneQuery))
  }).sort((a,b) => (a.full_name || a.email).localeCompare(b.full_name || b.email))
}
