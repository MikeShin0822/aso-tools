import { normalize } from './catalog.js'

export function collectionPlan(jobs, locales = {}) {
  if (!Array.isArray(jobs) || !jobs.length || jobs.length > 25)
    throw Error('수집 조건은 1~25개까지 가능합니다.')
  const tasks = new Map()
  for (const job of jobs) {
    const spec = normalize(job)
    if (spec.html) throw Error('자동 수집에서 저장 HTML을 사용할 수 없습니다.')
    const variants = [spec]
    if (spec.country === 'KR' && !spec.packages.length) {
      for (const [country, terms] of Object.entries(locales)) {
        const q = terms[spec.topic]
        if (q) variants.push(normalize({ country, topic: spec.topic, store: spec.store, q }))
      }
    }
    for (const v of variants)
      for (const store of v.store === 'both' ? ['apple', 'google'] : [v.store]) {
        tasks.set(JSON.stringify([v.country, store, v.topic, v.q.toLowerCase(), v.packages]), {
          ...v,
          store,
        })
      }
  }
  // Interleave markets so an interruption cannot consume an entire country's budget.
  return [...tasks.values()]
}
