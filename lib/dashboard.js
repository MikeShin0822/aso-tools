import { byDay, dayKey, insights, rollupReviews, rules, usable } from './insights.js'
import { backtest, opportunityPanel, markSimilar } from './opportunity.js'
import { DAY, median } from './metrics.js'

export const windows = [1, 7, 30]
// Two consecutive 30-day intervals plus the lookback of the first daily score.
export const retention = 2 * Math.max(...windows) + rules.window - 1
const shift = (date, n) => new Date(Date.parse(date) + n * DAY).toISOString().slice(0, 10)
const metric = (items, field) => median(items.map((x) => x[field]))
const groupId = (s) => JSON.stringify([s.topic, s.mode, s.packages || []])
const reviewKeys = ['count', 'low', 'mid', 'high', 'tagged', 'apps', 'topics']

function summarizeReviews(apps) {
  const totals = rollupReviews(apps)
  // The labels and design suggestions are shared with the local review view.
  return Object.fromEntries(
    reviewKeys.map((k) => [
      k,
      k === 'topics' ? totals.topics.map(({ name, action, ...t }) => t) : totals[k],
    ]),
  )
}
function latestGames(items) {
  const games = new Map()
  for (const { date, rows } of items)
    for (const row of rows) {
      const old = games.get(row.id)
      if (old && old.date > date) continue
      const reviews = row.reviews?.count ? row.reviews : old?.reviews
      games.set(row.id, {
        id: row.id,
        title: row.title,
        rating: row.rating || null,
        ratings: row.ratings,
        date,
        reviews,
        reviewDate: row.reviews?.count ? date : old?.reviewDate,
      })
    }
  return [...games.values()]
}
function point(date, entries, history) {
  const records = entries.filter((s) => !s.derived)
  const matched = new Map()
  const sources = Map.groupBy(entries, groupId)
  for (const s of entries.filter(usable)) {
    const id = groupId(s)
    if (!matched.has(id)) matched.set(id, [])
    matched
      .get(id)
      .push(...s.rows.filter((r) => !r.unverified && ['exact', 'related'].includes(r.match)))
  }
  const groups = insights(history, date)
    .groups.filter((g) => g.date === date && matched.has(groupId(g)))
    .map((g) => ({
      key: groupId(g),
      topic: g.topic,
      name: g.genre,
      derived: !!g.derived,
      queries: g.derived?.seenIn || g.queries,
      date,
      competition: g.competition,
      demand: g.demand,
      score: g.score,
      evidence: g.evidence,
      perDay: g.perDay,
      match: g.titlePct,
      verdict: g.verdict,
      reason: g.reason,
      rows: matched.get(groupId(g)),
      signature: sources
        .get(groupId(g))
        .map((s) => s.derived?.signature ?? s.q.toLowerCase())
        .sort(),
      incomplete: sources.get(groupId(g)).some((s) => s.status !== 'ok'),
    }))
  return {
    date,
    groups,
    total: records.length,
    ok: records.filter(usable).length,
    partial: records.filter((s) => s.status === 'partial').length,
    failures: records.filter((s) => !usable(s)).map((s) => s.q),
    last: entries
      .map((s) => s.capturedAt)
      .sort()
      .at(-1),
  }
}

function metrics(points, end, span, details) {
  const start = shift(end, 1 - span)
  const observed = points.filter((p) => p.date >= start && p.date <= end && p.ok)
  const input = observed.flatMap((p) => p.groups)
  const groups = []
  for (const list of Map.groupBy(input, (g) => g.key).values()) {
    const latest = list.at(-1)
    const { topic, name, queries, derived, date, key } = latest
    const games = latestGames(list)
    if (!games.length) continue
    const competition = metric(list, 'competition'),
      demand = metric(list, 'demand'),
      score = metric(list, 'score')
    const eligible =
      latest.date === end &&
      latest.verdict === 'pick' &&
      demand >= rules.minDemand &&
      competition != null &&
      competition <= rules.maxCompetition
    const reason =
      date !== end
        ? '마지막 날 미관측'
        : latest.verdict !== 'pick'
          ? latest.reason
          : eligible
            ? latest.reason
            : '기간 중앙값 기준 미달'
    groups.push({
      key,
      topic,
      name,
      derived,
      competition,
      demand,
      score,
      days: list.length,
      verdict: eligible ? 'pick' : date !== end || latest.verdict === 'wait' ? 'wait' : 'skip',
      reason,
      ...(details
        ? {
            queries,
            evidence: latest.evidence,
            match: metric(list, 'match'),
            perDay: metric(list, 'perDay'),
            ids: games.map((g) => g.id),
            reviewCount: games.reduce((n, g) => n + (g.reviews?.count || 0), 0),
            ratedDays: list.filter((g) => g.score != null).length,
          }
        : {}),
    })
  }
  const apps = latestGames(input)
  const reviews = summarizeReviews(apps)
  const result = {
    start,
    end,
    days: observed.length,
    games: apps.length,
    genres: groups.length,
    niches: groups.filter((g) => g.derived).length,
    competition: metric(groups, 'competition'),
    demand: metric(groups, 'demand'),
    rating: median(apps.map((a) => a.rating)),
    picks: groups.filter((g) => g.verdict === 'pick').length,
    samples: reviews.count,
    lowPct: reviews.count ? (reviews.low / reviews.count) * 100 : null,
    partialDays: observed.filter((p) => p.partial || p.ok < p.total).length,
  }
  if (details)
    Object.assign(result, {
      groups,
      reviews,
      apps: apps.map(({ reviews: r, ...a }) => ({
        ...a,
        count: r?.count || 0,
        low: r?.low || 0,
        topics: Object.keys(r?.topics || {}),
        lowTopics: Object.keys(r?.topics || {}).filter((t) => r.topics[t].low),
      })),
    })
  return result
}

// Country codes can return exactly the same Play counters. Indicate
// non-independent panels using same-day IDs *and* counts, never titles.
export function sharedPlay(history, asOf) {
  const panels = new Map(),
    shared = new Map()
  for (const s of history) {
    if (s.mode !== 'catalog' || s.derived || !usable(s) || dayKey(s.capturedAt) !== asOf) continue
    const rows = new Map(
      s.rows
        .filter(
          (r) =>
            !r.unverified && ['exact', 'related'].includes(r.match) && Number.isFinite(r.ratings),
        )
        .map((r) => [r.id, r.ratings]),
    )
    if (rows.size < 3) continue
    const key = JSON.stringify([s.topic, [...rows].sort(([a], [b]) => a.localeCompare(b))])
    if (!panels.has(key)) panels.set(key, [])
    panels.get(key).push(s)
  }
  for (const items of panels.values()) {
    const countries = [...new Set(items.map((s) => s.country))].sort()
    if (countries.length > 1)
      for (const s of items) shared.set(s.country + '/' + groupId(s), countries)
  }
  return shared
}

export function buildDashboard(history, asOf, radar = null, previous = null) {
  const raw = byDay(history).filter(
    (s) =>
      s.capturedAt &&
      dayKey(s.capturedAt) >= shift(asOf, 1 - retention) &&
      dayKey(s.capturedAt) <= asOf,
  )
  const markets = []
  const shared = sharedPlay(raw, asOf)
  for (const list of Map.groupBy(raw, (s) => s.country + '-' + s.store).values()) {
    const { country, store } = list[0]
    const days = Map.groupBy(list, (s) => dayKey(s.capturedAt))
    const points = []
    for (const date of [...days.keys()].sort()) {
      if (date < shift(asOf, -59)) continue
      const window = Array.from(
        { length: rules.window },
        (_, i) => days.get(shift(date, -i)) || [],
      ).flat()
      points.push(point(date, days.get(date), window))
    }
    if (!points.length) continue
    const periods = {}
    for (const n of windows) {
      const current = metrics(points, asOf, n, true)
      if (store === 'google')
        for (const g of current.groups) {
          g.shared = shared.get(country + '/' + g.key)
        }
      const prior = metrics(points, shift(asOf, -n), n, false)
      periods[n] = {
        ...current,
        previous: prior,
        comparable:
          current.days === n && prior.days === n && !current.partialDays && !prior.partialDays,
      }
    }
    const timeline = points
      .filter((p) => p.date >= shift(asOf, -29))
      .map((p) => {
        const { groups, ...status } = p
        return { ...status, ...(p.ok ? metrics([p], p.date, 1, false) : {}) }
      })
    const panel = radar?.panels?.[country + '-' + store]
    const old = previous?.markets?.find((m) => m.country === country && m.store === store)
    if (panel && old?.opportunity && previous.asOf <= asOf) {
      for (const game of panel.games) {
        game.released ??= old.opportunity.games.find((g) => g.id === game.id)?.released
      }
    }
    const opportunity = opportunityPanel(points, asOf, panel, list)
    opportunity.validation = backtest(
      opportunity.groups,
      points,
      panel,
      asOf,
      old?.opportunity?.validation?.archive,
    )
    markets.push({ country, store, periods, timeline, opportunity })
  }
  markSimilar(markets)
  const { panels, ...summary } = radar || {}
  return {
    schema: 1,
    radar: radar ? summary : null,
    asOf,
    updatedAt: raw
      .map((s) => s.capturedAt)
      .sort()
      .at(-1),
    rules,
    markets,
  }
}
