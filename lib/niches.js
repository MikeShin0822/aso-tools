import { isRoblox, classify } from './taxonomy.js'
import { norm } from './catalog.js'

// Legacy rules use titles. New mechanics can also use description-derived tags.
// A rule can span several starting queries. Categories deliberately overlap.
const mechanics = {
  territory: '영역 추론',
  demolition: '파괴',
  sand: '모래 퍼즐',
  organizing: '사물 정리',
  deduction: '추리',
}
const tags = {
  territory: ['영역 추론', /meowdoku|hamdoku|햄도쿠|퀸즈|queens puzzle/i],
  demolition: ['파괴', /demolish|destruction|건물 파괴|破壊/i],
  sand: ['모래 퍼즐', /sand (tap|loop|sort)|모래 퍼즐/i],
  organizing: ['사물 정리', /tidy|방 정리|片付/i],
  deduction: ['추리', /사건수첩|추리|detective|事件簿/i],
  merge: ['머지', /머지|merge|マージ/i],
  idle: ['방치·키우기', /방치형|키우기|\bidle\b|放置/i],
  defense: ['디펜스', /디펜스|defen[cs]e|ディフェンス|塔防/i],
  rogue: ['로그라이크', /로그라이[트크]|rogue[\s-]*li[kt]e|ローグライ/i],
  match3: ['매치 3', /3\s*매치|매치\s*3|match[\s-]*3|マッチ3/i],
  sudoku: ['스도쿠', /스도쿠|sudoku|数独/i],
  sort: ['분류 퍼즐', /색상\s*정리|분류\s*퍼즐|\bsort(?:ing)?\b|ソート/i],
  block: ['블록 퍼즐', /블록|블럭|block(?:s|puz|udoku)?\b|ブロック/i],
  manager: ['매니저', /매니저|\bmanager\b|マネージャー/i],
  pingpong: ['탁구', /탁구|table\s*tennis|ping[\s-]*pong|卓球/i],
  minigolf: ['미니 골프', /미니\s*골프|mini\s*golf|ミニゴルフ/i],
  runner: ['러너', /러너|런닝|달리기|러닝\s*게임|\brunners?\b|ランナー/i],
  park: ['주차', /주차|parking|駐車/i],
  drift: ['드리프트', /드리프트|\bdrift(?:ing)?\b|ドリフト/i],
  moto: ['바이크', /오토바이|바이크|\bmoto(?:gp|rcycle|cross)?\b|\bbike\b|バイク/i],
  tycoon: ['타이쿤', /타이쿤|tycoon|タイクーン/i],
  deck: ['덱 빌딩', /덱\s*빌[딩더]|deck[\s-]*build|デッキ構築/i],
  fighting: ['격투', /격투|\bfighting\b|\bmma\b|格闘/i],
  survival: ['생존', /생존|서바이벌|\bsurvival\b|サバイバル/i],
  screw: ['나사 풀기', /나사|\bscrews?\b|schraube|ネジ|螺丝/i],
  repair: ['수리·복원', /수리|복원|repair|restore|修理|修复/i],
  yarn: ['뜨개질', /뜨개|yarn|knit|wool|編み物|毛线/i],
  train: ['철도', /철도|기차|railway|railroad|\btrains?\b|鉄道|铁路/i],
  dragon: ['드래곤', /드래곤|dragon|ドラゴン|巨龙/i],
  sniper: ['저격', /저격|sniper|スナイパー|狙击/i],
  rhythmTiles: ['음악 타일', /피아노타일|piano tiles|magic tiles|ピアノタイル/i],
  zombie: ['좀비', /좀비|zombie|ゾンビ|僵尸/i],
  cat: ['고양이', /고양이|냥이|\bcats?\b|kitten|meow|katze|ねこ|ネコ|猫/i],
  cake: ['베이커리', /케이크|베이커리|bakery|cake|パン屋|蛋糕/i],
  flight: ['비행', /비행기|항공|flight|airplane|aviation|飛行|飞机/i],
  castle: ['성 공방', /공성|castle|siege|城堡|攻城/i],
  skate: ['스케이트보드', /스케이트\s*보드|\bskate(?:board\w*)?\b|スケボー/i],
}

export function nicheSnapshots(observations, dayKey) {
  const cohorts = Map.groupBy(
    observations.filter(
      (s) => ['api', 'catalog'].includes(s.mode) && !s.packages?.length && !s.derived,
    ),
    (s) => JSON.stringify([dayKey(s.capturedAt), s.country, s.language, s.store, s.mode]),
  )
  const snapshots = []
  for (const all of cohorts.values()) {
    const sources = all.filter((s) => ['ok', 'partial'].includes(s.status))
    // A compact historical record contains no developers and already carries its niches.
    if (!sources.some((s) => s.rows.some((r) => r.developer))) continue
    const signature = JSON.stringify(
      all
        .map((s) => [s.topic, s.q.toLowerCase()])
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b), 'en')),
    )
    const last = sources.reduce((a, b) => (a.capturedAt > b.capturedAt ? a : b))
    const { country, language, store, mode, capturedAt, chartDate } = last
    for (const [id, [genre, pattern]] of Object.entries(tags)) {
      const matches = new Map(),
        seenIn = new Set()
      let partial = false
      for (const s of sources) {
        for (const r of s.rows) {
          if (r.unverified) continue
          if (id === 'block' && isRoblox(r.title)) continue
          const alias = r.title.match(pattern)?.[0]
          if (
            !alias &&
            !(
              mechanics[id] &&
              (r.tags || classify(r.title, r.subtitle)).mechanics?.includes(mechanics[id])
            )
          )
            continue
          seenIn.add(s.q)
          if (s.status === 'partial') partial = true
          const name = norm(r.title)
          const exact =
            !!alias &&
            ['게임', 'game', 'ゲーム'].some((suffix) => name.includes(norm(alias) + suffix))
          const prev = matches.get(r.id)
          if (!prev || (!prev.reviews && r.reviews))
            matches.set(r.id, { ...r, match: exact ? 'exact' : 'related' })
        }
      }
      // Be conservative in a crowded cluster: score its ten most established titles.
      const rows = [...matches.values()]
        .sort((a, b) => (b.ratings ?? -1) - (a.ratings ?? -1) || a.id.localeCompare(b.id))
        .slice(0, 10)
      const publishers = new Set(rows.map((r) => norm(r.developer)).filter(Boolean)).size
      if (rows.length < 3 || publishers < 2) continue
      snapshots.push({
        country,
        language,
        store,
        mode,
        capturedAt,
        chartDate,
        rows,
        packages: [],
        status: partial ? 'partial' : 'ok',
        topic: 'niche_' + id,
        q: genre,
        derived: { signature, publishers, seenIn: [...seenIn] },
      })
    }
  }
  return snapshots
}
