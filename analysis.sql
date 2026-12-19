-- SQLite. Run from the repository with: sqlite3 -header -csv data/scout.sqlite < analysis.sql
-- Flatten saved observations into one row per app. Catalog candidates have no position.
-- Keep repeated observations; filter to one success per day before fitting time-series models.
SELECT
  s.id AS snapshot_id, s.run, s.observed AS observed_utc,
  s.summary ->> '$.country' AS country, s.summary ->> '$.language' AS language,
  s.summary ->> '$.store' AS store, s.summary ->> '$.mode' AS source_mode,
  s.summary ->> '$.status' AS status, s.summary ->> '$.topic' AS topic,
  s.summary ->> '$.q' AS keyword, s.scope AS comparison_panel,
  s.summary ->> '$.metrics.version' AS model, s.summary ->> '$.metrics.competition' AS competition,
  s.summary ->> '$.metrics.demand' AS demand_signal, s.summary ->> '$.metrics.source' AS demand_source,
  s.summary ->> '$.chartDate' AS chart_date,
  a.value ->> '$.id' AS store_id, a.value ->> '$.title' AS title,
  a.value ->> '$.developer' AS developer, a.value ->> '$.category' AS category,
  a.value ->> '$.origin' AS origin, a.value ->> '$.position' AS source_position,
  a.value ->> '$.match' AS title_match, a.value ->> '$.ratings' AS rating_count,
  a.value ->> '$.rating' AS rating, a.value ->> '$.chartRank' AS chart_rank,
  a.value ->> '$.gained' AS rating_count_change, a.value ->> '$.delta' AS position_change
FROM snapshots s, json_each(s.payload,'$.rows') a
WHERE COALESCE(a.value ->> '$.unverified',0) = 0
ORDER BY s.observed, s.id, a.key;
