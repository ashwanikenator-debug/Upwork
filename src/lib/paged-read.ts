/** Read beyond PostgREST's response cap without silently accepting partial data. */
export async function pagedRead<T>(
  read: (from: number, to: number) => PromiseLike<{data: T[] | null; error: unknown}>,
  maxRows = 10000,
) {
  const data: T[] = []
  const pageSize = 500
  for (let from = 0; from < maxRows; from += pageSize) {
    const result = await read(from, Math.min(from + pageSize, maxRows) - 1)
    if (result.error) return {data: null, error: result.error}
    const rows = result.data ?? []
    data.push(...rows)
    if (rows.length < pageSize) return {data, error: null}
  }
  return {data: null, error: new Error('Inbox result exceeds the supported page limit')}
}
