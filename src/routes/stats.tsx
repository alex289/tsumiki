import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { BarChart3 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from 'recharts'
import { EmptyState, Page } from '../components/page'
import { ProjectTile, useProject } from '../components/projects'
import { Badge } from '../components/ui/badge'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '../components/ui/chart'
import { Segment, Segments } from '../components/ui/segments'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select'
import { Skeleton } from '../components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table'
import { providerNames } from '../lib/connectors'
import type { priorities } from '../lib/project'
import { statsRanges, type StatsRange } from '../lib/stats'
import { getStats } from '../lib/stats-api'
import { cn } from '../lib/utils'
import type { StatsView, StatusBucketKey } from '../server/domain/stats'

export const Route = createFileRoute('/stats')({ component: StatsPage })

const ALL_PROJECTS = '__all__'

const rangeLabels: Record<StatsRange, string> = {
  '14d': '14 days',
  '30d': '30 days',
  '90d': '90 days',
}

const flowConfig = {
  completed: { label: 'Completed', color: 'var(--color-chart-1)' },
  created: { label: 'Created', color: 'var(--color-chart-2)' },
} satisfies ChartConfig

const sourceConfig = {
  ui: { label: 'UI', color: 'var(--color-chart-1)' },
  agent: { label: 'MCP / API', color: 'var(--color-chart-3)' },
  connector: { label: 'Connector', color: 'var(--color-chart-4)' },
} satisfies ChartConfig

const statusColors: Record<StatusBucketKey, string> = {
  Backlog: 'var(--color-backlog)',
  Todo: 'var(--color-chart-2)',
  'In Progress': 'var(--color-in-progress)',
  Review: 'var(--color-chart-1)',
  Done: 'var(--color-done)',
  Cancelled: 'var(--color-divider)',
}

const statusConfig = {
  Backlog: { label: 'Backlog', color: statusColors.Backlog },
  Todo: { label: 'Todo', color: statusColors.Todo },
  'In Progress': { label: 'In Progress', color: statusColors['In Progress'] },
  Review: { label: 'Review', color: statusColors.Review },
  Done: { label: 'Done', color: statusColors.Done },
  Cancelled: { label: 'Cancelled', color: statusColors.Cancelled },
} satisfies ChartConfig

const priorityColors: Record<(typeof priorities)[number], string> = {
  Urgent: 'var(--color-destructive)',
  High: 'var(--color-in-progress)',
  Medium: 'var(--color-chart-1)',
  Low: 'var(--color-chart-2)',
  None: 'var(--color-backlog)',
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB'
  if (bytes < 1024 * 1024 * 1024)
    return (bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0) + ' MB'
  return (bytes / (1024 * 1024 * 1024)).toFixed(1) + ' GB'
}

function StatsSkeleton() {
  return (
    <output aria-label="Loading statistics…" className="grid gap-3">
      <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Card key={i} size="sm">
            <CardContent className="grid gap-2 py-1">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-7 w-16" />
              <Skeleton className="h-3 w-28" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardContent className="grid gap-3">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-52 w-full" />
        </CardContent>
      </Card>
      <div className="grid gap-3 @3xl:grid-cols-2">
        <Card>
          <CardContent className="grid gap-3">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-44 w-full" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="grid gap-3">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-44 w-full" />
          </CardContent>
        </Card>
      </div>
    </output>
  )
}

function DeltaPill({
  children,
  tone = 'neutral',
}: {
  children: ReactNode
  tone?: 'good' | 'warn' | 'neutral'
}) {
  return (
    <span
      className={cn(
        'rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums whitespace-nowrap',
        tone === 'good' && 'bg-done/12 text-done',
        tone === 'warn' && 'bg-destructive/12 text-destructive',
        tone === 'neutral' && 'bg-secondary text-muted-foreground',
      )}
    >
      {children}
    </span>
  )
}

function StatsPage() {
  const { account, shell } = useProject()
  const { project: projectParam } = Route.useSearch()
  const navigate = useNavigate()
  const workspaceId = account.active.id

  const [range, setRange] = useState<StatsRange>('30d')
  const [flowMode, setFlowMode] = useState<'flow' | 'cumulative'>('flow')
  const [activeStatus, setActiveStatus] = useState<StatusBucketKey | null>(null)
  const [data, setData] = useState<StatsView | null>(null)
  const [error, setError] = useState('')
  const revision = useRef(0)

  const selectedProjectId = useMemo(() => {
    if (!projectParam) return undefined
    const list = data?.projects ?? shell?.projects ?? []
    if (!list.length) return projectParam
    return list.some((p) => p.id === projectParam) ? projectParam : undefined
  }, [projectParam, data?.projects, shell?.projects])

  useEffect(() => {
    const rev = ++revision.current
    getStats({
      data: {
        workspaceId,
        projectId: selectedProjectId,
        range,
      },
    })
      .then((result) => {
        if (rev === revision.current) {
          setData(result)
          setError('')
        }
      })
      .catch(() => {
        if (rev === revision.current) setError('Could not load workspace statistics.')
      })
  }, [workspaceId, selectedProjectId, range, shell])

  const setProjectFilter = (next: string | null) => {
    const project = !next || next === ALL_PROJECTS ? undefined : next
    setActiveStatus(null)
    void navigate({
      to: '/stats',
      search: (old) => ({ ...old, project }),
      replace: true,
    })
  }

  const projectsList = useMemo(
    () => data?.projects ?? shell?.projects ?? [],
    [data?.projects, shell?.projects],
  )
  const projectItems = useMemo(
    () => [
      { value: ALL_PROJECTS, label: 'All projects' },
      ...projectsList.map((p) => ({ value: p.id, label: `${p.name} (${p.key})` })),
    ],
    [projectsList],
  )

  const activeProject = selectedProjectId
    ? projectsList.find((p) => p.id === selectedProjectId)
    : undefined

  const flowData = useMemo(() => {
    if (!data) return []
    if (flowMode === 'flow') return data.flow
    let created = 0
    let completed = 0
    return data.flow.map((point) => {
      created += point.created
      completed += point.completed
      return { label: point.label, created, completed }
    })
  }, [data, flowMode])

  const flowTotals = useMemo(() => {
    if (!data) return { created: 0, completed: 0, net: 0 }
    const created = data.flow.reduce((sum, p) => sum + p.created, 0)
    const completed = data.flow.reduce((sum, p) => sum + p.completed, 0)
    return { created, completed, net: completed - created }
  }, [data])

  const statusData = useMemo(() => {
    if (!data) return []
    return data.statuses.map((s) => ({
      ...s,
      fill: statusColors[s.key],
    }))
  }, [data])

  const totalStatusIssues = useMemo(
    () => statusData.reduce((sum, s) => sum + s.count, 0),
    [statusData],
  )

  const activeSlice = activeStatus ? statusData.find((s) => s.key === activeStatus) : undefined
  const maxPriorityCount = useMemo(
    () => Math.max(...(data?.priorities.map((p) => p.count) ?? [0]), 1),
    [data],
  )

  const isEmpty =
    data !== null &&
    data.projects.length === 0 &&
    data.todos.open === 0 &&
    data.todos.doneInRange === 0

  const activeWorkspace = account.workspaces.find((w) => w.id === workspaceId)
  const hint = activeProject
    ? `${activeProject.name} (${activeProject.key})`
    : `${activeWorkspace?.name ?? 'Workspace'} · ${projectsList.length} ${projectsList.length === 1 ? 'project' : 'projects'}`

  return (
    <Page
      title="Statistics"
      hint={hint}
      actions={
        <>
          {projectsList.length > 0 && (
            <Select
              value={selectedProjectId ?? ALL_PROJECTS}
              onValueChange={setProjectFilter}
              items={projectItems}
            >
              <SelectTrigger aria-label="Filter by project" size="sm" className="min-w-36 bg-card">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {projectItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Segments
            aria-label="Time range"
            value={[range]}
            onValueChange={(values) => {
              const next = values[0] as StatsRange | undefined
              if (next) setRange(next)
            }}
          >
            {statsRanges.map((r) => (
              <Segment key={r} value={r}>
                {r}
              </Segment>
            ))}
          </Segments>
        </>
      }
    >
      <div className="@container/page grid grid-cols-1 gap-3 p-3 md:p-4">
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        {!data ? (
          <StatsSkeleton />
        ) : isEmpty ? (
          <EmptyState icon={BarChart3}>
            Create a project or add a todo to start seeing workspace statistics.
          </EmptyState>
        ) : (
          <>
            {/* KPI Summary Row */}
            <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
              <Card size="sm">
                <CardContent className="grid gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">Open issues</span>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-2xl font-semibold tracking-tight tabular-nums">
                      {data.kpis.openIssues}
                    </span>
                    {data.kpis.netBacklogDelta !== 0 && (
                      <DeltaPill tone={data.kpis.netBacklogDelta < 0 ? 'good' : 'neutral'}>
                        {data.kpis.netBacklogDelta > 0
                          ? `+${data.kpis.netBacklogDelta} net`
                          : `${data.kpis.netBacklogDelta} net`}
                      </DeltaPill>
                    )}
                  </div>
                  <span className="truncate text-xs text-muted-foreground">
                    {data.kpis.inProgressOrReview} in progress or review
                  </span>
                </CardContent>
              </Card>

              <Card size="sm">
                <CardContent className="grid gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">Completed</span>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-2xl font-semibold tracking-tight tabular-nums">
                      {data.kpis.completedInWindow}
                    </span>
                    {data.kpis.completedDeltaPct !== null && (
                      <DeltaPill tone={data.kpis.completedDeltaPct >= 0 ? 'good' : 'neutral'}>
                        {data.kpis.completedDeltaPct >= 0
                          ? `+${data.kpis.completedDeltaPct}%`
                          : `${data.kpis.completedDeltaPct}%`}
                      </DeltaPill>
                    )}
                  </div>
                  <span className="truncate text-xs text-muted-foreground">
                    Last {rangeLabels[range]}
                  </span>
                </CardContent>
              </Card>

              <Card size="sm">
                <CardContent className="grid gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">
                    Median cycle time
                  </span>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-2xl font-semibold tracking-tight tabular-nums">
                      {data.kpis.medianCycleDays !== null ? `${data.kpis.medianCycleDays}d` : '–'}
                    </span>
                    {data.kpis.cycleDeltaDays !== null && data.kpis.cycleDeltaDays !== 0 && (
                      <DeltaPill tone={data.kpis.cycleDeltaDays < 0 ? 'good' : 'neutral'}>
                        {data.kpis.cycleDeltaDays > 0
                          ? `+${data.kpis.cycleDeltaDays}d`
                          : `${data.kpis.cycleDeltaDays}d`}
                      </DeltaPill>
                    )}
                  </div>
                  <span className="truncate text-xs text-muted-foreground">
                    Started → Done median
                  </span>
                </CardContent>
              </Card>

              <Card size="sm">
                <CardContent className="grid gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">Overdue</span>
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className={cn(
                        'text-2xl font-semibold tracking-tight tabular-nums',
                        data.kpis.overdue > 0 && 'text-destructive',
                      )}
                    >
                      {data.kpis.overdue}
                    </span>
                    {data.kpis.dueSoon > 0 && (
                      <DeltaPill tone={data.kpis.overdue > 0 ? 'warn' : 'neutral'}>
                        {data.kpis.dueSoon} due soon
                      </DeltaPill>
                    )}
                  </div>
                  <span className="truncate text-xs text-muted-foreground">
                    {data.kpis.overdue > 0 ? 'Past due date' : 'All deadlines on track'}
                  </span>
                </CardContent>
              </Card>
            </div>

            {/* Issue Flow Area Chart */}
            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-semibold">Issue flow</CardTitle>
                <CardDescription className="text-xs">
                  {flowMode === 'cumulative'
                    ? `Cumulative created vs. completed issues (${rangeLabels[range]})`
                    : `Created vs. completed issues over the last ${rangeLabels[range]}`}
                </CardDescription>
                <CardAction>
                  <Segments
                    aria-label="Issue flow mode"
                    value={[flowMode]}
                    onValueChange={(values) => {
                      const next = values[0] as 'flow' | 'cumulative' | undefined
                      if (next) setFlowMode(next)
                    }}
                  >
                    <Segment value="flow">Flow</Segment>
                    <Segment value="cumulative">Cumulative</Segment>
                  </Segments>
                </CardAction>
              </CardHeader>
              <CardContent className="grid gap-3">
                <ChartContainer config={flowConfig} className="aspect-auto h-52 w-full">
                  <AreaChart data={flowData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <defs>
                      <linearGradient id="statsFillCompleted" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--color-completed)" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="var(--color-completed)" stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="statsFillCreated" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--color-created)" stopOpacity={0.2} />
                        <stop offset="95%" stopColor="var(--color-created)" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" />
                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={false}
                      tickMargin={8}
                      minTickGap={24}
                    />
                    <YAxis tickLine={false} axisLine={false} allowDecimals={false} width={40} />
                    <ChartTooltip content={<ChartTooltipContent indicator="line" />} />
                    <Area
                      type="monotone"
                      dataKey="created"
                      stroke="var(--color-created)"
                      strokeWidth={2}
                      strokeDasharray="4 3"
                      fill="url(#statsFillCreated)"
                    />
                    <Area
                      type="monotone"
                      dataKey="completed"
                      stroke="var(--color-completed)"
                      strokeWidth={2.2}
                      fill="url(#statsFillCompleted)"
                    />
                  </AreaChart>
                </ChartContainer>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-[2px] bg-chart-1" />
                    Completed
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-[2px] bg-chart-2" />
                    Created
                  </span>
                  <span className="ml-auto tabular-nums">
                    {flowTotals.net === 0
                      ? `Even (${flowTotals.completed} done / ${flowTotals.created} created)`
                      : `Net ${flowTotals.net > 0 ? '-' : '+'}${Math.abs(flowTotals.net)} backlog (${flowTotals.completed} done / ${flowTotals.created} created)`}
                  </span>
                </div>
              </CardContent>
            </Card>

            {/* Status Donut + Priority Bars */}
            <div className="grid gap-3 @3xl:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm font-semibold">Issues by status</CardTitle>
                  <CardDescription className="text-xs">Grouped by status category</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="flex flex-col items-center gap-4 @md:flex-row">
                    <div className="relative size-40 shrink-0">
                      <ChartContainer
                        config={statusConfig}
                        className="aspect-square h-40 w-40"
                        initialDimension={{ width: 160, height: 160 }}
                      >
                        <PieChart>
                          <ChartTooltip
                            cursor={false}
                            content={<ChartTooltipContent hideLabel nameKey="key" />}
                          />
                          <Pie
                            data={
                              totalStatusIssues > 0
                                ? statusData.filter((s) => s.count > 0)
                                : [{ key: 'Empty', count: 1, fill: 'var(--color-secondary)' }]
                            }
                            dataKey="count"
                            nameKey="key"
                            innerRadius={48}
                            outerRadius={68}
                            paddingAngle={totalStatusIssues > 0 ? 2 : 0}
                            strokeWidth={0}
                            isAnimationActive={false}
                            onMouseEnter={(_, index) => {
                              const visible = statusData.filter((s) => s.count > 0)
                              const entry = visible[index]
                              if (entry) setActiveStatus(entry.key)
                            }}
                            onMouseLeave={() => setActiveStatus(null)}
                          >
                            {(totalStatusIssues > 0
                              ? statusData.filter((s) => s.count > 0)
                              : [{ key: 'Empty', count: 1, fill: 'var(--color-secondary)' }]
                            ).map((entry) => (
                              <Cell
                                key={entry.key}
                                fill={entry.fill}
                                opacity={activeStatus && entry.key !== activeStatus ? 0.35 : 1}
                              />
                            ))}
                          </Pie>
                        </PieChart>
                      </ChartContainer>
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                        <span className="text-2xl font-semibold tracking-tight tabular-nums">
                          {activeSlice ? activeSlice.count : totalStatusIssues}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {activeSlice ? activeSlice.key : 'Total issues'}
                        </span>
                      </div>
                    </div>
                    <div className="grid w-full flex-1 gap-1">
                      {statusData.map((s) => {
                        const pct = totalStatusIssues
                          ? Math.round((s.count / totalStatusIssues) * 100)
                          : 0
                        return (
                          <button
                            key={s.key}
                            type="button"
                            aria-label={`${s.key}: ${s.count} issues (${pct}%)`}
                            onMouseEnter={() => setActiveStatus(s.key)}
                            onMouseLeave={() => setActiveStatus(null)}
                            onFocus={() => setActiveStatus(s.key)}
                            onBlur={() => setActiveStatus(null)}
                            onClick={() => setActiveStatus((cur) => (cur === s.key ? null : s.key))}
                            className={cn(
                              'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors hover:bg-accent',
                              activeStatus === s.key && 'bg-accent',
                            )}
                          >
                            <span className="flex items-center gap-2 truncate">
                              <span
                                className="size-2 shrink-0 rounded-full"
                                style={{ backgroundColor: s.fill }}
                              />
                              <span className="truncate">{s.key}</span>
                            </span>
                            <span className="inline-flex items-baseline gap-2 tabular-nums">
                              <span className="font-semibold">{s.count}</span>
                              <span className="w-8 text-right text-[11px] text-muted-foreground">
                                {pct}%
                              </span>
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-sm font-semibold">Open work by priority</CardTitle>
                  <CardDescription className="text-xs">
                    Active issues and estimated story points
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid min-h-40 content-center gap-3">
                  {data.priorities.map((p) => {
                    const widthPct =
                      p.count > 0 ? Math.max(4, Math.round((p.count / maxPriorityCount) * 100)) : 0
                    return (
                      <div
                        key={p.priority}
                        className="grid grid-cols-[4.75rem_1fr_4.5rem] items-center gap-2.5 text-xs"
                      >
                        <span className="inline-flex items-center gap-2 font-medium">
                          <span
                            className="size-2 shrink-0 rounded-[2px]"
                            style={{ backgroundColor: priorityColors[p.priority] }}
                          />
                          {p.priority}
                        </span>
                        <div className="h-2.5 overflow-hidden rounded bg-border/60">
                          <div
                            className="h-full rounded transition-[width] duration-300"
                            style={{
                              width: `${widthPct}%`,
                              backgroundColor: priorityColors[p.priority],
                            }}
                          />
                        </div>
                        <span className="text-right text-[11.5px] text-muted-foreground tabular-nums">
                          <strong className="font-semibold text-foreground">{p.count}</strong>
                          {p.points > 0 ? ` · ${p.points}pt` : ''}
                        </span>
                      </div>
                    )
                  })}
                </CardContent>
              </Card>
            </div>

            {/* Activity by Source + Docs & Todos */}
            <div className="grid gap-3 @3xl:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm font-semibold">Activity by source</CardTitle>
                  <CardDescription className="text-xs">
                    Human edits, MCP agents &amp; synced connectors
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-2">
                  <ChartContainer config={sourceConfig} className="aspect-auto h-40 w-full">
                    <BarChart
                      data={data.activityBySource}
                      margin={{ top: 6, right: 6, left: -20, bottom: 0 }}
                    >
                      <CartesianGrid vertical={false} strokeDasharray="3 3" />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={6} />
                      <YAxis tickLine={false} axisLine={false} allowDecimals={false} width={40} />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <Bar
                        dataKey="ui"
                        stackId="src"
                        fill="var(--color-ui)"
                        radius={[0, 0, 2, 2]}
                      />
                      <Bar dataKey="agent" stackId="src" fill="var(--color-agent)" />
                      <Bar
                        dataKey="connector"
                        stackId="src"
                        fill="var(--color-connector)"
                        radius={[3, 3, 0, 0]}
                      />
                    </BarChart>
                  </ChartContainer>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-[2px] bg-chart-1" />
                      UI
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-[2px] bg-chart-3" />
                      MCP / API
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-[2px] bg-chart-4" />
                      Connector
                    </span>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-sm font-semibold">Docs &amp; todos</CardTitle>
                  <CardDescription className="text-xs">
                    Knowledge graph links, todos &amp; workspace storage
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="grid gap-0.5 rounded-lg bg-secondary/70 p-3">
                      <span className="text-[11px] text-muted-foreground">Markdown docs</span>
                      <span className="text-lg font-semibold tracking-tight tabular-nums">
                        {data.docs.total}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        {data.docs.updatedInRange} updated in window
                      </span>
                    </div>
                    <div className="grid gap-0.5 rounded-lg bg-secondary/70 p-3">
                      <span className="text-[11px] text-muted-foreground">Wikilinks</span>
                      <span className="text-lg font-semibold tracking-tight tabular-nums">
                        {data.docs.wikilinks}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        {data.docs.linkedPct}% docs connected
                      </span>
                    </div>
                  </div>
                  <div className="grid gap-3 border-t pt-3">
                    {(() => {
                      const todoTotal = data.todos.doneInRange + data.todos.open
                      const todoPct = todoTotal
                        ? Math.round((data.todos.doneInRange / todoTotal) * 100)
                        : 0
                      const storagePct = data.storage.limitBytes
                        ? Math.min(
                            100,
                            Math.round((data.storage.usedBytes / data.storage.limitBytes) * 100),
                          )
                        : 0
                      return (
                        <>
                          <div className="grid gap-1.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-medium">Workspace todos</span>
                              <span className="text-muted-foreground tabular-nums">
                                <strong className="font-semibold text-foreground">
                                  {data.todos.doneInRange}
                                </strong>{' '}
                                done · {data.todos.open} open
                                {data.todos.recurring > 0
                                  ? ` · ${data.todos.recurring} recurring`
                                  : ''}
                              </span>
                            </div>
                            <div className="flex h-2 gap-px overflow-hidden rounded-full bg-border/60">
                              {todoPct > 0 && (
                                <div
                                  className="h-full bg-done transition-[width]"
                                  style={{ width: `${todoPct}%` }}
                                />
                              )}
                              {data.todos.open > 0 && (
                                <div
                                  className="h-full bg-chart-1/45 transition-[width]"
                                  style={{ width: `${100 - todoPct}%` }}
                                />
                              )}
                            </div>
                          </div>
                          <div className="grid gap-1.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-medium">Files &amp; sketches</span>
                              <span className="text-muted-foreground tabular-nums">
                                <strong className="font-semibold text-foreground">
                                  {formatBytes(data.storage.usedBytes)}
                                </strong>{' '}
                                / {formatBytes(data.storage.limitBytes)} ({storagePct}%)
                              </span>
                            </div>
                            <div className="flex h-2 overflow-hidden rounded-full bg-border/60">
                              <div
                                className="h-full bg-chart-2 transition-[width]"
                                style={{ width: `${storagePct}%` }}
                              />
                            </div>
                          </div>
                        </>
                      )
                    })()}
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Projects Breakdown Table */}
            {data.projects.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm font-semibold">Projects</CardTitle>
                  <CardDescription className="text-xs">
                    Select a project to filter the charts above
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="h-8 text-xs text-muted-foreground">Project</TableHead>
                        <TableHead className="h-8 w-36 text-xs text-muted-foreground">
                          Progress
                        </TableHead>
                        <TableHead className="h-8 text-right text-xs text-muted-foreground">
                          Open
                        </TableHead>
                        <TableHead className="h-8 text-right text-xs text-muted-foreground">
                          Done
                        </TableHead>
                        <TableHead className="h-8 text-right text-xs text-muted-foreground">
                          Overdue
                        </TableHead>
                        <TableHead className="h-8 text-right text-xs text-muted-foreground">
                          Docs
                        </TableHead>
                        <TableHead className="h-8 text-xs text-muted-foreground">Source</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.projects.map((p) => {
                        const selected = selectedProjectId === p.id
                        const donePct = p.total ? (p.done / p.total) * 100 : 0
                        const wipPct = p.total ? (p.inProgress / p.total) * 100 : 0
                        const sourceLabel = p.sources.length
                          ? p.sources.map((s) => providerNames[s]).join(', ')
                          : 'Local'
                        return (
                          <TableRow
                            key={p.id}
                            data-state={selected ? 'selected' : undefined}
                            className={cn(
                              'cursor-pointer',
                              selected && 'bg-brand/8 hover:bg-brand/10',
                            )}
                            onClick={() => setProjectFilter(selected ? ALL_PROJECTS : p.id)}
                          >
                            <TableCell className="py-2.5">
                              <button
                                type="button"
                                className="flex items-center gap-2.5 text-left"
                                aria-pressed={selected}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setProjectFilter(selected ? ALL_PROJECTS : p.id)
                                }}
                              >
                                <ProjectTile id={p.id} />
                                <span className="font-medium">{p.name}</span>
                                <span className="font-mono text-xs text-muted-foreground">
                                  {p.key}
                                </span>
                              </button>
                            </TableCell>
                            <TableCell className="py-2.5">
                              <div className="flex h-2 gap-px overflow-hidden rounded-full bg-border/60">
                                {donePct > 0 && (
                                  <div
                                    className="h-full bg-done"
                                    style={{ width: `${donePct.toFixed(1)}%` }}
                                  />
                                )}
                                {wipPct > 0 && (
                                  <div
                                    className="h-full bg-in-progress"
                                    style={{ width: `${wipPct.toFixed(1)}%` }}
                                  />
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="py-2.5 text-right tabular-nums">
                              {p.open}
                            </TableCell>
                            <TableCell className="py-2.5 text-right tabular-nums">
                              {p.done}
                            </TableCell>
                            <TableCell
                              className={cn(
                                'py-2.5 text-right tabular-nums',
                                p.overdue > 0 && 'font-semibold text-destructive',
                              )}
                            >
                              {p.overdue}
                            </TableCell>
                            <TableCell className="py-2.5 text-right tabular-nums">
                              {p.docsCount}
                            </TableCell>
                            <TableCell className="py-2.5">
                              <Badge variant="outline" className="text-[11px] font-normal">
                                {sourceLabel}
                              </Badge>
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            )}
          </>
        )}
      </div>
    </Page>
  )
}
