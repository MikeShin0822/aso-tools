import { readFileSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { createClient } from './lib/network.js'
import { readRadar, enrichChartReleases } from './lib/radar.js'
import { observations, dayKey } from './lib/insights.js'
import { enrichNicheReviews, collectStore } from './lib/collectors.js'
import { publish } from './lib/report.js'
import { collectionPlan } from './lib/plan.js'
import { analyze } from './lib/metrics.js'

const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const jobs = collectionPlan(
  read(process.argv[2] || 'daily.json'),
  process.argv[2] ? {} : read('markets.json'),
)
const out = process.env.SCOUT_OUTPUT || 'data/daily'
const get = createClient({ retryRateLimits: true })
const categories = new Map()
async function run(store) {
  const batch = []
  for (const spec of jobs.filter((j) => j.store === store)) {
    const limits = {
      categories,
      appleDetails: spec.country === 'KR' ? 2 : 1,
      playDetails: spec.country === 'KR' ? 6 : 4,
    }
    const s = await collectStore(get, spec, { ...limits, relatedFirst: true })
    analyze(s)
    batch.push(s)
    console.log(
      s.country,
      s.topic,
      s.store,
      s.status,
      s.rows.length,
      'games',
      s.warnings.length,
      'warnings',
    )
    if (s.warnings.length)
      console.log(
        '  ',
        s.warnings
          .slice(0, 2)
          .map((w) => w.replace(/[\r\n]/g, ' ').slice(0, 120))
          .join(' / '),
      )
  }
  return batch
}
// Both queues share one per-host limiter, policy cache and backoff.
const batch = (await Promise.all(['apple', 'google'].map(run))).flat()
const extra = await enrichNicheReviews(get, batch, observations(batch))
console.log('세부 장르 리뷰 추가 조회', extra)
if (extra.failed) console.warn('::warning::일부 세부 장르의 리뷰를 확인할 수 없습니다.')
let radar = null
try {
  const asOf = dayKey(
    batch
      .map((s) => s.capturedAt)
      .sort()
      .at(-1),
  )
  radar = await readRadar(get, asOf, batch)
  if (radar) {
    const counts = await enrichChartReleases(get, radar, asOf)
    console.log('차트 출시일 조회', counts)
  }
} catch {
  console.warn('::warning::무료 차트 비교를 건너뜁니다.')
}
const report = publish(out, batch, radar)
console.log(
  report.asOf,
  report.run,
  '추천',
  report.groups.filter((g) => g.verdict === 'pick').length,
)
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    readFileSync(join(out, 'README.md'), 'utf8').split('\n## KR ·')[0].slice(0, 20000),
  )
if (report.run.failed || report.run.empty || report.run.partial)
  console.warn(
    '::warning::일부 수집에 실패했거나 보조 정보가 누락됐습니다. 일일 보고서를 확인하세요.',
  )
