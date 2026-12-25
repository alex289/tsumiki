import { Link, useSearch } from '@tanstack/react-router'
import type { ComponentProps, ReactNode } from 'react'

type Props = Pick<ComponentProps<'a'>, 'className' | 'aria-label' | 'onClick' | 'onMouseDown'> & {
  projectId: string
  issueId: string
  hash?: string
  children: ReactNode
  'data-item'?: string
}
// Opens an issue next to the current page. On the full issue page it replaces that issue.
export function IssueLink({ projectId, issueId, ...props }: Props) {
  const { issue, peek, todo } = useSearch({ from: '__root__' })
  if (issue) return <Link to="/issues" search={{ project: projectId, issue: issueId }} {...props} />
  return (
    <Link
      to="."
      search={(old) => ({ ...old, todo: undefined, peek: issueId })}
      replace={!!(peek ?? todo)}
      resetScroll={false}
      activeOptions={{ includeSearch: true, exact: true }}
      {...props}
    />
  )
}
export function TodoLink({ id, ...props }: Omit<Props, 'projectId' | 'issueId'> & { id: string }) {
  const { peek, todo } = useSearch({ from: '__root__' })
  return (
    <Link
      to="."
      search={(old) => ({ ...old, peek: undefined, todo: id })}
      replace={!!(peek ?? todo)}
      resetScroll={false}
      activeOptions={{ includeSearch: true, exact: true }}
      {...props}
    />
  )
}
