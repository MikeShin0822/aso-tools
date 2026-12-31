import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity,
  AlertCircle,
  ArrowDownUp,
  Bug,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronDown,
  CircleDot,
  CircleHelp,
  Coins,
  Crown,
  Download,
  Dumbbell,
  ExternalLink,
  Flag,
  Footprints,
  Gamepad2,
  Gauge,
  Goal,
  Layers,
  MessageCircle,
  Puzzle,
  RefreshCw,
  Search,
  Settings2,
  Shield,
  Star,
  Store,
  Swords,
  Trophy,
  Volleyball,
  Waves,
  X,
} from 'lucide-react'
import { regions, markets, playUrl } from '../lib/catalog.js'
import { themes } from '../lib/reviews.js'
import './dashboard.css'
import Opportunity from './Opportunity.jsx'

const hosted = import.meta.env.MODE === 'standalone'
const repo = 'https://github.com/MikeShin0822/aso-tools'
const raw =
  'https://raw.githubusercontent.com/MikeShin0822/aso-tools/refs/heads/scout-data/dashboard.json'
const localBatch = !hosted && new URLSearchParams(location.search).get('source') === 'batch'
const url = hosted ? raw : '/api/dashboard' + (localBatch ? '?source=batch' : '')
const tabs = ['대시보드', '장르 분석', '리뷰 분석', '수집 현황', '시장 기회']
const titles = ['시장 대시보드', ...tabs.slice(1)]
const periods = { 1: '일간', 7: '주간', 30: '월간' }
const icons = {
  surfing: Waves,
  boxing: Dumbbell,
  parkour: Footprints,
  football: Goal,
  basketball: Volleyball,
  puzzle: Puzzle,
  golf: Flag,
  racing: Gauge,
  strategy: Crown,
  tennis: CircleDot,
  niche_runner: Footprints,
  niche_defense: Shield,
  niche_fighting: Swords,
  niche_block: Puzzle,
  niche_idle: Activity,
}
const verdicts = { wait: '관찰 중', pick: '추천', skip: '기준 밖' }
const metricNames = {
  competition: '경쟁 강도',
  rating: '평점 중앙값',
  games: '관측 게임',
  samples: '리뷰 표본',
  demand: '수요',
  lowPct: '낮은 별점 비율',
}
const fmt = (value, digits = 1) =>
  value == null ? '—' : value.toLocaleString('ko-KR', { maximumFractionDigits: digits })
const pct = (n, total) => (total ? ((n * 100) / total).toFixed(1) + '%' : '—')
const flag = (code) => String.fromCodePoint(...[...code].map((c) => c.charCodeAt(0) + 127397))
const dayLabel = (d) => d.replaceAll('-', '. ') + '.'
const clock = (s) => new Date(s).toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16)
const genreIcon = (topic) =>
  React.createElement(icons[topic] || Gamepad2, { size: 21, strokeWidth: 1.8, 'aria-hidden': true })
function Choice({ label, value, change, options, children }) {
  return (
    <label className="pick-select">
      {children}
      <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
        {options.map(([v, l]) => (
          <option value={v} key={v}>
            {l}
          </option>
        ))}
      </select>
      <ChevronDown size={17} />
    </label>
  )
}

function useData() {
  const [data, setData] = useState(() => {
      const embedded = hosted && document.getElementById('report-data')
      return embedded ? JSON.parse(embedded.textContent) : null
    }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const lock = useRef(false),
    last = useRef(0)
  async function load() {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    try {
      const res = await fetch(url, {
        cache: 'no-store',
        signal: AbortSignal.timeout(18000),
        credentials: 'omit',
      })
      if (!res.ok) throw Error()
      const result = await res.json()
      if (result?.schema !== 1 || !result.markets?.length || !result.asOf) throw Error()
      setData((prev) => {
        if (prev?.updatedAt > result.updatedAt) return prev
        if (
          prev?.updatedAt === result.updatedAt &&
          prev?.markets?.[0]?.opportunity &&
          !result.markets[0].opportunity
        )
          return prev
        // Retain a local reanalysis while the daily branch still has v1 for the same snapshot.
        if (
          prev?.updatedAt === result.updatedAt &&
          prev?.rules?.version === 'discovery-2' &&
          result.rules?.version === 'discovery-1'
        )
          return prev
        return result
      })
      setError('')
      last.current = Date.now()
    } catch {
      setError(
        localBatch
          ? '로컬 배치 보고서를 확인할 수 없습니다.'
          : '최신 수집 결과를 불러오지 못했습니다.',
      )
      if (hosted && !last.current && !document.getElementById('report-data')) {
        try {
          const backup = await (await fetch('./snapshot.json')).json()
          if (backup.schema === 1) setData(backup)
        } catch {}
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  useEffect(() => {
    load()
    const check = () => {
      if (document.visibilityState === 'visible' && Date.now() - last.current > 5 * 60000) load()
    }
    const timer = setInterval(check, 6 * 60000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('online', check)
    }
  }, [])
  return { data, busy, error, load }
}
function StatCards({ stats: s, span, market }) {
  const cards = [
    [
      Gamepad2,
      '관측 게임',
      'games',
      '개',
      regions[market.country][0] + ' ' + markets[market.store] + ' · 중복 제외',
    ],
    [
      Layers,
      '분석 장르',
      'genres',
      '개',
      '기본 ' + (s.genres - s.niches) + '개 · 자동 발굴 ' + s.niches + '개',
    ],
    [Trophy, '경쟁 중앙값', 'competition', ' / 100', '관련 게임이 충분한 장르 기준'],
    [MessageCircle, '리뷰 표본', 'samples', '건', s.reviews.apps + '개 게임의 최신 공개 표본'],
  ]
  return (
    <section className="stats" aria-label="시장 요약">
      {cards.map(([Icon, name, id, unit, caption]) => {
        const delta =
          s[id] != null && s.previous[id] != null && s.comparable ? s[id] - s.previous[id] : null
        return (
          <div className="box stat" key={id}>
            <Icon size={36} strokeWidth={1.85} />
            <div>
              <h2>{name}</h2>
              <strong>
                {fmt(s[id])}
                <span>{unit}</span>
              </strong>
              <p>
                {delta == null
                  ? caption
                  : (span === 1 ? '전일' : '직전 ' + span + '일') +
                    ' 대비 ' +
                    (delta > 0 ? '+' : '') +
                    fmt(delta) +
                    (id === 'competition' ? '점' : unit)}
              </p>
            </div>
          </div>
        )
      })}
    </section>
  )
}
function Bars({ stats, choose, threshold }) {
  const [sort, setSort] = useState('asc')
  const list = stats.groups
    .filter((g) => g.competition != null)
    .sort((a, b) => (a.competition - b.competition) * (sort === 'asc' ? 1 : -1))
    .slice(0, 7)
  return (
    <section className="box chart">
      <div className="panel-head">
        <h2>장르별 경쟁 강도</h2>
        <Choice
          label="경쟁 정렬"
          value={sort}
          change={setSort}
          options={[
            ['asc', '낮은 순'],
            ['desc', '높은 순'],
          ]}
        />
      </div>
      {list.length ? (
        <div className="plot" style={{ '--line': threshold + '%' }}>
          <div className="axis">
            <span>경쟁 기준 {threshold}</span>
            <div>
              {Array.from({ length: 11 }, (_, i) => (
                <small key={i}>{i * 10}</small>
              ))}
            </div>
          </div>
          {list.map((g) => (
            <button key={g.key} className="bar" onClick={() => choose(g)}>
              <span>
                {genreIcon(g.topic)}
                <b>{g.name}</b>
              </span>
              <span className="length">
                <i style={{ width: g.competition + '%' }} />
                <strong>{g.competition}</strong>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <p className="missing">경쟁 강도를 계산할 관련 게임이 부족합니다.</p>
      )}
    </section>
  )
}
function Ratings({ stats, choose }) {
  const r = stats.reviews,
    series = [
      ['4~5점', r.high, 'var(--green)'],
      ['3점', r.mid, 'var(--gold)'],
      ['1~2점', r.low, 'var(--orange)'],
    ]
  let offset = 0
  return (
    <section className="box chart ratings">
      <div className="panel-head">
        <h2>리뷰 별점 분포</h2>
      </div>
      <div className="review-main">
        <div className="donut">
          <svg viewBox="0 0 140 140" aria-hidden="true">
            <circle cx="70" cy="70" r="56" stroke="#edf0f3" strokeWidth="24" fill="none" />
            {series.map(([label, v, color]) => {
              const share = r.count ? (100 * v) / r.count : 0,
                start = offset
              offset += share
              const length = share === 100 ? 100 : share - Math.min(0.5, share / 4)
              return (
                v > 0 && (
                  <circle
                    key={label}
                    fill="none"
                    stroke={color}
                    strokeWidth="24"
                    cx="70"
                    cy="70"
                    r="56"
                    pathLength="100"
                    strokeDasharray={length + ' ' + (100 - length)}
                    strokeDashoffset={-start}
                    transform="rotate(-90 70 70)"
                  />
                )
              )
            })}
          </svg>
          <span>
            <b>{r.count ? fmt(r.count) : '—'}</b>리뷰
          </span>
        </div>
        <div className="star-list">
          {series.map(([label, n, color]) => (
            <div key={label} title={n + '건'}>
              <i style={{ background: color }} />
              <span>{label}</span>
              <b>{pct(n, r.count)}</b>
            </div>
          ))}
        </div>
      </div>
      <div className="top-themes">
        <b>낮은 별점 주요 주제</b>
        {r.topics
          .filter((t) => t.low)
          .slice(0, 2)
          .map((t, i) => {
            const Icon =
              { stability: Bug, pay: Coins, balance: Settings2, control: Gamepad2 }[t.key] ||
              MessageCircle
            return (
              <button key={t.key} onClick={() => choose(t.key)}>
                <Icon size={17} />
                {themes[t.key][0]} {t.low}건
              </button>
            )
          })}
        {!r.topics.some((t) => t.low) && (
          <span>{r.count ? '해당 언급 없음' : '리뷰 표본 없음'}</span>
        )}
      </div>
    </section>
  )
}
function download(stats, market) {
  const headers = [
    '시작일',
    '종료일',
    '국가',
    '스토어',
    '장르',
    '게임 수',
    '경쟁',
    '수요',
    '기회',
    '일평균 평가 증가',
    '리뷰',
    '유효 관측일',
    '점수 산출일',
    '판정',
    '사유',
    '최근 근거 가중치(%)',
    '최근 평가 0건 앱',
    '최근 지속 성장 앱',
    '최근 비교 가능 앱',
    '동일 Play 국가',
  ]
  const rows = stats.groups.map((g) => [
    stats.start,
    stats.end,
    market.country,
    market.store,
    g.name,
    g.ids.length,
    g.competition,
    g.demand,
    g.score,
    g.perDay,
    g.reviewCount,
    g.days,
    g.ratedDays,
    verdicts[g.verdict],
    g.reason,
    g.evidence?.weight,
    g.evidence?.zeros,
    g.evidence?.sustained,
    g.evidence?.matched,
    g.shared?.join('/'),
  ])
  const text = [headers, ...rows]
    .map((row) => row.map((v) => '"' + String(v ?? '').replaceAll('"', '""') + '"').join(','))
    .join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' }))
  a.download = ['Scout', market.country, market.store, stats.start, stats.end].join('_') + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
function GenreTable({ stats, market, choose, full = false }) {
  const [q, setQ] = useState(''),
    [filter, setFilter] = useState('all'),
    [sort, setSort] = useState({ id: 'score', desc: true })
  const cols = [
    ['name', '장르'],
    ['size', '게임 수'],
    ['competition', '경쟁'],
    ['demand', '수요'],
    ['score', '기회'],
    ['weight', '최근 근거'],
    ['perDay', '평가 증가/일'],
    ['reviewCount', '리뷰'],
    ['verdict', '판정'],
  ]
  const list = stats.groups
    .filter(
      (g) =>
        (filter === 'all' ||
          (filter === 'niche'
            ? g.derived
            : filter === 'base'
              ? !g.derived
              : g.verdict === filter)) &&
        [g.name, ...(g.derived ? [] : g.queries)]
          .join(' ')
          .toLowerCase()
          .includes(q.toLowerCase().trim()),
    )
    .map((g) => ({ ...g, size: g.ids.length, weight: g.evidence?.weight }))
  list.sort((a, b) => {
    const x = a[sort.id],
      y = b[sort.id]
    if (x == null && y == null)
      return a.competition == null
        ? b.competition == null
          ? 0
          : 1
        : b.competition == null
          ? -1
          : a.competition - b.competition
    if (x == null || y == null) return x == null ? 1 : -1
    return (typeof x === 'string' ? x.localeCompare(y, 'ko') : x - y) * (sort.desc ? -1 : 1)
  })
  return (
    <section className="box data-panel">
      <div className="panel-head">
        <h2>장르별 지표</h2>
        <div className="panel-actions">
          {full && (
            <Choice
              label="장르 필터"
              value={filter}
              change={setFilter}
              options={[
                ['all', '전체'],
                ['base', '기본 장르'],
                ['niche', '자동 발굴'],
                ['pick', '추천'],
                ['wait', '관찰 중'],
              ]}
            />
          )}
          <label className="finder">
            <Search size={19} />
            <input
              aria-label="장르 검색"
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="장르 검색 (예: 축구, 퍼즐)"
            />
          </label>
          {full && (
            <button
              className="icon-btn"
              aria-label="기간별 전체 CSV 저장"
              title="전체 지표 CSV 저장"
              onClick={() => download(stats, market)}
            >
              <Download size={18} />
            </button>
          )}
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {cols.map(([id, label]) => (
                <th
                  key={id}
                  aria-sort={id !== sort.id ? 'none' : sort.desc ? 'descending' : 'ascending'}
                >
                  <button
                    onClick={() =>
                      setSort({
                        id,
                        desc: sort.id === id ? !sort.desc : id !== 'name' && id !== 'competition',
                      })
                    }
                  >
                    {label}
                    <ArrowDownUp size={13} />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((g) => (
              <tr key={g.key} onClick={() => choose(g)}>
                <td>
                  <button>
                    {genreIcon(g.topic)}
                    {g.name}
                  </button>
                  {g.derived && <small>자동</small>}
                </td>
                <td>{g.size}</td>
                <td>{fmt(g.competition)}</td>
                <td>{fmt(g.demand)}</td>
                <td>
                  <strong>{fmt(g.score)}</strong>
                </td>
                <td>
                  {g.weight != null ? g.weight + '%' : '—'}
                  {g.shared && <small>동일 표본</small>}
                </td>
                <td>{fmt(g.perDay, 2)}</td>
                <td>{g.reviewCount || '—'}</td>
                <td>
                  <span className={'status ' + g.verdict}>{verdicts[g.verdict]}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!list.length && <p className="missing">조건에 맞는 장르가 없습니다.</p>}
      <p className="fine">
        장르를 선택하면 경쟁작과 판정 근거가 열립니다. — 표시는 관측 자료가 부족한 항목입니다.
      </p>
    </section>
  )
}

function Comparison({ stats, span }) {
  const previous = stats.previous
  const rows = {
    games: '관측 게임',
    genres: '분석 장르',
    picks: '추천 장르',
    competition: '경쟁 중앙값',
    demand: '수요 중앙값',
    rating: '평점 중앙값',
    samples: '리뷰 표본',
    lowPct: '1~2점 비율',
  }
  const label = (p) =>
    p.start.slice(5).replace('-', '/') +
    (span === 1 ? '' : ' – ' + p.end.slice(5).replace('-', '/'))
  const show = (p, key) =>
    !p.days || p[key] == null ? '—' : fmt(p[key], 2) + (key === 'lowPct' ? '%' : '')
  return (
    <section className="box comparison">
      <div className="panel-head">
        <h2>{span === 1 ? '전일' : '직전 ' + span + '일'} 비교</h2>
      </div>
      <div className="table-wrap">
        <table aria-label="선택 기간과 직전 기간 비교">
          <thead>
            <tr>
              <th scope="col">지표</th>
              <th scope="col">
                선택 기간<small>{label(stats)}</small>
              </th>
              <th scope="col">
                직전 기간<small>{label(previous)}</small>
              </th>
              <th scope="col">증감</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">관측일</th>
              <td>
                {stats.days}/{span}일
              </td>
              <td>
                {previous.days}/{span}일
              </td>
              <td>—</td>
            </tr>
            {Object.entries(rows).map(([key, name]) => {
              const change =
                stats.comparable && stats[key] != null && previous[key] != null
                  ? +(stats[key] - previous[key]).toFixed(2)
                  : null
              return (
                <tr key={key}>
                  <th scope="row">{name}</th>
                  <td>{show(stats, key)}</td>
                  <td>{show(previous, key)}</td>
                  <td>
                    {change == null
                      ? '—'
                      : (change > 0 ? '+' : '') + fmt(change, 2) + (key === 'lowPct' ? '%p' : '')}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
function Trend({ stats, market, span }) {
  const [metric, setMetric] = useState('games')
  const n = span === 1 ? 7 : span
  const days = Array.from({ length: n }, (_, i) =>
    new Date(Date.parse(stats.end) - (n - 1 - i) * 86400000).toISOString().slice(0, 10),
  )
  const points = days.map((date) => market.timeline.find((p) => p.date === date))
  const [selected, setSelected] = useState('')
  const ix = days.includes(selected)
    ? days.indexOf(selected)
    : points.findLastIndex((p) => p?.[metric] != null)
  const max = Math.max(1, ...points.map((p) => p?.[metric] ?? 0))
  return (
    <div className="period-pair">
      <section className="box data-panel">
        <div className="panel-head">
          <h2>최근 {n}일 추이</h2>
          <Choice
            label="추이 지표"
            value={metric}
            change={setMetric}
            options={Object.entries(metricNames)}
          />
        </div>
        <p className="readout" aria-live="polite">
          {ix >= 0
            ? days[ix] +
              '　' +
              metricNames[metric] +
              '  ' +
              fmt(points[ix]?.[metric], 2) +
              (metric === 'lowPct' && points[ix]?.[metric] != null ? '%' : '')
            : '관측 자료 부족'}
        </p>
        <div className="timeline">
          {days.map((d, i) => {
            const value = points[i]?.[metric]
            return (
              <button
                key={d}
                aria-label={d + ' ' + metricNames[metric] + ' ' + fmt(value)}
                aria-pressed={i === ix}
                onFocus={() => setSelected(d)}
                onClick={() => setSelected(d)}
                onMouseEnter={() => setSelected(d)}
              >
                {value != null ? (
                  <i style={{ height: Math.max(2, (100 * value) / max) + '%' }} />
                ) : (
                  <b>·</b>
                )}
                <small>
                  {n === 7 || i % 6 === 0 || i === n - 1 ? d.slice(5).replace('-', '/') : ''}
                </small>
              </button>
            )
          })}
        </div>
        <p className="fine">
          점은 자료가 없는 날입니다.{' '}
          {stats.comparable
            ? '비율 증감은 퍼센트포인트(%p)로 표시합니다.'
            : '두 기간 모두 빠진 날과 부분 수집이 없을 때만 증감을 표시합니다.'}
        </p>
        {(stats.partialDays > 0 || stats.previous.partialDays > 0) && (
          <p className="fine">
            일부 수집 · 선택 기간 {stats.partialDays}일, 직전 기간 {stats.previous.partialDays}일
          </p>
        )}
      </section>
      <Comparison stats={stats} span={span} />
    </div>
  )
}
const appLink = (market, id) =>
  market.store === 'apple'
    ? 'https://apps.apple.com/' + market.country.toLowerCase() + '/app/id' + encodeURIComponent(id)
    : playUrl(id, { country: market.country, language: regions[market.country][1] })
function GameList({ apps, market }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {['경쟁작', '평점', '누적 평가', '표본', '1~2점', '낮은 별점 주요 주제'].map((x) => (
              <th key={x}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {apps.map((a) => (
            <tr key={a.id}>
              <td>
                <a href={appLink(market, a.id)} target="_blank" rel="noreferrer">
                  {a.title}
                  <ExternalLink size={14} />
                </a>
              </td>
              <td>{fmt(a.rating, 2)}</td>
              <td>{fmt(a.ratings)}</td>
              <td>{a.count || '—'}</td>
              <td>{a.count ? a.low : '—'}</td>
              <td>{a.lowTopics.map((t) => themes[t][0]).join(' · ') || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
function GenreDetail({ group: g, stats, market, close }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={g.name + ' 근거'}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="detail-body">
        <div className="panel-head">
          <h2>
            {g.name} · {verdicts[g.verdict]}
          </h2>
          <button className="icon-btn" aria-label="닫기" onClick={close}>
            <X size={20} />
          </button>
        </div>
        <p className="period-text">
          {g.queries.join(' · ')}　{g.days}일 관측 · 기회 점수 산출 {g.ratedDays}일
        </p>
        <div className="detail-metrics">
          {[
            ['경쟁', g.competition],
            ['수요', g.demand],
            ['기회', g.score],
            ['제목 일치율', g.match],
          ].map(([k, v]) => (
            <div key={k}>
              {k}
              <b>
                {fmt(v)}
                {k === '제목 일치율' && v != null ? '%' : ''}
              </b>
            </div>
          ))}
        </div>
        <p className="notice">
          {g.reason} · 게임 {g.ids.length}개 · 일평균 평가 증가 {fmt(g.perDay, 2)}건
        </p>
        {g.evidence && (
          <p className="fine">
            최근 관측 근거 가중치 {g.evidence.weight}% · 평가 0건 {g.evidence.zeros}/
            {g.evidence.size}개 · 평가가 있는 게임 중앙값 {fmt(g.evidence.positiveMedian)}건 · 상위
            3개 중앙값 {fmt(g.evidence.leaderMedian)}건 · 지속 성장{' '}
            {g.evidence.matched
              ? g.evidence.sustained + '/' + g.evidence.matched + '개'
              : '집계 전'}
          </p>
        )}
        {g.shared && (
          <p className="notice">
            동일한 게임과 평가 수가 관측된 Play 시장　{g.shared.join(' · ')}. 하나의 표본으로
            해석하세요.
          </p>
        )}
        <GameList market={market} apps={stats.apps.filter((a) => g.ids.includes(a.id))} />
        <p className="fine">
          표본은 기간 안에 확인한 게임별 최신 리뷰 묶음입니다. 게임명을 선택하면 해당 스토어가
          열립니다.
        </p>
      </div>
    </dialog>
  )
}
function Reviews({ stats, market, tag, setTag }) {
  const topic = stats.reviews.topics.find((t) => t.key === tag)
  const games = stats.apps
    .filter((a) => a.count && (!topic || a.lowTopics.includes(tag)))
    .sort((a, b) => b.low - a.low)
  return (
    <>
      <div className="review-pair">
        <Ratings stats={stats} choose={setTag} />
        <section className="box data-panel">
          <h2>낮은 별점에서 언급한 주제</h2>
          <div className="topic-list">
            {stats.reviews.topics
              .filter((t) => t.low)
              .map((t) => (
                <button
                  key={t.key}
                  aria-pressed={tag === t.key}
                  onClick={() => setTag(t.key === tag ? '' : t.key)}
                >
                  <span>{themes[t.key][0]}</span>
                  <span>
                    {t.lowApps}개 게임 · <b>{t.low}건</b>
                  </span>
                </button>
              ))}
          </div>
          {!stats.reviews.topics.some((t) => t.low) && (
            <p className="missing">
              {stats.reviews.low
                ? '낮은 별점에서 분류된 주제가 없습니다.'
                : stats.reviews.count
                  ? '낮은 별점 표본이 없습니다.'
                  : '이 기간에 확인된 공개 리뷰가 없습니다.'}
            </p>
          )}
          <p className="fine">
            별점은 리뷰 전체에 대한 평가입니다. 한 리뷰에서 여러 주제를 언급할 수 있습니다.
          </p>
        </section>
      </div>
      <section className="box data-panel">
        <div className="panel-head">
          <h2>
            {topic ? themes[tag][0] + ' 관련 게임' : '리뷰가 있는 게임'} · {games.length}개
          </h2>
          {topic && (
            <button className="reset" onClick={() => setTag('')}>
              전체 보기
            </button>
          )}
        </div>
        {topic && <p className="notice">{themes[tag][1]}</p>}
        <GameList apps={games} market={market} />
        <p className="fine">
          공개 상세 페이지에 노출된 일부 리뷰입니다. 기간 중 각 게임의 마지막 유효 표본을 한 번씩
          사용합니다. 전체 이용자의 의견을 대표하지 않습니다.
        </p>
      </section>
    </>
  )
}
function Coverage({ data, span, select }) {
  const countries = Object.keys(regions)
  const rows = data.markets.toSorted(
    (a, b) =>
      countries.indexOf(a.country) - countries.indexOf(b.country) || a.store.localeCompare(b.store),
  )
  return (
    <section className="box data-panel">
      <div className="panel-head">
        <h2>시장별 수집 상태</h2>
        <a
          className="plain"
          target="_blank"
          rel="noreferrer"
          href={repo + '/actions/workflows/daily.yml'}
        >
          실행 기록 <ExternalLink size={15} />
        </a>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {[
                '시장',
                '최근 수집 KST',
                '관측일',
                '최근 성공 / 요청',
                '게임',
                '리뷰',
                '경쟁 중앙값',
                '수요 중앙값',
                '추천 장르',
                '상태',
              ].map((l) => (
                <th key={l}>{l}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => {
              const s = m.periods[span],
                p = m.timeline.at(-1),
                today = p?.date === data.asOf
              return (
                <tr key={m.country + m.store}>
                  <td>
                    <button onClick={() => select(m)}>
                      {flag(m.country)} {regions[m.country][0]} · {markets[m.store]}
                    </button>
                  </td>
                  <td>{p ? clock(p.last) : '—'}</td>
                  <td>
                    {s.days} / {span}
                  </td>
                  <td>{p ? p.ok + ' / ' + p.total : '—'}</td>
                  <td>{s.days ? fmt(s.games) : '—'}</td>
                  <td>{s.days ? fmt(s.samples) : '—'}</td>
                  <td>{fmt(s.competition)}</td>
                  <td>{fmt(s.demand)}</td>
                  <td>{s.days ? fmt(s.picks) : '—'}</td>
                  <td>
                    {!today
                      ? '갱신 대기'
                      : !p.ok
                        ? '수집 실패'
                        : p.partial || p.ok < p.total
                          ? '일부 수집 (' + (p.partial + p.total - p.ok) + ')'
                          : '정상'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="fine">
        예약 시각은 한국 시간 매일 오전 7시 17분입니다. GitHub 대기열에 따라 실제 처리 시각은 달라질
        수 있습니다. 일부 수집은 상세 정보나 보조 차트가 누락된 경우를 포함합니다. 게임부터 추천
        장르까지는 선택한 기간의 지표입니다. 시장명을 누르면 상세 분석이 열립니다.
      </p>
      <div className="evidence-links">
        <a target="_blank" rel="noreferrer" href={repo + '/tree/scout-data'}>
          원본 보고서 <ExternalLink size={15} />
        </a>
        <a target="_blank" rel="noreferrer" href={repo}>
          산식과 수집 범위 <ExternalLink size={15} />
        </a>
      </div>
    </section>
  )
}
function Radar({ radar, market }) {
  const [outside, setOutside] = useState(false)
  if (!radar?.previous || !radar.coverage?.[market.store]?.length)
    return <p className="notice">비교 가능한 최근 무료 차트가 없습니다.</p>
  const rows = radar.movers.filter((m) => m.store === market.store && (!outside || m.outside))
  return (
    <section className="box data-panel radar">
      <div className="panel-head">
        <h2>여러 나라에서 떠오른 게임</h2>
        <label>
          <input type="checkbox" checked={outside} onChange={(e) => setOutside(e.target.checked)} />{' '}
          관련작 표본 밖만 보기
        </label>
      </div>
      <p className="fine">
        {radar.previous} → {radar.date} · {markets[market.store]} ·{' '}
        {radar.coverage[market.store].join(' · ')}
        <br />두 나라 이상에서 무료 TOP 25에 들어오거나 5계단 이상 오른 게임입니다. 선택 기간과
        별개로 최근 차트 두 회를 비교합니다.
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>게임</th>
              <th>25위 내 진입</th>
              <th>5계단 이상 상승</th>
              <th>최고 순위</th>
              <th>관련작 표본</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id}>
                <td>
                  <a
                    href={appLink({ ...market, country: Object.keys(m.ranks)[0] }, m.id)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {m.title} <ExternalLink size={14} />
                  </a>
                </td>
                <td>{m.entries.join(' · ') || '—'}</td>
                <td>{m.climbs.join(' · ') || '—'}</td>
                <td>{m.best}위</td>
                <td>{m.outside ? '미포함' : '포함'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p className="missing">해당하는 게임이 없습니다.</p>}
      <p className="fine">
        표본 밖의 게임은 다음 키워드 후보입니다. 차트 진입만으로 출시일이나 유료 광고의 영향을 알 수
        없습니다.
      </p>
    </section>
  )
}

function Dashboard() {
  const { data, error, busy, load } = useData()
  const [view, setView] = useState(
      new URLSearchParams(location.search).get('view') === 'overview' ? 0 : 4,
    ),
    [country, setCountry] = useState('KR'),
    [store, setStore] = useState('apple'),
    [span, setSpan] = useState(1)
  const [detail, setDetail] = useState(''),
    [tag, setTag] = useState('')
  const area = data?.markets || []
  const countries = Object.keys(regions).filter((c) => area.some((m) => m.country === c))
  const nation = countries.includes(country) ? country : countries[0]
  const stores = area.filter((m) => m.country === nation)
  const market = stores.find((m) => m.store === store) || stores[0],
    stats = market?.periods[span]
  const selected = stats?.groups.find((g) => g.key === detail)
  function go(v) {
    setView(v)
    setDetail('')
    setTag('')
    window.scrollTo(0, 0)
  }
  const openReviews = (t) => {
    go(2)
    setTag(t)
  }
  const now = Date.now(),
    stale = data && now - Date.parse(data.updatedAt) > 36 * 3600000
  const day = stats?.end
  return (
    <>
      <header>
        <div className="shell mast">
          <button className="brand" onClick={() => go(0)} aria-label="Scout ASO 홈">
            <span className="logo" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            Scout / ASO
          </button>
          <nav>
            {[0, 4, 1, 2, 3].map((i) => (
              <button key={i} aria-current={view === i ? 'page' : undefined} onClick={() => go(i)}>
                {tabs[i]}
              </button>
            ))}
          </nav>
          <div className="refresh">
            <button
              onClick={() => go(3)}
              title={data ? '마지막 수집 ' + clock(data.updatedAt) + ' KST' : ''}
            >
              <i className={error || stale ? 'late' : ''} />
              {localBatch ? '로컬 배치' : '매일 07:17 KST'}
            </button>
            <button
              className="icon-btn"
              aria-label="최신 결과 새로고침"
              disabled={busy}
              onClick={load}
            >
              <RefreshCw className={busy ? 'spin' : ''} size={19} />
            </button>
          </div>
        </div>
      </header>
      <main className="shell">
        <div className="heading">
          <div>
            <h1>{titles[view]}</h1>
            {stats && (
              <p className="period-text">
                {view === 4
                  ? dayLabel(day) + ' 기준　·　최근 7일 성장과 수요 비교'
                  : span === 1
                    ? dayLabel(day) +
                      '　' +
                      new Date(day).toLocaleDateString('ko-KR', {
                        weekday: 'long',
                        timeZone: 'UTC',
                      })
                    : dayLabel(stats.start) +
                      ' – ' +
                      dayLabel(day) +
                      '　' +
                      (view === 3 ? '전체 시장' : stats.days + '/' + span + '일 관측')}
              </p>
            )}
          </div>
          {stats && (
            <div className="filters">
              {view !== 3 && (
                <>
                  <Choice
                    label="국가"
                    value={nation}
                    change={(v) => {
                      setCountry(v)
                      setTag('')
                    }}
                    options={countries.map((c) => [c, regions[c][0]])}
                  >
                    <span className="flag" aria-hidden="true">
                      {flag(nation)}
                    </span>
                  </Choice>
                  <Choice
                    label="스토어"
                    value={market.store}
                    change={(v) => {
                      setStore(v)
                      setTag('')
                    }}
                    options={stores.map((m) => [m.store, markets[m.store]])}
                  >
                    {market.store === 'apple' ? (
                      <span className="ios" aria-hidden="true">
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeLinecap="round"
                          strokeWidth="2.6"
                        >
                          <path d="M10 4l1.9 3.3 M14 4L7.6 15.4M4 15.4h10M6 18l-1 1.8M14 9l6 10.8M18 15.4h3" />
                        </svg>
                      </span>
                    ) : (
                      <Store size={22} />
                    )}
                  </Choice>
                </>
              )}
              {view !== 4 && (
                <div className="switch" aria-label="조회 기간">
                  {Object.entries(periods).map(([k, name]) => (
                    <button
                      key={k}
                      aria-pressed={span === +k}
                      onClick={() => {
                        setSpan(+k)
                        setTag('')
                      }}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        {error && (
          <p role="alert" className="notice">
            {error} {data ? '마지막으로 확인한 자료를 표시합니다.' : ''}{' '}
            <button className="reset" onClick={load}>
              다시 시도
            </button>
          </p>
        )}
        {stale && (
          <p role="status" className="notice">
            마지막 수집 후 36시간이 지났습니다. 수집 현황을 확인하세요.
          </p>
        )}
        {!stats ? (
          busy && (
            <p role="status" className="missing">
              시장 지표를 불러오는 중입니다.
            </p>
          )
        ) : view === 3 ? (
          <Coverage
            data={data}
            span={span}
            select={(m) => {
              setCountry(m.country)
              setStore(m.store)
              go(0)
            }}
          />
        ) : (
          <React.Fragment key={view === 4 ? 'opportunities' : market.country + market.store + span}>
            {market.country === 'CN' && market.store === 'google' && (
              <p className="notice">
                중국 지역 코드로 조회한 Play 공개 표본입니다. 중국 내 Android 시장을 대표하지
                않습니다.
              </p>
            )}
            {view === 4 ? (
              <Opportunity
                market={market}
                asOf={data.asOf}
                markets={area}
                onMarket={(c, s) => {
                  setCountry(c)
                  setStore(s)
                  window.scrollTo(0, 0)
                }}
                onOpen={(key) => {
                  go(1)
                  setSpan(1)
                  setDetail(key)
                }}
              />
            ) : !stats.days ? (
              <p className="notice">
                선택한 기간에 유효한 관측이 없습니다. 수집 현황에서 마지막 관측과 누락을 확인하세요.
              </p>
            ) : view === 2 ? (
              <Reviews stats={stats} market={market} tag={tag} setTag={setTag} />
            ) : (
              <>
                <StatCards stats={stats} span={span} market={market} />
                {view === 0 && (
                  <div className="charts">
                    <Bars
                      stats={stats}
                      threshold={data.rules.maxCompetition}
                      choose={(g) => setDetail(g.key)}
                    />
                    <Ratings stats={stats} choose={openReviews} />
                  </div>
                )}
                {(span !== 1 || view === 1) && <Trend market={market} span={span} stats={stats} />}
                {view === 1 && <Radar radar={data.radar} market={market} />}
                <GenreTable
                  stats={stats}
                  market={market}
                  choose={(g) => setDetail(g.key)}
                  full={view === 1}
                />
                {view === 0 && span === 1 && <Trend market={market} span={span} stats={stats} />}
              </>
            )}
            {selected && (
              <GenreDetail
                group={selected}
                stats={stats}
                market={market}
                close={() => setDetail('')}
              />
            )}
          </React.Fragment>
        )}
        {stats && (
          <details className="box help">
            <summary>
              <CircleHelp size={17} /> 기존 장르 분석 지표를 읽는 법
            </summary>
            <p>
              한국 시간 기준 일간은 기준일 하루, 주간과 월간은 기준일을 포함한 최근 7일과
              30일입니다. 관측 게임은 기간 중 확인된 관련 게임을 중복 제거한 수입니다. 기본 장르와
              자동 발굴한 세부 장르는 일부 게임을 공유합니다.
            </p>
            <p>
              장르별 경쟁·수요·기회는 유효한 일별 점수의 기간 중앙값입니다. 경쟁은 누적 평가 수와
              제목 일치율로, 수요는 같은 게임의 평가 증가로 추정합니다. 기회 점수는 √(수요 × (100 −
              경쟁))에{' '}
              {data.rules.version === 'discovery-2'
                ? '근거 가중치를 곱합니다. 평가가 있는 게임과 비교 가능한 게임의 비율, 비교작 수, 관측일을 반영하며 성공 확률은 아닙니다. 지속 성장 비율도 60% 이상이어야 추천합니다.'
                : '기반합니다.'}{' '}
              실제 검색량이나 매출은 알 수 없습니다.
            </p>
            <p>
              최근 8일에 3일 이상 관측하고 비교 가능한 게임이 3개 이상이며 관련 게임의 60% 이상일 때
              수요를 계산합니다. 기간 중앙값과 기준일 모두 경쟁 {data.rules.maxCompetition} 이하,
              수요 {data.rules.minDemand} 이상이어야 추천합니다. 조건이 다른 시장끼리는 점수를 직접
              비교하기 어렵습니다.
            </p>
          </details>
        )}
      </main>
      <footer className="shell">
        <span>{data ? '최근 수집 ' + clock(data.updatedAt) + ' KST' : 'Scout / ASO'}</span>
        {!hosted && <a href="?tools=1">키워드 수집 도구</a>}
        <a href={repo + '/tree/scout-data'} target="_blank" rel="noreferrer">
          일일 보고서 <ExternalLink size={14} />
        </a>
      </footer>
    </>
  )
}
createRoot(document.getElementById('root')).render(<Dashboard />)
