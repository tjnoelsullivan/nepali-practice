// Sends email through Resend (needs a domain verified in Resend) or a Gmail account (an app password).
import nodemailer from 'nodemailer'

export type Mail = { to: string[]; subject: string; text: string; html: string }

export function mailer(): 'resend' | 'gmail' | null {
  if (process.env.RESEND_API_KEY && process.env.REPORT_FROM) return 'resend'
  if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) return 'gmail'
  return null
}

export async function sendMail(m: Mail): Promise<void> {
  const how = mailer()
  if (how === 'resend') {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: process.env.REPORT_FROM, to: m.to, subject: m.subject, text: m.text, html: m.html }),
    })
    if (!r.ok) throw new Error(`resend-${r.status}`)
    return
  }
  if (how === 'gmail') {
    const user = process.env.GMAIL_USER!
    const t = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user, pass: process.env.GMAIL_APP_PASSWORD!.replace(/\s+/g, '') },
    })
    await t.sendMail({ from: { name: 'Saathi', address: user }, to: m.to, subject: m.subject, text: m.text, html: m.html })
    return
  }
  throw new Error('mail-not-configured')
}
