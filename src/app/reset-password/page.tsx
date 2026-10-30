import {ResetPasswordForm} from '@/components/password-recovery-form'
export default function ResetPasswordPage(){
  return <main className="flex min-h-screen items-center justify-center px-6"><section className="w-full max-w-md rounded-xl border bg-surface p-6"><h1 className="text-xl font-semibold">Choose a new password</h1><p className="mt-2 text-sm text-soft">Use at least 10 characters. Reset links expire after 20 minutes and work once.</p><ResetPasswordForm/></section></main>
}
