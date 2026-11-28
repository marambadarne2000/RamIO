import { useCallback, useEffect, useState } from 'react'
import type { RangeKey } from './types'

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly code?: string) {
    super(status === 404 ? 'האתר המבוקש לא נמצא.' : status === 503
      ? 'הנתונים אינם זמינים כרגע. אפשר לנסות שוב בעוד רגע.'
      : 'לא הצלחנו לטעון את הנתונים. בדקי שהשרת פועל ונסי שוב.')
  }
}

export async function mutateWebsite<T>(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: object): Promise<T | null> {
  let response: Response
  try {
    response = await fetch(path, { method, signal: AbortSignal.timeout(12000), headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  } catch { throw new ApiError(0) }
  if (!response.ok) {
    const problem = await response.json().catch(() => ({})) as { code?: string }
    throw new ApiError(response.status, problem.code)
  }
  return response.status === 204 ? null : await response.json() as T
}

async function readJson<T>(path: string, signal: AbortSignal): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, { signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]), headers: { Accept: 'application/json' } })
  } catch (error) {
    if (signal.aborted) throw error
    throw new ApiError(0)
  }
  if (!response.ok) {
    const problem = await response.json().catch(() => ({})) as { code?: string }
    throw new ApiError(response.status, problem.code)
  }
  try { return await response.json() as T } catch { throw new ApiError(0) }
}

export function useResource<T>(path: string | null, keepPreviousOnReload = false) {
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState<{ path: string | null; revision: number; data: T | null; loading: boolean; error: ApiError | null }>({ path, revision, data: null, loading: path !== null, error: null })
  const reload = useCallback(() => setRevision(value => value + 1), [])
  useEffect(() => {
    const controller = new AbortController()
    if (path === null) { setState({ path, revision, data: null, loading: false, error: null }); return }
    setState(previous => ({ path, revision, data: keepPreviousOnReload && previous.path === path ? previous.data : null, loading: true, error: null }))
    void readJson<T>(path, controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ path, revision, data, loading: false, error: null })
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setState({ path, revision, data: null, loading: false, error: error instanceof ApiError ? error : new ApiError(0) })
    })
    return () => controller.abort()
  }, [path, revision, keepPreviousOnReload])
  // Never expose a previous target's data/actions, even in the render before effect cleanup.
  const visible = state.path === path && (state.revision === revision || keepPreviousOnReload) ? state : { data: null, loading: path !== null, error: null }
  return { ...visible, reload }
}

export function rangeQuery(range: RangeKey, now: Date): string {
  const days = range === 'day' ? 1 : range === 'week' ? 7 : 30
  const from = new Date(now.getTime() - days * 86400000)
  return new URLSearchParams({ from: from.toISOString(), to: now.toISOString() }).toString()
}
