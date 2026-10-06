/** No credentials are exposed by this predicate. Delivery is an explicit opt-in. */
export function reportEmailConfigured(env: Record<string,string | undefined>) {
  const port = Number(env.REPORT_SMTP_PORT || 587)
  return env.REPORT_EMAIL_ENABLED === 'true' && !!env.REPORT_SMTP_HOST
    && !!env.REPORT_SMTP_USER && !!env.REPORT_SMTP_PASS && !!env.REPORT_SMTP_FROM
    && [465,587].includes(port)
}
