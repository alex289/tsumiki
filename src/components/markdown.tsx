import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

export function MarkdownText({ children }: { children: string }) {
  return (
    <div className="markdown">
      <Markdown skipHtml remarkPlugins={[remarkGfm]} disallowedElements={['img']}>
        {children}
      </Markdown>
    </div>
  )
}
