import { Temporal } from '@js-temporal/polyfill'
import { and, asc, eq, gte, inArray, sql } from 'drizzle-orm'
import type { Provider } from '../../lib/connectors'
import { local, todoGroup } from '../../lib/dates'
import { isSnoozed } from '../../lib/snooze'
import { priorities, type categories } from '../../lib/project'
import type { StatsQuery, StatsRange } from '../../lib/stats'
import {
  activity,
  connector,
  doc,
  file,
  issue,
  project,
  sketch,
  status,
  user,
  wikiLink,
} from '../db/schema'
import { checkProject } from './grants'
import { access, type Context } from './workspaces'

type Category = (typeof categories)[number]

const closed = new Set<Category>(['Done', 'Cancelled'])
const rangeConfig: Record<StatsRange, { totalDays: number; bucketDays: number; buckets: number }> =
  {
    '14d': { totalDays: 14, bucketDays: 2, buckets: 7 },
    '30d': { totalDays: 30, bucketDays: 5, buckets: 6 },
    '90d': { totalDays: 90, bucketDays: 15, buckets: 6 },
  }

const statusOrder = ['Backlog', 'Todo', 'In Progress', 'Review', 'Done', 'Cancelled'] as const
export type StatusBucketKey = (typeof statusOrder)[number]

function statusBucket(item: { name: string; category: Category }): StatusBucketKey {
  if (item.category === 'In Progress' && item.name.trim().toLowerCase() === 'review') {
    return 'Review'
  }
  return item.category
}

function median(values: number[]): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const raw = sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
  return Math.round(raw * 10) / 10
}

function parsePoints(value: string | null): number {
  if (!value) return 0
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : 0
}

function formatDay(date: Temporal.PlainDate): string {
  return date.toLocaleString('en', { month: 'short', day: 'numeric' })
}

export async function statsView(ctx: Context, query: StatsQuery, now = new Date()) {
  const { workspaceId, actor } = await access(ctx, query.workspaceId)
  const { db, env } = ctx
  checkProject(db, workspaceId, query.projectId)

  const zone =
    db.select({ zone: user.timeZone }).from(user).where(eq(user.id, actor)).get()?.zone ?? 'UTC'

  const cfg = rangeConfig[query.range]
  const today = local(now, zone).toPlainDate()
  const windowStart = today.subtract({ days: cfg.totalDays - 1 })
  const prevStart = windowStart.subtract({ days: cfg.totalDays })
  const prevEnd = windowStart.subtract({ days: 1 })

  // A generous UTC lower bound (two days before prevStart) avoids boundary misses across time zones.
  const queryStartUtc = new Date(
    prevStart.subtract({ days: 2 }).toZonedDateTime({ timeZone: 'UTC', plainTime: '00:00' })
      .epochMilliseconds,
  )

  const projects = db
    .select({
      id: project.id,
      key: project.key,
      name: project.name,
      effortMode: project.effortMode,
      icon: file.id,
    })
    .from(project)
    .leftJoin(
      file,
      and(eq(file.workspaceId, workspaceId), eq(file.projectId, project.id), eq(file.kind, 'icon')),
    )
    .where(eq(project.workspaceId, workspaceId))
    .orderBy(project.createdAt)
    .all()

  const connectors = db
    .select({ projectId: connector.projectId, provider: connector.provider })
    .from(connector)
    .where(eq(connector.workspaceId, workspaceId))
    .all()
  const providersByProject = new Map<string, Provider[]>()
  for (const row of connectors) {
    const existing = providersByProject.get(row.projectId) ?? []
    if (!existing.includes(row.provider)) existing.push(row.provider)
    providersByProject.set(row.projectId, existing)
  }

  const statuses = db
    .select({
      id: status.id,
      projectId: status.projectId,
      name: status.name,
      category: status.category,
      color: status.color,
    })
    .from(status)
    .where(eq(status.workspaceId, workspaceId))
    .all()
  const statusMap = new Map(statuses.map((s) => [s.id, s]))

  const allIssues = db
    .select({
      id: issue.id,
      projectId: issue.projectId,
      statusId: issue.statusId,
      priority: issue.priority,
      effort: issue.effort,
      dueDate: issue.dueDate,
      dueAt: issue.dueAt,
      snoozedAt: issue.snoozedAt,
      snoozedUntil: issue.snoozedUntil,
      completedAt: issue.completedAt,
      recurrence: issue.recurrence,
      createdAt: issue.createdAt,
      updatedAt: issue.updatedAt,
    })
    .from(issue)
    .where(eq(issue.workspaceId, workspaceId))
    .all()

  const projectIssues = allIssues.filter((i) => i.projectId !== null)
  const todos = allIssues.filter((i) => i.projectId === null)
  const scopedIssues = query.projectId
    ? projectIssues.filter((i) => i.projectId === query.projectId)
    : projectIssues

  const issueProject = new Map<string, string>()
  for (const item of projectIssues) {
    if (item.projectId) issueProject.set(item.id, item.projectId)
  }

  // Load status transition history for Done issues so completion date & cycle time are exact.
  const doneIssues = projectIssues.filter(
    (item) => item.statusId && statusMap.get(item.statusId)?.category === 'Done',
  )
  const doneIds = doneIssues.map((item) => item.id)
  const doneTransitions = doneIds.length
    ? db
        .select({
          issueId: activity.issueId,
          before: activity.before,
          after: activity.after,
          createdAt: activity.createdAt,
        })
        .from(activity)
        .where(and(eq(activity.workspaceId, workspaceId), inArray(activity.issueId, doneIds)))
        .orderBy(asc(activity.createdAt))
        .all()
    : []

  const transitionsByIssue = new Map<string, typeof doneTransitions>()
  for (const row of doneTransitions) {
    if (!row.issueId) continue
    const list = transitionsByIssue.get(row.issueId) ?? []
    list.push(row)
    transitionsByIssue.set(row.issueId, list)
  }

  const doneMeta = new Map<string, { doneAt: Date; cycleDays: number }>()
  for (const item of doneIssues) {
    const history = transitionsByIssue.get(item.id) ?? []
    let doneAt: Date | null = null
    for (const entry of history) {
      const afterId = typeof entry.after.statusId === 'string' ? entry.after.statusId : null
      const beforeId = typeof entry.before.statusId === 'string' ? entry.before.statusId : null
      const afterCat = afterId ? statusMap.get(afterId)?.category : undefined
      const beforeCat = beforeId ? statusMap.get(beforeId)?.category : undefined
      if (afterCat === 'Done' && beforeCat !== 'Done') {
        doneAt = entry.createdAt
      }
    }
    const resolvedDone = doneAt ?? item.updatedAt
    let startedAt: Date | null = null
    for (const entry of history) {
      if (entry.createdAt > resolvedDone) break
      const afterId = typeof entry.after.statusId === 'string' ? entry.after.statusId : null
      const afterCat = afterId ? statusMap.get(afterId)?.category : undefined
      if (afterCat === 'In Progress') {
        startedAt = entry.createdAt
        break
      }
    }
    const resolvedStart = startedAt ?? item.createdAt
    const cycleDays = Math.max(
      0,
      (resolvedDone.getTime() - resolvedStart.getTime()) / (24 * 60 * 60 * 1000),
    )
    doneMeta.set(item.id, { doneAt: resolvedDone, cycleDays })
  }

  const toDay = (instant: Date) => local(instant, zone).toPlainDate()
  const inRange = (day: Temporal.PlainDate, start: Temporal.PlainDate, end: Temporal.PlainDate) =>
    Temporal.PlainDate.compare(day, start) >= 0 && Temporal.PlainDate.compare(day, end) <= 0

  // KPI & flow calculations
  let openIssues = 0
  let inProgressOrReview = 0
  let overdue = 0
  let dueSoon = 0
  let createdInWindow = 0
  let completedInWindow = 0
  let completedPrevWindow = 0
  const cycleCurrent: number[] = []
  const cyclePrev: number[] = []

  const statusCounts: Record<StatusBucketKey, number> = {
    Backlog: 0,
    Todo: 0,
    'In Progress': 0,
    Review: 0,
    Done: 0,
    Cancelled: 0,
  }

  const priorityMap = new Map(priorities.map((p) => [p, { priority: p, count: 0, points: 0 }]))

  const flowBuckets = Array.from({ length: cfg.buckets }, (_, index) => {
    const start = windowStart.add({ days: index * cfg.bucketDays })
    const end = index === cfg.buckets - 1 ? today : start.add({ days: cfg.bucketDays - 1 })
    return {
      label: formatDay(end),
      start,
      end,
      created: 0,
      completed: 0,
    }
  })

  for (const item of scopedIssues) {
    const st = item.statusId ? statusMap.get(item.statusId) : undefined
    const category: Category = st?.category ?? 'Todo'
    const bucket = st ? statusBucket(st) : 'Todo'
    statusCounts[bucket] += 1

    if (!closed.has(category)) {
      openIssues += 1
      if (category === 'In Progress') inProgressOrReview += 1

      if (!isSnoozed(item, now)) {
        const group = todoGroup(
          { dueAt: item.dueAt, dueDate: item.dueDate, completedAt: null },
          now,
          zone,
        )
        if (group === 'Overdue') overdue += 1
        else if (group === 'Today' || group === 'This week') dueSoon += 1
      }

      const pRow = priorityMap.get(item.priority)
      if (pRow) {
        pRow.count += 1
        pRow.points += parsePoints(item.effort)
      }
    }

    const createdDay = toDay(item.createdAt)
    if (inRange(createdDay, windowStart, today)) {
      createdInWindow += 1
      const offset = windowStart.until(createdDay, { largestUnit: 'day' }).days
      const idx = Math.min(cfg.buckets - 1, Math.floor(offset / cfg.bucketDays))
      flowBuckets[idx]!.created += 1
    }

    if (category === 'Done') {
      const meta = doneMeta.get(item.id)
      if (meta) {
        const doneDay = toDay(meta.doneAt)
        if (inRange(doneDay, windowStart, today)) {
          completedInWindow += 1
          cycleCurrent.push(meta.cycleDays)
          const offset = windowStart.until(doneDay, { largestUnit: 'day' }).days
          const idx = Math.min(cfg.buckets - 1, Math.floor(offset / cfg.bucketDays))
          flowBuckets[idx]!.completed += 1
        } else if (inRange(doneDay, prevStart, prevEnd)) {
          completedPrevWindow += 1
          cyclePrev.push(meta.cycleDays)
        }
      }
    }
  }

  const medianCycleDays = median(cycleCurrent)
  const prevMedianCycleDays = median(cyclePrev)
  const cycleDeltaDays =
    medianCycleDays !== null && prevMedianCycleDays !== null
      ? Math.round((medianCycleDays - prevMedianCycleDays) * 10) / 10
      : null

  const completedDeltaPct =
    completedPrevWindow > 0
      ? Math.round(((completedInWindow - completedPrevWindow) / completedPrevWindow) * 100)
      : null

  // Docs & wikilinks
  const allDocs = db
    .select({
      id: doc.id,
      projectId: doc.projectId,
      titleKey: doc.titleKey,
      updatedAt: doc.updatedAt,
    })
    .from(doc)
    .where(and(eq(doc.workspaceId, workspaceId), eq(doc.kind, 'doc')))
    .all()

  const docProject = new Map(allDocs.map((d) => [d.id, d.projectId]))
  const scopedDocs = query.projectId
    ? allDocs.filter((d) => d.projectId === query.projectId)
    : allDocs

  const docsUpdatedInRange = scopedDocs.filter((d) =>
    inRange(toDay(d.updatedAt), windowStart, today),
  ).length

  const allLinks = db
    .select({
      projectId: wikiLink.projectId,
      sourceKind: wikiLink.sourceKind,
      sourceId: wikiLink.sourceId,
      targetKey: wikiLink.targetKey,
    })
    .from(wikiLink)
    .where(
      query.projectId
        ? and(eq(wikiLink.workspaceId, workspaceId), eq(wikiLink.projectId, query.projectId))
        : eq(wikiLink.workspaceId, workspaceId),
    )
    .all()

  const outgoingDocIds = new Set<string>()
  const incomingTargets = new Set<string>()
  for (const link of allLinks) {
    if (link.sourceKind === 'doc') outgoingDocIds.add(link.sourceId)
    incomingTargets.add(link.projectId + ':' + link.targetKey)
  }
  const connectedDocs = scopedDocs.filter(
    (d) => outgoingDocIds.has(d.id) || incomingTargets.has(d.projectId + ':' + d.titleKey),
  ).length
  const linkedDocsPct = scopedDocs.length
    ? Math.round((connectedDocs / scopedDocs.length) * 100)
    : 0

  // Activity by source over the selected window (6 buckets matching flow buckets, or same bucket grid)
  const recentActivity = db
    .select({
      issueId: activity.issueId,
      entityId: activity.entityId,
      source: activity.source,
      createdAt: activity.createdAt,
    })
    .from(activity)
    .where(and(eq(activity.workspaceId, workspaceId), gte(activity.createdAt, queryStartUtc)))
    .all()

  const activityBuckets = flowBuckets.map((b) => ({
    label: b.label,
    ui: 0,
    agent: 0,
    connector: 0,
  }))

  for (const entry of recentActivity) {
    if (query.projectId) {
      const targetProject =
        (entry.issueId ? issueProject.get(entry.issueId) : undefined) ??
        docProject.get(entry.entityId) ??
        (entry.entityId === query.projectId ? query.projectId : undefined)
      if (targetProject !== query.projectId) continue
    }
    const day = toDay(entry.createdAt)
    if (!inRange(day, windowStart, today)) continue
    const offset = windowStart.until(day, { largestUnit: 'day' }).days
    const idx = Math.min(cfg.buckets - 1, Math.floor(offset / cfg.bucketDays))
    const bucket = activityBuckets[idx]!
    if (entry.source === 'ui') bucket.ui += 1
    else if (entry.source === 'connector') bucket.connector += 1
    else bucket.agent += 1
  }

  // Todos summary (workspace-wide)
  let todosOpen = 0
  let todosDoneInRange = 0
  let todosRecurring = 0
  for (const item of todos) {
    if (item.completedAt) {
      if (inRange(toDay(item.completedAt), windowStart, today)) todosDoneInRange += 1
    } else {
      todosOpen += 1
      if (item.recurrence) todosRecurring += 1
    }
  }

  // Storage usage (files + sketches), matching reserveStorage in files.ts
  const fileBytes = db
    .select({ size: sql`coalesce(sum(length(${file.data})), 0)`.mapWith(Number) })
    .from(file)
    .where(
      query.projectId
        ? and(eq(file.workspaceId, workspaceId), eq(file.projectId, query.projectId))
        : eq(file.workspaceId, workspaceId),
    )
    .get()!.size

  const sketchBytes = db
    .select({
      size: sql`coalesce(sum(octet_length(${sketch.scene}) + octet_length(${sketch.svg})), 0)`.mapWith(
        Number,
      ),
    })
    .from(sketch)
    .where(
      query.projectId
        ? and(eq(sketch.workspaceId, workspaceId), eq(sketch.projectId, query.projectId))
        : eq(sketch.workspaceId, workspaceId),
    )
    .get()!.size

  const storageLimitBytes = env.TSUMIKI_WORKSPACE_STORAGE_MB * 1024 * 1024

  // Per-project breakdown table (always all projects in the workspace)
  const docsCountByProject = new Map<string, number>()
  for (const d of allDocs) {
    docsCountByProject.set(d.projectId, (docsCountByProject.get(d.projectId) ?? 0) + 1)
  }

  const projectRows = projects.map((p) => {
    let open = 0
    let inProgress = 0
    let done = 0
    let doneInRange = 0
    let projectOverdue = 0
    for (const item of projectIssues) {
      if (item.projectId !== p.id) continue
      const cat: Category = (item.statusId && statusMap.get(item.statusId)?.category) || 'Todo'
      if (cat === 'Cancelled') continue
      if (cat === 'Done') {
        done += 1
        const meta = doneMeta.get(item.id)
        if (meta && inRange(toDay(meta.doneAt), windowStart, today)) doneInRange += 1
      } else {
        open += 1
        if (cat === 'In Progress') inProgress += 1
        if (!isSnoozed(item, now)) {
          const group = todoGroup(
            { dueAt: item.dueAt, dueDate: item.dueDate, completedAt: null },
            now,
            zone,
          )
          if (group === 'Overdue') projectOverdue += 1
        }
      }
    }
    return {
      id: p.id,
      key: p.key,
      name: p.name,
      icon: p.icon,
      effortMode: p.effortMode,
      open,
      inProgress,
      done,
      doneInRange,
      total: open + done,
      overdue: projectOverdue,
      docsCount: docsCountByProject.get(p.id) ?? 0,
      sources: providersByProject.get(p.id) ?? [],
    }
  })

  return {
    range: query.range,
    projectId: query.projectId ?? null,
    kpis: {
      openIssues,
      inProgressOrReview,
      netBacklogDelta: createdInWindow - completedInWindow,
      completedInWindow,
      completedDeltaPct,
      medianCycleDays,
      cycleDeltaDays,
      overdue,
      dueSoon,
    },
    flow: flowBuckets.map(({ label, created, completed }) => ({ label, created, completed })),
    statuses: statusOrder.map((key) => ({ key, count: statusCounts[key] })),
    priorities: [...priorities]
      .reverse()
      .map((p) => priorityMap.get(p)!)
      .map(({ priority, count, points }) => ({ priority, count, points })),
    activityBySource: activityBuckets,
    docs: {
      total: scopedDocs.length,
      updatedInRange: docsUpdatedInRange,
      wikilinks: allLinks.length,
      linkedPct: linkedDocsPct,
    },
    todos: {
      open: todosOpen,
      doneInRange: todosDoneInRange,
      recurring: todosRecurring,
    },
    storage: {
      usedBytes: fileBytes + sketchBytes,
      limitBytes: storageLimitBytes,
    },
    projects: projectRows,
  }
}

export type StatsView = Awaited<ReturnType<typeof statsView>>
