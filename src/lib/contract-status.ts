/** Contract states that belong in the agency's working inbox. */
export const WORKING_CONTRACT_STATUSES = ['ACTIVE', 'PAUSED'] as const

export type WorkingContractStatus = (typeof WORKING_CONTRACT_STATUSES)[number]

export function normalizeContractStatus(value: string | null | undefined): string | null {
  const normalized = value?.trim().toUpperCase()
  return normalized || null
}

/**
 * Upwork sends contract states as strings. Normalize defensively at the UI
 * boundary so a casing change cannot turn an active client into a blank badge.
 */
export function asWorkingContractStatus(value: string | null | undefined): WorkingContractStatus | null {
  const normalized = normalizeContractStatus(value)
  return WORKING_CONTRACT_STATUSES.includes(normalized as WorkingContractStatus)
    ? (normalized as WorkingContractStatus)
    : null
}

export function contractStatusLabel(status: WorkingContractStatus): 'Active' | 'Paused' {
  return status === 'ACTIVE' ? 'Active' : 'Paused'
}
