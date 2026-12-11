export const ACTIVE_CHILD_KEY = 'kidpet-active-child'

export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json() as Promise<T>
}

export function savedChildId(children: { id: string }[]) {
  if (typeof window === 'undefined') return null
  const saved = window.localStorage.getItem(ACTIVE_CHILD_KEY)
  return saved && children.some((c) => c.id === saved) ? saved : null
}

export function rememberChild(id: string) {
  if (typeof window !== 'undefined') window.localStorage.setItem(ACTIVE_CHILD_KEY, id)
}
