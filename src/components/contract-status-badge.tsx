import {
  contractStatusLabel,
  type WorkingContractStatus,
} from '@/lib/contract-status'

export function ContractStatusBadge({ status }: { status: WorkingContractStatus }) {
  const active = status === 'ACTIVE'

  return (
    <span
      className={[
        'inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-px text-[9.5px] font-semibold',
        active
          ? 'border-ok/35 bg-ok/10 text-ok'
          : 'border-warn/40 bg-warn-tint text-warn',
      ].join(' ')}
    >
      <span
        aria-hidden
        className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-ok' : 'bg-warn'}`}
      />
      {contractStatusLabel(status)}
    </span>
  )
}
