import { isRoblox } from './taxonomy.js'
import { DAY, median } from './metrics.js'
import { topics } from './catalog.js'
import { nicheSnapshots } from './niches.js'
import { themes } from './reviews.js'

export const rules = {
  version: 'discovery-2',
  window: 8,
  minDays: 3,
  minGames: 3,
  coverage: 0.6,
  minDemand: 30,
  maxCompetition: 55,
  minBreadth: 0.6,
}
export const dayKey = (time) => new Date(Date.parse(time) + 9 * 3600000).toISOString().slice(0, 10)
export const usable = (s) => ['ok', 'partial'].includes(s.status) && s.rows.length > 0
const scope = (s) => [s.country, s.language, s.store, s.mode, s.topic, s.packages || []]
const term = (s) => s.q.toLowerCase()
const age = (a, b) => (Date.parse(a) - Date.parse(b)) / DAY

// Collapse reruns without letting a failed retry erase a valid store result.
// Apply the block/Roblox correction to pre-existing public history as well.
export function byDay(snapshots) {
  const index = new Map()
  for (const raw of snapshots) {
    const s =
      ['block', 'niche_block'].includes(raw.topic) && raw.rows.some((r) => isRoblox(r.title))
        ? { ...raw, rows: raw.rows.map((r) => (isRoblox(r.title) ? { ...r, match: 'none' } : r)) }
        : raw
    const key = JSON.stringify([dayKey(s.capturedAt), ...scope(s), term(s)])
    const old = index.get(key)
    if (!old || (usable(s) && !usable(old))) {
      index.set(key, s)
      continue
    }
    if (usable(s) !== usable(old)) continue
    const [newer, earlier] = s.capturedAt >= old.capturedAt ? [s, old] : [old, s]
    // If only the detail request failed, keep the latest counters and the same-day
    // review summary from this exact scope. Never add two samples together.
    const prior = new Map(
      earlier.rows.filter((r) => !r.unverified && r.reviews?.count).map((r) => [r.id, r]),
    )
    const rows = newer.rows.map((r) => {
      const prev = prior.get(r.id)
      if (!prev || r.unverified || r.reviews) return r
      return { ...r, reviews: prev.reviews, reviewsAt: prev.reviewsAt ?? earlier.capturedAt }
    })
    index.set(key, { ...newer, rows })
  }
  return [...index.values()]
}

// Public export is allowlisted. In particular, no HTML, raw reviews, request logs or local database.
export function compact(s) {
  const { country, language, store, mode, topic, q, packages, capturedAt, status, chartDate } = s
  const rows = s.rows
    .filter((r) => !r.unverified)
    .slice(0, 10)
    .map((r) => {
      const { id, title, ratings, rating, match, chartRank, reviews, reviewsAt } = r
      return {
        id,
        title,
        ratings,
        rating,
        match,
        chartRank,
        reviews,
        reviewsAt,
        released: r.released,
        tags: r.tags,
      }
    })
  return {
    country,
    language,
    store,
    mode,
    topic,
    q,
    packages,
    capturedAt,
    status,
    chartDate,
    rows,
    derived: s.derived,
  }
}

export function rollupReviews(apps) {
  const result = { count: 0, low: 0, mid: 0, high: 0, tagged: 0, apps: 0, topics: [] }
  const tags = new Map()
  for (const app of apps) {
    const stats = app.reviews
    if (!stats?.count) continue
    result.apps++
    for (const k of ['count', 'low', 'mid', 'high', 'tagged']) result[k] += stats[k]
    for (const [key, t] of Object.entries(stats.topics)) {
      if (!Object.hasOwn(themes, key)) continue
      const [name, action] = themes[key]
      if (!tags.has(key))
        tags.set(key, { key, name, action, mentions: 0, low: 0, high: 0, lowApps: 0 })
      const tag = tags.get(key)
      tag.mentions += t.mentions
      tag.low += t.low
      tag.high += t.high
      if (t.low) tag.lowApps++
    }
  }
  result.topics = [...tags.values()].sort(
    (a, b) => b.lowApps - a.lowApps || b.low - a.low || b.mentions - a.mentions,
  )
  return result
}

function panel(list) {
  const apps = new Map()
  const queries = []
  for (const s of list.filter(usable)) {
    queries.push(s.derived?.signature ?? term(s))
    for (const r of s.rows.filter((r) => !r.unverified).slice(0, 10)) {
      if (!['related', 'exact'].includes(r.match)) continue
      const existing = apps.get(r.id)
      const entry = {
        id: r.id,
        title: r.title,
        rating: r.rating,
        ratings: r.ratings,
        reviews: r.reviews,
        reviewsAt: r.reviewsAt,
        capturedAt: s.capturedAt,
        exact: r.match === 'exact' || !!existing?.exact,
        chart:
          age(s.capturedAt, s.chartDate) >= -1 && age(s.capturedAt, s.chartDate) <= 14
            ? r.chartRank
            : null,
      }
      if (!existing || s.capturedAt >= existing.capturedAt) {
        if (!entry.reviews && existing?.reviews) {
          entry.reviews = existing.reviews
          entry.reviewsAt = existing.reviewsAt
        }
        apps.set(r.id, entry)
      } else if (r.match === 'exact') existing.exact = true
    }
  }
  return { apps, signature: JSON.stringify(queries.sort()) }
}

function evaluate(series, asOf) {
  const [date, ...previous] = [...series.keys()].sort().reverse()
  const list = series.get(date),
    s = list[0]
  const current = panel(list)
  const past = previous
    .filter((d) => age(date, d) < rules.window)
    .map((d) => panel(series.get(d)))
    .filter((p) => p.signature === current.signature)
  const apps = [...current.apps.values()]
  const rated = apps.filter((r) => Number.isFinite(r.ratings))
  const size = apps.length,
    required = Math.max(rules.minGames, Math.ceil(rules.coverage * size))
  const midpoint = median(rated.map((r) => r.ratings))
  const titlePct = size ? Math.round((100 * apps.filter((r) => r.exact).length) / size) : null
  // A zero can be a new game or an empty counter. Preserve it in the raw
  // midpoint, but don't let a long tail of zeroes erase established rivals.
  const positive = rated.filter((r) => r.ratings > 0)
  const positiveMedian = median(positive.map((r) => r.ratings))
  const leaderMedian = median(
    positive
      .map((r) => r.ratings)
      .sort((a, b) => b - a)
      .slice(0, 3),
  )
  const pressure = (n) => Math.min(1, Math.log10(1 + n) / 6)
  const competition =
    rated.length >= required && positive.length >= rules.minGames
      ? Math.round(50 * pressure(positiveMedian) + 20 * pressure(leaderMedian) + 0.3 * titlePct)
      : null
  // Each app has equal weight. Only use a continuous chain of nonnegative deltas.
  const speeds = []
  let sustained = 0
  for (const r of rated) {
    let newer = r
    const rates = []
    for (const p of past) {
      const prior = p.apps.get(r.id)
      if (!Number.isFinite(prior?.ratings)) continue
      const elapsed = age(newer.capturedAt, prior.capturedAt)
      if (elapsed < 0.75) continue
      if (newer.ratings < prior.ratings) break
      rates.push((newer.ratings - prior.ratings) / elapsed)
      newer = prior
    }
    if (rates.length >= rules.minDays - 1) {
      speeds.push(median(rates))
      if (rates.filter((v) => v > 0).length >= Math.max(2, Math.ceil(rates.length / 2))) sustained++
    }
  }
  const perDay = speeds.length >= required ? median(speeds) : null
  const demand = perDay == null ? null : Math.round(100 * Math.min(1, Math.log10(1 + perDay) / 2))
  const chart =
    apps
      .map((r) => r.chart)
      .filter(Number.isFinite)
      .sort((a, b) => a - b)[0] ?? null
  const days = past.length + 1
  const breadth = speeds.length ? Math.round((100 * sustained) / speeds.length) : null
  // A bounded evidence weight, not a calibrated probability.
  const weight = size
    ? Math.round(
        100 *
          ((0.35 * speeds.length) / size +
            (0.25 * positive.length) / size +
            0.2 * Math.min(1, speeds.length / 6) +
            0.2 * Math.min(1, days / 6)),
      )
    : 0
  let reason
  if (date !== asOf) reason = '오늘 관측 없음'
  else if (!list.every(usable)) reason = '수집 누락 또는 빈 결과'
  else if (s.topic === 'all') reason = '장르 미지정'
  else if (rated.length >= required && positive.length < rules.minGames)
    reason = '양수 평가 표본 부족'
  else if (competition == null) reason = '관련 게임 또는 평가 수 부족'
  else if (days < rules.minDays) reason = '관측일 부족'
  else if (perDay == null) reason = '공통 게임 표본 부족'
  else if (positive.length < required) reason = '평가 0건 비중 과다'
  else if (list.some((x) => x.status === 'partial')) reason = '일부 수집 · 재확인 필요'
  const score = reason ? null : Math.round((Math.sqrt((100 - competition) * demand) * weight) / 100)
  if (!reason && demand < rules.minDemand) reason = '수요 기준 미달'
  if (!reason && competition > rules.maxCompetition) reason = '경쟁 기준 초과'
  if (!reason && sustained < speeds.length * rules.minBreadth) reason = '지속 성장 게임 부족'
  return {
    country: s.country,
    store: s.store,
    mode: s.mode,
    topic: s.topic,
    genre: s.derived ? s.q : topics[s.topic][0],
    derived: s.derived
      ? {
          publishers: s.derived.publishers,
          seenIn: s.derived.seenIn,
          examples: apps.slice(0, 3).map((r) => r.title),
        }
      : undefined,
    date,
    queries: list.map((s) => s.q),
    packages: s.packages,
    days,
    size,
    rated: rated.length,
    midpoint,
    evidence: {
      positiveMedian,
      leaderMedian,
      zeros: rated.length - positive.length,
      size,
      sustained,
      matched: speeds.length,
      breadth,
      weight,
    },
    titlePct,
    competition,
    chart,
    growthSample: speeds.length,
    required,
    perDay,
    demand,
    score,
    verdict: score === null ? 'wait' : reason ? 'skip' : 'pick',
    reason: reason || '저경쟁·고수요',
    reviews: rollupReviews(apps),
    apps: apps
      .filter((a) => a.reviews?.count)
      .map(({ id, title, rating, reviews, reviewsAt }) => ({
        id,
        title,
        rating,
        reviews,
        reviewsAt,
      })),
  }
}

export function observations(history) {
  const source = byDay(history)
  return [...source, ...nicheSnapshots(source, dayKey)]
}
export function insights(history, asOf = dayKey(new Date().toISOString())) {
  const series = new Map()
  for (const s of observations(history)) {
    const date = dayKey(s.capturedAt)
    if (age(asOf, date) < 0 || age(asOf, date) >= rules.window) continue
    const key = JSON.stringify(scope(s))
    if (!series.has(key)) series.set(key, new Map())
    const days = series.get(key)
    if (!days.has(date)) days.set(date, [])
    days.get(date).push(s)
  }
  const order = { pick: 0, skip: 1, wait: 2 }
  const groups = [...series.values()]
    .map((days) => evaluate(days, asOf))
    .sort(
      (a, b) =>
        order[a.verdict] - order[b.verdict] || (b.score ?? -1) - (a.score ?? -1) || b.size - a.size,
    )
  return { asOf, rules, groups }
}
