import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'parse5'
import { reviewStats } from '../lib/parse.js'
import { summarizeReviews } from '../lib/reviews.js'
import { insights, dayKey, compact, byDay } from '../lib/insights.js'
import { publish } from '../lib/report.js'

const at = (i) => '2026-12-' + (10 + i)
const sample = (i, counts = [10, 20, 30]) => ({
  country: 'KR',
  language: 'ko',
  topic: 'boxing',
  q: '복싱 게임',
  packages: [],
  mode: 'api',
  store: 'apple',
  status: 'ok',
  capturedAt: at(i) + 'T00:00:00Z',
  chartDate: at(i),
  rows: counts.map((n, id) => ({
    id: String(id),
    title: '복싱 ' + id,
    ratings: n + 5 * i,
    match: 'related',
    chartRank: id + 1,
    reviews: summarizeReviews([{ text: '광고가 많다 (private)', stars: 1 }]),
  })),
})
const series = () => [0, 1, 2].map((i) => sample(i))
const evaluate = (ss) => insights(ss, at(2)).groups[0]

test('Apple review copies, repeated words and author text do not leak or double count', () => {
  const card =
    '<section><div><ol class="stars" aria-label="별 2 개"></ol><div class="review-header">private 광고</div></div><div><p class="content">서버 오류 오류</p></div></section>'
  const stats = reviewStats(parse(card + card), 'apple')
  assert.equal(stats.count, 1)
  assert.equal(stats.topics.stability.low, 1)
  assert.equal(stats.topics.network.mentions, 1)
  assert.equal(stats.topics.ads, undefined)
  assert.doesNotMatch(JSON.stringify(stats), /private|서버/)
})
test('Google Korean and English ratings, multi-label mentions, neutral, unscored and praise', () => {
  const card = (label, text) =>
    '<div><div class="iXRFPc" aria-label="' +
    label +
    '"></div><div class="h3YV2d">' +
    text +
    '</div></div>'
  const stats = reviewStats(
    parse(
      card('별표 5개 만점에 1개를 받았습니다.', '조작도 어렵고 광고도 많다') +
        card('Rated 5 stars out of five stars', 'no ads') +
        card('Rated 3 stars', 'lag') +
        card('', '서버'),
    ),
    'google',
  )
  assert.equal(stats.count, 3)
  assert.equal(stats.mid, 1)
  assert.deepEqual(stats.topics.ads, { mentions: 2, low: 1, high: 1 })
  assert.equal(stats.topics.control.low, 1)
  assert.equal(stats.topics.network, undefined)
})
test('First day Top 25 is context only. Repeated same-day samples are one day in KST', () => {
  assert.equal(dayKey('2026-12-10T15:00:00Z'), at(1))
  const s = sample(2)
  const g = evaluate([s, s, s])
  assert.equal(g.chart, 1)
  assert.equal(g.days, 1)
  assert.equal(g.demand, null)
  assert.equal(g.verdict, 'wait')
  assert.equal(g.score, null)
  assert.equal(g.reviews.count, 3)
  assert.equal(g.reviews.topics[0].lowApps, 3)
})
test('Picks emerging genres with matched growth. Duplicate apps across queries and a whale do not dominate', () => {
  const ss = series()
  ss[2].rows[0].ratings = 10_000_000
  const g = evaluate([...ss, ...ss.map((s) => ({ ...s, q: '권투' }))])
  assert.equal(g.perDay, 5)
  assert.equal(g.verdict, 'pick')
  assert.equal(g.size, 3)
  assert.equal(g.reviews.count, 3)
  assert.equal(g.demand, 39)
  assert.ok(g.score > 0)
})
test('Stagnation is zero, missing or reset counts do not signal an opportunity, incumbents can veto growth', () => {
  const flat = series().map((s) => ({ ...s, rows: sample(0).rows }))
  assert.equal(evaluate(flat).demand, 0)
  assert.equal(evaluate(flat).verdict, 'skip')
  const ss = series()
  ss[2].rows[0].ratings = 0
  assert.equal(evaluate(ss).demand, null)
  ss[2].rows[1].unverified = true
  assert.equal(evaluate(ss).competition, null)
  const big = evaluate([0, 1, 2].map((i) => sample(i, [900000, 900000, 900000])))
  assert.equal(big.verdict, 'skip')
  assert.equal(big.reason, '경쟁 기준 초과')
})
test('Never mix countries, modes, changed queries, incomplete days, or old observations', () => {
  for (const change of [
    { country: 'US' },
    { store: 'google', mode: 'catalog' },
    { q: '권투' },
    { packages: ['org.demo'] },
    { status: 'failed', rows: [] },
    { capturedAt: at(1) + 'T23:00:00Z' },
  ]) {
    const ss = series()
    Object.assign(ss[1], change)
    assert.ok(insights(ss, at(2)).groups.every((g) => g.verdict === 'wait'))
  }
  assert.equal(insights(series(), at(3)).groups[0].verdict, 'wait')
  assert.equal(insights(series(), '2026-12-30').groups.length, 0)
})
test('History persists between runs, excludes raw data, preserves valid observations, expires after 35 days', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'scout-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const ss = series()
  ss[0].sources = [{ name: 'private' }]
  ss[0].rows[0].description = 'private'
  assert.doesNotMatch(JSON.stringify(compact(ss[0])), /private/)
  for (const s of ss) publish(dir, [s])
  const file = join(dir, 'latest.json')
  const original = readFileSync(file, 'utf8')
  assert.equal(JSON.parse(original).groups[0].verdict, 'pick')
  const failed = { ...ss[2], status: 'failed', rows: [] }
  assert.throws(() => publish(dir, [failed]), /직전/)
  assert.equal(readFileSync(file, 'utf8'), original)
  assert.equal(byDay([ss[2], failed])[0].status, 'ok')
  publish(dir, [{ ...ss[2], capturedAt: '2027-02-01T00:00:00Z' }])
  assert.ok(!existsSync(join(dir, 'history', at(2) + '.json')))
})
