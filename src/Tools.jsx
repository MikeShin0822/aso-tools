import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BookOpen,
  ChevronDown,
  Download,
  ExternalLink,
  Globe,
  RefreshCw,
  Search,
  Star,
  Store,
  Tag,
  X,
  SlidersHorizontal,
  Gamepad2,
  History,
  ChartColumn,
  ArrowUpRight,
  ArrowDownUp,
} from 'lucide-react'
import { markets, modes, regions, topics, inferTopic, playSearch } from '../lib/catalog.js'
import { summarize } from '../lib/metrics.js'
import { themes } from '../lib/reviews.js'
import { csv } from '../lib/export.js'
import './style.css'
import Insights from './Insights.jsx'

const views = ['키워드 분석', '장르 비교', '수집 이력', '장르 발굴', '리뷰 분석']
const statuses = { ok: '완료', partial: '일부 수집', empty: '후보 없음', failed: '수집 실패' }
const sources = { chart: '무료 차트', velocity: '평가 증가' }
const origins = {
  seed: '기본 패키지',
  manual: '직접 지정',
  related: '관련 앱',
  category: '카테고리',
  api: 'Apple API',
  import: '저장한 페이지',
}
const display = (v) => (v == null ? '—' : v.toLocaleString('ko-KR', { maximumFractionDigits: 1 }))
const delta = (v) => (v == null ? '—' : (v > 0 ? '+' : '') + display(v))
const stamp = (s) => new Date(s).toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16)
const label = (choices, key) => (Array.isArray(choices[key]) ? choices[key][0] : choices[key])
async function request(path, body) {
  const response = await fetch(
    '/api/' + path,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {},
  )
  if (!response.ok) throw Error((await response.json()).error || '서버 응답 오류')
  return response.json()
}
function download(data) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([csv(data)], { type: 'text/csv;charset=utf-8' }))
  link.download = 'scout-' + data[0].country + '-' + data[0].capturedAt.slice(0, 10) + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
function Select({ icon: Icon, choices, value, onChange, name, disabled }) {
  return (
    <label className="select">
      <Icon size={19} />
      <select
        value={value}
        aria-label={name}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        {Object.keys(choices).map((k) => (
          <option key={k} value={k}>
            {label(choices, k)}
          </option>
        ))}
      </select>
      <ChevronDown size={16} />
    </label>
  )
}
function Toolbar({ form, setForm, onSearch, busy }) {
  const fileRef = useRef(null)
  const [more, setMore] = useState(false)
  const update = (values) => setForm((old) => ({ ...old, ...values }))
  const upload = form.file
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSearch(form)
      }}
    >
      <div className="toolbar">
        <label className="search">
          <Search size={21} />
          <input
            aria-label="검색어"
            placeholder="게임 키워드 입력"
            maxLength={80}
            value={form.q}
            required
            disabled={busy}
            onChange={(e) => update({ q: e.target.value, topic: 'auto' })}
          />
          {form.q && (
            <button
              disabled={busy}
              type="button"
              aria-label="검색어 지우기"
              onClick={() => update({ q: '', topic: 'auto' })}
            >
              <X size={18} />
            </button>
          )}
        </label>
        <Select
          icon={Globe}
          name="국가"
          choices={regions}
          value={form.country}
          onChange={(country) => update({ country })}
          disabled={busy}
        />
        <Select
          icon={Store}
          name="스토어"
          choices={markets}
          value={form.store}
          onChange={(store) => {
            update({ store, file: null })
            if (fileRef.current) fileRef.current.value = ''
          }}
          disabled={busy}
        />
        <Select
          icon={Tag}
          name="장르"
          choices={{ auto: '자동 · ' + topics[inferTopic(form.q)][0], ...topics }}
          value={form.topic}
          onChange={(topic) => update({ topic })}
          disabled={busy}
        />
        <button className="primary" disabled={busy}>
          <RefreshCw className={busy ? 'spin' : ''} size={20} />
          {busy ? '수집 중' : '수집하기'}
        </button>
      </div>
      {form.store !== 'apple' && (
        <>
          <button
            className="more"
            type="button"
            aria-expanded={more}
            onClick={() => setMore(!more)}
          >
            <SlidersHorizontal size={14} /> Play 수집 옵션
            {upload ? ' · HTML 선택됨' : form.packages ? ' · 패키지 지정됨' : ''}
            <ChevronDown size={14} />
          </button>
          <div hidden={!more} className="panel">
            <p>
              공개 카테고리와 기준 게임의 관련 앱에서 후보를 찾습니다. 특정 경쟁작은 패키지 ID로
              지정하세요. 상세 정보는 최대 8개까지 확인합니다.
            </p>
            <input
              className="ids"
              aria-label="패키지 ID"
              disabled={busy || !!upload}
              placeholder="예) com.vividgames.realboxing2, com.ftt.boxingstar.gl.aos"
              value={form.packages}
              onChange={(e) => update({ packages: e.target.value })}
            />
            <p>
              <a target="_blank" rel="noreferrer" href={playSearch(form)}>
                Play 검색 페이지 열기 <ExternalLink size={13} />
              </a>{' '}
              · 직접 저장한 HTML을 선택하면 Google Play 단독 모드에서 카드 순서를 읽습니다. 파일
              원문은 저장하지 않습니다.
            </p>
            <input
              aria-label="Play 검색 HTML"
              accept=".html,.htm"
              ref={fileRef}
              type="file"
              disabled={busy}
              onChange={(e) => update({ file: e.target.files[0], store: 'google', packages: '' })}
            />
            {upload && (
              <button
                type="button"
                className="text"
                disabled={busy}
                onClick={() => {
                  fileRef.current.value = ''
                  update({ file: null })
                }}
              >
                파일 선택 해제
              </button>
            )}
          </div>
        </>
      )}
    </form>
  )
}
function Stats({ record }) {
  const m = record.metrics
  const fields = [
    [record.mode === 'catalog' ? '수집한 게임' : '결과 수', record.rows.length, '개'],
    ['제목 일치율', m.titlePct, '%'],
    ['경쟁 강도', m.competition, '/100', 'orange'],
    ['수요 신호' + (m.source ? ' · ' + sources[m.source] : ''), m.demand, '/100', 'green'],
  ]
  return (
    <div className="metrics">
      {fields.map(([name, n, unit, color]) => (
        <div key={name}>
          <div>{name}</div>
          {n == null ? (
            <strong className="pending">근거 부족</strong>
          ) : (
            <strong>
              {n}
              <span className={color ? 'small' : ''}>{unit}</span>
            </strong>
          )}
          {color && (
            <div className={'track ' + color}>
              <i style={{ width: (n || 0) + '%' }} />
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
function Category({ value }) {
  const entry = Object.values(topics).find((t) => 'GAME_' + t[1] === value && t.length === 3)
  return entry?.[0] || value?.replace(/^GAME_/, '').replaceAll('_', ' ') || '—'
}
function ResultTable({ record }) {
  const [selected, setSelected] = useState(null)
  const [sort, setSort] = useState(null)
  const rows = [...record.rows]
  if (sort) rows.sort((a, b) => (b[sort] ?? -1) - (a[sort] ?? -1))
  const match = { exact: '문구 포함', related: '연관어', none: '미일치' }
  return (
    <div className="scroll">
      <table className="results">
        <thead>
          <tr>
            <th>
              <button onClick={() => setSort(null)}>
                {record.mode === 'catalog' ? '번호' : '순서'}
              </button>
            </th>
            <th>게임 / 개발사</th>
            <th>카테고리</th>
            {[
              ['rating', '평점'],
              ['ratings', '평가 수'],
            ].map(([key, s]) => (
              <th key={key}>
                <button
                  aria-pressed={sort === key}
                  onClick={() => setSort(sort === key ? null : key)}
                >
                  {s}
                  <ArrowDownUp size={13} />
                </button>
              </th>
            ))}
            <th>제목 일치</th>
            <th>
              <span className="sr">링크</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => (
            <React.Fragment key={a.id}>
              <tr>
                <td>
                  {a.position ?? record.rows.indexOf(a) + 1}
                  {!!a.delta && <small>{delta(a.delta)}</small>}
                </td>
                <td>
                  <button
                    title="상세 정보 펼치기"
                    className="game"
                    aria-expanded={selected === a.id}
                    onClick={() => setSelected(selected === a.id ? null : a.id)}
                  >
                    <span className="icon">
                      {a.icon ? (
                        <img
                          src={a.icon}
                          alt=""
                          loading="lazy"
                          onError={(e) => {
                            e.target.hidden = true
                          }}
                        />
                      ) : null}
                      <Gamepad2 size={22} />
                    </span>
                    <span>
                      {a.title}
                      <small>
                        {a.developer || '개발사 미확인'}
                        {a.unverified ? ' · 게임 미확인' : ''}
                      </small>
                    </span>
                  </button>
                </td>
                <td>
                  <Category value={a.category} />
                </td>
                <td>
                  {!!a.rating ? (
                    <span className="stars">
                      <Star size={16} fill="currentColor" />
                      {a.rating.toFixed(1)}
                    </span>
                  ) : (
                    '—'
                  )}
                </td>
                <td>{display(a.ratings)}</td>
                <td>
                  <span className={'tag ' + a.match}>{match[a.match]}</span>
                </td>
                <td>
                  <a
                    className="external"
                    aria-label={a.title + ' 스토어 열기'}
                    href={a.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink size={18} />
                  </a>
                </td>
              </tr>
              {selected === a.id && (
                <tr className="expand">
                  <td colSpan={7}>
                    <b>{a.title}</b> · {origins[a.origin]} · {a.id}
                    <div className="detailsMobile">
                      <Category value={a.category} /> · 평점 {a.rating ? a.rating.toFixed(1) : '—'}{' '}
                      · {match[a.match]}
                    </div>
                    {a.subtitle && <p>{a.subtitle}</p>}
                    {!!a.reviews?.count && (
                      <p>
                        <b>공개 리뷰 {a.reviews.count}건</b> · 낮음 {a.reviews.low} · 보통{' '}
                        {a.reviews.mid} · 높음 {a.reviews.high}
                        <br />
                        언급 주제　
                        {Object.entries(a.reviews.topics)
                          .map(([k, t]) => themes[k][0] + ' ' + t.mentions + '건')
                          .join(' · ') || '분류된 주제 없음'}
                      </p>
                    )}
                    <div>
                      평가 수 변화 {delta(a.gained)}　 무료 게임 차트{' '}
                      {a.chartRank
                        ? a.chartRank + '위'
                        : record.chartDate && !a.unverified
                          ? '25위 밖'
                          : '—'}
                      　 {a.updated ? '업데이트 ' + a.updated.slice(0, 10) : ''}
                    </div>
                  </td>
                </tr>
              )}
            </React.Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}
function Details({ s }) {
  const m = s.metrics
  return (
    <details className="evidence">
      <summary>
        분석 근거와 출처 · 게임 {m.count}개 표본 · 평가 수 중앙값 {display(m.midpoint)}
      </summary>
      <div className="panel">
        <p>
          검토한 항목 {s.scanned}개 · 평가 수 확인 {m.rated}/{m.count}개 · 관련 문구 포함{' '}
          {m.matched}개 · 무료 게임 TOP 25와 겹치는 게임 {m.chartHits}개
          {s.chartDate && ' (' + s.chartDate + ')'}
        </p>
        <p>
          평가 증가 비교 {m.growthSample}개 · 하루 증가 중앙값 {display(m.perDay)} ·{' '}
          {m.baseline ? '기준 ' + stamp(m.baseline) : '24시간~35일 전 비교 이력 없음'}
        </p>
        <p>
          경쟁 강도는 평가 수 중앙값과 제목 문구 포함률로 계산합니다. 수요 신호는 평가 증가 또는
          무료 차트 순위의 대리 지표입니다. 실제 검색량은 알 수 없습니다.
        </p>
        <p>
          {s.mode === 'import'
            ? 'HTML은 저장 시각이 아닌 가져온 시각으로 기록합니다. 확인하지 못한 게임은 계산에서 제외합니다. '
            : ''}
          모델 {m.version} · {s.language} · {s.country}
        </p>
        {s.sources.map((src, i) => (
          <div key={i} className="source">
            <a href={src.url} rel="noreferrer" target="_blank">
              {decodeURI(src.url)}
            </a>
            <small>
              {src.error || (src.fetchedAt && stamp(src.fetchedAt))}
              {src.cached ? ' · 캐시' : ''}
            </small>
          </div>
        ))}
      </div>
    </details>
  )
}
function Report({ data, current, setCurrent, onTerm }) {
  const s = data[current] || data[0]
  const notes = {
    api: 'Apple API의 응답 순서입니다. 실제 기기 순위와 다를 수 있습니다.',
    catalog: '공개 카테고리와 관련 게임에서 수집한 후보입니다. 번호는 검색 순위와 무관합니다.',
    import: '저장한 HTML의 카드 순서입니다. 광고가 섞일 수 있습니다.',
  }
  return (
    <>
      <Stats record={s} />
      <div className="subhead">
        <h2>{s.mode === 'catalog' ? '경쟁 후보' : '검색 결과'}</h2>
        <span>
          {s.q} · {regions[s.country][0]} · {topics[s.topic][0]} · {stamp(s.capturedAt)} KST
        </span>
      </div>
      <div className="tabs">
        {data.map((r, i) => (
          <button key={r.id} aria-pressed={s.id === r.id} onClick={() => setCurrent(i)}>
            {markets[r.store]} {r.rows.length}
            {r.warnings.length ? ' · ' + statuses[r.status] : ''}
          </button>
        ))}
      </div>
      <p className="note">
        {notes[s.mode]}{' '}
        {s.metrics.demand == null &&
          '평가 증가나 차트 진입 근거가 부족하면 수요 판단을 보류합니다.'}
      </p>
      {!!s.warnings.length && <div className="warn">{s.warnings.join(' / ')}</div>}
      {s.rows.length ? (
        <ResultTable key={s.id} record={s} />
      ) : (
        <div className="empty">
          <h3>{s.status === 'failed' ? '수집에 실패했습니다.' : '조건에 맞는 게임이 없습니다.'}</h3>
          {s.store === 'google'
            ? 'Play 수집 옵션에서 패키지 ID를 지정하거나 검색 HTML을 가져오세요.'
            : '검색어와 국가를 확인하거나 잠시 후 다시 시도하세요.'}
        </div>
      )}
      {!!s.metrics.terms.length && (
        <div className="terms">
          <b>반복 단어</b>
          {s.metrics.terms.map(([word, n]) => (
            <button key={word} onClick={() => onTerm(word)}>
              {word} <small>{n}</small>
            </button>
          ))}
        </div>
      )}
      <Details s={s} />
    </>
  )
}

function Archive({ history, open, compare }) {
  const [country, setCountry] = useState('')
  const [mode, setMode] = useState('')
  const [filter, setFilter] = useState('')
  const records = history.filter(
    (h) =>
      (!country || h.country === country) &&
      (!mode || h.mode === mode) &&
      (h.q + ' ' + topics[h.topic][0]).toLowerCase().includes(filter.trim().toLowerCase()),
  )
  const groups = summarize(records)
  return (
    <>
      <div className="filters">
        <label className="search">
          <Search size={18} />
          <input
            aria-label="저장한 검색어 필터"
            placeholder="검색어 또는 장르"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
        <Select
          icon={Globe}
          choices={{ '': '전체 국가', ...regions }}
          value={country}
          onChange={setCountry}
          name="이력 국가"
        />
        <Select
          icon={Store}
          choices={{ '': '모든 방식', ...modes }}
          value={mode}
          onChange={setMode}
          name="수집 방식"
        />
      </div>
      <p className="intro">
        {compare
          ? '검색어별 최신 유효 표본을 국가·장르·수집 방식·수요 근거별로 묶어 중앙값을 비교합니다. 같은 조건 안에서 해석하세요.'
          : '최근 500개 관측을 표시합니다. 검색어를 누르면 해당 시점의 결과가 열립니다. 전체 이력은 NDJSON으로 내려받을 수 있습니다.'}
      </p>
      {!(compare ? groups : records).length ? (
        <div className="empty">
          <History />
          <h3>표시할 수집 기록이 없습니다.</h3>키워드를 수집하거나 필터를 바꿔 보세요.
        </div>
      ) : (
        <div className="scroll">
          <table className="history">
            <thead>
              <tr>
                {(compare
                  ? ['장르', '국가', '수집 방식', '검색어', '경쟁 강도', '수요 신호', '수요 근거']
                  : [
                      '수집 일시 (KST)',
                      '국가',
                      '수집 방식',
                      '검색어',
                      '결과 수',
                      '경쟁 강도',
                      '상태',
                    ]
                ).map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {compare
                ? groups.map((g) => {
                    const h = g.items[0]
                    return (
                      <tr key={h.id}>
                        <td>
                          <b>{topics[h.topic][0]}</b>
                        </td>
                        <td>{h.country}</td>
                        <td>{modes[h.mode]}</td>
                        <td>
                          {g.items.map((i) => (
                            <button key={i.id} className="historyLink" onClick={() => open(i)}>
                              {i.q}
                              <ArrowUpRight size={14} />
                            </button>
                          ))}
                        </td>
                        <td>{display(g.competition)}</td>
                        <td>{display(g.demand)}</td>
                        <td>{sources[h.metrics.source] || '근거 부족'}</td>
                      </tr>
                    )
                  })
                : records.map((h) => (
                    <tr key={h.id}>
                      <td>{stamp(h.capturedAt)}</td>
                      <td>{h.country}</td>
                      <td>{modes[h.mode]}</td>
                      <td>
                        <button className="historyLink" onClick={() => open(h)}>
                          {h.q}
                          <ArrowUpRight size={14} />
                        </button>
                      </td>
                      <td>{h.size}</td>
                      <td>{display(h.metrics.competition)}</td>
                      <td>{statuses[h.status]}</td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      )}
      {compare && (
        <p className="note">
          ‘—’는 근거 부족입니다. 평가 증가와 차트 점수는 서로 다른 지표입니다. 같은 게임이 여러
          검색어에 포함될 수 있습니다.
        </p>
      )}
    </>
  )
}
const params = new URLSearchParams(location.search)
const term = params.get('q')?.trim().slice(0, 80)
const initial = {
  q: term || '복싱 게임',
  topic: 'auto',
  country: Object.hasOwn(regions, params.get('country')) ? params.get('country') : 'KR',
  store: Object.hasOwn(markets, params.get('store')) ? params.get('store') : 'both',
  packages: term ? (params.get('packages') || '').slice(0, 180) : '',
}
function App() {
  const [view, setView] = useState(0),
    [form, setForm] = useState(initial),
    [data, setData] = useState([]),
    [current, setCurrent] = useState(0)
  const [history, setHistory] = useState([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  function show(records, id) {
    if (!records.length) throw Error('수집 기록이 없습니다.')
    const s = records[0],
      google = records.find((r) => r.store === 'google')
    setData(records)
    setCurrent(
      Math.max(
        0,
        records.findIndex((r) => r.id === id),
      ),
    )
    setForm({
      q: s.q,
      country: s.country,
      topic: s.topic,
      store: records.length > 1 ? 'both' : s.store,
      packages: google?.packages.join(', ') || '',
    })
    setView(0)
  }
  async function open(h) {
    try {
      setError('')
      setLoading(true)
      show(await request('run/' + h.run), h.id)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    request('history')
      .then(async (saved) => {
        setHistory(saved)
        if (!term && saved.length) show(await request('run/' + saved[0].run))
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [])
  async function search(params) {
    if (busy) return
    setBusy(true)
    setError('')
    setData([])
    try {
      const { file, ...input } = params
      if (file && file.size > 5_000_000) throw Error('5MB 이하의 HTML을 사용하세요.')
      if (input.store === 'apple') input.packages = ''
      const entries = await request('collect', {
        ...input,
        html: file ? await file.text() : undefined,
      })
      show(entries)
      setHistory(await request('history'))
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  const selectWord = (word) => {
    setForm({ ...form, q: word, topic: 'auto', file: null, packages: '' })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const disabled = busy || loading
  return (
    <>
      <header>
        <div className="wrap top">
          <a href="/" className="brand" title="시장 대시보드">
            <span className="logo">
              <i />
              <i />
              <i />
            </span>
            Scout / ASO
          </a>
          <nav>
            {[0, 3, 4, 1, 2].map((i) => (
              <button
                disabled={disabled}
                onClick={() => {
                  setView(i)
                  setError('')
                }}
                key={views[i]}
                aria-current={view === i ? 'page' : undefined}
              >
                {views[i]}
              </button>
            ))}
          </nav>
          <a className="guide" target="_blank" rel="noreferrer" href="/guide.html">
            <BookOpen size={21} />
            지표 가이드
          </a>
          <a className="outline" href="/">
            대시보드
          </a>
        </div>
      </header>
      <main className="wrap">
        <div className="title">
          <h1>{views[view]}</h1>
          {view >= 3 ? (
            <a
              className="outline"
              href="https://github.com/MikeShin0822/aso-tools/tree/scout-data"
              rel="noreferrer"
              target="_blank"
            >
              <ExternalLink size={17} />
              일일 보고서
            </a>
          ) : view !== 0 ? (
            <a className="outline" href="/api/export" download>
              <Download size={18} />
              전체 이력
            </a>
          ) : (
            <button
              className="outline"
              disabled={!data.some((d) => d.rows.length)}
              onClick={() => download(data)}
            >
              <Download size={18} /> CSV 내보내기
            </button>
          )}
        </div>
        {error && (
          <div className="warn" role="alert">
            {error}
          </div>
        )}
        {loading ? (
          <p role="status">이력 확인 중…</p>
        ) : view >= 3 ? (
          <Insights reviews={view === 4} showReviews={() => setView(4)} request={request} />
        ) : view !== 0 ? (
          <Archive key={view} history={history} open={open} compare={view === 1} />
        ) : (
          <>
            <Toolbar
              key={data[0]?.id || 'new'}
              form={form}
              setForm={setForm}
              onSearch={search}
              busy={busy}
            />
            {busy ? (
              <div className="empty" role="status">
                <RefreshCw className="spin" />
                <h3>스토어 데이터를 확인하고 있습니다.</h3>페이지별 요청 간격을 두고 수집합니다.
                스토어에 따라 1분 이상 걸릴 수 있습니다.
              </div>
            ) : data.length ? (
              <Report data={data} current={current} setCurrent={setCurrent} onTerm={selectWord} />
            ) : (
              <div className="empty">
                <ChartColumn size={32} />
                <h2>첫 키워드를 수집해 보세요</h2>
                <p>
                  App Store는 무료 검색 API로, Google Play는 공개 카테고리와 상세 페이지로 경쟁
                  게임을 찾습니다.
                </p>
                <div className="terms">
                  {['복싱 게임', '골프 게임', '퍼즐 게임', '파쿠르', '축구 게임'].map((q) => (
                    <button key={q} onClick={() => selectWord(q)}>
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </main>
      <footer className="wrap">
        Scout / ASO　·　직접 수집한 기록은 이 컴퓨터의 SQLite에 저장됩니다.
      </footer>
    </>
  )
}
createRoot(document.getElementById('root')).render(<App />)
