import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import type { EditorView } from '@codemirror/view'

export const modes = ['Edit', 'Split', 'Preview'] as const
export type Mode = (typeof modes)[number]
const modeKey = 'tsumiki-doc-mode'
// Two texts next to each other need this much room, including the details at the edge.
const splitWidth = 1152

const noUpdates = () => () => {}
function storedMode(): Mode {
  try {
    if (localStorage.getItem(modeKey) === 'Edit') return 'Edit'
  } catch {}
  return 'Split'
}
// Wide pages show both sides, unless someone chose the editor alone. On narrow pages, a split
// view shows only the editor.
export function useDocMode() {
  const frame = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(false)
  const stored = useSyncExternalStore<Mode>(noUpdates, storedMode, () => 'Edit')
  const [chosen, setChosen] = useState<Mode>()
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setWide(entry.contentRect.width >= splitWidth)
    })
    observer.observe(frame.current!)
    return () => observer.disconnect()
  }, [])
  function choose(mode: Mode) {
    setChosen(mode)
    // The preview is a short look, and narrow pages offer no split view to decide about.
    if (mode === 'Preview' || !wide) return
    try {
      localStorage.setItem(modeKey, mode)
    } catch {}
  }
  const preferred = chosen ?? stored
  const mode: Mode = preferred === 'Split' && !wide ? 'Edit' : preferred
  return { frame, wide, mode, choose }
}

// Scrolls the preview to the passage at the top of the editor. Both sides have the same
// headings, and between two of them the position is estimated.
export function useFollow(
  on: boolean,
  editorRef: RefObject<EditorView | null>,
  rendered: RefObject<HTMLElement | null>,
  headings: { offset: number }[],
) {
  useEffect(() => {
    if (!on) return
    let frame = 0
    function follow() {
      const view = editorRef.current
      const pane = rendered.current
      if (!view || !pane) return
      const top = -view.contentDOM.getBoundingClientRect().top
      if (top <= 0) return pane.scrollTo({ top: 0 })
      const start = pane.getBoundingClientRect().top - pane.scrollTop
      const titles = [...pane.querySelectorAll('h1,h2,h3,h4,h5,h6')]
      const marks = [
        { from: 0, to: 0 },
        ...headings.slice(0, titles.length).map(({ offset }, i) => ({
          from: view.lineBlockAt(Math.min(offset, view.state.doc.length)).top,
          to: titles[i].getBoundingClientRect().top - start,
        })),
        { from: view.contentHeight, to: pane.scrollHeight },
      ]
      const found = marks.findIndex((mark) => mark.from > top)
      // Long details can scroll the page past the end of the text.
      const next = found < 0 ? marks.length - 1 : Math.max(1, found)
      const [a, b] = [marks[next - 1], marks[next]]
      const share = b.from > a.from ? Math.min(1, (top - a.from) / (b.from - a.from)) : 0
      pane.scrollTo({ top: a.to + share * (b.to - a.to) })
    }
    function schedule() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(follow)
    }
    schedule()
    window.addEventListener('scroll', schedule, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
    }
  }, [on, editorRef, rendered, headings])
}
