import './worker-document'
import { parseMarkdown } from './markdown'

// Only the time matters. The page parses again once it knows that this will finish.
self.onmessage = ({ data }: MessageEvent<string>) => {
  parseMarkdown(data)
  self.postMessage('done')
}
self.postMessage('ready')
