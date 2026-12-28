import {
  autocompletion,
  insertCompletionText,
  type CompletionSource,
} from '@codemirror/autocomplete'
import { EditorView } from '@codemirror/view'
import { suggest, type Suggestion } from '../lib/suggest'
import { wikiSpans } from '../lib/wiki'

function describe(option: Suggestion) {
  if (option.kind === 'person') return { displayLabel: option.name, detail: option.email }
  const { target } = option
  return target.kind === 'doc'
    ? { displayLabel: target.title, detail: 'Doc' }
    : { displayLabel: target.key + '  ' + target.title, detail: target.status }
}

export function textCompletion(sources: () => Parameters<typeof suggest>[2]) {
  const source: CompletionSource = ({ state, pos }) => {
    const list = suggest(state.doc.toString(), pos, sources())
    if (!list) return null
    const behind = list.to - pos
    return {
      from: list.from,
      filter: false,
      options: list.options.map((option) => ({
        ...describe(option),
        label: option.insert,
        apply(view, _option, from, to) {
          view.dispatch(insertCompletionText(view.state, option.insert, from, to + behind))
        },
      })),
    }
  }
  return autocompletion({
    override: [source],
    icons: false,
    interactionDelay: 0,
    activateOnTypingDelay: 60,
  })
}

// Ctrl or ⌘ and a click on [[a link]] opens its target without leaving the editor.
export function wikiNavigation(open: (name: string) => void) {
  return EditorView.domEventHandlers({
    mousedown(event, view) {
      if (event.button !== 0 || !(event.ctrlKey || event.metaKey)) return false
      const position = view.posAtCoords({ x: event.clientX, y: event.clientY })
      if (position === null) return false
      const link = wikiSpans(view.state.doc.toString()).find(
        ({ from, to }) => position >= from && position <= to,
      )
      if (!link) return false
      event.preventDefault()
      open(link.key)
      return true
    },
  })
}
