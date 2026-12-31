import { setTimeout as sleep } from 'node:timers/promises'
import robots from 'robots-parser'

const agent = 'ScoutASO/0.1 (+https://github.com/MikeShin0822/aso-tools)'
export const chartRoot = 'https://mikeshin0822.github.io/mobile-app-charts/data/games/'
const MAX_BYTES = 7_000_000
const htmlHosts = new Set(['apps.apple.com', 'play.google.com'])

// No caller-controlled proxy, redirects to arbitrary origins, or script execution.
function allowed(url) {
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return false
  switch (url.hostname) {
    case 'itunes.apple.com':
      return (
        url.pathname === '/search' ||
        (url.pathname === '/lookup' &&
          /^\d+(,\d+){0,24}$/.test(url.searchParams.get('id') || '') &&
          /^[a-z]{2}$/.test(url.searchParams.get('country') || '') &&
          url.searchParams.get('entity') === 'software')
      )
    case 'play.google.com':
      return /^\/store\/apps\/(?:details|category\/GAME(?:_[A-Z_]+)?)$/.test(url.pathname)
    case 'apps.apple.com':
      return /^\/[a-z]{2}\/app\/(?:[^/]+\/)?id\d+$/.test(url.pathname)
    default:
      return (
        url.href.startsWith(chartRoot) &&
        /^(index|\d{4}-\d{2}-\d{2})\.json$/.test(url.href.slice(chartRoot.length))
      )
  }
}

function retryDelay(response) {
  const value = response.headers.get('retry-after')?.trim() || ''
  const delay = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now()
  return Math.max(90000, delay || 0)
}
export function createClient({ transport = fetch, wait = sleep, retryRateLimits = false } = {}) {
  const retried = new Set()
  const charts = new Map(),
    pages = new Map(),
    policies = new Map(),
    queues = new Map(),
    cooldown = new Map()
  async function read(url, policy) {
    const host = url.hostname
    const previous = queues.get(host) || Promise.resolve()
    const task = previous
      .catch(() => {})
      .then(async () => {
        if (Date.now() < (cooldown.get(host) || 0))
          throw Error(host + ' 요청 일시 중단 (접근 제한)')
        const interval = Math.max(
          host === 'itunes.apple.com' ? 3200 : 1200,
          (policy?.getCrawlDelay('ScoutASO') || 0) * 1000,
        )
        await wait(interval)
        const request = () =>
          transport(url, {
            headers: {
              'User-Agent': agent,
              Accept: htmlHosts.has(host) ? 'text/html,text/plain' : 'application/json,*/*',
            },
            signal: AbortSignal.timeout(15000),
            redirect: 'manual',
          })
        let response = await request()
        // Keep the queue blocked while waiting. One retry per host per daily job,
        // never for a denial or when the server asks for more than five minutes.
        if (retryRateLimits && response.status === 429 && !retried.has(host)) {
          const delay = Math.max(interval, retryDelay(response))
          if (delay <= 300000) {
            retried.add(host)
            await response.body?.cancel()
            await wait(delay)
            response = await request()
          }
        }
        if (!response.ok) {
          if ([403, 429].includes(response.status)) {
            cooldown.set(host, Date.now() + retryDelay(response))
          }
          await response.body?.cancel()
          throw Error(host + ' HTTP ' + response.status)
        }
        let total = 0
        const chunks = []
        for await (const chunk of response.body) {
          total += chunk.length
          if (total > MAX_BYTES) throw Error('응답 크기 제한 초과')
          chunks.push(chunk)
        }
        return Buffer.concat(chunks).toString('utf8')
      })
    queues.set(
      host,
      task.then(
        () => {},
        () => {},
      ),
    )
    return task
  }
  async function permitted(url) {
    if (!htmlHosts.has(url.hostname)) return null
    const origin = url.origin
    let p = policies.get(origin)
    if (!p || Date.now() >= p.until) {
      const file = new URL('/robots.txt', origin)
      p = {
        until: Date.now() + 3600_000,
        request: read(file).then((body) => {
          if (!/^\s*user-agent:/im.test(body)) throw Error('robots.txt 정책을 읽을 수 없습니다.')
          return robots(file.href, body)
        }),
      }
      policies.set(origin, p)
    }
    let policy
    try {
      policy = await p.request
    } catch (e) {
      p.until = Date.now() + 60000
      throw e
    }
    if (policy.isAllowed(url.href, 'ScoutASO') !== true) throw Error('자동 수집 제한 경로입니다.')
    return policy
  }
  // Only short-lived memory cache. Save the actual response time even on a cache hit.
  return async (href, sources) => {
    const url = new URL(href)
    if (!allowed(url)) throw Error('지원하지 않는 데이터 주소입니다.')
    const cache = url.href.startsWith(chartRoot) ? charts : pages
    const ref = { url: url.href, cached: false }
    sources.push(ref)
    try {
      let entry = cache.get(url.href)
      if (!entry || Date.now() >= entry.until) {
        const ttl = url.href.startsWith(chartRoot) ? 3600_000 : 15 * 60000
        const request = permitted(url)
          .then((policy) => read(url, policy))
          .then((body) => ({ body, time: new Date().toISOString() }))
        entry = { request, until: Date.now() + ttl }
        if (cache.size >= 24) cache.delete(cache.keys().next().value)
        cache.set(url.href, entry)
      } else ref.cached = true
      const result = await entry.request
      ref.fetchedAt = result.time
      return result.body
    } catch (error) {
      cache.delete(url.href)
      ref.error = error.name === 'TimeoutError' ? '15초 제한 시간 초과' : error.message
      throw Error(ref.error)
    }
  }
}
