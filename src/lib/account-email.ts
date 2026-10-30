import { z } from 'zod'

export type AccountEmailStatus = 'accepted' | 'disabled' | 'not_configured' | 'skipped' | 'failed' | 'unknown'
export const ACCOUNT_EMAIL_STATUS: Record<AccountEmailStatus, string> = {
  accepted: 'Welcome email accepted by the mail server. Inbox delivery is not confirmed.',
  disabled: 'Welcome email is disabled. Share these login details privately with this member.',
  not_configured: 'Welcome email was not sent: mail configuration is incomplete. Share login details privately.',
  skipped: 'Welcome email was not sent because account setup needs repair.',
  failed: 'The mail server rejected the welcome email. The account is created; share login details privately.',
  unknown: 'Welcome email delivery could not be confirmed. The account is created. Check before sharing details again.',
}

export function accountEmailConfig(env: Record<string, string | undefined>) {
  if (env.ACCOUNT_EMAIL_ENABLED !== 'true') return null
  const host = env.ACCOUNT_SMTP_HOST?.trim() ?? ''
  const port = Number(env.ACCOUNT_SMTP_PORT || 465)
  const user = env.ACCOUNT_SMTP_USER?.trim() ?? ''
  const pass = env.ACCOUNT_SMTP_PASS ?? ''
  const from = env.ACCOUNT_SMTP_FROM?.trim() ?? ''
  if (!/^[a-z0-9.-]+$/i.test(host) || ![465, 587].includes(port) || !user || /[\r\n]/.test(user) || !pass || !z.email().safeParse(from).success) return null
  try {
    const app = new URL(env.NEXT_PUBLIC_APP_URL ?? '')
    if (app.protocol !== 'https:' || app.username || app.password || app.search || app.hash || app.pathname !== '/') return null
    return { host, port, user, pass, from, loginUrl: new URL('/login', app).href }
  } catch { return null }
}

export type WelcomeAccount = { email: string; fullName: string; password: string; workspace?: 'bidding' }
export type WelcomeMessage = { from: { name: string; address: string }; to: string; subject: string; text: string }

/** One recipient, plain text only. Never persist or log this object. */
export function welcomeMessage(account: WelcomeAccount, config: { from: string; loginUrl: string }): WelcomeMessage {
  if (!z.email().safeParse(account.email).success) throw new Error('Invalid welcome recipient')
  return {
    from: { name: 'Softtrix CRM', address: config.from },
    to: account.email,
    subject: 'Your Softtrix CRM account has been created',
    text: `Hello ${account.fullName},\n\nYour Softtrix CRM account has been created.\n\nLogin: ${config.loginUrl}\nEmail: ${account.email}\nPassword: ${account.password}\n\nYou can sign in using these details. A password change is not required on first login. Keep this email private and do not forward your login details.\n\n${account.workspace === 'bidding' ? 'Open the Bidding workspace after signing in. Your bidding reporting role has been assigned.' : 'Your assigned project chats will appear in Inbox. Contact your manager if you need access.'}\n\nSofttrix CRM`,
  }
}

/** Mail failure never turns an already-created account into a failed invite. No automatic retries. */
export async function deliverWelcomeEmail(account: WelcomeAccount, provisioned: boolean,
  env: Record<string, string | undefined>,
  send: (message: WelcomeMessage, config: NonNullable<ReturnType<typeof accountEmailConfig>>) => Promise<boolean>): Promise<AccountEmailStatus> {
  if (!provisioned) return 'skipped'
  if (env.ACCOUNT_EMAIL_ENABLED !== 'true') return 'disabled'
  const config = accountEmailConfig(env)
  if (!config) return 'not_configured'
  try {
    return await send(welcomeMessage(account, config), config) ? 'accepted' : 'failed'
  } catch {
    // Even timeouts can happen after acceptance. Never expose SMTP errors or retry a credential email.
    return 'unknown'
  }
}
