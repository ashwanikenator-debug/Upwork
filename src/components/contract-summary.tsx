import type { RoomContractView } from '@/lib/database.types'

function includes(value: string | null, token: string): boolean {
  return value?.toUpperCase().includes(token) ?? false
}

export function contractLabel(contract: RoomContractView | null): string | null {
  if (!contract) return null
  if (includes(contract.contract_kind, 'WEEKLY')) return 'Weekly contract'
  if (includes(contract.contract_type, 'HOURLY')) return 'Hourly contract'
  if (
    includes(contract.contract_type, 'FIXED') ||
    includes(contract.contract_type, 'MILESTONE')
  ) {
    return 'Milestone contract'
  }
  return contract.contract_kind || contract.contract_type || 'Contract'
}

function money(amount: number | null, currency: string | null): string | null {
  if (amount === null || !Number.isFinite(amount)) return null
  return `${currency ?? ''} ${amount.toFixed(2)}`.trim()
}

export function ContractBadge({ contract }: { contract: RoomContractView | null }) {
  const label = contractLabel(contract)
  if (!label) return null

  return (
    <span className="shrink-0 rounded-full border border-line bg-sunk px-2 py-1 text-[10px] font-medium text-soft">
      {label}
      {contract?.weekly_hours_limit !== null && contract?.weekly_hours_limit !== undefined
        ? ` · ${contract.weekly_hours_limit} h/week`
        : ''}
    </span>
  )
}

export function ContractSummary({ contract }: { contract: RoomContractView | null }) {
  if (!contract) return null

  const label = contractLabel(contract)
  const hourly = money(contract.hourly_rate, contract.currency)
  const weekly = money(contract.weekly_charge_amount, contract.currency)

  return (
    <section className="rounded-[--radius] border border-line bg-surface p-4">
      <h2 className="text-sm font-semibold">Contract</h2>
      <p className="mt-1.5 text-[13px] font-semibold leading-snug">
        {contract.title || contract.client_name || 'Client contract'}
      </p>

      <dl className="mt-2 space-y-1">
        <div className="flex justify-between gap-3 text-xs">
          <dt className="text-faint">Type</dt>
          <dd className="font-medium">{label}</dd>
        </div>
        {contract.weekly_hours_limit !== null && (
          <div className="flex justify-between gap-3 text-xs">
            <dt className="text-faint">Weekly limit</dt>
            <dd className="tabular font-medium">{contract.weekly_hours_limit} hours</dd>
          </div>
        )}
        {hourly && (
          <div className="flex justify-between gap-3 text-xs">
            <dt className="text-faint">Hourly rate</dt>
            <dd className="tabular font-medium">{hourly} / hr</dd>
          </div>
        )}
        {weekly && (
          <div className="flex justify-between gap-3 text-xs">
            <dt className="text-faint">Weekly amount</dt>
            <dd className="tabular font-medium">{weekly}</dd>
          </div>
        )}
      </dl>
    </section>
  )
}
