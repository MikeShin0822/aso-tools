import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { normalize } from './catalog.js'
import { DAY, analyze, version } from './metrics.js'
import { collectStore } from './collectors.js'
import { createClient } from './network.js'

export function openDb(file = process.env.ASO_DB || 'data/scout.sqlite') {
  if (file !== ':memory:') mkdirSync(dirname(resolve(file)), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS snapshots (
      id INTEGER PRIMARY KEY, run TEXT NOT NULL, scope TEXT NOT NULL,
      observed TEXT NOT NULL, summary TEXT NOT NULL, payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS by_scope ON snapshots(scope, observed);
    CREATE INDEX IF NOT EXISTS by_run ON snapshots(run);
  `)
  return {
    close: () => db.close(),
    save(snap, run) {
      const { country, language, mode, topic, q, packages, capturedAt } = snap
      const scope = JSON.stringify([
        version,
        country,
        language,
        mode,
        topic,
        q.toLowerCase(),
        packages,
      ])
      const before = (n) => new Date(Date.parse(capturedAt) - n * DAY).toISOString()
      const baseline = db
        .prepare(
          `SELECT payload FROM snapshots
        WHERE scope=? AND observed BETWEEN ? AND ?
        AND json_extract(summary,'$.status') IN ('ok','partial')
        ORDER BY observed DESC, id DESC LIMIT 1`,
        )
        .get(scope, before(35), before(1))
      snap.metrics = analyze(snap, baseline && JSON.parse(baseline.payload))
      snap.run = run
      const { rows, sources, ...summary } = snap
      summary.size = rows.length
      const result = db
        .prepare('INSERT INTO snapshots(run,scope,observed,summary,payload) VALUES(?,?,?,?,?)')
        .run(run, scope, capturedAt, JSON.stringify(summary), JSON.stringify(snap))
      return { ...snap, id: result.lastInsertRowid }
    },
    history(limit = 500) {
      return db
        .prepare('SELECT id,summary FROM snapshots ORDER BY id DESC LIMIT ?')
        .all(limit)
        .map((r) => ({ ...JSON.parse(r.summary), id: r.id }))
    },
    run(run) {
      return db
        .prepare('SELECT id,payload FROM snapshots WHERE run=? ORDER BY id')
        .all(run)
        .map((r) => ({ ...JSON.parse(r.payload), id: r.id }))
    },
    *recent(days) {
      const since = new Date(Date.now() - days * DAY).toISOString()
      for (const r of db
        .prepare('SELECT payload FROM snapshots WHERE observed >= ? ORDER BY id')
        .iterate(since)) {
        yield JSON.parse(r.payload)
      }
    },
    *export() {
      for (const r of db.prepare('SELECT id,payload FROM snapshots ORDER BY id').iterate()) {
        yield { ...JSON.parse(r.payload), id: r.id }
      }
    },
  }
}
export function collector(db, get = createClient()) {
  return async (input) => {
    const spec = normalize(input)
    const run = randomUUID()
    const markets = spec.store === 'both' ? ['apple', 'google'] : [spec.store]
    const results = await Promise.all(markets.map((store) => collectStore(get, { ...spec, store })))
    return results.map((result) => db.save(result, run))
  }
}
