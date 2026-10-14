import 'server-only'
import nodemailer from 'nodemailer'
import { accountEmailConfig, deliverWelcomeEmail, type WelcomeAccount } from './account-email'

export function accountMailReady() { return Boolean(accountEmailConfig(process.env)) }

export async function sendAccountWelcome(account: WelcomeAccount, provisioned: boolean) {
  return deliverWelcomeEmail(account, provisioned, process.env, async (message, config) => {
    const transport = nodemailer.createTransport({
      host: config.host, port: config.port, secure: config.port === 465, requireTLS: true,
      auth: { user: config.user, pass: config.pass },
      connectionTimeout: 5000, greetingTimeout: 5000, dnsTimeout: 5000, socketTimeout: 10000,
      disableFileAccess: true, disableUrlAccess: true, logger: false, debug: false,
    })
    try {
      const result = await transport.sendMail(message)
      return result.accepted.some((recipient) => String(recipient).toLowerCase() === account.email.toLowerCase())
    } finally { transport.close() }
  })
}
