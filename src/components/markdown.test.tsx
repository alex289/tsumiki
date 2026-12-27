import { StrictMode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { MarkdownText } from './markdown'
test('Markdown supports task lists and drops active content and remote images', () => {
  const html = renderToStaticMarkup(
    <MarkdownText>
      {
        '**Bold**\n\n- [x] Done\n\n<script>alert(1)</script>\n\n[x](javascript:alert)\n\n![image](https://example.org/a)'
      }
    </MarkdownText>,
  )
  expect(html).toContain('<strong>Bold</strong>')
  expect(html).toContain('type="checkbox"')
  expect(html).toContain('disabled=""')
  expect(html).not.toMatch(/<script|javascript:|<img/)
})

test('task list checkboxes are disabled by default and interactive when onToggleTask is provided', () => {
  const body = '- [ ] First\n  - [x] Nested\n- [ ] Third'
  const readOnly = renderToStaticMarkup(<MarkdownText>{body}</MarkdownText>)
  const readOnlyInputs = readOnly.match(/<input[^>]+>/g) ?? []
  expect(readOnlyInputs).toHaveLength(3)
  expect(readOnlyInputs.every((tag) => tag.includes('disabled=""'))).toBe(true)
  expect(readOnlyInputs.map((tag) => tag.match(/data-task-index="(\d+)"/)?.[1])).toEqual([
    '0',
    '1',
    '2',
  ])

  const interactive = renderToStaticMarkup(
    <StrictMode>
      <MarkdownText onToggleTask={() => {}}>{body}</MarkdownText>
    </StrictMode>,
  )
  const interactiveInputs = interactive.match(/<input[^>]+>/g) ?? []
  expect(interactiveInputs).toHaveLength(3)
  expect(interactiveInputs.every((tag) => !tag.includes('disabled'))).toBe(true)
  expect(interactiveInputs.map((tag) => tag.match(/data-task-index="(\d+)"/)?.[1])).toEqual([
    '0',
    '1',
    '2',
  ])
  expect(interactiveInputs[0]).not.toContain('checked')
  expect(interactiveInputs[1]).toContain('checked=""')
  expect(interactiveInputs[2]).not.toContain('checked')

  const disabledInteractive = renderToStaticMarkup(
    <MarkdownText onToggleTask={() => {}} tasksDisabled>
      {body}
    </MarkdownText>,
  )
  const disabledInputs = disabledInteractive.match(/<input[^>]+>/g) ?? []
  expect(disabledInputs).toHaveLength(3)
  expect(disabledInputs.every((tag) => tag.includes('disabled=""'))).toBe(true)
})

test('long text stays unparsed until it is known to finish', () => {
  const html = renderToStaticMarkup(<MarkdownText>{'<b>' + '> '.repeat(5000)}</MarkdownText>)
  expect(html).toMatch(/^<pre/)
  expect(html).not.toContain('<b>')
})
