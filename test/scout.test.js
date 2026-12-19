import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Invalid, normalize } from '../lib/catalog.js'
import { appleSearch, googleList, detail } from '../lib/parse.js'
import { analyze, summarize, median } from '../lib/metrics.js'
import { createClient } from '../lib/network.js'
import { collectStore, readChart } from '../lib/collectors.js'
import { collector, openDb } from '../lib/db.js'
import { csv } from '../lib/export.js'
import { serve, readDaily } from '../server.js'

const spec = normalize({ q: '복싱 게임', store: 'apple' })
const play = normalize({ q: '진주', store: 'google' })
const card = (id) =>
  '<a href="/store/apps/details?id=' +
  id +
  '"><div title="진주"><span class="Epkrse">진주</span></div></a>'
const schema = (id, category = 'GAME_PUZZLE') =>
  '<script type="application/ld+json">' +
  JSON.stringify({
    '@type': 'SoftwareApplication',
    name: '진주',
    applicationCategory: category,
    url: 'https://play.google.com/store/apps/details?id=' + id,
    aggregateRating: { ratingValue: '4.4', ratingCount: '500' },
    author: { name: 'Scout' },
  }) +
  '</script>'
const snap = (date, counts = [10, 20, 30]) => ({
  ...spec,
  capturedAt: date + 'T00:00:00Z',
  mode: 'api',
  status: 'ok',
  sources: [],
  warnings: [],
  rows: counts.map((ratings, i) => ({
    ratings,
    id: String(i),
    title: '복싱 게임 ' + i,
    position: i + 1,
  })),
})
test('Normalize language and reject invalid specs before network access', () => {
  assert.equal(spec.topic, 'boxing')
  assert.equal(spec.language, 'ko')
  assert.equal(normalize({ q: ' Golf   GAME ', country: 'US' }).q, 'Golf GAME')
  for (const input of [
    { q: '' },
    { q: '.' },
    { q: 'game', country: 'constructor' },
    { q: 'game', store: 'x' },
    { q: 'test', packages: 'http://x.invalid' },
    { q: 'game', html: 'x' },
  ])
    assert.throws(() => normalize(input), Invalid)
})
test('Apple filters to unique games and keeps original API positions', () => {
  const app = {
    trackId: 2,
    trackName: 'Name',
    artistName: 'Dev',
    genreIds: ['6014', '7016'],
    genres: ['게임', '스포츠'],
  }
  const rows = appleSearch(
    { resultCount: 3, results: [{ trackId: 1, trackName: 'Timer' }, app, app] },
    spec,
  )
  assert.equal(rows.length, 1)
  assert.equal(rows[0].position, 2)
  assert.equal(rows[0].category, '스포츠')
  assert.equal(rows[0].ratings, null)
  assert.throws(() => appleSearch({}, spec))
})
test('Play cards use distinct package IDs, reject off-site links and preserve import positions', () => {
  const html =
    card('org.a') +
    card('org.a') +
    card('org.b') +
    card('org.c').replace('/store', 'https://example.com/store')
  const cards = googleList(html, play, 'import')
  assert.deepEqual(
    cards.map((x) => [x.id, x.position]),
    [
      ['org.a', 1],
      ['org.b', 2],
    ],
  )
  assert.equal(googleList(html, play, 'category')[0].position, null)
  assert.throws(() => googleList('temporary failure', play, 'category'))
})
test('Both public page formats are parsed without executing script', () => {
  const html =
    '<script>throw Error()</script>' +
    schema('org.a') +
    card('org.b') +
    '<p class="subtitle">글 &amp; 숫자</p>'
  assert.equal(detail(html, spec, 'apple', '2').subtitle, '글 & 숫자')
  const app = detail(html, play, 'google', 'org.a')
  assert.equal(app.ratings, 500)
  assert.equal(app.relatedApps[0].id, 'org.b')
  assert.throws(() => detail(html, play, 'google', 'org.b'))
})
test('Play discovery follows one related hop and has no rank; chart failure is isolated', async () => {
  const called = []
  const get = async (url) => {
    called.push(url)
    if (url.includes('/category/')) return card('org.a')
    if (url.includes('id=org.a')) return schema('org.a') + card('org.b')
    if (url.includes('id=org.b')) return schema('org.b') + card('org.c')
    throw Error('chart unavailable')
  }
  const s = await collectStore(get, play)
  assert.equal(s.status, 'partial')
  assert.deepEqual(
    s.rows.map((x) => [x.id, x.position]),
    [
      ['org.a', null],
      ['org.b', null],
    ],
  )
  assert.ok(!called.some((url) => url.includes('/store/search')))
})
test('Imported HTML is discarded and non-games are excluded without renumbering', async () => {
  const s = await collectStore(
    async (url) => {
      if (url.includes('id=org.a')) return schema('org.a', 'TOOLS')
      if (url.includes('id=org.b')) return schema('org.b')
      throw Error('unavailable')
    },
    { ...play, html: card('org.a') + card('org.b') },
  )
  assert.ok(!Object.hasOwn(s, 'html'))
  assert.equal(s.rows.length, 1)
  assert.equal(s.rows[0].position, 2)
  assert.equal(s.mode, 'import')
})
test('Chart input is scoped to the same country, store, and verified ranks 1..25', async () => {
  const date = '2026-12-15'
  const data = {
    date,
    chartType: 'games',
    sources: { 'apple-KR': { status: 'verified' } },
    records: Array.from({ length: 25 }, (_, i) => ({
      country: 'KR',
      store: 'apple',
      appId: 'ios:' + i,
      rank: i + 1,
    })),
  }
  const get = async (url) =>
    JSON.stringify(url.endsWith('index.json') ? { snapshots: [{ date }] } : data)
  assert.equal((await readChart(get, spec, [])).ranks.get('0'), 1)
  data.records[2].country = 'US'
  await assert.rejects(readChart(get, spec, []))
})
test('Cache coalesces downloads, checks robots and refuses user URLs', async () => {
  let calls = 0
  const get = createClient({
    wait: async () => {},
    transport: async (url) => {
      calls++
      return new Response(
        url.pathname === '/robots.txt'
          ? 'User-agent: *\nDisallow: /store/apps/category/GAME_PUZZLE'
          : 'ok',
      )
    },
  })
  const url = 'https://play.google.com/store/apps/category/GAME'
  const sources = []
  await Promise.all([get(url, sources), get(url, sources)])
  assert.equal(calls, 2)
  assert.equal(sources[1].cached, true)
  await assert.rejects(get(url + '_PUZZLE', []))
  await assert.rejects(get('https://example.com/', []))
  await assert.rejects(get('https://play.google.com/store/search?q=abc', []))
  assert.equal(calls, 2)
})
test('A 429 prevents subsequent requests to that origin during cooldown', async () => {
  let calls = 0
  const get = createClient({
    wait: async () => {},
    transport: async () => {
      calls++
      return new Response('', { status: 429 })
    },
  })
  await assert.rejects(get('https://itunes.apple.com/search', []), /429/)
  await assert.rejects(get('https://itunes.apple.com/search?term=k', []), /접근 제한/)
  assert.equal(calls, 1)
})
test('A missing signal stays null, zero measured growth stays zero, and rating outliers do not dominate', () => {
  const s = snap('2026-12-10', [100, 100, 100, 1e7])
  assert.equal(median([null, 4, 6]), 5)
  assert.equal(analyze(s).midpoint, 100)
  assert.equal(analyze(s).demand, null)
  assert.equal(analyze(s, snap('2026-12-08', [100, 100, 100, 1e7])).demand, 0)
  assert.equal(analyze(snap('2026-12-08', [4, null])).competition, null)
  s.chartDate = '2026-12-08'
  s.rows[0].chartRank = 5
  assert.equal(analyze(s).demand, 84)
  s.chartDate = '2025-12-08'
  assert.equal(analyze(s).demand, null)
})
test('SQLite persists observations and selects a 24h+ baseline in the same region only', () => {
  const dir = mkdtempSync(join(tmpdir(), 'scout-'))
  const file = join(dir, 'db.sqlite')
  const db = openDb(file)
  db.save(snap('2026-12-10'), 'a')
  db.save({ ...snap('2026-12-11'), country: 'US' }, 'b')
  db.close()
  const next = openDb(file)
  try {
    const result = next.save(snap('2026-12-12', [14, 24, 34]), 'c')
    assert.equal(result.metrics.perDay, 2)
    assert.equal(result.metrics.source, 'velocity')
    assert.equal(next.run('c')[0].id, result.id)
    assert.equal([...next.export()].length, 3)
    assert.equal(summarize(next.history()).length, 2)
    assert.equal(next.history()[0].id, 3)
    assert.equal(next.save(snap('2027-02-15'), 'd').metrics.baseline, null)
  } finally {
    next.close()
    rmSync(dir, { force: true, recursive: true })
  }
})
test('Missing data, no results and request failures are distinct', async () => {
  const db = openDb(':memory:')
  const load = collector(db, async (url) => {
    if (url.includes('itunes.apple.com')) return '{"resultCount":0,"results":[]}'
    throw Error('network failure')
  })
  const snaps = await load({ q: 'zzzz' })
  assert.deepEqual(
    snaps.map((s) => s.status),
    ['empty', 'failed'],
  )
  assert.equal(summarize(db.history()).length, 0)
  db.close()
})
test('CSV sanitizes formulas and quotes without corrupting Korean or numbers', () => {
  const s = snap('2026-12-11')
  s.rows[0].title = '=SUM(1,2)"'
  s.metrics = analyze(s)
  const text = csv([s])
  assert.ok(text.includes('복싱 게임'))
  assert.ok(text.includes("'=SUM(1,2)"))
  assert.equal(text.split('\r\n').length, 4)
})
test('Loopback server validates requests and exposes history and exports', async (t) => {
  const db = openDb(':memory:')
  const app = serve(
    db,
    collector(db, async () => '{"resultCount":0,"results":[]}'),
  )
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(() => {
    app.close()
    db.close()
  })
  const base = 'http://127.0.0.1:' + app.address().port + '/api/'
  const post = (data, origin) =>
    fetch(base + 'collect', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}) },
      body: JSON.stringify(data),
    })
  assert.equal((await post({ q: 'test' }, 'https://example.org')).status, 403)
  assert.equal((await post({ q: '  ' })).status, 400)
  const [record] = await (await post({ q: 'puzzle', store: 'apple' })).json()
  assert.equal((await (await fetch(base + 'history')).json())[0].id, record.id)
  assert.equal((await (await fetch(base + 'run/' + record.run)).json())[0].q, 'puzzle')
  assert.equal((await (await fetch(base + 'export')).json()).status, 'empty')
  const report = await (await fetch(base + 'insights')).json()
  assert.equal(report.groups[0].verdict, 'wait')
  assert.equal((await fetch(base + 'insights?source=https://example.org')).status, 400)
})

test('Daily dashboard reads the fixed public report and rejects invalid or unavailable data', async () => {
  const report = { groups: [], rules: {}, asOf: '2026-12-12' }
  assert.deepEqual(
    await readDaily(async (url, options) => {
      assert.equal(
        url,
        'https://raw.githubusercontent.com/MikeShin0822/aso-tools/refs/heads/scout-data/latest.json',
      )
      assert.equal(options.redirect, 'error')
      return Response.json(report)
    }),
    report,
  )
  await assert.rejects(
    readDaily(async () => Response.json({})),
    /형식/,
  )
  await assert.rejects(
    readDaily(async () => new Response('missing', { status: 404 })),
    /404/,
  )
})

test('Daily rate limiting waits for Retry-After once and never retries a 403 or a long cooldown', async () => {
  const url = 'https://itunes.apple.com/search'
  const times = []
  let calls = 0
  const get = createClient({
    retryRateLimits: true,
    wait: async (ms) => times.push(ms),
    transport: async () =>
      ++calls === 2
        ? new Response('recovered')
        : new Response('', { status: 429, headers: { 'Retry-After': '120' } }),
  })
  assert.equal(await get(url, []), 'recovered')
  assert.deepEqual(times, [3200, 120000])
  await assert.rejects(get(url + '?term=d', []), /429/)
  await assert.rejects(get(url + '?term=e', []), /접근 제한/)
  assert.equal(calls, 3)
  for (const [status, after] of [
    [403, '0'],
    [429, '600'],
    [429, new Date(Date.now() + 600_000).toUTCString()],
  ]) {
    let total = 0
    const limited = createClient({
      retryRateLimits: true,
      transport: async () => {
        total++
        return new Response('', { status, headers: { 'retry-after': after } })
      },
      wait: async (ms) => assert.equal(ms, 3200),
    })
    await assert.rejects(limited(url, []), new RegExp(String(status)))
    await assert.rejects(limited(url + '?term=x', []), /접근 제한/)
    assert.equal(total, 1)
  }
})
test('Daily detail budget prioritizes matching games without changing Apple search positions', async () => {
  const hits = []
  const get = async (url) => {
    if (url.includes('itunes.apple.com'))
      return JSON.stringify({
        resultCount: 3,
        results: ['목장', '복싱 챔피언', '권투'].map((trackName, i) => ({
          trackId: i + 1,
          trackName,
          genreIds: ['6014'],
        })),
      })
    if (url.includes('apps.apple.com')) {
      hits.push(url)
      return '<script type="application/ld+json">{"@type":"SoftwareApplication","name":"sample"}</script>'
    }
    throw Error('no chart')
  }
  const result = await collectStore(get, spec, { relatedFirst: true, appleDetails: 1 })
  assert.deepEqual(hits, ['https://apps.apple.com/kr/app/id2'])
  assert.deepEqual(
    result.rows.map((r) => [r.id, r.position]),
    [
      ['1', 1],
      ['2', 2],
      ['3', 3],
    ],
  )
  assert.equal(result.rows[1].detail, true)
})
