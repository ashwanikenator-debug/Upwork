import {ForgotPasswordForm} from '@/components/password-recovery-form'
export default function ForgotPasswordPage(){
  return <main className="flex min-h-screen items-center justify-center px-6"><section className="w-full max-w-md rounded-xl border bg-surface p-6"><h1 className="text-xl font-semibold">Forgot password?</h1><p className="mt-2 text-sm text-soft">Enter the email used for your portal account. You do not need your old password.</p><ForgotPasswordForm/></section></main>
}
