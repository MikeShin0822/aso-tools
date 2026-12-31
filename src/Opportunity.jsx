import React, { useState, useRef, useEffect } from 'react'
import {
  Earth,
  Search,
  TrendingUp,
  NotebookTabs,
  Download,
  ArrowUpRight,
  ChartColumn,
  Target,
  Bookmark,
  Gamepad2,
  ExternalLink,
  ChevronRight,
  MessageSquareText,
  CalendarDays,
  Telescope,
} from 'lucide-react'
import { regions, playUrl } from '../lib/catalog.js'
import { themes } from '../lib/reviews.js'
import { quote } from '../lib/export.js'
import './opportunity.css'

const number = (n, d = 1) =>
  Number.isFinite(n) ? n.toLocaleString('ko-KR', { maximumFractionDigits: d }) : '—'
const percent = (n) => (Number.isFinite(n) ? number(n) + '%' : '—')
const signed = (n) => (Number.isFinite(n) ? (n > 0 ? '+' : '') + number(n, 2) : '—')
const axis = {
  mechanics: '플레이',
  themes: '소재',
  modes: '진행',
  feelings: '감정',
  monetization: '수익화',
}
const signals = {
  lead: '우선 검토',
  narrow: '상위 집중',
  flat: '증가 없음',
  watch: '관찰 중',
  other: '추가 검토',
  overlap: '표본 중복',
}
const external = { target: '_blank', rel: 'noreferrer' }
const appLink = (m, id) =>
  m.store === 'apple'
    ? 'https://apps.apple.com/' + m.country.toLowerCase() + '/app/id' + encodeURIComponent(id)
    : playUrl(id, { country: m.country, language: regions[m.country][1] })
const title = (g) => g.name + (g.derived ? ' · 자동' : '')
const ads = { yes: '활성 광고 확인', no: '검색 결과 없음', unknown: '미확인' }
function selectBox(label, options, value, change) {
  return (
    <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
      {Object.entries(options).map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </select>
  )
}
function exportCsv(m, day, tab, rows, notes) {
  const data =
    tab === 0
      ? [
          [
            '장르',
            '판정',
            '기회 점수',
            '수요 백분위',
            '경쟁',
            '유효일',
            '7일 비교작',
            '7일 평가 증가',
            '7일 일평균 중앙값',
            '상위 2작 비중(%)',
            '나머지 증가',
            '7일 가속',
            '28일 가속',
            '최근 출시 확인',
            '리뷰',
            '가장 큰 저평점 초과 주제',
            '유사 Play 국가',
            '보류 사유',
          ],
          ...rows.map((g) => [
            title(g),
            signals[g.signal],
            g.score,
            g.percentile,
            g.competition,
            g.ratedDays,
            g.week?.matched,
            g.week?.total,
            g.week?.perDay,
            g.week?.top2,
            g.week?.tail,
            g.acceleration7?.delta,
            g.acceleration28?.delta,
            g.releaseKnown ? g.newCount : null,
            g.review.count,
            themes[g.review.items.find((t) => t.repeated)?.key]?.[0],
            g.similar?.join('/'),
            g.reasons.join(' · '),
          ]),
        ]
      : [
          [
            '차트일',
            '순위',
            '게임',
            '개발사',
            'ID',
            '순위 상승',
            '진입',
            '연속 관측',
            '관련작 포함',
            '플레이',
            '검색어 후보',
            '출시일',
            '광고 조사',
            '확인일',
            '주소',
          ],
          ...rows.map((g) => [
            m.opportunity.dates[0],
            g.rank,
            g.title,
            g.developer,
            g.id,
            g.change,
            g.movement === 'entry' ? '진입' : '',
            g.streak,
            g.covered ? '포함' : '표본 밖',
            g.tags.mechanics?.join('/'),
            g.terms.join('/'),
            g.released,
            ads[notes[g.id]?.state || 'unknown'],
            notes[g.id]?.date,
            appLink(m, g.id),
          ]),
        ]
  const body = data
    .map((r, i) =>
      [...(i ? [day, m.country, m.store] : ['보고일', '국가', '스토어']), ...r]
        .map(quote)
        .join(','),
    )
    .join('\r\n')
  const url = URL.createObjectURL(new Blob(['\ufeff', body], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download =
    'Scout-' +
    (tab ? 'Chart' : 'Opportunity') +
    '-' +
    m.country +
    '-' +
    m.store +
    '-' +
    day +
    '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

function GameTags({ tags }) {
  return (
    <div className="op-tags">
      {Object.entries(axis).map(([k, n]) =>
        tags?.[k]?.length ? (
          <div key={k}>
            <span>{n}</span>
            {tags[k].join(' · ')}
          </div>
        ) : null,
      )}
    </div>
  )
}
function Detail({ g, m, onOpen }) {
  const { week: w, month, review } = g
  const apps = m.opportunity.apps.filter((a) => g.ids.includes(a.id))
  const change = (id) => w?.changes.find((t) => t.id === id)?.delta
  const rows = apps.sort((a, b) => (change(b.id) ?? -1) - (change(a.id) ?? -1))
  const risk = g.signal === 'watch' || g.signal === 'narrow'
  const first = w?.changes[0]?.delta || 0,
    second = w?.changes[1]?.delta || 0
  const copy = {
    watch: g.reasons.join(' · '),
    narrow: '상위 두 작품에 증가세가 몰렸어요. 나머지 작품은 합계 ' + signed(w?.tail) + '건입니다.',
    flat: '비교할 수 있는 작품의 누적 평가 수가 늘지 않았어요.',
    lead:
      '수요 백분위 ' +
      g.percentile +
      ' · 경쟁 ' +
      g.competition +
      '점. 비교작 중 ' +
      percent(g.breadth) +
      '가 지속적으로 성장했어요.',
    other:
      g.competition > 60
        ? '기존 경쟁작의 평가 규모와 제목 일치율을 반영한 경쟁 점수가 60점을 넘었어요.'
        : '성장이 여러 게임에 걸쳐 지속되는지 더 살펴보세요.',
    overlap: g.duplicate + '와 표본이 겹쳐 우선 검토에서 한 번만 집계했어요.',
  }
  return (
    <>
      <div className="op-detail-head">
        <Gamepad2 size={25} />
        <h2>{g.name}</h2>
        <small>{g.derived ? '자동 분류' : '기본 장르'}</small>
      </div>
      <div className={'op-callout' + (risk ? ' warn' : '')}>
        <Target size={19} />
        <span>
          <b>{signals[g.signal]}</b>　{copy[g.signal]}
        </span>
      </div>
      <div className="op-section-title">
        <h3>7일 평가 증가분</h3>
        <strong>
          {signed(w?.total)}
          {w ? '건' : ''}
        </strong>
      </div>
      {w?.total > 0 && w?.top2 != null ? (
        <>
          <div
            className="op-stack"
            role="img"
            aria-label={'증가량 1위 ' + first + '건, 2위 ' + second + '건, 그 외 ' + w.tail + '건'}
          >
            {[first, second, w.tail].map((n, i) => (
              <div key={i} style={{ width: (100 * n) / w.total + '%' }}>
                {n / w.total >= 0.21
                  ? ['1위 ', '2위 ', '기타 '][i] + number((n / w.total) * 100, 1) + '%'
                  : ''}
              </div>
            ))}
          </div>
          <div className="op-space">
            <span>
              상위 2작 <b>{percent(w.top2)}</b>
            </span>
            <span>나머지 {number(w.tail)}건</span>
          </div>
        </>
      ) : (
        <p className="op-text">
          {w
            ? '증가가 없거나 비교작이 3개보다 적습니다.'
            : '7일 전과 비교할 수 있는 공통 표본이 없습니다.'}
        </p>
      )}
      <div className="op-space">
        <span>
          관련작 {apps.length}개 · 비교 {w?.matched ?? '—'}개
        </span>
        <span>유효 점수 {g.ratedDays}/7일</span>
      </div>
      {w && !w.valid && (
        <p className="op-caution">일부 수집 또는 비교작 부족으로 증가량은 참고용입니다.</p>
      )}
      <h3>경쟁작별 증가량</h3>
      <div className="op-apps">
        {rows.map((r) => (
          <div key={r.id}>
            <a href={appLink(m, r.id)} {...external}>
              {r.title} <ArrowUpRight size={14} />
            </a>
            <b>{signed(change(r.id))}</b>
          </div>
        ))}
      </div>
      <details className="op-sub">
        <summary>출시일과 게임별 분류</summary>
        {rows.map((a) => (
          <div key={a.id}>
            <strong>{a.title}</strong>
            <p>
              출시 {a.released || '미확인'} · 보관 기록 첫 관측 {a.firstSeen || '—'}
            </p>
            <GameTags tags={a.tags} />
          </div>
        ))}
      </details>
      <h3>저평점 리뷰의 주요 언급</h3>
      <p className="op-text">
        리뷰 {review.count}건 · 1~2점 {review.low}건 · 작품 {review.apps}개
      </p>
      {review.items.slice(0, 4).map((t) => (
        <details className="op-review" key={t.key}>
          <summary>
            {themes[t.key]?.[0]} · {t.apps}작 {t.low}건　{percent(t.rate)}{' '}
            <small>시장 {percent(t.norm)}</small>
          </summary>
          <p>{themes[t.key]?.[1]}</p>
          <p>
            {apps
              .filter((a) => a.low.includes(t.key))
              .map((a) => a.title)
              .join(' · ')}
          </p>
        </details>
      ))}
      {!review.items.length && (
        <p className="op-text">
          {review.count
            ? '낮은 별점에서 확인된 주제가 없습니다.'
            : '리뷰가 확보되지 않아 판단을 보류합니다.'}
        </p>
      )}
      <p className="op-text">
        같은 시장 리뷰 {number(m.opportunity.reviewBase)}건과 비교한 저평점 언급 비율입니다.
        언급만으로 별점의 원인을 확정할 수 없습니다.
      </p>
      <h3>성장과 표본</h3>
      {[
        ['7일 평가 증가율', percent(w?.changePct)],
        ['일평균 평가 증가 중앙값', number(w?.perDay, 2)],
        [
          '7일 / 28일 가속도',
          signed(g.acceleration7?.delta) + ' / ' + signed(g.acceleration28?.delta),
        ],
        ['28일 평가 증가', signed(month?.total)],
        ['기존 수요 / 일평균', number(g.legacy) + ' / ' + number(g.perDay, 2)],
        [
          '최근 30일 출시',
          g.releaseKnown ? g.newCount + '개 · 날짜 확인 ' + g.releaseKnown + '작' : '미확인',
        ],
        ['차트에 든 작품', g.chartHits == null ? '미관측' : g.chartHits + '개'],
      ].map(([k, v]) => (
        <div key={k} className="op-space">
          <span>{k}</span>
          <b>{v}</b>
        </div>
      ))}
      {g.overlap && (
        <p className="op-text">
          가장 많이 겹치는 장르　{title(g.overlap)} · {g.overlap.common}작 (
          {percent(g.overlap.share)})
        </p>
      )}
      {g.similar && (
        <p className="op-caution">
          Play 평가 수가 {g.similar.join(' · ')}와 유사합니다. 독립적인 현지 수요로 합산하지 마세요.
        </p>
      )}
      <button className="op-action" onClick={() => onOpen(g.key)}>
        기존 장르 분석 열기 <ChevronRight size={16} />
      </button>
    </>
  )
}
function ChartDetail({ g, m, notes, save }) {
  const note = notes[g.id]
  const query = new URLSearchParams({
    active_status: 'active',
    ad_type: 'all',
    country: m.country,
    q: g.title,
    search_type: 'keyword_unordered',
  })
  const state = note?.state || 'unknown'
  return (
    <>
      <div className="op-detail-head">
        <h2>{g.title}</h2>
        <a {...external} href={appLink(m, g.id)}>
          스토어 <ExternalLink size={15} />
        </a>
      </div>
      <p className="op-text">
        {g.developer || '개발사 미확인'} · 출시 {g.released || '미확인'}
      </p>
      <div className="op-callout">
        <TrendingUp size={19} />
        <span>
          {g.rank}위 · {g.streak}회 연속 관측　{g.countries.join(' · ')}
        </span>
      </div>
      <h3>최근 차트 순위</h3>
      <div className="op-ranks">
        {m.opportunity.dates
          .slice(0, 6)
          .map((d, i) => ({ d, r: g.ranks[i] }))
          .reverse()
          .map(({ d, r }) => (
            <div key={d}>
              <div className="op-rank-bar">
                <b>{r == null ? '누락' : r === 0 ? '밖' : r + '위'}</b>
                <i style={{ height: r ? (26 - r) * 2.4 : 0 }} />
              </div>
              <small>{d.slice(5).replace('-', '.')}</small>
            </div>
          ))}
      </div>
      <p className="op-text">
        밖은 검증된 25위 밖, 누락은 차트 미확인입니다. 진입은 출시일과 별개입니다.
      </p>
      <h3>수집 범위와 분류</h3>
      <p className="op-text">
        {g.covered ? g.genres.join(' · ') + '에서 관측' : '해당 시장의 관련작 표본 밖입니다.'}
      </p>
      <GameTags tags={g.tags} />
      <h3>검색어 후보</h3>
      <div className="op-pills">
        {g.terms.map((term) => {
          const hosted = import.meta.env.MODE === 'standalone'
          const params = new URLSearchParams({
            tools: '1',
            country: m.country,
            store: m.store,
            q: term,
            packages: m.store === 'google' ? g.id : '',
          })
          const dest =
            m.store === 'apple'
              ? 'https://apps.apple.com/' +
                m.country.toLowerCase() +
                '/search?term=' +
                encodeURIComponent(term)
              : 'https://play.google.com/store/search?c=apps&gl=' +
                m.country +
                '&q=' +
                encodeURIComponent(term)
          return (
            <a key={term} href={hosted ? dest : '?' + params} {...external}>
              {term} <ArrowUpRight size={14} />
            </a>
          )
        })}
      </div>
      <p className="op-text">
        {import.meta.env.MODE === 'standalone'
          ? '스토어에서 검색합니다.'
          : '키워드 수집 도구에 검색어를 채웁니다.'}{' '}
        제목과 소개에서 찾은 규칙 기반 후보입니다.
      </p>
      <h3>이 게임의 광고 집행 조사</h3>
      <div className="op-space">
        <a href={'https://www.facebook.com/ads/library/?' + query} {...external}>
          Meta 광고 라이브러리 <ExternalLink size={14} />
        </a>
        <a href={'https://adstransparency.google.com/?region=' + m.country} {...external}>
          Google <ExternalLink size={14} />
        </a>
      </div>
      <div className="op-note">
        {selectBox('광고 조사 결과', ads, state, (s) => save(g.id, s))}
        <small>{note?.date && note.date + ' 기록'}</small>
      </div>
      <p className="op-text">
        게임명과 개발사를 대조한 뒤 직접 기록하세요. 검색 결과가 없어도 광고를 집행하지 않았다고
        단정할 수 없습니다. 이 브라우저에만 저장하며 점수에 반영하지 않습니다.
      </p>
    </>
  )
}
function Validation({ reports }) {
  const [day, setDay] = useState(''),
    [n, setN] = useState('14')
  const r = reports.find((x) => x.date === day) || reports.at(-1)
  if (!r) return <p className="op-empty">점수를 계산할 수 있는 첫 표본을 기다리고 있습니다.</p>
  const v = r.results[n === '14' ? 0 : 1]
  return (
    <div className="box op-valid">
      <div className="op-head">
        <h2>추천 후 결과</h2>
        {selectBox(
          '추천 기준일',
          Object.fromEntries(reports.map((t) => [t.date, t.date])),
          r.date,
          setDay,
        )}
        {selectBox('검증 기간', { 14: '14일 후', 28: '28일 후' }, n, setN)}
      </div>
      <div className="op-callout">
        <CalendarDays size={20} />
        <span>
          {r.date}에 저장한 {r.eligible}개 장르 중 우선 검토 {r.selected}개 · {r.version} · {v.end}{' '}
          평가
        </span>
      </div>
      {v.pending ? (
        <p className="op-empty">
          아직 검증일이 되지 않았습니다. 해당 날짜의 수집이 끝나면 아래 후보의 결과를 확인할 수
          있습니다.
        </p>
      ) : (
        <div className="op-comparison">
          {[true, false].map((pick) => {
            const list = v.rows.filter((a) => a.include === pick),
              chart = list.filter((a) => a.entrants != null),
              tail = list.filter((a) => a.tailDaily != null)
            return (
              <div key={String(pick)}>
                <h3>
                  {pick ? '우선 검토' : '나머지 비교군'} · {list.length}개
                </h3>
                <p>
                  차트 신규 진입작이 있는 장르　
                  {chart.length
                    ? chart.filter((a) => a.entrants > 0).length + '/' + chart.length
                    : '자료 없음'}
                </p>
                <p>
                  상위 두 작품을 뺀 일평균 평가 증가　
                  {tail.length
                    ? number(tail.reduce((a, x) => a + x.tailDaily, 0) / tail.length, 2) +
                      '건 (' +
                      tail.length +
                      '개 장르)'
                    : '자료 없음'}
                </p>
              </div>
            )
          })}
        </div>
      )}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>장르</th>
              <th>당시 판정</th>
              <th>점수</th>
              <th>차트 진입작</th>
              <th>나머지 일평균</th>
            </tr>
          </thead>
          <tbody>
            {(v.pending ? r.entries : v.rows).map((x, i) => (
              <tr key={i}>
                <td>
                  {x.name}
                  {x.key && JSON.parse(x.key)[0].startsWith('niche_') ? ' · 자동' : ''}
                </td>
                <td>{x.include ? '우선 검토' : '비교군'}</td>
                <td>{x.score}</td>
                <td>{number(x.entrants)}</td>
                <td>{number(x.tailDaily, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="op-text">
        매주 당시의 비교 작품과 점수를 고정합니다. 시작일 상위 두 작품을 뺀 공통 게임의 일평균
        증가량 중앙값을 구하고, 각 비교군에서는 그 값을 평균냅니다. 진입은 두 기준일 이전 9일 이내
        확인한 차트끼리 비교합니다. 비교할 수 없는 표본은 집계에서 제외합니다.
      </p>
    </div>
  )
}

function Criteria() {
  return (
    <details className="op-guide box">
      <summary>시장 기회 점수와 판정 기준</summary>
      <p>
        같은 국가·스토어·수집 방식에서 7일 전과 오늘 모두 확인한 게임의 누적 평가 수를 비교합니다.
        출시일은 스토어에서 제공한 경우만 표시하며 과거 상세 정보가 없는 기록은 제목과 차트 단서를
        사용합니다. 중간에 수치가 감소한 게임은 제외합니다. 일평균은 게임별 7일 증가량을 7로 나눈
        값의 중앙값이며, 백분위는 동점에 평균 순위를 적용합니다. 성장이 없으면 0입니다.
      </p>
      <p>
        관련작 5개, 점수 유효일 5일, 공통 게임 3개 및 60% 이상을 요구합니다. 관측된 구간에 일부
        수집이 있거나 조건이 바뀌면 점수를 보류합니다. 7일과 28일 가속도는 직전 같은 기간과 공통인
        앱을 비교한 일평균 증가량 차이입니다. —는 비교 근거가 부족한 값입니다.
      </p>
      <p>
        탐색 점수는 수요 백분위 40%, 경쟁 점수의 반대값 20%, 상위 두 작품 외 성장 비중 15%, 지속
        성장 비율 15%, 저평점 언급 신호 10%의 가중합입니다. 총증가가 0이면 0점입니다. 저평점 신호는
        8건 이상 리뷰에서 2작 이상에 반복된 주제 중 시장 대비 초과 폭이 가장 큰 항목을 반영하고 20건
        미만은 비례 축소합니다.
      </p>
      <p>
        우선 검토는 점수 55 이상, 백분위 50 이상, 경쟁 60 이하, 지속 성장 60% 이상이면서 상위 두
        작품 비중이 85% 미만인 후보입니다. 작은 표본의 80% 이상을 공유하는 후보는 상위 점수 하나를
        셉니다. 실제 설치량·검색량·매출·성공 확률은 알 수 없습니다.
      </p>
    </details>
  )
}
export default function Opportunity(props) {
  if (!props.market.opportunity)
    return (
      <p className="notice">
        이 집계는 시장 기회 분석 추가 전 버전입니다. 새 배치로 갱신하거나 로컬에서 npm run
        rebuild:dashboard를 실행하세요.
      </p>
    )
  return <Explorer {...props} />
}
function Explorer({ market: m, asOf, onOpen, markets, onMarket }) {
  const o = m.opportunity
  const [tab, setTab] = useState(0),
    [query, setQuery] = useState(''),
    [filter, setFilter] = useState('all'),
    [sort, setSort] = useState('score')
  const [selected, setSelected] = useState(''),
    detail = useRef(null)
  const key = 'scout-research-1-' + m.country + '-' + m.store
  const [prefs, setPrefs] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(key)) || {}
    } catch {
      return {}
    }
  })
  const [warning, setWarning] = useState(false)
  useEffect(() => {
    try {
      setPrefs(JSON.parse(localStorage.getItem(key)) || {})
    } catch {
      setPrefs({})
    }
    setWarning(false)
  }, [key])
  const notes = prefs.ads || {},
    saved = prefs.saved || []
  function update(next) {
    setPrefs(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      setWarning(true)
    }
  }
  function note(id, state) {
    update({
      ...prefs,
      ads: {
        ...notes,
        [id]: { state, date: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }) },
      },
    })
  }
  const chart = tab === 1
  const ids = (x) => (chart ? 'game-' + x.id : 'genre-' + x.key)
  const items = chart ? o.games : o.groups
  const options = chart
    ? {
        all: '전체 순위',
        outside: '표본 밖',
        entry: '25위 진입',
        climb: '5계단 이상 상승',
        stay: '4회 이상 유지',
        single: '한 국가만 진입',
        new: '30일 내 출시',
        paid: '활성 광고 확인',
        star: '저장한 게임',
      }
    : {
        all: '전체 장르',
        lead: '우선 검토',
        gap: '저평점 반복',
        low: '경쟁 55 이하',
        narrow: '상위 집중',
        enough: '5일·5작 충족',
        fresh: '30일 내 신작 포함',
        watch: '관찰 중',
        star: '저장한 장르',
      }
  const order = chart
    ? { rank: '현재 순위', change: '상승 폭', streak: '유지 횟수', countries: '진입국 수' }
    : {
        score: '기회 점수순',
        pct: '수요 백분위순',
        growth: '평가 증가순',
        competition: '낮은 경쟁순',
        tail: '상위 2작 외 증가순',
        speed: '가속도순',
        lift: '저평점 초과순',
      }
  function matches(x) {
    if (filter === 'star' && !saved.includes(ids(x))) return false
    const q = query.trim().toLowerCase()
    if (chart) {
      if (
        ![x.title, x.developer, x.id, ...x.terms, ...Object.values(x.tags).flat()]
          .join(' ')
          .toLowerCase()
          .includes(q)
      )
        return false
      return (
        {
          outside: !x.covered,
          entry: x.movement === 'entry',
          climb: x.movement === 'climb',
          stay: x.streak >= 4,
          single: x.countries.length === 1,
          new: !!x.released && Date.parse(asOf) - Date.parse(x.released) < 30 * 86400000,
          paid: notes[x.id]?.state === 'yes',
        }[filter] ?? true
      )
    }
    if (
      q &&
      ![
        x.name,
        ...x.queries,
        ...o.apps.filter((a) => x.ids.includes(a.id)).map((a) => a.title),
        ...x.review.items.map((t) => themes[t.key]?.[0]),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q)
    )
      return false
    return (
      {
        lead: x.signal === 'lead',
        narrow: x.signal === 'narrow',
        low: x.competition != null && x.competition <= 55,
        gap: x.review.items.some((t) => t.repeated),
        watch: x.signal === 'watch',
        enough: x.score != null,
        fresh: x.newCount > 0,
      }[filter] ?? true
    )
  }
  function rank(x) {
    const n = chart
      ? { rank: -x.rank, change: x.change, streak: x.streak, countries: x.countries.length }[sort]
      : {
          score: x.score,
          pct: x.percentile,
          growth: x.week?.total,
          competition: x.competition == null ? null : -x.competition,
          tail: x.week?.tail,
          speed: x.acceleration7?.delta,
          lift: x.review.items.find((t) => t.repeated)?.lift,
        }[sort]
    return n ?? -Infinity
  }
  const exact = (x) =>
    Number((chart ? x.title : x.name).toLowerCase() === query.trim().toLowerCase())
  const rows = items.filter(matches).sort((a, b) => exact(b) - exact(a) || rank(b) - rank(a))
  const chosen = rows.find((x) => ids(x) === selected) || rows[0]
  function go(i, f = 'all') {
    setTab(i)
    setFilter(f)
    setQuery('')
    setSelected('')
    setSort(i === 1 ? 'rank' : 'score')
  }
  function choose(id) {
    setSelected(id)
    if (window.innerWidth < 970)
      requestAnimationFrame(() => {
        detail.current?.focus({ preventScroll: true })
        detail.current?.scrollIntoView({ block: 'start' })
      })
  }
  const pins = chosen && saved.includes(ids(chosen))
  const reports = o.validation.reports.map((v, i) => ({
    ...v,
    entries: o.validation.archive[i].entries,
  }))
  const outside = o.games.filter((x) => !x.covered).length
  return (
    <div className="op">
      <div className="op-summary box">
        {[
          [
            ChartColumn,
            '우선 검토 장르',
            o.groups.filter((g) => g.signal === 'lead').length,
            '점수 산출 ' + o.groups.filter((g) => g.score != null).length + '개',
            0,
            'lead',
          ],
          [
            MessageSquareText,
            '저평점 반복 장르',
            o.groups.filter((g) => g.review.items.some((t) => t.repeated)).length,
            '2개 이상 작품에서 확인',
            0,
            'gap',
          ],
          [
            Telescope,
            '미포착 차트 게임',
            o.games.length ? outside : null,
            o.dates.length ? o.dates[0] + ' · TOP 25' : '현지 차트 미확인',
            1,
            'outside',
          ],
        ].map(([Icon, label, n, caption, i, f]) => (
          <button key={label} onClick={() => go(i, f)}>
            <Icon size={24} />
            <span>
              {label}
              <strong>
                {number(n)}
                {n != null && <small>개</small>}
              </strong>
            </span>
            <small>{caption}</small>
            <ChevronRight size={16} />
          </button>
        ))}
      </div>
      <div className="op-tabs">
        {[Search, TrendingUp, NotebookTabs, Earth].map((Icon, i) => (
          <button key={i} aria-pressed={tab === i} onClick={() => go(i)}>
            <Icon size={18} />
            {['기회 탐색', '차트 추적', '검증 기록', '시장 비교'][i]}
          </button>
        ))}
      </div>
      {warning && (
        <p role="status" className="notice">
          브라우저 저장소를 사용할 수 없어 현재 화면에서만 변경됩니다.
        </p>
      )}
      {tab === 3 ? (
        <Across
          markets={markets}
          onPick={(market, g) => {
            onMarket(market.country, market.store)
            go(0, 'all')
            setQuery(g.name)
            setSelected(g.key)
          }}
        />
      ) : tab === 2 ? (
        <Validation reports={reports} />
      ) : (
        <>
          <div className="op-columns">
            <section className="box op-left" aria-label={chart ? '순위 목록' : '장르 목록'}>
              <div className="op-head">
                <h2>
                  {chart ? '무료 게임' : '장르 목록'}{' '}
                  <small aria-live="polite">{rows.length}</small>
                </h2>
                {selectBox('표시 조건', options, filter, setFilter)}
                {selectBox('정렬 기준', order, sort, setSort)}
              </div>
              <div className="op-search">
                <label className="finder">
                  <Search size={17} />
                  <input
                    type="search"
                    aria-label="기회 검색"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value)
                      setSelected('')
                    }}
                    placeholder={
                      chart ? '게임, 개발사, 플레이 방식 검색' : '장르, 게임명, 리뷰 주제 검색'
                    }
                  />
                </label>
                <button
                  className="icon-btn"
                  aria-label="필터 결과 CSV 저장"
                  title="CSV 저장"
                  disabled={!rows.length}
                  onClick={() => exportCsv(m, asOf, tab, rows, notes)}
                >
                  <Download size={17} />
                </button>
              </div>
              {chart && o.dates.length > 0 && (
                <p className="op-text">
                  무료 차트 {o.dates[1] || '이전 자료 없음'} → {o.dates[0]}
                </p>
              )}
              {!rows.length ? (
                <div className="op-empty">
                  {!items.length
                    ? chart
                      ? '검증된 현지 무료 차트가 없습니다.'
                      : '기준일에 수집한 장르가 없습니다.'
                    : '조건에 맞는 결과가 없습니다.'}
                  {items.length > 0 && (
                    <button className="op-action" onClick={() => go(tab)}>
                      필터 초기화
                    </button>
                  )}
                </div>
              ) : (
                <div
                  key={tab + filter + sort + query}
                  className={'op-list' + (chart ? ' charts-list' : '')}
                >
                  <div className="op-line op-label">
                    {(chart
                      ? ['순위', '게임', '변동', '연속', '관련작']
                      : ['#', '장르', '기회 점수', '수요 백분위', '경쟁']
                    ).map((t) => (
                      <span key={t}>{t}</span>
                    ))}
                  </div>
                  {rows.map((x, i) => (
                    <button
                      key={ids(x)}
                      className="op-line"
                      aria-pressed={chosen === x}
                      onClick={() => choose(ids(x))}
                    >
                      <span>{chart ? x.rank : i + 1}</span>
                      <span className="op-name">
                        {chart ? x.title : x.name}
                        {saved.includes(ids(x)) && <Bookmark size={13} fill="currentColor" />}
                        <small>
                          {chart
                            ? x.tags.mechanics?.slice(0, 2).join(' · ') || '분류 미확인'
                            : (x.derived ? '자동 · ' : '') + signals[x.signal]}
                        </small>
                      </span>
                      {chart ? (
                        <>
                          <b className={x.change < 0 ? 'op-neg' : 'op-positive'}>
                            {x.movement === 'entry' ? '진입' : signed(x.change)}
                          </b>
                          <span>{x.streak}회</span>
                          <span>{x.covered ? '포함' : '밖'}</span>
                        </>
                      ) : (
                        <>
                          <span className="op-meter">
                            <i>
                              <u style={{ width: (x.score ?? 0) + '%' }} />
                            </i>
                            <b>{number(x.score)}</b>
                          </span>
                          <span className="op-positive">{number(x.percentile)}</span>
                          <span>{number(x.competition)}</span>
                        </>
                      )}
                    </button>
                  ))}
                </div>
              )}
              <p className="op-text">
                {chart
                  ? '순위는 무료 게임 차트 기준입니다. 표본 밖은 같은 국가·스토어의 관련작에 없는 게임입니다.'
                  : '백분위는 같은 시장 안에서 평가 증가 속도가 빠를수록 높습니다. 경쟁 점수는 낮을수록 유리합니다.'}
              </p>
            </section>
            {chosen && (
              <section
                ref={detail}
                tabIndex="-1"
                className="box op-detail"
                aria-label="선택한 항목 상세"
              >
                <button
                  className="op-pin icon-btn"
                  title={pins ? '저장 해제' : '브라우저에 저장'}
                  aria-label="관심 항목 저장"
                  aria-pressed={!!pins}
                  onClick={() =>
                    update({
                      ...prefs,
                      saved: pins
                        ? saved.filter((s) => s !== ids(chosen))
                        : [...saved, ids(chosen)],
                    })
                  }
                >
                  <Bookmark size={19} fill={pins ? 'currentColor' : 'none'} />
                </button>
                {chart ? (
                  <ChartDetail g={chosen} m={m} notes={notes} save={note} />
                ) : (
                  <Detail g={chosen} m={m} onOpen={onOpen} />
                )}
              </section>
            )}
          </div>
        </>
      )}
      <Criteria />
    </div>
  )
}

function Across({ markets, onPick }) {
  const [term, setTerm] = useState(''),
    [filter, setFilter] = useState('lead'),
    [store, setStore] = useState('')
  const rows = markets
    .filter((m) => !store || m.store === store)
    .flatMap((m) =>
      (m.opportunity?.groups || [])
        .filter(
          (g) =>
            g.name.includes(term.trim()) &&
            {
              lead: g.signal === 'lead',
              gap: g.review.items.some((t) => t.repeated) && g.score != null,
              low: g.score != null && g.competition <= 55,
              scored: g.score != null,
            }[filter],
        )
        .map((g) => ({ m, g })),
    )
  rows.sort(
    (a, b) =>
      a.g.name.localeCompare(b.g.name, 'ko') ||
      a.m.store.localeCompare(b.m.store) ||
      a.m.country.localeCompare(b.m.country),
  )
  return (
    <section className="box op-valid">
      <div className="op-head">
        <h2>
          국가별 후보 <small>{rows.length}</small>
        </h2>
        <label className="finder">
          <Search size={16} />
          <input
            type="search"
            aria-label="비교 장르 검색"
            placeholder="장르로 좁히기"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
        </label>
        {selectBox(
          '비교 스토어',
          { '': '전체 스토어', apple: 'App Store', google: 'Google Play' },
          store,
          setStore,
        )}
        {selectBox(
          '시장 비교 조건',
          { lead: '우선 검토', gap: '저평점 반복', low: '경쟁 55 이하', scored: '점수 산출 전체' },
          filter,
          setFilter,
        )}
      </div>
      <p className="op-text">
        전체 국가에서 같은 장르를 나란히 봅니다. 장르명을 누르면 해당 시장의 근거가 열립니다.
        백분위는 각 시장 안에서만 비교하세요. 중국 Play와 국가 간 유사한 평가 수는 현지 수요 판단에
        주의하세요.
      </p>
      {!rows.length ? (
        <p className="op-empty">선택한 조건에 맞는 장르가 없습니다.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>장르</th>
                <th>국가</th>
                <th>스토어</th>
                <th>수요 백분위</th>
                <th>경쟁</th>
                <th>상위 2작</th>
                <th>공통 게임</th>
                <th>저평점 반복 주제</th>
                <th>유사 Play</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ m, g }) => (
                <tr key={m.country + m.store + g.key}>
                  <td>
                    <button className="op-positive" onClick={() => onPick(m, g)}>
                      {title(g)}
                      <ChevronRight size={14} />
                    </button>
                  </td>
                  <td>{regions[m.country][0]}</td>
                  <td>{m.store === 'apple' ? 'App Store' : 'Google Play'}</td>
                  <td>{g.percentile}</td>
                  <td>{g.competition}</td>
                  <td>{percent(g.week?.top2)}</td>
                  <td>{g.week?.matched}</td>
                  <td>{themes[g.review.items.find((t) => t.repeated)?.key]?.[0] || '—'}</td>
                  <td>{g.similar?.join(' · ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
