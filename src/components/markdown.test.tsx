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
  expect(html).not.toMatch(/<script|javascript:|<img/)
})
