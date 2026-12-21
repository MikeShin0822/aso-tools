// Free chart movement is independent of the keyword-based opportunity model.
import { chartRoot } from './network.js'
import { regions, packagePattern } from './catalog.js'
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
  if (dates.length < 2) return null
  const pair = []
  for (const date of dates.slice(0, 2)) {
    const data = JSON.parse(await get(chartRoot + date + '.json', []))
    if (data.date !== date) throw Error('차트 날짜 불일치')
    pair.push(data)
  }
  return discoverCharts(pair[0], pair[1], asOf, batch)
}
