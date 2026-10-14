// Run inside the portal container. Read settings from stdin; never put secrets in argv.
import { createRequire } from 'node:module'
const nodemailer = createRequire('/app/package.json')('nodemailer')

async function main() {
  let input = ''
  for await (const chunk of process.stdin) input += chunk
  const settings = JSON.parse(input)
  if (!settings.host || ![465, 587].includes(settings.port) || !settings.user || !settings.pass || !settings.from) throw new Error('Configuration incomplete')
  const transport = nodemailer.createTransport({
    host: settings.host, port: settings.port, secure: settings.port === 465, requireTLS: true,
    auth: { user: settings.user, pass: settings.pass },
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000, dnsTimeout: 5000,
    disableFileAccess: true, disableUrlAccess: true, logger: false, debug: false,
  })
  try {
    await transport.verify()
    console.log('SMTP authentication verified over TLS.')
    if (process.argv.includes('--send-test')) {
      if (!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(settings.to ?? '')) throw new Error('One approved test recipient is required')
      const result = await transport.sendMail({
        from: { name: 'Softtrix CRM', address: settings.from }, to: settings.to,
        subject: 'Softtrix CRM — email setup test',
        text: 'This is the email configuration test you requested for Softtrix CRM. The CRM can authenticate with the configured mail server and submit this message. No account was created or password changed, and no user credentials are included in this test. Please confirm that this message reached your inbox.',
      })
      console.log(JSON.stringify({ testAccepted: result.accepted.length === 1, rejectedCount: result.rejected.length }))
    }
  } finally { transport.close() }
}
main().catch((error) => {
  // Do not print provider responses, exception messages, connection strings or secrets.
  console.error('Mail check failed:', ['EAUTH', 'ETIMEDOUT', 'ECONNECTION', 'ESOCKET', 'EENVELOPE'].includes(error?.code) ? error.code : 'unclassified')
  process.exitCode = 1
})
