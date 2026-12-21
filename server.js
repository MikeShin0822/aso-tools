import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import { pathToFileURL } from 'node:url'
import { collector, openDb } from './lib/db.js'
import { join } from 'node:path'
import { insights, rules } from './lib/insights.js'
import { Invalid } from './lib/catalog.js'

const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml' }
async function readJSON(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    throw new Invalid('JSON 형식으로 요청하세요.')
  const data = []
  let bytes = 0
  for await (const part of req) {
    bytes += part.length
    if (bytes > 6_000_000) throw new Invalid('전송 크기는 6MB까지 지원합니다.')
    data.push(part)
  }
  try {
    return JSON.parse(Buffer.concat(data).toString('utf8'))
  } catch {
    throw new Invalid('잘못된 JSON입니다.')
  }
}
const dailyUrl =
  'https://raw.githubusercontent.com/MikeShin0822/aso-tools/refs/heads/scout-data/latest.json'

export async function readDaily(transport = fetch, dashboard = false) {
  const res = await transport(
    dashboard ? dailyUrl.replace('latest.json', 'dashboard.json') : dailyUrl,
    { signal: AbortSignal.timeout(12000), redirect: 'error' },
  )
  if (!res.ok) throw Error('HTTP ' + res.status)
  const chunks = []
  let size = 0
  for await (const chunk of res.body) {
    size += chunk.length
    if (size > 32_000_000) throw Error('크기 제한 초과')
    chunks.push(chunk)
  }
  const report = JSON.parse(Buffer.concat(chunks))
  if (!Array.isArray(dashboard ? report?.markets : report?.groups) || !report.rules || !report.asOf)
    throw Error('보고서 형식 오류')
  return report
}
export function serve(db, collect = collector(db)) {
  let busy = false,
    cachedDaily,
    cachedDashboard
  return createServer(async (req, res) => {
    const json = (value, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(value))
    }
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    try {
      const host = req.headers.host
      if (
        !['localhost', '127.0.0.1'].some((h) => host === h + ':' + req.socket.localPort) ||
        (req.headers.origin && req.headers.origin !== 'http://' + host)
      )
        return json({ error: '로컬 접속만 허용됩니다.' }, 403)
      const { pathname: path, searchParams } = new URL(req.url, 'http://' + host)
      if (path === '/api/collect' && req.method === 'POST') {
        const input = await readJSON(req)
        if (busy) return json({ error: '다른 수집이 진행 중입니다.' }, 409)
        busy = true
        try {
          return json(await collect(input))
        } finally {
          busy = false
        }
      }
      if (req.method !== 'GET') return json({ error: '지원하지 않는 요청입니다.' }, 405)
      if (path === '/api/dashboard') {
        if (searchParams.get('source') === 'batch') {
          try {
            return json(
              JSON.parse(
                readFileSync(
                  join(process.env.SCOUT_OUTPUT || 'data/daily', 'dashboard.json'),
                  'utf8',
                ),
              ),
            )
          } catch {
            return json({ error: '로컬 배치 데이터가 없습니다.' }, 404)
          }
        }
        try {
          if (!cachedDashboard || Date.now() >= cachedDashboard.until)
            cachedDashboard = { until: Date.now() + 60000, request: readDaily(fetch, true) }
          return json(await cachedDashboard.request)
        } catch {
          cachedDashboard = null
          return json({ error: '대시보드 업데이트를 불러오지 못했습니다.' }, 502)
        }
      }
      if (path === '/api/insights') {
        const source = searchParams.get('source') || 'local'
        if (source === 'local') return json(insights(db.recent(rules.window)))
        if (source === 'batch') {
          try {
            return json(
              JSON.parse(
                readFileSync(join(process.env.SCOUT_OUTPUT || 'data/daily', 'latest.json'), 'utf8'),
              ),
            )
          } catch {
            return json(
              { error: '로컬 배치 보고서가 없습니다. npm run daily 실행 후 다시 확인하세요.' },
              404,
            )
          }
        }
        if (source !== 'daily') throw new Invalid('데이터 출처를 확인하세요.')
        try {
          if (!cachedDaily || Date.now() >= cachedDaily.until)
            cachedDaily = { request: readDaily(), until: Date.now() + 60_000 }
          return json(await cachedDaily.request)
        } catch {
          cachedDaily = null
          return json(
            {
              error:
                'GitHub 일일 보고서를 불러오지 못했습니다. 수집 기록이나 네트워크 연결을 확인하세요.',
            },
            502,
          )
        }
      }
      if (path === '/api/history') return json(db.history())
      if (/^\/api\/run\/[a-f0-9-]{36}$/.test(path)) return json(db.run(path.slice(9)))
      if (path === '/api/export') {
        res.writeHead(200, {
          'Content-Type': 'application/x-ndjson',
          'Content-Disposition': 'attachment; filename="scout-history.ndjson"',
        })
        for (const record of db.export()) {
          if (!res.write(JSON.stringify(record) + '\n'))
            await once(res, 'drain', { signal: AbortSignal.timeout(30000) })
        }
        return res.end()
      }
      const file = path === '/' ? '/index.html' : path
      if (!/^\/(?:index\.html|guide\.html|assets\/[a-zA-Z0-9_.-]+\.(?:js|css|svg))$/.test(file))
        return json({ error: '경로 없음' }, 404)
      const body = readFileSync(new URL('./dist' + file, import.meta.url))
      const scriptPolicy = file === '/guide.html' ? "'unsafe-inline'" : "'self'"
      res.writeHead(200, {
        'Content-Type': types[file.split('.').at(-1)] + '; charset=utf-8',
        'Content-Security-Policy':
          "default-src 'self'; img-src 'self' https://*.mzstatic.com https://*.googleusercontent.com; style-src 'self' 'unsafe-inline'; script-src " +
          scriptPolicy +
          "; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
      })
      res.end(body)
    } catch (error) {
      if (res.headersSent) return res.destroy()
      if (error instanceof Invalid) return json({ error: error.message }, 400)
      console.error(error)
      json({ error: '처리에 실패했습니다. 서버 로그를 확인하세요.' }, 500)
    }
  })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = openDb()
  const port = Number(process.env.PORT || 4317)
  serve(db).listen(port, '127.0.0.1', () => console.log('Scout / ASO  http://127.0.0.1:' + port))
}
