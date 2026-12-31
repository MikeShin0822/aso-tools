// Keep surface themes separate from mechanics. Signals are descriptive, never evidence of paid acquisition.
const axes = {
  mechanics: {
    '사물 정리': /tidy|clean(?:ing| up)|declutter|정리|片付|かたづけ|整理|aufräum|rangement/i,
    '숨은 물건':
      /hidden object|find (?:the |objects)|숨은|물건 찾기|探し|寻物|objets cach|wimmelbild/i,
    '영역 추론': /meowdoku|hamdoku|햄도쿠|퀸즈|queens puzzle|지뢰찾기|minesweeper|猫咪数独/i,
    스도쿠: /수도쿠|스도쿠|sudoku|数独/i,
    '색상 분류': /sort(?:ing)?\b|색상? (?:정렬|분류)|정렬|분류|ソート|分类|trier|sortier/i,
    '실 풀기': /yarn|knit|wool|뜨개|실타래|編み物|毛线|laine|strick/i,
    '모래 퍼즐': /sand (?:tap|loop|sort|art)|모래.{0,5}(분류|퍼즐)|sand puzzle/i,
    합성: /\bmerge|합성|머지|マージ|合成|fusionner|verschmelz/i,
    파괴: /demolish|destruction|destroy (?:the |enemy )?(?:tower|base|building)|건물 파괴|기지.{0,4}파괴|破壊|摧毁|démoli|zerstör/i,
    추리: /사건수첩|사건 수첩|추리|미스터리|detective|investigat|mystery|事件簿|推理|enquête|detektiv/i,
    '방 탈출': /방탈출|방 탈출|escape room|脱出|密室/i,
    '영지 건설': /영지|kingdom builder|왕국.{0,8}건설|build.{0,16}kingdom/i,
    '역할 수행': /rpg\b|역할 수행|롤플레잉/i,
    경영: /tycoon|manage (?:a|your)|manager|타이쿤|경영|経営|经营|gestion/i,
    디펜스: /방어|디펜스|defen[cs]e|守城|タワーディフェンス|塔防/i,
    '블록 퍼즐': /블록|블럭|\bblock(?:s|udoku)?\b|ブロック|方块/i,
    '트리플 매칭': /트리플|triple|match (?:three|3)|3매치|3 매치|三消|マッチ3/i,
    리듬: /rhythm|piano|music tiles|리듬|피아노|音ゲー|钢琴/i,
    레이싱: /racing|drift|레이싱|赛车|レース|course auto/i,
    마작: /mahjong|麻雀|麻将|마작/i,
    샌드박스: /roblox|로블록스|sandbox|샌드박스|마인크래프트|minecraft/i,
    생존: /surviv|생존|サバイバル|生存|survie/i,
    슈팅: /shoot|sniper|저격|슈팅|射击|射撃/i,
    축구: /soccer|football|축구|サッカー|足球|fußball/i,
    러너: /endless run|달리기|러너|subway surfers|runner\b/i,
  },
  themes: {
    동물: /meow|hamster|cat\b|cats\b|고양이|햄스터|강아지|애완|ねこ|ネコ|猫|chaton|katze/i,
    음식: /cook|chef|food|restaurant|kitchen|요리|식당|料理|餐厅|cuisine|küche/i,
    집: /house|room\b|방 정리|침실|部屋|房间|maison|zimmer/i,
    상점: /\bstore\b|\bshop\b|\bmall\b|마트|가게|편의점|상점|商店|magasin/i,
    전쟁: /enemy base|war\b|battle|군대|전쟁|기지|戦争|战争|guerre/i,
    공포: /horror|scary|공포|ホラー|恐怖|horreur/i,
    자동차: /\bcars?\b|parking|자동차|주차|운전|駐車|停车|auto\b/i,
  },
  modes: {
    스테이지: /level|stage|레벨|스테이지|ステージ|关卡|niveau/i,
    무한: /endless|infinite|무한|無限/i,
    방치: /idle|방치|放置/i,
    멀티플레이: /multiplayer|pvp|멀티플레이|대전|対戦|多人/i,
    성장: /upgrad|키우기|강화|업그레이드|育成|升级/i,
  },
  feelings: {
    힐링: /asmr|relax|cozy|힐링|편안|癒し|治愈|détente/i,
    긴장: /thrill|긴장|스릴|スリル/i,
    성취감: /satisf|성취|쾌감|爽快/i,
  },
  monetization: {
    '광고 포함': /contains ads|광고 포함|広告を含|包含广告|contient des annonces|enthält werbung/i,
    '인앱 결제': /in-app purchase|인앱 구매|앱 내 구입|アプリ内購入|应用内购买/i,
    구독: /subscription|구독|サブスク|订阅/i,
  },
}
export const isRoblox = (title) => /로블록스|\broblox\b/i.test(title || '')
export function classify(title, description = '') {
  const text = String(title || '').slice(0, 200) + ' ' + String(description || '').slice(0, 600)
  const tags = {}
  for (const [axis, rules] of Object.entries(axes)) {
    const names = Object.entries(rules)
      .filter(([, rule]) => rule.test(text))
      .map(([name]) => name)
    if (names.length) tags[axis] = names
  }
  if (isRoblox(title)) tags.mechanics = ['샌드박스']
  return tags
}
export function keywords(tags, title) {
  const result = [...(tags.mechanics || [])]
  if (result.length && tags.themes?.length) result.unshift(tags.themes[0] + ' ' + result[0])
  if (!result.length)
    result.push(
      String(title)
        .split(/[:：\-–|]/)[0]
        .trim()
        .slice(0, 40),
    )
  return [...new Set(result.filter(Boolean))].slice(0, 4)
}

export function releaseDate(raw) {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}(T|$)/.test(raw)) return undefined
  const d = raw.slice(0, 10)
  if (!Number.isFinite(Date.parse(d)) || new Date(d).toISOString().slice(0, 10) !== d)
    return undefined
  return d
}
