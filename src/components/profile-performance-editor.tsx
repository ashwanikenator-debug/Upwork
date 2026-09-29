'use client'

import { useState, useTransition } from 'react'

import {
  addProfileFeedback,
  refreshProfilePerformance,
  saveReputationSnapshot,
} from '@/app/performance/actions'
import type { ProfilePerformanceSnapshot } from '@/lib/database.types'
import { buttonClass, inputClass } from './ui'

type Result = { ok?: boolean; error?: string }

export function ProfilePerformanceEditor({
  profileId,
  current,
}: {
  profileId: string
  current: ProfilePerformanceSnapshot | null
}) {
  const [pending, startTransition] = useTransition()
  const [message, setMessage] = useState<string | null>(null)

  function run(action: () => Promise<Result>, success: string) {
    setMessage(null)
    startTransition(async () => {
      const result = await action()
      setMessage(result.error ?? success)
    })
  }

  return (
    <div className="space-y-5">
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          run(
            () =>
              saveReputationSnapshot({
                profileId,
                jss: form.get('jss'),
                publicRating: form.get('publicRating'),
                publicReviewCount: form.get('publicReviewCount'),
                lifetimeHours: form.get('lifetimeHours'),
                talentBadge: form.get('talentBadge'),
              }),
            'Today’s reputation snapshot was saved.',
          )
        }}
      >
        <div>
          <h3 className="text-sm font-semibold">Record public profile values</h3>
          <p className="mt-0.5 text-xs text-soft">
            Upwork does not expose these fields through the connected profile endpoint, so record
            them when they change or during the monthly review.
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Job Success Score">
            <input name="jss" type="number" min="0" max="100" defaultValue={current?.jss ?? ''} placeholder="e.g. 96" className={inputClass()} />
          </Field>
          <Field label="Public rating">
            <input name="publicRating" type="number" min="0" max="5" step="0.01" defaultValue={current?.public_rating ?? ''} placeholder="e.g. 4.92" className={inputClass()} />
          </Field>
          <Field label="Public review count">
            <input name="publicReviewCount" type="number" min="0" step="1" defaultValue={current?.public_review_count ?? ''} placeholder="e.g. 84" className={inputClass()} />
          </Field>
          <Field label="Lifetime hours">
            <input name="lifetimeHours" type="number" min="0" step="0.01" defaultValue={current?.lifetime_hours ?? ''} placeholder="e.g. 12540" className={inputClass()} />
          </Field>
          <Field label="Talent badge">
            <select name="talentBadge" defaultValue={current?.talent_badge ?? ''} className={inputClass('sm:col-span-2')}>
              <option value="">No badge / not recorded</option>
              <option>Rising Talent</option>
              <option>Top Rated</option>
              <option>Top Rated Plus</option>
              <option>Expert-Vetted</option>
            </select>
          </Field>
        </div>
        <div className="flex flex-wrap gap-2">
          <button disabled={pending} className={buttonClass('primary')}>
            {pending ? 'Saving…' : 'Save today’s snapshot'}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => refreshProfilePerformance(profileId), 'Latest Upwork totals were saved.')}
            className={buttonClass('quiet')}
          >
            Pull available totals from Upwork
          </button>
        </div>
      </form>

      <form
        className="space-y-3 border-t border-line pt-5"
        onSubmit={(event) => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          run(
            () =>
              addProfileFeedback({
                profileId,
                clientName: form.get('clientName'),
                contractTitle: form.get('contractTitle'),
                rating: form.get('rating'),
                feedbackText: form.get('feedbackText'),
                endedOn: form.get('endedOn'),
              }),
            'Feedback was added to the latest-five view.',
          )
        }}
      >
        <div>
          <h3 className="text-sm font-semibold">Add completed-contract feedback</h3>
          <p className="mt-0.5 text-xs text-soft">Keep the last five ratings and the reason behind any drop visible.</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Client">
            <input name="clientName" placeholder="Client name" className={inputClass()} />
          </Field>
          <Field label="Contract title">
            <input name="contractTitle" required placeholder="Contract title" className={inputClass()} />
          </Field>
          <Field label="Rating">
            <input name="rating" required type="number" min="1" max="5" step="0.1" placeholder="5.0" className={inputClass()} />
          </Field>
          <Field label="Contract ended">
            <input name="endedOn" type="date" className={inputClass()} />
          </Field>
        </div>
        <Field label="Public feedback note">
          <textarea name="feedbackText" rows={3} placeholder="Optional: what the client said" className={inputClass('resize-y')} />
        </Field>
        <button disabled={pending} className={buttonClass('quiet')}>
          {pending ? 'Saving…' : 'Add feedback'}
        </button>
      </form>

      {message && <p className="text-xs text-soft" role="status">{message}</p>}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-xs font-medium text-soft">
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  )
}
