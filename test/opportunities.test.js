import test from 'node:test'
import assert from 'node:assert/strict'
import { related, topics, packagePattern } from '../lib/catalog.js'
import { collectionPlan } from '../lib/plan.js'
import { insights } from '../lib/insights.js'
import { buildDashboard } from '../lib/dashboard.js'
import { discoverCharts, readRadar } from '../lib/radar.js'
import { publish } from '../lib/report.js'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import jobs from '../daily.json' with { type: 'json' }
import markets from '../markets.json' with { type: 'json' }

const at = (i) => '2026-12-' + (10 + i)
const series = (counts, count = 3, extra = {}) =>
  Array.from({ length: count }, (_, i) => ({
    store: 'apple',
    country: 'KR',
    language: 'ko',
    mode: 'api',
    q: '물리 퍼즐',
    topic: 'physics',
    packages: [],
    capturedAt: at(i) + 'T00:00:00Z',
    status: 'ok',
    ...extra,
    rows: counts(i).map((ratings, j) => ({
      id: String(j),
      title: '물리 ' + j,
      match: 'related',
      ratings,
    })),
  }))
const score = (f, n = 3) => insights(series(f, n), at(n - 1)).groups[0]

test('New presets classify the mechanic, not a generic token or adjacent sport', () => {
  const list = collectionPlan(jobs, markets)
  for (const s of list) {
    assert.equal(related(s.q, s), true, s.q)
    for (const id of topics[s.topic][3] || []) assert.ok(packagePattern.test(id))
  }
  for (const [topic, title, expected] of [
    ['physics', 'Jigsaw Puzzle', false],
    ['physics', 'Slice Away! - Physics Puzzle', true],
    ['tennis', 'Table Tennis Touch', false],
    ['surfing', 'Sled Surfers', false],
    ['tidy', 'Tidy House', true],
    ['idle', 'Fantasy RPG', false],
    ['sort', 'Magic Sort!', true],
    ['sort', 'Puzzle Club', false],
  ])
    assert.equal(
      related(
        title,
        list.find((s) => s.country === 'US' && s.topic === topic),
      ),
      expected,
    )
  assert.throws(() => collectionPlan(Array(61).fill(jobs[0])))
})

test('Zero-heavy samples, partial runs and isolated bursts cannot become picks', () => {
  const zeros = score((i) => [0, 0, 0, 0, 0, 100 + i * 6, 300 + i * 6, 500 + i * 6])
  assert.equal(zeros.evidence.zeros, 5)
  assert.equal(zeros.evidence.positiveMedian, 312)
  assert.equal(zeros.verdict, 'wait')
  assert.equal(score(() => [0, 0, 5, 20]).competition, null)
  const one = score((i) => Array(5).fill(i === 2 ? 200 : 100))
  assert.ok(one.demand > 30)
  assert.equal(one.verdict, 'skip')
  assert.equal(one.evidence.breadth, 0)
  const steady = (i) => [60, 80, 90, 100, 110, 120].map((x) => x + 5 * i)
  assert.equal(score(steady).verdict, 'pick')
  assert.ok(score(steady, 6).evidence.weight > score(steady).evidence.weight)
  const ss = series(steady)
  ss.at(-1).status = 'partial'
  assert.equal(insights(ss, at(2)).groups[0].verdict, 'wait')
})

test('Same Play IDs and counts are marked only across matching panels', () => {
  const play = (country, shift = 0) =>
    series((i) => [100 + shift + i, 200 + i, 300 + i], 3, {
      country,
      store: 'google',
      mode: 'catalog',
    })
  const d = buildDashboard([...play('US'), ...play('AU'), ...play('KR', 1)], at(2))
  assert.deepEqual(d.markets[0].periods[1].groups[0].shared, ['AU', 'US'])
  assert.equal(d.markets[2].periods[1].groups[0].shared, undefined)
})
const sampleChart = (date, shift) => ({
  date,
  chartType: 'games',
  sources: { 'apple-US': { status: 'verified' }, 'apple-JP': { status: 'verified' } },
  records: ['US', 'JP'].flatMap((country) =>
    Array.from({ length: 25 }, (_, i) => ({
      country,
      store: 'apple',
      rank: i + 1,
      title: 'Title ' + i,
      appId: 'ios:' + (i + shift),
    })),
  ),
})
test('Chart discovery verifies both dates, counts independent countries and finds untracked games', async () => {
  const chart = sampleChart(at(2), 5),
    prior = sampleChart(at(0), 0)
  const r = discoverCharts(
    chart,
    prior,
    at(2),
    series(() => Array(6).fill(100)),
  )
  assert.equal(r.movers[0].id, '5')
  assert.deepEqual(r.movers[0].climbs, ['US', 'JP'])
  assert.equal(r.movers[0].outside, false)
  assert.deepEqual(r.movers.at(-1).entries, ['US', 'JP'])
  assert.equal(r.movers.at(-1).outside, true)
  assert.equal(discoverCharts(chart, prior, '2027-01-01', []), null)
  const get = (url) =>
    JSON.stringify(
      url.endsWith('index.json')
        ? { snapshots: [chart, prior, chart, { date: at(4) }] }
        : url.endsWith(at(2) + '.json')
          ? chart
          : prior,
    )
  assert.equal((await readRadar(get, at(2), [])).movers.length, 25)
  prior.records[1].rank = 1
  assert.equal(discoverCharts(chart, prior, at(2), []), null)
})
test('700 scheduled panels survive publication and expansion from legacy history', (t) => {
  const path = mkdtempSync(join(tmpdir(), 'scout50-'))
  t.after(() => rmSync(path, { recursive: true, force: true }))
  const list = collectionPlan(jobs, markets)
  for (let i = 0; i < 3; i++) {
    const run = list.slice(0, i ? 700 : 140).map((spec, j) => ({
      ...spec,
      mode: spec.store === 'google' ? 'catalog' : 'api',
      capturedAt: at(i) + 'T01:00:00Z',
      status: 'ok',
      rows: Array.from({ length: 4 }, (_, k) => ({
        id: j + '-' + k,
        title: spec.q,
        ratings: 100 + 5 * i + k,
        match: 'related',
      })),
    }))
    publish(path, run)
  }
  const data = JSON.parse(readFileSync(join(path, 'dashboard.json')))
  assert.equal(data.markets.length, 14)
  for (const m of data.markets) {
    assert.equal(m.periods[1].groups.length, 50)
    assert.equal(m.periods[1].picks, 10)
    assert.equal(m.periods[1].groups.filter((g) => g.demand == null).length, 40)
  }
})
