// Free chart movement is independent of the keyword-based opportunity model.
import { chartRoot } from './network.js'
import { regions, packagePattern } from './catalog.js'
import { classify, keywords, releaseDate } from './taxonomy.js'
import { DAY } from './metrics.js'

export function chartPanel(data, date, store, country) {
  if (
    data.date !== date ||
    data.chartType !== 'games' ||
    data.sources?.[store + '-' + country]?.status !== 'verified'
  )
    return null
  const prefix = store === 'apple' ? 'ios:' : 'android:'
  const rows = data.records.filter((r) => r.country === country && r.store === store)
  if (rows.length !== 25) return null
  const map = new Map()
  for (const r of rows) {
    if (!r.appId?.startsWith(prefix) || !Number.isInteger(r.rank) || r.rank < 1 || r.rank > 25)
      return null
    const id = r.appId.slice(prefix.length)
    if (!(store === 'apple' ? /^\d+$/ : packagePattern).test(id)) return null
    map.set(id, r)
  }
  return map.size === 25 && new Set(rows.map((r) => r.rank)).size === 25 ? map : null
}

export function discoverCharts(current, previous, asOf, batch) {
  const age = (Date.parse(asOf) - Date.parse(current.date)) / DAY
  const gap = (Date.parse(current.date) - Date.parse(previous.date)) / DAY
  if (!(age >= 0 && age <= 14 && gap > 0 && gap <= 31)) return null
  const known = new Set(
    batch
      .filter((s) => !s.derived)
      .flatMap((s) =>
        s.rows
          .filter((r) => !r.unverified)
          .slice(0, 10)
          .filter((r) => ['related', 'exact'].includes(r.match))
          .map((r) => s.store + '/' + r.id),
      ),
  )
  const movers = [],
    coverage = {}
  for (const store of ['apple', 'google']) {
    const apps = new Map()
    const countries = []
    for (const country of Object.keys(regions)) {
      if (store === 'google' && country === 'CN') continue
      const now = chartPanel(current, current.date, store, country)
      const old = chartPanel(previous, previous.date, store, country)
      if (!now || !old) continue
      countries.push(country)
      for (const [id, r] of now) {
        const item = apps.get(id) || {
          id,
          store,
          title: String(r.originalTitle || r.title || id).slice(0, 100),
          outside: !known.has(store + '/' + id),
          entries: [],
          climbs: [],
          ranks: {},
        }
        item.ranks[country] = r.rank
        if (!old.has(id)) item.entries.push(country)
        else if (old.get(id).rank - r.rank >= 5) item.climbs.push(country)
        apps.set(id, item)
      }
    }
    coverage[store] = countries
    for (const item of apps.values()) {
      const signals = item.entries.length + item.climbs.length
      if (signals >= 2)
        movers.push({ ...item, signals, best: Math.min(...Object.values(item.ranks)) })
    }
  }
  if (!Object.values(coverage).some((v) => v.length >= 2)) return null
  movers.sort((a, b) => b.signals - a.signals || a.best - b.best || a.id.localeCompare(b.id))
  return { date: current.date, previous: previous.date, coverage, movers }
}

export async function readRadar(get, asOf, batch) {
  const index = JSON.parse(await get(chartRoot + 'index.json', []))
  const dates = [
    ...new Set(
      index.snapshots.map((s) => s.date).filter((d) => /^\d{4}-\d\d-\d\d$/.test(d) && d <= asOf),
    ),
  ]
    .sort()
    .reverse()
  if (!dates.length) return null
  const pair = []
  for (const date of dates.slice(0, 12)) {
    try {
      const data = JSON.parse(await get(chartRoot + date + '.json', []))
      if (data.date !== date || !Array.isArray(data.records)) throw Error('차트 형식 오류')
      pair.push(data)
    } catch {
      if (!pair.length) return null
      pair.push({ date, records: [] }) // an unverified source is never a chart exit
    }
  }
  return trackCharts(pair, asOf, batch)
}

// Retain the old cross-country movers and an independent panel for every valid local chart.
// A null panel means unavailable. A verified panel without an ID means outside the top 25.
export function trackCharts(frames, asOf, batch = []) {
  const [latest, prior] = frames
  if (!latest || !(latest.date <= asOf && Date.parse(asOf) - Date.parse(latest.date) <= 14 * DAY))
    return null
  const summary = (prior && discoverCharts(latest, prior, asOf, batch)) || {
    date: latest.date,
    previous: prior?.date || null,
    movers: [],
    coverage: { apple: [], google: [] },
  }
  const panels = {}
  for (const store of ['apple', 'google']) {
    for (const country of Object.keys(regions)) {
      if (store === 'google' && country === 'CN') continue
      const history = frames.map((d) => chartPanel(d, d.date, store, country))
      if (!history[0]) continue
      const series = history.map((panel, i) => ({
        date: frames[i].date,
        ids: panel ? [...panel].sort((a, b) => a[1].rank - b[1].rank).map(([id]) => id) : null,
      }))
      const games = [...history[0]]
        .map(([id, r]) => {
          const title = String(r.originalTitle || r.title || id).slice(0, 130)
          const tags = classify(title, r.description)
          const ranks = history.map((p) => (p ? p.get(id)?.rank || 0 : null))
          const before =
            prior && Date.parse(latest.date) - Date.parse(prior.date) <= 31 * DAY ? ranks[1] : null
          let streak = 1
          while (
            ranks[streak] > 0 &&
            Date.parse(series[streak - 1].date) - Date.parse(series[streak].date) <= 31 * DAY
          )
            streak++
          return {
            id,
            title,
            rank: r.rank,
            developer: String(r.developer || '').slice(0, 100),
            tags,
            terms: keywords(tags, title),
            ranks,
            streak,
            movement:
              before == null
                ? 'unknown'
                : before === 0
                  ? 'entry'
                  : before - r.rank >= 5
                    ? 'climb'
                    : 'other',
            change: before ? before - r.rank : null,
          }
        })
        .sort((a, b) => a.rank - b.rank)
      panels[country + '-' + store] = { series, games }
    }
  }
  for (const [name, panel] of Object.entries(panels)) {
    const store = name.split('-')[1]
    for (const item of panel.games) {
      item.countries = Object.entries(panels)
        .filter(([key, p]) => key.endsWith('-' + store) && p.series[0].ids.includes(item.id))
        .map(([k]) => k.split('-')[0])
    }
  }
  return { ...summary, panels }
}

// One batch per country. Never use the date of an update or a chart appearance as release date.
export async function enrichChartReleases(get, radar, asOf) {
  const counts = { requested: 0, verified: 0, failed: 0 }
  for (const country of Object.keys(regions)) {
    const panel = radar.panels?.[country + '-apple']
    if (!panel?.games.length) continue
    const ids = new Map(panel.games.map((g) => [g.id, g]))
    const query = new URLSearchParams({
      id: [...ids.keys()].join(','),
      country: country.toLowerCase(),
      entity: 'software',
    })
    counts.requested++
    try {
      const result = JSON.parse(await get('https://itunes.apple.com/lookup?' + query, []))
      if (!Array.isArray(result.results)) throw Error('Lookup 형식 오류')
      for (const app of result.results) {
        const game = ids.get(String(app.trackId)),
          released = releaseDate(app.releaseDate)
        if (!game || !released || released > asOf) continue
        game.released = released
        ids.delete(game.id)
        counts.verified++
      }
    } catch {
      counts.failed++
    }
  }
  return counts
}
