import 'server-only'
import nodemailer from 'nodemailer'
import { accountEmailConfig, deliverWelcomeEmail, type WelcomeAccount } from './account-email'

export function accountMailReady() { return Boolean(accountEmailConfig(process.env)) }

export async function sendPasswordRecovery(email:string,url:string):Promise<'accepted'|'failed'|'unknown'|'not_configured'> {
  const config=accountEmailConfig(process.env)
  if(!config)return 'not_configured'
  const transport=nodemailer.createTransport({host:config.host,port:config.port,secure:config.port===465,requireTLS:true,
    auth:{user:config.user,pass:config.pass},connectionTimeout:5000,greetingTimeout:5000,dnsTimeout:5000,socketTimeout:10000,
    disableFileAccess:true,disableUrlAccess:true,logger:false,debug:false})
  try{
    const result=await transport.sendMail({from:{name:'Softtrix CRM',address:config.from},to:email,subject:'Reset your Softtrix CRM password',
      text:`A password reset was requested for your Softtrix CRM account.\n\nChoose a new password here:\n${url}\n\nThis link expires in 20 minutes and can be used once. Opening the link alone does not change your password. If you did not request this, ignore this email.\n\nSofttrix CRM`})
    return result.accepted.some(r=>String(r).toLowerCase()===email.toLowerCase())?'accepted':'failed'
  }catch{return 'unknown'}finally{transport.close()}
}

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
