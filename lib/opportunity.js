import { DAY, median } from './metrics.js'
import { dayKey, rollupReviews } from './insights.js'
import { classify, releaseDate } from './taxonomy.js'

export const opportunityVersion = 'market-1'
const shift = (day, n) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10)
const ratio = (a, b) => (b > 0 ? (100 * a) / b : null)
const sum = (numbers) => numbers.reduce((a, b) => a + b, 0)
const cleanRows = (group) => {
  const games = new Map()
  for (const row of group.rows) {
    const last = games.get(row.id)
    games.set(row.id, last?.reviews && !row.reviews ? { ...row, reviews: last.reviews } : row)
  }
  return [...games.values()]
}
const signature = (group) => JSON.stringify(group.signature ?? group.queries)
const mapRows = (group) => new Map(cleanRows(group).map((r) => [r.id, r]))

// A single outlier does not move every score. Equal positive values receive the midrank.
export function percentile(values, value) {
  const valid = values.filter(Number.isFinite)
  if (!Number.isFinite(value) || valid.length < 2) return null
  if (value <= 0) return 0
  const below = valid.filter((x) => x < value).length,
    equal = valid.filter((x) => x === value).length
  return Math.round((100 * (below + (equal - 1) / 2)) / (valid.length - 1))
}

export function growth(dates, end, n) {
  const start = shift(end, -n),
    current = dates.get(end),
    prior = dates.get(start)
  if (!current || !prior || signature(current) !== signature(prior)) return null
  const now = mapRows(current),
    before = mapRows(prior)
  const observed = [...dates.values()]
    .filter((g) => g.date >= start && g.date <= end)
    .sort((a, b) => a.date.localeCompare(b.date))
  if (observed.some((g) => signature(g) !== signature(current))) return null
  const sequence = observed.map(mapRows)
  const changes = []
  for (const [id, row] of now) {
    const base = before.get(id)?.ratings
    if (!Number.isFinite(base) || !Number.isFinite(row.ratings)) continue
    const counts = sequence.map((m) => m.get(id)?.ratings).filter(Number.isFinite)
    if (counts.some((v, i) => i && v < counts[i - 1])) continue
    changes.push({ id, delta: row.ratings - base, base })
  }
  if (!changes.length) return null
  changes.sort((a, b) => b.delta - a.delta || a.id.localeCompare(b.id))
  const total = sum(changes.map((x) => x.delta)),
    base = sum(changes.map((x) => x.base))
  const tail = sum(changes.slice(2).map((x) => x.delta))
  return {
    start,
    end,
    matched: changes.length,
    total,
    top2: changes.length >= 3 ? ratio(total - tail, total) : null,
    tail: changes.length >= 3 ? tail : null,
    changePct: ratio(total, base),
    perDay: median(changes.map((x) => x.delta / n)),
    changes,
    valid:
      !observed.some((g) => g.incomplete) &&
      changes.length >= Math.max(3, Math.ceil(now.size * 0.6)),
    days: observed.length,
  }
}
export function momentum(dates, end, n, recent = growth(dates, end, n)) {
  if (!recent?.valid) return null
  const prior = growth(dates, shift(end, -n), n)
  if (!prior?.valid) return null
  const old = new Map(prior.changes.map((a) => [a.id, a.delta]))
  const both = recent.changes.filter((r) => old.has(r.id))
  if (both.length < Math.max(3, Math.ceil(Math.max(recent.matched, prior.matched) * 0.6)))
    return null
  const previous = median(both.map((r) => old.get(r.id) / n)),
    current = median(both.map((r) => r.delta / n))
  return { previous, current, delta: current - previous, matched: both.length }
}
function reviewSignals(rows, baseline) {
  const stats = rollupReviews(rows)
  const items = stats.topics
    .filter((t) => t.low)
    .map((t) => {
      const background = baseline.topics.find((b) => b.key === t.key)?.low || 0
      const rate = ratio(t.low, stats.count),
        norm = ratio(background, baseline.count)
      const lift = rate - norm
      return {
        key: t.key,
        low: t.low,
        apps: t.lowApps,
        rate,
        norm,
        lift,
        repeated: t.lowApps >= 2 && stats.count >= 8 && lift > 0,
      }
    })
    .sort((a, b) => Number(b.repeated) - Number(a.repeated) || b.lift - a.lift || b.apps - a.apps)
  return { count: stats.count, low: stats.low, apps: stats.apps, items }
}

function appIndex(groups) {
  const apps = new Map()
  for (const group of groups)
    for (const row of cleanRows(group)) {
      const was = apps.get(row.id)
      if (!was || (!was.reviews?.count && row.reviews?.count)) apps.set(row.id, row)
    }
  return apps
}

function peerOverlap(current, all) {
  const ids = new Set(current.ids)
  const matches = all
    .filter((g) => g.key !== current.key && g.ids.length)
    .map((g) => {
      const common = g.ids.filter((id) => ids.has(id)).length
      return {
        name: g.name,
        derived: g.derived,
        common,
        size: g.ids.length,
        share: ratio(common, Math.min(ids.size, g.ids.length)),
      }
    })
  return (
    matches
      .filter((o) => o.common >= 2)
      .sort((a, b) => b.share - a.share || b.common - a.common)[0] || null
  )
}

// One decision per market, with a fixed seven-day horizon independent of the overview filters.
export function opportunityPanel(points, asOf, panel, raw) {
  const all = new Map()
  for (const point of points)
    for (const group of point.groups) {
      if (!all.has(group.key)) all.set(group.key, new Map())
      all.get(group.key).set(point.date, group)
    }
  const current = (points.find((p) => p.date === asOf)?.groups || []).filter(
    (g) => cleanRows(g).length,
  )
  const index = appIndex(current)
  const baseline = rollupReviews([...index.values()])
  const meta = new Map()
  const first = new Map()
  for (const s of raw) {
    const day = dayKey(s.capturedAt)
    for (const r of s.rows) {
      if (r.unverified) continue
      if (!first.has(r.id) || day < first.get(r.id)) first.set(r.id, day)
      const released = releaseDate(r.released)
      if (released && released <= asOf) meta.set(r.id, released)
    }
  }
  for (const game of panel?.games || [])
    if (game.released && game.released <= asOf) meta.set(game.id, game.released)
  const games =
    panel?.games.map((r) => ({
      ...r,
      covered: index.has(r.id),
      released: meta.get(r.id),
      genres: current.filter((g) => cleanRows(g).some((x) => x.id === r.id)).map((g) => g.name),
    })) || []
  const chart = new Map(games.map((g) => [g.id, g]))
  const groups = current.map((g) => {
    const dates = all.get(g.key),
      rows = cleanRows(g)
    const week = growth(dates, asOf, 7),
      month = growth(dates, asOf, 28)
    const ratedDays = [...dates.values()].filter(
      (t) => t.date >= shift(asOf, -6) && t.score != null && !t.incomplete,
    ).length
    const reasons = []
    if (g.incomplete) reasons.push('당일 일부 수집')
    if (ratedDays < 5) reasons.push('유효 점수 5일 미만')
    if (rows.length < 5) reasons.push('관련작 5개 미만')
    if (!week?.valid) reasons.push('7일 비교 불충분')
    if (g.score == null || !Number.isFinite(g.competition)) reasons.push('당일 점수 보류')
    const review = reviewSignals(rows, baseline)
    const ids = rows.map((r) => r.id)
    return {
      key: g.key,
      name: g.name,
      derived: g.derived,
      queries: g.queries,
      topic: g.topic,
      ids,
      ratedDays,
      reasons,
      competition: g.competition,
      perDay: g.perDay,
      legacy: g.demand,
      breadth: g.evidence?.breadth,
      review,
      week,
      month,
      acceleration7: momentum(dates, asOf, 7, week),
      acceleration28: momentum(dates, asOf, 28, month),
      chartHits: panel ? ids.filter((id) => chart.has(id)).length : null,
      newCount: ids.filter((id) => meta.has(id) && meta.get(id) >= shift(asOf, -29)).length,
      releaseKnown: ids.filter((id) => meta.has(id)).length,
    }
  })
  const pools = new Map()
  for (const g of groups) {
    if (!g.week?.valid || g.competition == null) continue
    const mode = JSON.parse(g.key)[1]
    if (!pools.has(mode)) pools.set(mode, [])
    pools.get(mode).push(g.week.perDay)
  }
  for (const g of groups) {
    g.overlap = peerOverlap(g, groups)
    const source = pools.get(JSON.parse(g.key)[1]) || []
    g.percentile = g.week?.valid && g.competition != null ? percentile(source, g.week.perDay) : null
    if (g.percentile == null && g.week?.valid) g.reasons.push('비교군 부족')
    const item = g.review.items.find((t) => t.repeated)
    g.score = null
    if (!g.reasons.length && g.percentile != null) {
      const gap = item ? Math.min(100, item.lift * 2) * Math.min(1, g.review.count / 20) : 0
      const activity = g.breadth || 0
      const spread = g.week.total ? 100 - g.week.top2 : 0
      g.score =
        g.week.total === 0
          ? 0
          : Math.round(
              0.4 * g.percentile +
                0.2 * (100 - g.competition) +
                0.15 * spread +
                0.15 * activity +
                0.1 * gap,
            )
    }
    g.signal =
      g.score == null
        ? 'watch'
        : g.week.total === 0
          ? 'flat'
          : g.week.top2 >= 85
            ? 'narrow'
            : g.score >= 55 && g.percentile >= 50 && g.breadth >= 60 && g.competition <= 60
              ? 'lead'
              : 'other'
  }
  groups.sort(
    (a, b) => (b.score ?? -1) - (a.score ?? -1) || (b.week?.total || 0) - (a.week?.total || 0),
  )
  const picked = []
  for (const g of groups.filter((g) => g.signal === 'lead')) {
    const copy = picked.find(
      (x) =>
        x.ids.filter((id) => g.ids.includes(id)).length >=
        0.8 * Math.min(x.ids.length, g.ids.length),
    )
    if (copy) {
      g.signal = 'overlap'
      g.duplicate = copy.name
    } else picked.push(g)
  }
  return {
    version: opportunityVersion,
    groups,
    games,
    dates: panel?.series.map((s) => s.date) || [],
    reviewBase: baseline.count,
    apps: [...index.values()].map((r) => ({
      id: r.id,
      title: r.title,
      tags: r.tags || chart.get(r.id)?.tags || classify(r.title),
      released: meta.get(r.id),
      firstSeen: first.get(r.id)?.slice(0, 10),
      ratings: r.ratings,
      low: Object.entries(r.reviews?.topics || {})
        .filter(([, v]) => v.low)
        .map(([k]) => k),
    })),
  }
}

// Changes close to zero between countries are common even when requests are minutes apart.
// Keep every market visible, while flagging panels with strongly overlapping counts.
export function markSimilar(markets) {
  const play = markets.filter((m) => m.store === 'google')
  const counters = new Map(
    play.map((m) => [m, new Map(m.opportunity.apps.map((a) => [a.id, a.ratings]))]),
  )
  for (const m of play)
    for (const g of m.opportunity.groups) {
      const similar = []
      for (const other of play) {
        if (other === m) continue
        const peer = other.opportunity.groups.find((p) => p.key === g.key)
        if (!peer) continue
        const common = g.ids.filter(
          (id) =>
            peer.ids.includes(id) &&
            [counters.get(m).get(id), counters.get(other).get(id)].every(Number.isFinite),
        )
        if (
          common.length >= Math.max(3, 0.6 * Math.max(g.ids.length, peer.ids.length)) &&
          common.every((id) => {
            const a = counters.get(m).get(id),
              b = counters.get(other).get(id)
            return Math.min(a, b) > 0 && Math.abs(a - b) <= Math.max(1, 0.005 * Math.min(a, b))
          })
        )
          similar.push(other.country)
      }
      if (similar.length) g.similar = similar
    }
}

function freeze(groups, panel, date) {
  const base = panel?.series.find(
    (p) => p.date <= date && p.ids && Date.parse(date) - Date.parse(p.date) <= 9 * DAY,
  )
  const entries = groups
    .filter((g) => g.score != null && g.signal !== 'overlap')
    .map((g) => {
      const include = g.signal === 'lead'
      const ids = g.week.changes.map((r) => r.id)
      return {
        name: g.name,
        key: g.key,
        include,
        score: g.score,
        ids,
        outside: base ? ids.filter((id) => !base.ids.includes(id)) : null,
      }
    })
  return { date, version: opportunityVersion, chart: base?.date, entries }
}

// Grade only after the horizon. A missing endpoint is not a failed recommendation.
export function grade(snapshot, points, panel, n, asOf) {
  const end = shift(snapshot.date, n)
  if (end > asOf) return { end, pending: true }
  const startGroups = points.find((p) => p.date === snapshot.date)?.groups
  const endGroups = points.find((p) => p.date === end)?.groups
  const frame = panel?.series.find(
    (p) =>
      p.date > snapshot.date &&
      p.date <= end &&
      p.ids &&
      Date.parse(end) - Date.parse(p.date) <= 9 * DAY,
  )
  const result = { end, chart: frame?.date, rows: [] }
  for (const entry of snapshot.entries) {
    const a = startGroups?.find((g) => g.key === entry.key),
      b = endGroups?.find((g) => g.key === entry.key)
    const outside = entry.outside
    const entrants =
      frame && outside?.length ? outside.filter((id) => frame.ids.includes(id)).length : null
    let tailDaily = null
    if (a && b && !b.incomplete && signature(a) === signature(b)) {
      const original = mapRows(a),
        final = mapRows(b)
      const observed = points
        .filter((p) => p.date > snapshot.date && p.date <= end)
        .map((p) => p.groups.find((g) => g.key === entry.key))
        .filter(Boolean)
      if (observed.some((g) => signature(g) !== signature(a))) {
        result.rows.push({
          key: entry.key,
          name: entry.name,
          include: entry.include,
          score: entry.score,
          tailDaily,
          entrants,
        })
        continue
      }
      const samples = observed.map(mapRows)
      const tail = entry.ids.slice(2)
      const changes = tail
        .map((id) => {
          const x = original.get(id)?.ratings,
            y = final.get(id)?.ratings
          const counters = [x, ...samples.map((s) => s.get(id)?.ratings)].filter(Number.isFinite)
          if (counters.some((v, i) => i && v < counters[i - 1])) return null
          return Number.isFinite(x) && Number.isFinite(y) && y >= x ? (y - x) / n : null
        })
        .filter(Number.isFinite)
      if (changes.length >= Math.max(1, Math.ceil(tail.length * 0.6))) tailDaily = median(changes)
    }
    result.rows.push({
      key: entry.key,
      name: entry.name,
      include: entry.include,
      score: entry.score,
      tailDaily,
      entrants,
    })
  }
  return result
}
export function backtest(groups, points, panel, asOf, stored = []) {
  const archive = stored.filter((r) => r.date <= asOf && r.date >= shift(asOf, -56))
  if (
    groups.some((g) => g.score != null) &&
    (!archive.length || archive.at(-1).date <= shift(asOf, -7))
  ) {
    archive.push(freeze(groups, panel, asOf))
  }
  const reports = archive.map((s) => ({
    date: s.date,
    version: s.version,
    eligible: s.entries.length,
    selected: s.entries.filter((e) => e.include).length,
    chart: s.chart,
    results: [14, 28].map((n) => grade(s, points, panel, n, asOf)),
  }))
  return { archive, reports }
}
