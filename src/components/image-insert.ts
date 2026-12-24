import { StateEffect, StateField } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { imageFiles, pastedImages } from './image-upload'

type Upload = (files: File[]) => Promise<string>
type Place = { id: symbol; at: number }
const start = StateEffect.define<Place>()
const end = StateEffect.define<symbol>()
// Where running uploads belong. The places move along while people keep typing.
const places = StateField.define<Place[]>({
  create: () => [],
  update(value, tr) {
    let next = value.map(({ id, at }) => ({ id, at: tr.changes.mapPos(at) }))
    for (const effect of tr.effects) {
      if (effect.is(start)) next = [...next, effect.value]
      if (effect.is(end)) next = next.filter((place) => place.id !== effect.value)
    }
    return next
  },
})

export async function insertImages(
  view: EditorView,
  files: File[],
  upload: Upload,
  position = view.state.selection.main.to,
) {
  const id = Symbol()
  view.dispatch({ effects: start.of({ id, at: position }) })
  const text = await upload(files)
  const place = view.state.field(places).find((p) => p.id === id)
  if (!place) return
  const { from, empty } = view.state.selection.main
  view.dispatch({
    effects: end.of(id),
    changes: { from: place.at, insert: text },
    // A cursor that waited at this place continues behind the image.
    selection: text && empty && from === place.at ? { anchor: from + text.length } : undefined,
  })
}

export function imageInput(upload: Upload) {
  return [
    places,
    EditorView.domEventHandlers({
      paste(event, view) {
        const files = pastedImages(event.clipboardData)
        if (!files.length) return false
        void insertImages(view, files, upload)
        return true
      },
      drop(event, view) {
        const files = imageFiles(event.dataTransfer)
        if (!files.length) return false
        const position = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? undefined
        void insertImages(view, files, upload, position)
        return true
      },
    }),
  ]
}
