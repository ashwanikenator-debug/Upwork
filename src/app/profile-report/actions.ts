'use server'
import { revalidatePath } from 'next/cache'
import { requireUser } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { z } from 'zod'

export async function changeReportAccess(form: FormData) {
  const user = await requireUser()
  if (user.role !== 'owner') throw new Error('Only owners can change report access')
  const id = z.uuid().parse(form.get('userId'))
  const enabled = z.enum(['true','false']).parse(form.get('enabled')) === 'true'
  const db = await createClient()
  const { error } = await db.rpc('set_profile_report_access',{p_user_id:id,p_enabled:enabled})
  if (error) throw new Error('Could not update report access. Refresh and retry.')
  revalidatePath('/profile-report')
  revalidatePath('/', 'layout')
}
