import test from 'node:test'
import assert from 'node:assert/strict'
import {
  percentile,
  growth,
  momentum,
  backtest,
  markSimilar,
  opportunityPanel,
} from '../lib/opportunity.js'
import { trackCharts, enrichChartReleases, readRadar } from '../lib/radar.js'
import { classify, releaseDate } from '../lib/taxonomy.js'
import { appleSearch } from '../lib/parse.js'
import { topics, related } from '../lib/catalog.js'
import { summarizeReviews } from '../lib/reviews.js'
import { byDay, compact } from '../lib/insights.js'
import { buildDashboard } from '../lib/dashboard.js'
import { DAY } from '../lib/metrics.js'
const date = (i) => new Date(Date.parse('2026-12-01') + i * DAY).toISOString().slice(0, 10)
const sample = (i, topic = 'merge', size = 6) => ({
  q: topics[topic][0],
  country: 'KR',
  language: 'ko',
  store: 'apple',
  mode: 'api',
  topic,
  status: 'ok',
  capturedAt: date(i) + 'T02:00:00Z',
  rows: Array.from({ length: size }, (_, k) => ({
    id: (topic === 'merge' ? 100 : 200) + k + '',
    title: topic + ' game ' + k,
    match: 'related',
    ratings: 400 + k + i * (topic === 'merge' ? 6 : 1),
    reviews: summarizeReviews([
      { stars: 1, text: topic === 'merge' ? '강제 광고가 많아요' : '재미없어요' },
      { stars: 4, text: 'great' },
    ]),
  })),
})
const group = (i, ratings) => ({
  date: date(i),
  queries: ['게임'],
  rows: ratings.map((n, j) => ({ id: String(j), ratings: n })),
})
const dates = (groups) => new Map(groups.map((g) => [g.date, g]))

test('market percentile breaks legacy saturation, ties receive equal ranks and missing stays null', () => {
  const values = [0, 100, 100, 2500, null]
  assert.equal(percentile(values, 0), 0)
  assert.equal(percentile(values, 100), 50)
  assert.equal(percentile(values, 2500), 100)
  assert.equal(percentile(values, null), null)
  assert.equal(percentile([12], 12), null)
})
test('growth uses only common IDs and never invents a 0% share or hides resets', () => {
  const start = group(0, [10, 12, 15, 9, 0, 100])
  const stop = group(7, [20, 12, 75, 39, 0, 150, 900])
  const window = dates([start, group(3, [14, 12, 34, 18, 0, 20]), stop])
  const g = growth(window, date(7), 7)
  assert.deepEqual([g.total, g.matched, g.top2, g.tail, g.perDay], [100, 5, 90, 10, 10 / 7])
  assert.equal(growth(window, date(6), 7), null)
  assert.equal(growth(dates([start, { ...start, date: date(7) }]), date(7), 7).top2, null)
  stop.queries = ['other']
  assert.equal(growth(window, date(7), 7), null)
})
test('7 and 28 day acceleration use the same three dates, not today’s newcomers', () => {
  for (const n of [7, 28]) {
    const times = dates([
      group(-2 * n, [10, 10, 10]),
      group(-n, [10 + n, 10 + n, 10 + n]),
      group(0, [10 + n * 3, 10 + n * 3, 10 + n * 3, 990]),
    ])
    assert.deepEqual(momentum(times, date(0), n), { previous: 1, current: 2, delta: 1, matched: 3 })
    times.get(date(-n)).incomplete = true
    assert.equal(momentum(times, date(0), n), null)
  }
})
test('scope and 5-day/5-app requirements, deduplicated review baseline and frozen cohorts', () => {
  const data = Array.from({ length: 10 }, (_, i) => [sample(i), sample(i, 'tidy')]).flat()
  const a = buildDashboard(data, date(9)),
    o = a.markets[0].opportunity
  const merge = o.groups.find((g) => g.topic === 'merge')
  assert.equal(merge.signal, 'lead')
  assert.equal(merge.review.items.find((t) => t.key === 'forcedAd').lift, 25)
  assert.equal(o.reviewBase, 24)
  const first = o.validation.archive
  assert.equal(first.length, 1)
  const retry = buildDashboard(
    data.map((s) => ({ ...s, rows: s.rows.slice(0, 4) })),
    date(9),
    null,
    a,
  ).markets[0].opportunity
  assert.deepEqual(retry.validation.archive, first)
  assert.ok(retry.groups.every((g) => g.score === null))
  const missing = buildDashboard(
    data.filter((s) => ![4, 5, 6].includes(+s.capturedAt.slice(8, 10))),
    date(9),
  ).markets[0].opportunity
  assert.ok(missing.groups.every((g) => !g.score))
  const duplicate = buildDashboard(
    [...data, ...data.filter((d) => d.topic === 'merge').map((d) => ({ ...d, topic: 'sort' }))],
    date(9),
  ).markets[0].opportunity
  assert.equal(duplicate.reviewBase, 24)
  assert.equal(duplicate.groups.filter((g) => g.signal === 'lead').length, 1)
  assert.equal(duplicate.groups.find((g) => g.signal === 'overlap').overlap.share, 100)
  assert.deepEqual(opportunityPanel([], date(0), null, []).groups, [])
})
test('validation is forward-only, excludes original leaders and distinguishes unobserved vs no entry', () => {
  const g = {
    key: 'a',
    name: 'A',
    signal: 'lead',
    score: 74,
    week: { changes: [0, 1, 2, 3, 4].map((id) => ({ id: String(id) })) },
  }
  const points = [0, 14, 28].map((d) => ({
    date: date(d),
    groups: [{ key: 'a', ...group(d, [999 * d, 999 * d, 2 * d, 2 * d, 2 * d]) }],
  }))
  const panel = {
    series: [
      { date: date(28), ids: ['0'] },
      { date: date(14), ids: ['0', '4'] },
      { date: date(0), ids: ['0'] },
    ],
  }
  const a = backtest([g], points, panel, date(0))
  assert.ok(a.reports[0].results.every((r) => r.pending))
  const results = backtest([], points, panel, date(28), a.archive).reports[0].results
  assert.equal(results[0].rows[0].tailDaily, 2)
  assert.equal(results[0].rows[0].entrants, 1)
  assert.equal(results[1].rows[0].entrants, 0)
  const unavailable = backtest([], [], null, date(28), a.archive).reports[0].results
  assert.equal(unavailable[0].rows[0].tailDaily, null)
  assert.equal(unavailable[0].rows[0].entrants, null)
})
test('similar Play counts get a warning without merging different IDs or countries', () => {
  const ms = [
    ['KR', 1000],
    ['AU', 1003],
    ['US', 1200],
  ].map(([country, v]) => ({
    country,
    store: 'google',
    opportunity: {
      groups: [{ ids: ['a', 'b', 'c'], key: 'x' }],
      apps: ['a', 'b', 'c'].map((id) => ({ id, ratings: v })),
    },
  }))
  markSimilar(ms)
  assert.deepEqual(ms[0].opportunity.groups[0].similar, ['AU'])
  assert.equal(ms[2].opportunity.groups[0].similar, undefined)
})
const chart = (n, offset = 0) => ({
  date: date(n),
  chartType: 'games',
  sources: { 'apple-KR': { status: 'verified' } },
  records: Array.from({ length: 25 }, (_, i) => ({
    country: 'KR',
    store: 'apple',
    rank: i + 1,
    appId: 'ios:' + (i + 100 + offset),
    title: i ? 'Meowdoku' : 'Base Demolish',
    description: 'destroy enemy bases',
  })),
})
test('local-only changes, invalid old chart, chart absence and release lookup are independent', async () => {
  const now = chart(7, 5),
    old = chart(0)
  const g = trackCharts([now, old], date(8)).panels['KR-apple'].games
  assert.equal(g.length, 25)
  assert.deepEqual(g[0].ranks, [1, 6])
  assert.equal(g[0].movement, 'climb')
  assert.equal(g.at(-1).movement, 'entry')
  old.records[0].rank = 2
  const radar = trackCharts([now, old], date(8))
  assert.equal(radar.panels['KR-apple'].games[0].movement, 'unknown')
  assert.equal(radar.panels['KR-apple'].games[0].streak, 1)
  assert.equal(trackCharts([now], date(22)), null)
  const result = await enrichChartReleases(
    async (url) => {
      assert.equal(new URL(url).searchParams.get('id').split(',').length, 25)
      return JSON.stringify({
        results: [
          { trackId: 105, releaseDate: date(1) },
          { trackId: 106, releaseDate: date(90) },
          { trackId: 1100, releaseDate: date(1) },
        ],
      })
    },
    radar,
    date(8),
  )
  assert.deepEqual(result, { requested: 1, verified: 1, failed: 0 })
  assert.equal(radar.panels['KR-apple'].games[0].released, date(1))
  const missing = await readRadar(
    (url) => {
      if (url.endsWith('index.json')) return JSON.stringify({ snapshots: [now, old] })
      if (url.endsWith(date(7) + '.json')) return JSON.stringify(now)
      throw Error()
    },
    date(8),
    [],
  )
  assert.equal(missing.panels['KR-apple'].games[0].movement, 'unknown')
})
test('title and store descriptions classify mechanics separately, private strings are not exported', () => {
  const t = classify('Meowdoku', '고양이와 스도쿠 · 편안한 레벨')
  assert.ok(t.mechanics.includes('영역 추론'))
  assert.ok(t.themes.includes('동물'))
  assert.ok(t.feelings.includes('힐링'))
  assert.deepEqual(classify('로블록스(Roblox)').mechanics, ['샌드박스'])
  assert.equal(related('로블록스', { topic: 'block', q: '블록 퍼즐' }), false)
  const s = sample(0)
  s.topic = 'niche_block'
  s.rows[0].title = '로블록스'
  assert.equal(byDay([s])[0].rows[0].match, 'none')
  const [app] = appleSearch(
    {
      resultCount: 1,
      results: [
        {
          trackName: 'Tap',
          trackId: 7,
          genreIds: ['6014'],
          description: 'private string 모래 퍼즐',
          releaseDate: date(-20),
          currentVersionReleaseDate: date(0),
        },
      ],
    },
    s,
  )
  assert.equal(app.released, date(-20))
  assert.equal(releaseDate('2026-02-30'), undefined)
  assert.ok(app.tags.mechanics.includes('모래 퍼즐'))
  assert.doesNotMatch(JSON.stringify(compact({ ...s, rows: [app] })), /private string/)
  const review = summarizeReviews([
    { stars: 1, text: 'Too many ads and no reward after ads, energy and slots' },
    { stars: 2, text: '광고를 봤는데 보상이 안 들어와요' },
  ])
  assert.equal(review.topics.forcedAd.low, 1)
  assert.equal(review.topics.adReward.low, 2)
  assert.equal(review.topics.energy.low, 1)
  assert.equal(review.topics.space.low, 1)
})
