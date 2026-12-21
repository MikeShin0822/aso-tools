import { parseArgs } from 'node:util'
import { readFileSync } from 'node:fs'
import { collector, openDb } from './lib/db.js'
import { markets } from './lib/catalog.js'

const { values: args } = parseArgs({
  options: Object.fromEntries(
    ['q', 'store', 'topic', 'country', 'packages', 'html', 'batch'].map((k) => [k, { type: 'string' }]),
  ),
})
if (!args.q && !args.batch) {
  console.log(
    'npm run collect -- --q "복싱 게임" --country KR --store both\nnpm run collect -- --batch examples.json',
  )
  process.exit(1)
}
const jobs = args.batch ? JSON.parse(readFileSync(args.batch, 'utf8')) : [args]
if (!Array.isArray(jobs) || !jobs.length || jobs.length > 60)
  throw Error('배치에는 검색 조건을 1~60개 넣으세요.')
const db = openDb(),
  collect = collector(db)
try {
  for (const job of jobs) {
    if (job.html) {
      if (args.batch) throw Error('배치에는 HTML 파일을 지정할 수 없습니다.')
      job.html = readFileSync(job.html, 'utf8')
    }
    for (const record of await collect(job)) {
      const { id, country, q, status, store, metrics, rows, warnings } = record
      console.log(
        '#' + id,
        country,
        q,
        markets[store],
        status,
        rows.length + '개',
        '경쟁',
        metrics.competition ?? '—',
        '수요 신호',
        metrics.demand ?? '—',
      )
      warnings.forEach((m) => console.warn('  ' + m))
      if (status === 'failed') process.exitCode = 1
    }
  }
} finally {
  db.close()
}
