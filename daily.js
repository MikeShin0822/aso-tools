import { readFileSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalize } from './lib/catalog.js'
import { openDb, collector } from './lib/db.js'
import { createClient } from './lib/network.js'
import { observations } from './lib/insights.js'
import { enrichNicheReviews } from './lib/collectors.js'
import { publish } from './lib/report.js'

const jobs = JSON.parse(readFileSync(process.argv[2] || 'daily.json', 'utf8'))
const out = process.env.SCOUT_OUTPUT || 'data/daily'
if (!Array.isArray(jobs) || !jobs.length || jobs.length > 25)
  throw Error('수집 조건은 1~25개까지 가능합니다.')
for (const job of jobs) {
  if (normalize(job).html) throw Error('자동 수집에서 저장 HTML을 사용할 수 없습니다.')
}
const db = openDb(':memory:')
const get = createClient()
const collect = collector(db, get)
const batch = []
try {
  for (const job of jobs) {
    for (const s of await collect(job)) {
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
  }
  const extra = await enrichNicheReviews(get, batch, observations(batch))
  console.log('세부 장르 리뷰 추가 조회', extra)
  if (extra.failed) console.warn('::warning::일부 세부 장르의 리뷰를 확인할 수 없습니다.')
  const report = publish(out, batch)
  console.log(
    report.asOf,
    report.run,
    '추천',
    report.groups.filter((g) => g.verdict === 'pick').length,
  )
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, readFileSync(join(out, 'README.md')))
  if (report.run.failed || report.run.empty)
    console.warn('::warning::일부 수집에 실패했거나 결과가 비었습니다. 일일 보고서를 확인하세요.')
} finally {
  db.close()
}
