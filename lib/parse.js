import { classify, releaseDate } from './taxonomy.js'
import { summarizeReviews } from './reviews.js'
import { parse } from 'parse5'
import { clean, packagePattern, playUrl } from './catalog.js'

const attr = (el, name) => el?.attrs?.find((a) => a.name === name)?.value || ''
const cls = (el, name) => attr(el, 'class').split(/\s+/).includes(name)
function* descendants(root) {
  const stack = [root]
  while (stack.length) {
    const el = stack.pop()
    yield el
    const children = el.childNodes || []
    for (let i = children.length - 1; i >= 0; --i) stack.push(children[i])
  }
}
function find(el, test) {
  for (const child of descendants(el)) if (test(child)) return child
}
function content(el) {
  if (!el) return ''
  return clean(Array.from(descendants(el), (x) => x.value || '').join(' '))
}
function number(x, max = Number.MAX_SAFE_INTEGER) {
  if (x == null || x === '' || !Number.isFinite(+x) || +x < 0 || +x > max) return null
  return +x
}
function image(src) {
  if (!src) return null
  try {
    const u = new URL(src)
    if (
      u.protocol === 'https:' &&
      /^(?:[\w-]+\.)*(?:mzstatic\.com|googleusercontent\.com)$/.test(u.hostname)
    )
      return u.href
  } catch {}
  return null
}
export function appleSearch(data, spec) {
  if (!Array.isArray(data?.results) || data.resultCount !== data.results.length)
    throw Error('Apple 응답 형식 오류')
  const list = new Map()
  data.results.forEach((app, index) => {
    const id = String(app.trackId)
    if (!/^\d+$/.test(id) || !app.trackName || list.has(id)) return
    const genres = (app.genreIds || []).map(String)
    if (!genres.includes('6014') && +app.primaryGenreId !== 6014) return
    const genre = genres.findIndex((g) => g.startsWith('70'))
    const path = '/' + spec.country.toLowerCase() + '/app/'
    const url = new URL(app.trackViewUrl || 'https://apps.apple.com' + path + 'id' + id)
    if (
      url.origin !== 'https://apps.apple.com' ||
      !url.pathname.startsWith(path) ||
      !url.pathname.endsWith('/id' + id)
    )
      return
    list.set(id, {
      id,
      title: clean(app.trackName),
      developer: clean(app.artistName),
      url: url.origin + url.pathname,
      category: app.genres?.[genre] || app.primaryGenreName || '게임',
      icon: image(app.artworkUrl100),
      rating: number(app.averageUserRating, 5),
      ratings: number(app.userRatingCount),
      position: index + 1,
      origin: 'api',
      released: releaseDate(app.releaseDate),
      tags: classify(app.trackName, app.description),
      updated: app.currentVersionReleaseDate ?? null,
    })
  })
  return [...list.values()]
}
function playCards(root, spec, origin) {
  const result = new Map()
  for (const a of descendants(root)) {
    if (a.tagName !== 'a') continue
    let u
    try {
      u = new URL(attr(a, 'href'), 'https://play.google.com')
    } catch {
      continue
    }
    if (u.origin !== 'https://play.google.com' || !u.pathname.startsWith('/store/apps/details'))
      continue
    const id = u.searchParams.get('id')
    if (!id || !packagePattern.test(id) || id.length > 180 || result.has(id)) continue
    const titleEl = find(a, (e) => cls(e, 'DdYX5') || cls(e, 'Epkrse') || !!attr(e, 'title'))
    const title = clean(attr(titleEl, 'title') || content(titleEl))
    if (!title) continue
    const icon = find(a, (e) => e.tagName === 'img' && image(attr(e, 'src')))
    const rating = content(find(a, (e) => cls(e, 'w2kbF') || attr(e, 'role') === 'img')).match(
      /[0-5][.,]\d+/,
    )?.[0]
    result.set(id, {
      id,
      title: title.slice(0, 180),
      origin,
      url: playUrl(id, spec),
      developer: content(find(a, (e) => cls(e, 'wMUdtb'))).slice(0, 120),
      icon: image(attr(icon, 'src')),
      rating: number(rating?.replace(',', '.'), 5),
      ratings: null,
      category: null,
      position: origin === 'import' ? result.size + 1 : null,
    })
    if (result.size >= 250) break
  }
  return [...result.values()]
}
export function googleList(html, spec, origin) {
  const cards = playCards(parse(html), spec, origin)
  if (!cards.length) throw Error('앱 카드를 찾지 못했습니다. HTML 형식이나 접근 상태를 확인하세요.')
  return cards
}
// Select just the review body and rating. Never collect authors or developer replies.
export function reviewStats(root, store) {
  const samples = []
  for (const node of descendants(root)) {
    if (store === 'apple' && cls(node, 'review-header')) {
      const container = node.parentNode?.parentNode
      if (!container) continue
      const label = attr(
        find(container, (e) => cls(e, 'stars')),
        'aria-label',
      )
      const stars = Number(label.match(/[1-5]/)?.[0])
      const body = find(container, (e) => e.tagName === 'p' && cls(e, 'content'))
      if (body) samples.push({ text: content(body), stars })
    }
    if (store === 'google' && cls(node, 'h3YV2d')) {
      const rating = find(node.parentNode, (e) => cls(e, 'iXRFPc'))
      if (!rating) continue
      const filled = [...descendants(rating)].filter((e) => cls(e, 'Z1Dz7b')).length
      const label = attr(rating, 'aria-label')
      const stars = filled || Number(label.match(/(?:만점에\s*|rated\s+)([1-5])/i)?.[1])
      samples.push({ text: content(node), stars })
    }
  }
  return summarizeReviews(samples)
}
export function detail(html, spec, store, id) {
  const root = parse(html)
  let data
  for (const node of descendants(root)) {
    if (node.tagName !== 'script' || attr(node, 'type') !== 'application/ld+json') continue
    let parsed
    try {
      parsed = JSON.parse(node.childNodes?.[0]?.value)
    } catch {
      continue
    }
    if (parsed?.['@type'] === 'SoftwareApplication') {
      data = parsed
      break
    }
  }
  if (!data?.name) throw Error('상세 페이지에 앱 정보가 없습니다.')
  const stats = data.aggregateRating
  const reviews = reviewStats(root, store)
  if (store === 'apple') {
    const canonical = attr(
      find(root, (e) => e.tagName === 'link' && attr(e, 'rel') === 'canonical'),
      'href',
    )
    if (canonical && !new URL(canonical).pathname.endsWith('/id' + id))
      throw Error('Apple 상세 ID 불일치')
    return {
      subtitle: content(find(root, (e) => e.tagName === 'p' && cls(e, 'subtitle'))).slice(0, 180),
      pageRatings: number(stats?.reviewCount ?? stats?.ratingCount),
      detail: true,
      reviews,
    }
  }
  if (!data.url || new URL(data.url).searchParams.get('id') !== id)
    throw Error('Play 상세 ID 불일치')
  const category = clean(data.applicationCategory)
  return {
    id,
    title: clean(data.name),
    developer: clean(data.author?.name),
    category,
    released: releaseDate(data.datePublished),
    tags: classify(data.name, data.description),
    game: /^GAME(?:_|$)/.test(category),
    rating: number(stats?.ratingValue, 5),
    ratings: number(stats?.ratingCount ?? stats?.reviewCount),
    icon: image(data.image),
    subtitle: clean(data.description).slice(0, 180),
    url: playUrl(id, spec),
    detail: true,
    reviews,
    relatedApps: playCards(root, spec, 'related'),
  }
}
