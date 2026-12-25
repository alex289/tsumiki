import {
  autocompletion,
  insertCompletionText,
  type CompletionSource,
} from '@codemirror/autocomplete'
import { EditorView } from '@codemirror/view'
import { targetKey, wikiSpans, type WikiTarget } from '../lib/wiki'
import { titleKey } from '../lib/docs'

export function wikiCompletion(targets: () => WikiTarget[]) {
  const source: CompletionSource = (context) => {
    const match = context.matchBefore(/\[\[[^\]\n[]*$/)
    if (!match) return null
    const query = titleKey(match.text.slice(2))
    const options = targets().filter((t) => titleKey(targetKey(t) + ' ' + t.title).includes(query))
    return {
      from: match.from + 2,
      filter: false,
      options: options.map((target) => {
        const label = targetKey(target)
        return {
          label,
          displayLabel: target.kind === 'issue' ? label + '  ' + target.title : label,
          detail: target.kind === 'issue' ? target.status : 'Doc',
          apply(view, _option, from, to) {
            const close = view.state.sliceDoc(to, to + 2).match(/^\]{1,2}/)?.[0].length ?? 0
            view.dispatch(insertCompletionText(view.state, label + ']]', from, to + close))
          },
        }
      }),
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
