import test from 'node:test'
import assert from 'node:assert/strict'
import { buildDashboard, retention } from '../lib/dashboard.js'
import { DAY } from '../lib/metrics.js'
import { summarizeReviews } from '../lib/reviews.js'
const date = (n) => new Date(Date.parse('2026-12-19') + n * DAY).toISOString().slice(0, 10)
function make(n, country = 'KR', store = 'apple') {
  return {
    capturedAt: date(n) + 'T01:00:00Z',
    country,
    store,
    topic: 'boxing',
    q: '복싱 게임',
    mode: store === 'apple' ? 'api' : 'catalog',
    packages: [],
    status: 'ok',
    language: 'ko',
    rows: Array.from({ length: 3 }, (_, i) => ({
      id: '' + i,
      title: 'Boxing ' + i,
      match: 'related',
      rating: 4,
      ratings: 500 + 4 * n + i,
      reviews: summarizeReviews([{ text: '광고', stars: 1 }]),
    })),
  }
}
test('Two full 30 day windows retain 7 lookback days and count the latest reviews only once', () => {
  const source = Array.from({ length: retention }, (_, i) => make(i + 1 - retention))
  const m = buildDashboard([...source, make(0), { ...make(0), q: '권투' }], date(0)).markets[0]
  assert.equal(m.timeline.length, 30)
  assert.equal(m.periods[30].previous.days, 30)
  assert.equal(m.periods[7].start, date(-6))
  assert.equal(m.periods[30].start, date(-29))
  assert.equal(m.periods[30].games, 3)
  assert.equal(m.periods[30].samples, 3)
  assert.equal(m.periods[30].reviews.topics[0].lowApps, 3)
  assert.equal(m.periods[7].comparable, true)
  assert.ok(m.periods[7].demand > 0)
  assert.equal(m.periods[1].demand, null)
})
test('No future data, missing days are not zero, failed and partial observations suppress deltas', () => {
  const m = buildDashboard(
    [
      make(0),
      { ...make(-1), status: 'partial' },
      make(-3),
      make(1),
      { ...make(-4), rows: [], status: 'failed' },
    ],
    date(0),
  ).markets[0]
  assert.equal(m.periods[7].days, 3)
  assert.equal(m.periods[1].comparable, false)
  assert.equal(m.periods[30].samples, 3)
  assert.equal(m.timeline[0].games, undefined)
  assert.equal(m.periods[7].previous.games, 0)
  assert.equal(m.periods[7].partialDays, 1)
})
test('Each country and store is independent and later review samples replace previous samples', () => {
  const change = make(0)
  change.rows[0].reviews = summarizeReviews([{ text: '좋아요', stars: 5 }])
  const d = buildDashboard([make(-1), change, make(0, 'JP'), make(0, 'US', 'google')], date(0))
  assert.equal(d.markets.length, 3)
  assert.equal(d.markets[0].periods[7].reviews.low, 2)
  assert.equal(d.markets[0].periods[7].reviews.high, 1)
  assert.equal(d.markets[1].periods[7].reviews.low, 3)
  assert.equal(d.markets[1].periods[1].demand, null)
})

test('Rolling weeks use the median of daily scores, preserve gaps and require an end-date observation for picks', () => {
  const source = Array.from({ length: 14 }, (_, i) => make(i - 13))
  for (const item of source.slice(-2)) {
    for (const row of item.rows) row.match = 'exact'
  }
  const m = buildDashboard(source, date(0)).markets[0]
  const week = m.periods[7]
  const central = m.timeline
    .slice(-7)
    .map((x) => x.competition)
    .sort((a, b) => a - b)[3]
  assert.equal(week.competition, central)
  assert.ok(week.competition < m.periods[1].competition)
  assert.equal(week.previous.end, date(-7))
  assert.equal(week.previous.start, date(-13))
  assert.equal(week.previous.picks, 1)
  assert.equal(week.picks, 0)
  assert.equal(week.groups[0].verdict, 'skip')
  const gap = buildDashboard(source.slice(0, -2), date(0)).markets[0].periods[7]
  assert.equal(gap.days, 5)
  assert.equal(gap.comparable, false)
  assert.equal(gap.groups[0].reason, '마지막 날 미관측')
  assert.equal(gap.picks, 0)
})
