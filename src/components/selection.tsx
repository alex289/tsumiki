import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { Item } from './item-actions'

export function rowOf(id: string) {
  return document.querySelector<HTMLElement>('[data-item="' + CSS.escape(id) + '"]')
}
export function visibleRows() {
  return [...document.querySelectorAll<HTMLElement>('main [data-item]')].filter((row) =>
    row.checkVisibility(),
  )
}

type Selection = {
  // Whether this page has a list whose items can be selected.
  possible: boolean
  // While active, rows show a checkbox and a click selects them instead of opening them.
  active: boolean
  // Only items on the page. Rows that a filter hides are never changed.
  chosen: Item[]
  has: (id: string) => boolean
  start: () => void
  set: (ids: string[], on: boolean) => void
  toggle: (id: string) => void
  // Selects everything between the last selected row, or the given one, and this one.
  extend: (id: string, from?: string) => void
  clear: () => void
  offer: (items: Item[]) => () => void
}
export const SelectionContext = createContext<Selection | null>(null)
export function useSelection() {
  const value = useContext(SelectionContext)
  if (!value) throw new Error('Missing selection')
  return value
}
// Offers the items of a list for selection.
export function useSelectable(items: Item[] | undefined) {
  const { offer } = useSelection()
  useEffect(() => {
    if (items) return offer(items)
  }, [items, offer])
}

const none: Item[] = []
const nothing: ReadonlySet<string> = new Set()
export function useSelectionState(page: string): Selection {
  const [offered, setOffered] = useState(none)
  // A selection belongs to the page it was made on.
  const [state, setState] = useState({ page, active: false, ids: nothing })
  const last = useRef<string>(undefined)
  // Coming back later starts without one.
  if (state.page !== page) setState({ page, active: false, ids: nothing })
  const { active, ids } = state.page === page ? state : { active: false, ids: nothing }
  useEffect(() => {
    last.current = undefined
  }, [page])

  const offer = useCallback((items: Item[]) => {
    setOffered(items)
    return () => setOffered((current) => (current === items ? none : current))
  }, [])
  const set = useCallback(
    (changed: string[], on: boolean) =>
      setState((old) => {
        const next = new Set(old.page === page ? old.ids : nothing)
        for (const id of changed) {
          if (on) next.add(id)
          else next.delete(id)
        }
        return { page, active: true, ids: next }
      }),
    [page],
  )
  const toggle = useCallback(
    (id: string) => {
      last.current = id
      set([id], !ids.has(id))
    },
    [ids, set],
  )
  const extend = useCallback(
    (id: string, from?: string) => {
      const rows = visibleRows().map((row) => row.dataset.item!)
      const start = rows.indexOf((ids.size ? last.current : from) ?? id)
      const end = rows.indexOf(id)
      last.current = id
      set(start < 0 ? [id] : rows.slice(Math.min(start, end), Math.max(start, end) + 1), true)
    },
    [ids, set],
  )
  const start = useCallback(() => set([], true), [set])
  const clear = useCallback(() => {
    last.current = undefined
    setState({ page, active: false, ids: nothing })
  }, [page])
  const has = useCallback((id: string) => ids.has(id), [ids])
  const chosen = useMemo(() => offered.filter((i) => ids.has(i.id)), [offered, ids])
  const possible = !!offered.length
  return useMemo(
    () => ({
      possible,
      active: active && possible,
      chosen,
      has,
      start,
      set,
      toggle,
      extend,
      clear,
      offer,
    }),
    [possible, active, chosen, has, start, set, toggle, extend, clear, offer],
  )
}
