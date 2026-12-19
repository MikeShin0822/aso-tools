import { appleSearch, googleList, detail } from './parse.js'
import { playUrl, related, topics } from './catalog.js'
import { chartRoot } from './network.js'

export async function readChart(get, spec, sources) {
  const index = JSON.parse(await get(chartRoot + 'index.json', sources))
  const date = index.snapshots
    .map((s) => s.date)
    .filter((s) => /^\d{4}-\d\d-\d\d$/.test(s))
    .sort()
    .at(-1)
  if (!date) throw Error('게임 차트 목록 오류')
  const data = JSON.parse(await get(chartRoot + date + '.json', sources))
  if (
    data.date !== date ||
    data.chartType !== 'games' ||
    data.sources?.[spec.store + '-' + spec.country]?.status !== 'verified'
  ) {
    throw Error('검증된 차트가 없습니다.')
  }
  const records = data.records.filter((x) => x.country === spec.country && x.store === spec.store)
  const prefix = spec.store === 'apple' ? 'ios:' : 'android:'
  const ranks = new Map(
    records
      .filter((x) => x.appId?.startsWith(prefix))
      .map((x) => [x.appId.slice(prefix.length), x.rank]),
  )
  if (
    ranks.size !== 25 ||
    Array.from({ length: 25 }, (_, i) => i + 1).some((i) => ![...ranks.values()].includes(i))
  ) {
    throw Error('차트 25개 순위 검증 실패')
  }
  return { date, ranks }
}

async function apple(get, spec, sources, warnings, { appleDetails = 2, relatedFirst = false }) {
  const url = new URL('https://itunes.apple.com/search')
  url.search = new URLSearchParams({
    term: spec.q,
    country: spec.country.toLowerCase(),
    entity: 'software',
    limit: '30',
  })
  const data = JSON.parse(await get(url.href, sources))
  const rows = appleSearch(data, spec)
  // The discovery model uses the first ten verified games. Spend the daily
  // detail budget on the first matching titles without changing API ranks.
  const candidates = relatedFirst
    ? rows.slice(0, 10).filter((row) => related(row.title, spec))
    : rows
  // When no titles match, the original top results may still feed a niche.
  for (const row of (candidates.length ? candidates : rows).slice(0, appleDetails)) {
    try {
      Object.assign(row, detail(await get(row.url, sources), spec, 'apple', row.id))
    } catch (e) {
      warnings.push(row.id + ' 상세 · ' + e.message)
    }
  }
  return { rows, scanned: data.results.length }
}

async function google(get, spec, sources, warnings, { playDetails = 8 }) {
  const [, category, , defaults = []] = topics[spec.topic]
  const pool = new Map(),
    collected = []
  const add = (obj) => {
    if (!pool.has(obj.id)) pool.set(obj.id, obj)
  }
  let scanned = 0
  if (spec.html) {
    const entries = googleList(spec.html, spec, 'import')
    entries.slice(0, 30).forEach(add)
    scanned = entries.length
  } else {
    // FC Mobile is published under a different package in Korea.
    const seeds =
      spec.country === 'KR' && spec.topic === 'football'
        ? ['jp.konami.pesam', 'com.nexon.fmk']
        : defaults
    const ids = spec.packages.length ? spec.packages : seeds
    ids.forEach((id) =>
      add({ id, position: null, origin: spec.packages.length ? 'manual' : 'seed' }),
    )
    const url =
      'https://play.google.com/store/apps/category/GAME' +
      (category ? '_' + category : '') +
      '?' +
      new URLSearchParams({ hl: spec.language, gl: spec.country })
    try {
      const cards = googleList(await get(url, sources), spec, 'category')
      scanned = cards.length
      for (const card of cards) if (related(card.title + ' ' + card.id, spec)) add(card)
    } catch (error) {
      if (!pool.size) throw error
      warnings.push('카테고리 · ' + error.message)
    }
  }
  // A single hop from known games adds related titles. Candidates are never search positions.
  const excluded = new Set()
  let attempted = 0
  for (const item of pool.values()) {
    if (attempted++ >= playDetails) break
    try {
      const url = playUrl(item.id, spec)
      const { relatedApps, game, ...app } = detail(await get(url, sources), spec, 'google', item.id)
      if (!game) {
        excluded.add(item.id)
        continue
      }
      collected.push({ ...item, ...app })
      if (!spec.html && item.origin !== 'related') {
        for (const other of relatedApps) if (related(other.title + ' ' + other.id, spec)) add(other)
      }
    } catch (error) {
      warnings.push(item.id + ' · ' + error.message)
    }
  }
  if (spec.html) {
    // Keep the original DOM positions, including unverified apps. They are excluded from scoring.
    const hydrated = new Map(collected.map((app) => [app.id, app]))
    return {
      rows: [...pool.values()]
        .filter((row) => !excluded.has(row.id))
        .map((row) => hydrated.get(row.id) || { ...row, unverified: true }),
      scanned,
    }
  }
  if (pool.size && !collected.length && warnings.length)
    throw Error('Play 상세 정보를 확인할 수 없습니다.')
  return { rows: collected, scanned }
}

export async function collectStore(get, spec, limits = {}) {
  const sources = [],
    warnings = []
  const { html, ...safe } = spec
  if (spec.store === 'apple') safe.packages = []
  const snapshot = {
    ...safe,
    mode: spec.store === 'apple' ? 'api' : html ? 'import' : 'catalog',
    capturedAt: new Date().toISOString(),
    sources,
    warnings,
    rows: [],
    scanned: 0,
    chartDate: null,
  }
  try {
    const { rows, scanned } = await (spec.store === 'apple' ? apple : google)(
      get,
      spec,
      sources,
      warnings,
      limits,
    )
    snapshot.scanned = scanned
    snapshot.rows = rows
    if (rows.length) {
      try {
        const chart = await readChart(get, spec, sources)
        snapshot.chartDate = chart.date
        for (const app of rows) app.chartRank = chart.ranks.get(app.id) ?? null
      } catch (error) {
        warnings.push('무료 게임 차트 · ' + error.message)
      }
    }
    snapshot.status = rows.length ? (warnings.length ? 'partial' : 'ok') : 'empty'
  } catch (error) {
    snapshot.status = 'failed'
    warnings.push(error.message)
  }
  return snapshot
}

// The top two keyword results often miss niche leaders. Reuse the same rate-limited
// client and cap additional Apple detail lookups across the entire daily job.
export async function enrichNicheReviews(get, batch, niches, limit = 18) {
  const stats = { requested: 0, failed: 0 }
  const reviews = new Map()
  const key = (s, r) => s.country + '/' + r.id
  for (const s of batch.filter((s) => s.store === 'apple'))
    for (const r of s.rows) if (r.reviews) reviews.set(key(s, r), r.reviews)
  const tried = new Set(reviews.keys())
  for (const s of niches.filter((s) => s.store === 'apple' && s.derived)) {
    let covered = s.rows.filter((r) => reviews.get(key(s, r))?.count).length
    for (const r of s.rows) {
      if (covered >= 2 || stats.requested >= limit) break
      const id = key(s, r)
      if (!r.url || tried.has(id)) continue
      tried.add(id)
      stats.requested++
      try {
        const result = detail(await get(r.url, []), s, 'apple', r.id)
        reviews.set(id, result.reviews)
        if (result.reviews.count) covered++
      } catch {
        stats.failed++
      }
    }
  }
  for (const s of batch.filter((s) => s.store === 'apple'))
    for (const r of s.rows) if (reviews.has(key(s, r))) r.reviews = reviews.get(key(s, r))
  return stats
}
