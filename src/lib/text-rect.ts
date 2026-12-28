const copied = [
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'letter-spacing',
  'line-height',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'tab-size',
  'text-indent',
  'word-spacing',
]

// Where a character of a text field is on the screen. The browser does not tell, but an element
// with the same text and layout does.
export function textRect(field: HTMLTextAreaElement, position: number) {
  const style = getComputedStyle(field)
  const copy = document.createElement('div')
  for (const name of copied) copy.style.setProperty(name, style.getPropertyValue(name))
  Object.assign(copy.style, {
    position: 'fixed',
    top: '0',
    left: '0',
    visibility: 'hidden',
    boxSizing: 'border-box',
    width: field.clientWidth + 'px',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
  })
  const rest = document.createElement('span')
  // The rest of the word decides whether it wraps.
  rest.textContent = field.value.slice(position) || '.'
  copy.append(field.value.slice(0, position), rest)
  document.body.append(copy)
  const [start] = rest.getClientRects()
  const { left, top } = field.getBoundingClientRect()
  copy.remove()
  return new DOMRect(
    left + field.clientLeft - field.scrollLeft + start.left,
    top + field.clientTop - field.scrollTop + start.top,
    0,
    start.height,
  )
}
