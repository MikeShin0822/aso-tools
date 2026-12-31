// Rebuild the public dashboard entirely from saved observations. No store requests.
import { readFileSync, readdirSync, writeFileSync, renameSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { buildDashboard } from './lib/dashboard.js'
import { readRadar, enrichChartReleases } from './lib/radar.js'
import { chartRoot, createClient } from './lib/network.js'

const out = process.env.SCOUT_OUTPUT || 'data/daily'
const folder = join(out, 'history')
const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const files = readdirSync(folder)
  .filter((s) => /^\d{4}-\d\d-\d\d\.json$/.test(s))
  .sort()
if (!files.length) throw Error('날짜별 관측이 없습니다.')
const asOf = files.at(-1).slice(0, 10)
const history = files.flatMap((file) => read(join(folder, file)))
const path = join(out, 'dashboard.json')
const previous = existsSync(path) ? read(path) : null
if (previous?.asOf > asOf) throw Error('더 최근의 대시보드를 보존합니다.')
const charts = process.argv.slice(2).find((a) => !a.startsWith('--'))
const get = charts
  ? (url) => readFileSync(join(charts, url.slice(chartRoot.length)), 'utf8')
  : createClient()
const radar = await readRadar(get, asOf, read(join(folder, files.at(-1))))
if (!radar || !Object.keys(radar.panels).length)
  throw Error('차트 원본을 확인할 수 없어 기존 결과를 유지합니다.')
if (process.argv.includes('--releases'))
  console.log(await enrichChartReleases(createClient(), radar, asOf))
const result = buildDashboard(history, asOf, radar, previous)
writeFileSync(path + '.tmp', JSON.stringify(result) + '\n')
renameSync(path + '.tmp', path)
console.log(
  asOf,
  result.markets.length,
  'markets',
  result.markets.reduce((n, m) => n + m.opportunity.games.length, 0),
  'chart positions',
)
