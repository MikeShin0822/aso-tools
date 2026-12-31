// Shared between the collector and web UI. IDs seed discovery, they are never ranks.
import { isRoblox } from './taxonomy.js'
import genres from './genres.json' with { type: 'json' }
import jobs from '../daily.json' with { type: 'json' }
import translations from '../markets.json' with { type: 'json' }

export const regions = {
  KR: ['한국', 'ko'],
  US: ['미국', 'en'],
  JP: ['일본', 'ja'],
  DE: ['독일', 'de'],
  FR: ['프랑스', 'fr'],
  AU: ['호주', 'en'],
  CN: ['중국', 'zh-CN'],
}
export const markets = { both: '전체 스토어', apple: 'App Store', google: 'Google Play' }
export const modes = { api: 'Apple 검색 API', catalog: 'Play 후보군', import: 'Play HTML' }
export const topics = {
  ...genres,
  boxing: [
    '복싱',
    'SPORTS',
    '복싱 권투 boxing boxer prizefighters ボクシング 拳击 拳擊 boxe boxen boxspiel',
    [
      'com.vividgames.realboxing2',
      'com.ftt.boxingstar.gl.aos',
      'com.vividgames.realboxing',
      'com.koalitygame.prizefighters2',
    ],
  ],
  golf: ['골프', 'SPORTS', '골프 golf ゴルフ 高尔夫 高爾夫', ['com.playdemic.golf.android']],
  surfing: ['서핑', 'SPORTS', '서핑 surfing surf サーフィン 冲浪 衝浪', ['com.trueaxis.truesurf']],
  parkour: [
    '파쿠르',
    'ACTION',
    '파쿠르 파쿠어 parkour freerunning パルクール 跑酷',
    ['com.parkourrace.game', 'com.nekki.vector'],
  ],
  football: [
    '축구',
    'SPORTS',
    '축구 soccer football サッカー fußball fussball 足球',
    ['jp.konami.pesam', 'com.ea.gp.fifamobile'],
  ],
  basketball: [
    '농구',
    'SPORTS',
    '농구 basketball nba バスケ basket 篮球 籃球',
    ['com.catdaddy.nba2km'],
  ],
  tennis: [
    '테니스',
    'SPORTS',
    '테니스 tennis テニス 网球 網球',
    ['com.tfgco.games.sports.free.tennis.clash'],
  ],
  sports: ['스포츠', 'SPORTS', '스포츠 sport sports スポーツ'],
  racing: [
    '레이싱',
    'RACING',
    '레이싱 경주 racing レース 赛车 賽車 rennen rennspiel course asphalt',
  ],
  puzzle: ['퍼즐', 'PUZZLE', '퍼즐 puzzle パズル 益智 拼图 拼圖 解谜 解謎 casse-tête'],
  simulation: ['시뮬레이션', 'SIMULATION', '시뮬레이션 simulator simulation シミュレーション'],
  action: ['액션', 'ACTION', '액션 action fighting 격투 アクション'],
  role: ['롤플레잉', 'ROLE_PLAYING', '롤플레잉 rpg 로그라이크 로그라이트 roguelike roguelite'],
  strategy: [
    '전략',
    'STRATEGY',
    '전략 strategy defense 디펜스 戦略 ストラテジー 策略 战略 戰略 strategie stratégie défense',
  ],
  arcade: ['아케이드', 'ARCADE', '아케이드 arcade'],
  casual: ['캐주얼', 'CASUAL', '캐주얼 casual'],
  all: ['전체 게임', '', ''],
}
export const clean = (value) =>
  String(value ?? '')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
export const norm = (value) =>
  clean(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
// Match a localized preset before generic terms such as "puzzle" or "strategy".
const presets = new Map()
for (const { q, topic } of jobs) {
  for (const term of [q, ...Object.values(translations).map((terms) => terms[topic])])
    if (term && Object.hasOwn(topics, topic)) presets.set(norm(term), topic)
}
const aliases = Object.entries(topics)
  .flatMap(([id, info]) =>
    info[2]
      .split(' ')
      .filter(Boolean)
      .map((name) => [id, norm(name)]),
  )
  .sort((a, b) => b[1].length - a[1].length)

export function inferTopic(query) {
  const text = norm(query)
  return presets.get(text) || aliases.find(([, a]) => text.includes(a))?.[0] || 'all'
}
export const packagePattern = /^[a-zA-Z][\w]*(?:\.[a-zA-Z0-9_]+)+$/
export class Invalid extends Error {}
export function normalize(input) {
  if (!input || typeof input.q !== 'string') throw new Invalid('검색어를 입력하세요.')
  const q = clean(input.q),
    country = input.country ?? 'KR',
    store = input.store ?? 'both'
  const topic = !input.topic || input.topic === 'auto' ? inferTopic(q) : input.topic
  if (!norm(q) || q.length > 80 || /[\x00-\x1F]/.test(q))
    throw new Invalid('검색어는 문자나 숫자를 포함한 1~80자여야 합니다.')
  for (const [value, dict] of [
    [country, regions],
    [store, markets],
    [topic, topics],
  ]) {
    if (typeof value !== 'string' || !Object.hasOwn(dict, value))
      throw new Invalid('국가, 스토어, 장르를 확인하세요.')
  }
  const packages = [
    ...new Set(
      clean(input.packages)
        .split(/[\s,]+/)
        .filter(Boolean),
    ),
  ]
  if (packages.length > 8 || packages.some((x) => x.length > 180 || !packagePattern.test(x))) {
    throw new Invalid('Play 패키지 ID를 쉼표로 구분해 최대 8개까지 입력하세요.')
  }
  if (
    input.html != null &&
    (typeof input.html !== 'string' ||
      input.html.length > 5_000_000 ||
      !input.html.trim() ||
      store !== 'google' ||
      packages.length)
  ) {
    throw new Invalid('HTML은 Google Play 단독 모드에서 패키지 ID 없이 불러오세요.')
  }
  return { q, country, language: regions[country][1], store, topic, packages, html: input.html }
}
export function words(q) {
  return (
    clean(q)
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  )
}
const generic = new Set(
  '게임 게임즈 games game the and for free app mobile 3d 2d online offline play ゲーム jeu jeux de des du spiele spiel 游戏 遊戲'.split(
    ' ',
  ),
)
export const meaningful = (q) => words(q).filter((w) => !generic.has(w) && w.length > 1)
export function related(title, spec) {
  if (spec.topic === 'block' && isRoblox(title)) return false
  // This runner shares the "surf" stem with water sports. Keep explicit
  // searches for the franchise, but exclude it from generic surfing cohorts.
  if (
    spec.topic === 'surfing' &&
    norm(title).includes('subwaysurfers') &&
    !norm(spec.q).includes('subway')
  )
    return false
  const t = norm(title)
  if (spec.topic === 'surfing' && /sledsurf|snowboardsurf/.test(t)) return false
  if (spec.topic === 'tennis' && /tabletennis|tischtennis|탁구|卓球|乒乓/.test(t)) return false
  // Multiword queries must not admit every title containing "game", "puzzle" or "RPG".
  if (Object.hasOwn(genres, spec.topic) && presets.get(norm(spec.q)) === spec.topic)
    return (
      t.includes(norm(spec.q)) || genres[spec.topic][2].split(' ').some((w) => t.includes(norm(w)))
    )
  const terms = meaningful(spec.q)
  if (spec.topic !== 'all' && inferTopic(spec.q) === spec.topic)
    terms.push(...topics[spec.topic][2].split(' '))
  if (!terms.length) terms.push(norm(spec.q))
  return terms.some((w) => norm(title).includes(norm(w)))
}
export function playSearch({ q, country, language }) {
  const params = new URLSearchParams({
    q,
    c: 'apps',
    hl: language || regions[country][1],
    gl: country,
  })
  return 'https://play.google.com/store/search?' + params
}
export function playUrl(id, spec) {
  return (
    'https://play.google.com/store/apps/details?' +
    new URLSearchParams({ id, hl: spec.language, gl: spec.country })
  )
}
