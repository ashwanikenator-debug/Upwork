/** Server-side transport only. Browser clients keep the public Supabase URL. */
export function dataServiceFetch(fetcher: typeof fetch = fetch): typeof fetch {
  return async (input, init) => {
    const original = new URL(input instanceof Request ? input.url : String(input))
    const url = new URL(original)
    const publicOrigin = process.env.NEXT_PUBLIC_SUPABASE_URL
    if (publicOrigin && url.origin === new URL(publicOrigin).origin) {
      for (const [prefix, destination] of [
        ['/rest/v1', process.env.SUPABASE_INTERNAL_REST_URL],
        ['/auth/v1', process.env.SUPABASE_INTERNAL_AUTH_URL],
      ] as const) {
        if (destination && (url.pathname === prefix || url.pathname.startsWith(prefix + '/'))) {
          const base = new URL(destination)
          url.protocol = base.protocol
          url.host = base.host
          url.pathname = base.pathname.replace(/\/$/, '') + url.pathname.slice(prefix.length)
          break
        }
      }
    }
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
    const upstreamSignal = init?.signal ?? (input instanceof Request ? input.signal : null)
    const deadline = AbortSignal.timeout(method === 'GET' || method === 'HEAD' ? 8000 : 30000)
    const signal = upstreamSignal ? AbortSignal.any([upstreamSignal, deadline]) : deadline
    const start = Date.now()
    // Resource name only: never log tokens, query strings, message bodies or user IDs.
    const resource = original.pathname.split('/').slice(0, 4).join('/')
    try {
      const response = await fetcher(input instanceof Request ? new Request(url, input) : url, {...init, signal})
      if (!response.ok || Date.now() - start > 1500) console.warn('data_service_response', {resource, status:response.status, ms:Date.now()-start})
      return response
    } catch (error) {
      console.warn('data_service_unavailable', {resource, ms:Date.now()-start})
      throw error
    }
  }
}
