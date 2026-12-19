import { norm, meaningful, related } from './catalog.js'

export const version = 'scout-1'
export const DAY = 86400000
export function median(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b)
  const n = sorted.length
  return n ? (sorted[(n - 1) >> 1] + sorted[n >> 1]) / 2 : null
}
export function candidates(rows, query) {
  const counts = new Map()
  const omit = new Set(meaningful(query))
  for (const { title, subtitle, unverified } of rows) {
    if (unverified) continue
    const terms = meaningful(title + ' ' + (subtitle || ''))
    for (const term of new Set(terms)) {
      if (!omit.has(term) && !/^\d+$/.test(term) && term.length < 24) {
        counts.set(term, (counts.get(term) || 0) + 1)
      }
    }
  }
  return [...counts]
    .filter(([, count]) => count > 1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
}
export function analyze(snap, baseline) {
  const { rows, q, chartDate, capturedAt } = snap
  const prior = new Map(baseline?.rows.filter((r) => !r.unverified).map((r) => [r.id, r]))
  const days = baseline ? (Date.parse(capturedAt) - Date.parse(baseline.capturedAt)) / DAY : null
  for (const row of rows) {
    row.match = norm(row.title).includes(norm(q))
      ? 'exact'
      : related(row.title, snap)
        ? 'related'
        : 'none'
    const old = prior.get(row.id)
    row.delta = old?.position && row.position ? old.position - row.position : null
    row.gained =
      Number.isFinite(old?.ratings) && Number.isFinite(row.ratings) && !row.unverified
        ? row.ratings - old.ratings
        : null
  }
  const sample = rows.filter((r) => !r.unverified).slice(0, 10)
  const count = sample.length
  const rated = sample.filter((r) => Number.isFinite(r.ratings))
  const titlePct = count
    ? Math.round((100 * sample.filter((r) => r.match === 'exact').length) / count)
    : null
  const midpoint = median(rated.map((r) => r.ratings))
  // No imputation for sparse results. Log scaling limits the influence of giant incumbents.
  const competition =
    rated.length >= 3 && rated.length >= count * 0.6
      ? Math.round(70 * Math.min(1, Math.log10(1 + midpoint) / 6) + 0.3 * titlePct)
      : null
  const matched = sample.filter((r) => r.match !== 'none')
  const changes = matched.filter((r) => r.gained !== null && r.gained >= 0)
  const perDay = days >= 1 && changes.length >= 3 ? median(changes.map((r) => r.gained / days)) : null
  const age = (Date.parse(capturedAt) - Date.parse(chartDate)) / DAY
  const hits = matched.filter((r) => r.chartRank != null)
  // Never use lifetime ratings as a popularity signal. Outside Top 25 is unknown, not zero.
  let demand = null,
    source = null
  if (perDay != null) {
    source = 'velocity'
    demand = Math.round(100 * Math.min(1, Math.log10(1 + perDay) / 2))
  } else if (age >= -1 && age <= 14 && hits.length) {
    source = 'chart'
    demand = 4 * (26 - Math.min(...hits.map((r) => r.chartRank)))
  }
  return {
    version,
    count,
    rated: rated.length,
    titlePct,
    midpoint,
    competition,
    matched: matched.length,
    demand,
    source,
    chartHits: hits.length,
    perDay,
    growthSample: changes.length,
    baseline: baseline?.capturedAt || null,
    terms: candidates(rows, q),
  }
}

// Latest observation per keyword, then group only comparable panels. No pooling stores or methods.
export function summarize(history) {
  const seen = new Set(),
    groups = new Map()
  for (const s of history) {
    if (!['ok', 'partial'].includes(s.status)) continue
    const key = JSON.stringify([s.country, s.topic, s.mode, s.metrics.version, s.packages])
    const id = JSON.stringify([key, s.q.toLowerCase()])
    if (seen.has(id)) continue
    seen.add(id)
    const bucket = key + (s.metrics.source ?? 'unknown')
    if (!groups.has(bucket)) groups.set(bucket, [])
    groups.get(bucket).push(s)
  }
  return [...groups.values()].map((items) => ({
    items,
    competition: median(items.map((s) => s.metrics.competition)),
    demand: median(items.map((s) => s.metrics.demand)),
  }))
}
