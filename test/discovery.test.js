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

test('Localized Apple star labels retain their original 1–5 values across languages', () => {
  const cards = [
    ['星1個', '広告'],
    ['2 星', '付费'],
    ['3 étoiles', 'contrôle'],
    ['4 Sterne', 'Werbung'],
    ['5 stars', 'server'],
  ]
  const stats = reviewStats(
    parse(
      cards
        .map(
          ([label, body]) =>
            '<section><div><ol class="stars" aria-label="' +
            label +
            '"></ol><div class="review-header"></div></div><p class="content">' +
            body +
            '</p></section>',
        )
        .join(''),
    ),
    'apple',
  )
  assert.deepEqual([stats.low, stats.mid, stats.high, stats.tagged], [2, 1, 2, 5])
  assert.equal(stats.topics.ads.low, 1)
  assert.equal(stats.topics.pay.low, 1)
})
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
test('History persists between runs, excludes raw data, preserves valid observations, retains the previous 30-day comparison and expires after 67 days', (t) => {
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
  publish(dir, [{ ...ss[2], capturedAt: '2027-03-01T00:00:00Z' }])
  assert.ok(!existsSync(join(dir, 'history', at(2) + '.json')))
})
test('Discovers a new niche from distinct titles beyond top ten, rejects single-publisher and duplicate-only clusters', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'niches-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const snapshots = series()
  for (const s of snapshots) {
    const rows = s.rows.map((r, i) => ({
      ...r,
      id: 'merge' + i,
      match: 'none',
      title: '머지 ' + i,
      developer: 'Studio ' + i,
    }))
    s.rows.push(...Array(7).fill(s.rows[0]), ...rows)
  }
  const group = insights(snapshots, at(2)).groups.find((g) => g.derived)
  assert.equal(group.genre, '머지')
  assert.equal(group.size, 3)
  assert.equal(group.verdict, 'pick')
  let report
  for (const s of snapshots) report = publish(dir, [s])
  assert.deepEqual(
    report.groups.find((g) => g.derived),
    group,
  )
  const s = snapshots[2]
  const hasNiche = (rows) => insights([{ ...s, rows }], at(2)).groups.some((g) => g.derived)
  assert.equal(hasNiche(s.rows.map((r) => ({ ...r, developer: 'Studio' }))), false)
  assert.equal(hasNiche([...s.rows.slice(0, 12), s.rows[10]]), false)
  assert.equal(hasNiche(s.rows.map((r) => ({ ...r, unverified: true }))), false)
})

test('Niche enrichment shares one review summary per id, respects its budget and isolates failure', async () => {
  const { enrichNicheReviews } = await import('../lib/collectors.js')
  const original = sample(0)
  const s = {
    ...original,
    rows: original.rows.map((r) => ({
      ...r,
      url: 'https://apps.apple.com/kr/app/id' + r.id,
      reviews: null,
    })),
  }
  const other = structuredClone(s)
  const get = async (url) => {
    if (url.endsWith('0')) throw Error('unavailable')
    return '<script type="application/ld+json">{"@type":"SoftwareApplication","name":"test"}</script><section><div><ol class="stars" aria-label="별 5 개"></ol><div class="review-header">private</div></div><p class="content">광고가 없어요</p></section>'
  }
  const stats = await enrichNicheReviews(get, [s, other], [{ ...s, derived: true }], 2)
  assert.deepEqual(stats, { requested: 2, failed: 1 })
  assert.equal(s.rows[1].reviews.high, 1)
  assert.equal(other.rows[1].reviews.count, 1)
  assert.equal(s.rows[2].reviews, null)
})

test('A partial same-day retry preserves earlier reviews, never reuses them tomorrow and keeps fresh counters', (t) => {
  const out = mkdtempSync(join(tmpdir(), 'retry-'))
  t.after(() => rmSync(out, { recursive: true, force: true }))
  const first = sample(0)
  const retry = { ...sample(0), capturedAt: at(0) + 'T03:00:00Z', status: 'partial' }
  retry.rows[0].ratings = 900
  delete retry.rows[0].reviews
  retry.rows[1].reviews = { count: 0, topics: {} }
  for (const list of [
    [first, retry],
    [retry, first],
  ]) {
    const [saved] = byDay(list)
    assert.equal(saved.rows[0].ratings, 900)
    assert.equal(saved.rows[0].reviewsAt, first.capturedAt)
    assert.equal(saved.rows[1].reviews.count, 0)
  }
  publish(out, [first])
  const result = publish(out, [retry])
  assert.equal(result.run.reused, 1)
  assert.equal(result.run.reviews, 2)
  assert.equal(result.groups[0].apps[0].reviewsAt, first.capturedAt)
  const following = publish(out, [{ ...retry, capturedAt: at(1) + 'T03:00:00Z' }])
  assert.equal(following.run.reused, 0)
  assert.equal(following.run.reviews, 1)
})
