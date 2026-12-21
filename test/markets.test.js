import test from 'node:test'
import assert from 'node:assert/strict'
import { collectionPlan } from '../lib/plan.js'
import { related, inferTopic } from '../lib/catalog.js'
import jobs from '../daily.json' with { type: 'json' }
import markets from '../markets.json' with { type: 'json' }
test('A runner with a surfing name does not inflate the water-sports cohort', () => {
  const spec = { topic: 'surfing', q: 'surfing games' }
  assert.equal(related('Subway Surfers City', spec), false)
  assert.equal(related('Subway Surfers', { ...spec, q: 'Subway Surfers' }), true)
  assert.equal(related('True Surf', spec), true)
})
test('Seven localized markets collect every base genre exactly once per store', () => {
  const list = collectionPlan(jobs, markets)
  assert.equal(list.length, 700)
  for (const nation of ['KR', 'JP', 'US', 'FR', 'DE', 'AU', 'CN']) {
    for (const source of ['apple', 'google']) {
      const tasks = list.filter((s) => s.country === nation && s.store === source)
      assert.equal(new Set(tasks.map((s) => s.topic)).size, 50)
      for (const s of tasks) assert.equal(inferTopic(s.q), s.topic, s.q)
    }
  }
  assert.equal(collectionPlan(jobs).length, 100)
  assert.equal(
    collectionPlan([{ ...jobs[0], store: 'google', packages: 'com.sample.one' }], markets).length,
    1,
  )
})
test('Generic words in French queries do not accept arbitrary game titles', () => {
  const s = collectionPlan(jobs, markets).find((x) => x.country === 'FR' && x.topic === 'tennis')
  assert.equal(related('Jeux de puzzles', s), false)
  assert.equal(related('Tennis Clash', s), true)
  assert.equal(
    related(
      'Boxing Star',
      collectionPlan(jobs, markets).find((x) => x.country === 'JP' && x.topic === 'boxing'),
    ),
    true,
  )
})
