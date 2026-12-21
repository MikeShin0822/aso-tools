import React, { useState, useEffect } from 'react'
import { ArrowUpRight, ChevronRight, RefreshCw } from 'lucide-react'
import { modes, regions, playUrl } from '../lib/catalog.js'
import { themes } from '../lib/reviews.js'
import './insights.css'

const fmt = (n) => (n == null ? '—' : n.toLocaleString('ko-KR', { maximumFractionDigits: 2 }))
const labels = { pick: '추천', wait: '관찰 중', skip: '기준 밖' }
const panel = (g) => g.country + ' · ' + modes[g.mode]
const key = (g) => JSON.stringify([panel(g), g.topic, g.packages])
const ratio = (n, total) => (total ? Math.round((100 * n) / total) + '%' : '—')
function Choice({ label, value, options, change }) {
  return (
    <label className="choice">
      {label}
      <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
        {options.map(([id, title]) => (
          <option value={id} key={id}>
            {title}
          </option>
        ))}
      </select>
    </label>
  )
}
function Meter({ value, green }) {
  return value == null ? (
    '—'
  ) : (
    <div className={'meter ' + (green ? 'positive' : '')}>
      <span>
        <i style={{ width: value + '%' }} />
      </span>
      {value}
    </div>
  )
}
function Discover({ groups, rules, open }) {
  const [filter, setFilter] = useState('all')
  const list = groups.filter((g) => filter === 'all' || filter === g.verdict)
  const picks = groups.filter((g) => g.verdict === 'pick')
  return (
    <>
      <div className="metrics">
        <div>
          관측 장르<strong>{groups.length}</strong>
        </div>
        <div>
          추천 장르<strong className="recommended">{picks.length}</strong>
        </div>
        <div>
          수요 산출 가능
          <strong>
            {groups.filter((g) => g.demand != null).length}
            <span className="small"> / {groups.length}</span>
          </strong>
        </div>
        <div>
          리뷰 보유 장르
          <strong>
            {groups.filter((g) => g.reviews.count).length}
            <span className="small"> / {groups.length}</span>
          </strong>
        </div>
      </div>
      <div className="subhead">
        <h2>{groups[0].derived ? '자동 발굴 세부 장르' : '장르별 기회 점수'}</h2>
        <Choice
          label="판정"
          value={filter}
          change={setFilter}
          options={[['all', '전체'], ...Object.entries(labels)]}
        />
      </div>
      <p className="note">
        최근 {rules.window}일 중 {rules.minDays}일 이상 관측하고, 수요 {rules.minDemand} 이상과 경쟁{' '}
        {rules.maxCompetition} 이하를 모두 충족하면 추천합니다. 수요는 평가 수 증가로 추정합니다.
      </p>
      {groups[0].derived && (
        <p className="hypothesis">
          수집한 게임 제목을 32개 세부 장르 규칙으로 분류했습니다. 개발사명 2개와 게임 3개 이상을
          확인한 후보입니다. 장르명을 눌러 근거를 살펴보세요.
        </p>
      )}
      {!list.length ? (
        <div className="empty">해당 조건에 맞는 장르가 없습니다.</div>
      ) : (
        <div className="scroll">
          <table className="prospects">
            <thead>
              <tr>
                {[
                  '장르',
                  '판정',
                  '기회',
                  '수요',
                  '경쟁',
                  '평가 증가/일',
                  '공통/관련 게임',
                  '관측일',
                  '판정 근거',
                  '리뷰',
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map((g) => (
                <tr key={key(g)}>
                  <td>
                    {g.derived ? (
                      <details className="niche">
                        <summary>
                          <b>{g.genre}</b> · 개발사명 {g.derived.publishers}개
                        </summary>
                        <small>관련 검색어　{g.derived.seenIn.join(' · ')}</small>
                        <small>게임 예시　{g.derived.examples.join(' · ')}</small>
                      </details>
                    ) : (
                      <>
                        <b>{g.genre}</b>
                        <small>{g.queries.join(' · ')}</small>
                      </>
                    )}
                  </td>
                  <td>
                    <span className={'badge ' + g.verdict}>{labels[g.verdict]}</span>
                  </td>
                  <td>
                    <b>{fmt(g.score)}</b>
                  </td>
                  <td>
                    <Meter value={g.demand} green />
                  </td>
                  <td>
                    <Meter value={g.competition} />
                  </td>
                  <td>{fmt(g.perDay)}</td>
                  <td>
                    {g.growthSample} / {g.size}
                  </td>
                  <td>{g.days}일</td>
                  <td>
                    {g.reason}
                    {g.evidence && (
                      <small>
                        근거 {g.evidence.weight}% · 평가 0건 {g.evidence.zeros}개 · 지속 성장{' '}
                        {g.evidence.matched
                          ? g.evidence.sustained + '/' + g.evidence.matched
                          : '집계 전'}
                      </small>
                    )}
                    {g.shared && <small>동일 Play 표본 {g.shared.join(' · ')}</small>}
                    {g.chart != null && <small>무료 게임 차트 {g.chart}위</small>}
                  </td>
                  <td>
                    <button
                      className="reviewLink"
                      onClick={() => open(g)}
                      aria-label={g.genre + ' 리뷰 분석'}
                    >
                      {g.reviews.count ? g.reviews.count + '건' : '보기'}
                      <ChevronRight size={15} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <details className="panel">
        <summary>산식과 표본 기준</summary>
        <p>
          기본 장르는 각 검색 조건의 상위 10개 검증 게임 중 제목이 관련된 게임을 모읍니다. 자동
          발굴은 검증된 전체 제목에서 분류한 뒤 평가 수가 많은 10개까지 남깁니다. 두 경우 모두 앱 ID
          중복을 제거합니다. 2세대 모델은 평가가 있는 앱의 중앙값, 상위 3개 중앙값과 제목 일치율로
          경쟁을 계산합니다.
        </p>
        <p>
          같은 게임을 18시간 이상 간격으로 관측해 게임별 일평균 평가 증가량의 중앙값을 구합니다. 그
          값의 게임 간 중앙값을 g로 두고 수요를 50 × log₁₀(1 + g)로 계산합니다. 100점을 상한으로
          둡니다.
        </p>
        <p>
          관련 게임의 60% 이상이면서 최소 3개가 비교 가능해야 합니다. 기회 점수는 √(수요 × (100 −
          경쟁))에 표본 범위와 관측일에 따른 근거 가중치를 곱합니다. 비교작의 60% 이상이 지속
          성장해야 추천합니다. 차트와 리뷰는 참고 자료입니다. 스토어별 집계 범위가 다르므로 같은
          출처 안에서 비교하세요.
        </p>
      </details>
    </>
  )
}

function Reviews({ group }) {
  const [tag, setTag] = useState('')
  const stats = group.reviews
  const active = stats.topics.find((t) => t.key === tag)
  const apps = group.apps.filter((a) => !active || a.reviews.topics[active.key])
  if (!stats.count)
    return (
      <div className="empty">
        <h3>분석할 리뷰가 없습니다</h3>
        <p>
          {group.genre}의 관련 게임에서 별점이 표시된 공개 리뷰를 확인하지 못했습니다. 다른 장르나
          수집 방법을 선택하세요.
        </p>
      </div>
    )
  const recurring = stats.topics.find((t) => t.lowApps >= 2)
  return (
    <>
      <div className="metrics">
        <div>
          리뷰 표본
          <strong>
            {stats.count}
            <span className="small"> / {stats.apps}개 게임</span>
          </strong>
        </div>
        <div>
          낮은 별점 · 1~2점
          <strong>
            {stats.low}
            <span className="small"> ({ratio(stats.low, stats.count)})</span>
          </strong>
        </div>
        <div>
          보통 · 3점<strong>{stats.mid}</strong>
        </div>
        <div>
          높은 별점 · 4~5점<strong>{stats.high}</strong>
        </div>
      </div>
      <div className="subhead">
        <h2>{group.genre} 리뷰 주제</h2>
        <span>
          관측일 {group.date} · 주제 분류 {stats.tagged} / {stats.count}건
        </span>
      </div>
      <p className="note">
        공개 상세 페이지에 노출된 리뷰 표본입니다. 한 리뷰가 여러 주제를 언급할 수 있습니다. 별점은
        리뷰 전체에 매겨진 값입니다.
      </p>
      {group.apps.some((a) => a.reviewsAt) && (
        <p className="note">
          상세 페이지를 다시 읽지 못한 게임은 같은 날 앞서 확인한 리뷰 집계를 사용했습니다.
        </p>
      )}
      {recurring && (
        <p className="hypothesis">
          <b>
            {recurring.lowApps}개 게임의 낮은 별점 리뷰에서 ‘{recurring.name}’ 언급
          </b>
          <span>{recurring.action}</span>
        </p>
      )}
      <div className="topicGrid">
        {stats.topics.map((t) => (
          <button
            className="topicRow"
            aria-pressed={tag === t.key}
            key={t.key}
            onClick={() => setTag(tag === t.key ? '' : t.key)}
          >
            <b>{t.name}</b>
            <span className="stack" aria-hidden="true">
              <i style={{ width: ratio(t.low, t.mentions) }} />
              <i style={{ width: ratio(t.mentions - t.high - t.low, t.mentions) }} />
              <i style={{ width: ratio(t.high, t.mentions) }} />
            </span>
            <span className="tagCount">{t.mentions}건</span>
            <small>
              낮음 {t.low} · 보통 {t.mentions - t.low - t.high} · 높음 {t.high}
            </small>
          </button>
        ))}
      </div>
      {active && (
        <p className="note">
          <b>{active.name} 검증 제안</b>　{active.action}{' '}
          <button className="text" onClick={() => setTag('')}>
            필터 해제
          </button>
        </p>
      )}
      <div className="subhead appHead">
        <h2>경쟁작별 표본</h2>
        <span>
          {active ? active.name + ' 언급 게임' : '전체 게임'} · {apps.length}개
        </span>
      </div>
      <div className="scroll">
        <table className="prospects">
          <thead>
            <tr>
              {['게임', '전체 평점', '표본', '1~2점', '3점', '4~5점', '낮은 별점의 언급 주제'].map(
                (h) => (
                  <th key={h}>{h}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {apps.map((a) => {
              const r = a.reviews
              const url =
                group.store === 'apple'
                  ? 'https://apps.apple.com/' +
                    group.country.toLowerCase() +
                    '/app/id' +
                    encodeURIComponent(a.id)
                  : playUrl(a.id, { country: group.country, language: regions[group.country][1] })
              return (
                <tr key={a.id}>
                  <td>
                    <a target="_blank" rel="noreferrer" href={url}>
                      {a.title} <ArrowUpRight size={15} />
                    </a>
                  </td>
                  <td>{fmt(a.rating)}</td>
                  <td>{r.count}</td>
                  <td>{r.low}</td>
                  <td>{r.mid}</td>
                  <td>{r.high}</td>
                  <td>
                    {Object.entries(r.topics)
                      .filter(([, v]) => v.low)
                      .map(([k, v]) => themes[k][0] + ' ' + v.low)
                      .join(' · ') || '—'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}
export default function Insights({ reviews, showReviews, request }) {
  const [kind, setKind] = useState('base')
  const [source, setSource] = useState('daily'),
    [market, setMarket] = useState(''),
    [selected, select] = useState('')
  const [report, setReport] = useState(null),
    [error, setError] = useState(''),
    [retry, reload] = useState(0)
  useEffect(() => {
    let stale = false
    setError('')
    setReport(null)
    request('insights?source=' + source)
      .then((r) => {
        if (!stale) setReport(r)
      })
      .catch((e) => {
        if (!stale) setError(e.message)
      })
    return () => {
      stale = true
    }
  }, [source, retry, request])
  const panels = [...new Set((report?.groups || []).map(panel))].sort()
  const current = panels.includes(market) ? market : panels[0]
  const all = (report?.groups || []).filter((g) => panel(g) === current)
  const n = all.filter((g) => g.derived).length
  const scope = n ? kind : 'base'
  const groups = all.filter((g) => (scope === 'auto' ? g.derived : !g.derived))
  const group =
    groups.find((g) => key(g) === selected) || groups.find((g) => g.reviews.count) || groups[0]
  return (
    <section className="intel">
      <div className="controls">
        <Choice
          label="데이터"
          value={source}
          change={setSource}
          options={[
            ['daily', 'GitHub 매일 수집'],
            ['local', '직접 수집 이력'],
            ['batch', '로컬 배치'],
          ]}
        />
        {!!groups.length && (
          <Choice
            label="시장"
            value={current}
            change={setMarket}
            options={panels.map((k) => [k, k])}
          />
        )}
        {n > 0 && (
          <Choice
            label="분류"
            value={scope}
            change={setKind}
            options={[
              ['base', '기본 장르'],
              ['auto', '자동 발굴 · ' + n + '개'],
            ]}
          />
        )}
        {reviews && group && (
          <Choice
            label="장르"
            value={key(group)}
            change={select}
            options={groups.map((g) => [
              key(g),
              g.genre +
                ' · ' +
                g.reviews.count +
                '건' +
                (g.packages?.length ? ' (' + g.packages[0] + ')' : ''),
            ])}
          />
        )}
        {report && <span>{report.asOf} KST 기준</span>}
      </div>
      {error ? (
        <div className="warn" role="alert">
          {error}　
          <button className="text" onClick={() => reload(retry + 1)}>
            다시 시도
          </button>
        </div>
      ) : !report ? (
        <p className="empty" role="status">
          <RefreshCw className="spin" size={20} /> 보고서를 불러오고 있습니다.
        </p>
      ) : !group ? (
        <div className="empty">
          최근 관측이 없습니다. 키워드 분석에서 게임을 수집하거나 GitHub 매일 수집을 선택하세요.
        </div>
      ) : reviews ? (
        <Reviews key={key(group) + source} group={group} />
      ) : (
        <Discover
          key={current + scope + source}
          groups={groups}
          rules={report.rules}
          open={(g) => {
            select(key(g))
            showReviews()
            window.scrollTo(0, 0)
          }}
        />
      )}
    </section>
  )
}
