import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
  unlinkSync,
} from 'node:fs'
import { join } from 'node:path'
import { byDay, compact, dayKey, insights, usable, observations } from './insights.js'
import { modes } from './catalog.js'
import { buildDashboard, retention, sharedPlay } from './dashboard.js'
import { DAY } from './metrics.js'

const value = (n) => (n == null ? '—' : n.toLocaleString('ko-KR', { maximumFractionDigits: 2 }))
const safe = (s) =>
  String(s)
    .replace(/[^\p{L}\p{N} .+·()-]/gu, ' ')
    .slice(0, 55)
    .trim()
const labels = { pick: '추천', skip: '기준 밖', wait: '관찰' }

export function markdown(report) {
  const { asOf, groups, rules, run } = report
  const picks = groups.filter((g) => g.verdict === 'pick')
  const radar = report.radar
  const shortlist = []
  const seen = new Set()
  for (const g of picks) {
    const id = [g.store, g.topic, g.mode, g.shared?.join('/') || g.country].join(':')
    if (seen.has(id)) continue
    seen.add(id)
    shortlist.push(g)
  }
  const lines = [
    '# Scout / ASO  ·  ' + asOf + '  KST',
    '',
    '**추천 ' +
      picks.length +
      '건**  ·  수집 성공 ' +
      run.usable +
      '/' +
      run.total +
      '건 (일부 수집 ' +
      run.partial +
      '건 포함)  ·  실패 ' +
      run.failed +
      '건  ·  빈 결과 ' +
      run.empty +
      '건',
    '',
    '세부 장르 후보 ' +
      run.niches +
      '개 (시장별 집계) · 리뷰가 있는 게임 ' +
      run.apps +
      '개 · 공개 리뷰 ' +
      run.reviews +
      '건 (국가·스토어·게임별 중복 제거)',
    '',
    ...(report.opportunities?.length
      ? [
          '### 시장 기회 · 최근 7일',
          '',
          '관측 점수가 5일 이상이고 관련 게임이 5개 이상인 그룹에서 수요 백분위와 상위 두 작품의 성장 집중도를 함께 검토했습니다. 기존 일간 추천과 별개의 지표입니다.',
          '',
          '| 시장 | 점수 산출 | 차트 표본 밖 | 우선 검토 장르 (점수) |',
          '| --- | ---: | ---: | --- |',
          ...report.opportunities.map(
            (m) =>
              '| ' +
              m.country +
              ' ' +
              m.store +
              ' | ' +
              m.assessed +
              ' | ' +
              (m.outside ?? '—') +
              ' | ' +
              (m.leads.map((g) => safe(g.genre) + ' (' + g.score + ')').join(', ') || '—') +
              ' |',
          ),
          '',
        ]
      : []),
    ...(run.reused
      ? [
          '상세 페이지 조회가 누락된 ' +
            run.reused +
            '개 게임은 같은 날 앞선 실행의 리뷰 집계를 사용했습니다.',
          '',
        ]
      : []),
    '같은 국가와 수집 방식 안에서 비교하세요. 수요는 일평균 평가 증가로 추정하며 실제 검색량과 설치 수는 알 수 없습니다. 차트는 참고용입니다.',
    '',
    picks.length
      ? '우선 검토할 장르는 ' +
        shortlist
          .slice(0, 12)
          .map(
            (g) =>
              (g.shared?.join('/') || g.country) + ' ' + modes[g.mode] + ' **' + g.genre + '**',
          )
          .join(', ') +
        '입니다.'
      : '오늘은 관측 조건과 점수 기준을 모두 통과한 장르가 없습니다.',
    '',
    '추천하려면 최근 ' +
      rules.window +
      '일 중 ' +
      rules.minDays +
      '일 이상 관측하고 수요가 ' +
      rules.minDemand +
      ' 이상, 경쟁이 ' +
      rules.maxCompetition +
      ' 이하여야 합니다. 공통 게임이 3개 이상이고 관련 표본의 60% 이상이어야 합니다.',
    '',
  ]
  lines.push(
    '평가 0건은 경쟁 계산에서 분리합니다. 추천하려면 비교 가능한 게임 중 60% 이상이 여러 구간에 걸쳐 성장해야 합니다. 동일 Play 표본은 상단 목록에서 한 번만 표시합니다.',
    '',
    '[첫 시장 분석과 출시 후보](https://github.com/MikeShin0822/aso-tools/blob/main/reports/2026-12-21.md)',
    '',
  )
  if (radar?.previous) {
    lines.push(
      '## 검색어 밖의 무료 차트 움직임',
      '',
      radar.previous +
        ' → ' +
        radar.date +
        ' · 양쪽 차트가 검증된 국가에서 25위 안으로 들어오거나 5계단 이상 오른 게임을 집계했습니다. 두 나라 이상에서 관측된 게임입니다.',
      '',
      'App Store ' +
        radar.coverage.apple.join(' · ') +
        ' / Play ' +
        radar.coverage.google.join(' · '),
      '',
      '| 스토어 | 게임 | TOP 25 진입 | 5계단 이상 상승 | 현재 최고 순위 | 관련작 표본 |',
      '| --- | --- | --- | --- | ---: | --- |',
    )
    for (const m of radar.movers)
      lines.push(
        '| ' +
          [
            m.store,
            safe(m.title),
            m.entries.join(' · ') || '—',
            m.climbs.join(' · ') || '—',
            m.best,
            m.outside ? '미포함' : '포함',
          ].join(' | ') +
          ' |',
      )
    lines.push(
      '',
      '차트 진입은 신규 출시를 뜻하지 않습니다. 차트 신호는 기회 점수와 분리합니다.',
      '',
    )
  } else lines.push('차트 비교를 위한 최신 자료가 부족합니다.', '')
  const markets = Map.groupBy(
    groups,
    (g) =>
      g.country + ' · ' + modes[g.mode] + (g.derived ? ' · 자동 발굴 세부 장르' : ' · 기본 장르'),
  )
  for (const [key, entries] of markets) {
    lines.push(
      '## ' + key,
      '',
      '| 장르 | 판정 | 기회 | 수요 | 경쟁 | 평가 증가/일 | 공통/관련 게임 | 관측일 | 차트 최고 | 근거 가중치 | 지속 성장 | 평가 0건 | 판정 사유 |',
      '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
    )
    for (const g of entries)
      lines.push(
        '| ' +
          [
            g.genre,
            labels[g.verdict],
            value(g.score),
            value(g.demand),
            value(g.competition),
            value(g.perDay),
            g.growthSample + '/' + g.size,
            g.days,
            value(g.chart),
            value(g.evidence?.weight),
            g.evidence?.matched ? g.evidence.sustained + '/' + g.evidence.matched : '—',
            value(g.evidence?.zeros),
            g.reason + (g.shared ? ' · 동일 표본 ' + g.shared.join('/') : ''),
          ].join(' | ') +
          ' |',
      )
    if (entries[0].derived) {
      lines.push(
        '',
        '제목과 플레이 방식 단서를 기준으로 게임 3개 이상과 개발사명 2개 이상이 겹치는 묶음을 찾았습니다. 기본 장르와 표본이 겹칩니다.',
        '',
      )
      for (const g of entries)
        lines.push(
          '- **' +
            g.genre +
            '** · ' +
            g.derived.publishers +
            '개 개발사명 · ' +
            g.derived.examples.map(safe).join(' / '),
        )
      lines.push('')
    }
    lines.push(
      '',
      '### 경쟁작 리뷰',
      '',
      '| 장르 | 게임 수 | 표본 | 1~2★ | 4~5★ | 낮은 별점에서 언급된 주제 (건) |',
      '| --- | ---: | ---: | ---: | ---: | --- |',
    )
    for (const g of entries) {
      const r = g.reviews
      const tags = r.topics
        .filter((t) => t.low)
        .slice(0, 3)
        .map((t) => t.name + ' ' + t.low)
      lines.push(
        '| ' +
          [
            g.genre,
            r.apps,
            r.count,
            r.count ? r.low : '—',
            r.count ? r.high : '—',
            tags.join(' · ') || '—',
          ].join(' | ') +
          ' |',
      )
    }
    lines.push('')
    for (const g of entries) {
      const t = g.reviews.topics.find((t) => t.lowApps >= 2)
      if (t)
        lines.push(
          '- **' +
            g.genre +
            ' / ' +
            t.name +
            '**  ' +
            t.lowApps +
            '개 게임의 낮은 별점에서 공통으로 언급됐습니다. ' +
            t.action,
        )
    }
    lines.push(
      '',
      '<details><summary>게임별 리뷰 표본</summary>',
      '',
      '| 장르 | 게임 | 표본 | 1~2★ | 3★ | 4~5★ |',
      '| --- | --- | ---: | ---: | ---: | ---: |',
    )
    for (const g of entries)
      for (const app of g.apps) {
        const r = app.reviews
        lines.push(
          '| ' + [g.genre, safe(app.title), r.count, r.low, r.mid, r.high].join(' | ') + ' |',
        )
      }
    lines.push('', '</details>', '')
  }
  lines.push(
    '공개 상세 페이지에 노출된 일부 리뷰입니다. 한 리뷰가 여러 주제를 언급할 수 있으며, 별점은 리뷰 전체에 해당합니다. 표본이 없을 때는 미관측으로 읽어 주세요.',
    '',
    '[상세 데이터](latest.json) · [날짜별 관측](history) · [산식과 실행 방법](https://github.com/MikeShin0822/aso-tools) · [수집 기록](https://github.com/MikeShin0822/aso-tools/actions/workflows/daily.yml)',
    '',
  )
  return lines.join('\n')
}

function save(path, body) {
  writeFileSync(path + '.tmp', body)
  renameSync(path + '.tmp', path)
}
export function publish(out, batch, radar = null) {
  if (!batch.some(usable))
    throw Error('모든 대상이 비었거나 실패했습니다. 직전 보고서를 유지합니다.')
  const asOf = dayKey(
    batch
      .map((s) => s.capturedAt)
      .sort()
      .at(-1),
  )
  const folder = join(out, 'history')
  mkdirSync(folder, { recursive: true })
  const retained = [],
    expired = []
  for (const name of readdirSync(folder)) {
    if (!/^\d{4}-\d\d-\d\d\.json$/.test(name)) continue
    const file = join(folder, name)
    const age = (Date.parse(asOf) - Date.parse(name.slice(0, 10))) / DAY
    if (age < 0) throw Error('보고서 날짜가 최신 관측보다 과거입니다.')
    if (age >= retention) expired.push(file)
    else retained.push(...JSON.parse(readFileSync(file, 'utf8')))
  }
  const all = byDay([...retained, ...observations(batch).map(compact)])
  const report = insights(all, asOf)
  const { panels, ...summary } = radar || {}
  report.radar = radar ? summary : null
  const shared = sharedPlay(all, asOf)
  for (const g of report.groups)
    if (g.store === 'google') {
      g.shared = shared.get(g.country + '/' + JSON.stringify([g.topic, g.mode, g.packages || []]))
    }
  const requests = batch.filter((s) => !s.derived)
  const count = (status) => requests.filter((s) => s.status === status).length
  const today = report.groups.filter((g) => g.date === asOf)
  const apps = new Map(
    today.flatMap((g) => g.apps.map((a) => [[g.country, g.store, a.id].join('/'), a])),
  )
  report.run = {
    niches: today.filter((g) => g.derived).length,
    apps: apps.size,
    reviews: [...apps.values()].reduce((n, a) => n + a.reviews.count, 0),
    reused: [...apps.values()].filter((a) => a.reviewsAt).length,
    total: requests.length,
    usable: requests.filter(usable).length,
    partial: count('partial'),
    failed: count('failed'),
    empty: count('empty'),
  }
  let previous
  try {
    previous = JSON.parse(readFileSync(join(out, 'dashboard.json'), 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  const dashboard = buildDashboard(all, asOf, radar, previous)
  report.opportunities = dashboard.markets.map(({ country, store, opportunity: o }) => ({
    country,
    store,
    assessed: o.groups.filter((g) => g.score != null).length,
    outside: o.games.length ? o.games.filter((g) => !g.covered).length : null,
    leads: o.groups
      .filter((g) => g.signal === 'lead')
      .map((g) => ({ genre: g.name, score: g.score, percentile: g.percentile, top2: g.week.top2 })),
  }))
  const md = markdown(report)
  for (const date of new Set(batch.map((s) => dayKey(s.capturedAt)))) {
    save(
      join(folder, date + '.json'),
      JSON.stringify(all.filter((s) => dayKey(s.capturedAt) === date)) + '\n',
    )
  }
  save(join(out, 'dashboard.json'), JSON.stringify(dashboard) + '\n')
  save(join(out, 'latest.json'), JSON.stringify(report) + '\n')
  save(join(out, 'README.md'), md)
  for (const file of expired) unlinkSync(file)
  return report
}
