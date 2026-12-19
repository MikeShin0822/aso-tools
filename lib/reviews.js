import { clean } from './catalog.js'

// Tags describe what a review mentions. Star buckets are for the entire review.
export const themes = {
  ads: [
    '광고',
    '강제 광고 빈도와 보상형 광고 선택권을 비교해 보세요.',
    /광고|광구|\bads?\b|advertis|広告|广告|werbung|publicité/i,
  ],
  pay: [
    '결제·과금',
    '무료 플레이로도 핵심 장비를 얻을 수 있는지 점검하세요.',
    /과금|현질|결제|유료|돈을|돈이|가격|pay\s*to\s*win|p2w|purchas|paywall|expensive|課金|氪金|付费|bezahlen|payant/i,
  ],
  control: [
    '조작·카메라',
    '첫 판의 조작 반응과 감도 설정을 비교해 보세요.',
    /조작|컨트롤|터치|카메라|감도|버튼|controls?|camera|\binput\b|joystick|swipe|操作|steuerung|contrôle/i,
  ],
  stability: [
    '오류·성능',
    '긴 플레이와 저사양 기기에서 멈춤과 발열을 재현해 보세요.',
    /버그|튕|팅[겨김기]|오류|멈[추춤췄]|렉|발열|최적화|프레임|crash|\bbugs?\b|\blag|freez|glitch|バグ|落ちる|闪退|卡顿|absturz|plantage/i,
  ],
  network: [
    '서버·접속',
    '네트워크 전환 시 재접속과 진행 복원을 확인하세요.',
    /서버|접속|로그인|연결|인터넷|네트워크|server|connection|login|disconnect|サーバ|接続|网络|登录|connexion/i,
  ],
  balance: [
    '난이도·매칭',
    '신규 유저의 상대 실력과 초반 실패 구간을 측정하세요.',
    /밸런스|벨런스|매칭|난이도|상대방|사기캐|너무 어려|balance|matchmak|unfair|too (hard|easy)|difficulty|難易度|マッチング|难度|匹配|schwierig|difficulté/i,
  ],
  progress: [
    '성장·보상',
    '첫 세션의 보상 간격과 반복 플레이 부담을 비교하세요.',
    /보상|성장|업그레이드|노가다|초기화|재화|레벨|reward|progress|grind|upgrade|reset|報酬|奖励|récompense/i,
  ],
  content: [
    '콘텐츠·반복',
    '반복을 줄일 맵이나 모드 하나를 먼저 실험하세요.',
    /콘텐츠|컨텐츠|모드|맵|반복|지루|스테이지|캐릭터|repetit|boring|content|\b(modes?|maps?)\b|ステージ|飽き|无聊|langweilig|ennuyeux/i,
  ],
}

export function summarizeReviews(samples) {
  const seen = new Set()
  const result = { count: 0, low: 0, mid: 0, high: 0, tagged: 0, topics: {} }
  for (const { text, stars } of samples) {
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) continue
    const body = clean(text).toLowerCase()
    if (!body || seen.has(body)) continue
    seen.add(body)
    result.count++
    result[stars <= 2 ? 'low' : stars === 3 ? 'mid' : 'high']++
    let tagged = false
    for (const [id, [, , pattern]] of Object.entries(themes)) {
      if (!pattern.test(body)) continue
      const tag = (result.topics[id] ??= { mentions: 0, low: 0, high: 0 })
      tag.mentions++
      if (stars <= 2) tag.low++
      if (stars >= 4) tag.high++
      tagged = true
    }
    if (tagged) result.tagged++
  }
  return result
}
