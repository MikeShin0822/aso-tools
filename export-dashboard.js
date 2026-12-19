import { build } from 'vite'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// The portable copy works without a server and refreshes from the same public source.
const source = process.argv[2] || join(process.env.SCOUT_OUTPUT || 'data/daily', 'dashboard.json')
const report = JSON.parse(readFileSync(source, 'utf8'))
if (report?.schema !== 1 || !report.markets?.length || !report.asOf)
  throw Error('대시보드 집계 파일을 확인하세요.')
const { output } = await build({
  mode: 'standalone',
  build: {
    write: false,
    cssCodeSplit: false,
    rolldownOptions: {
      input: 'src/Dashboard.jsx',
      output: { format: 'iife' },
    },
  },
})
const scripts = output.filter((file) => file.type === 'chunk')
const styles = output.filter((file) => file.fileName.endsWith('.css'))
if (scripts.length !== 1 || styles.length !== 1) throw Error('단일 파일로 묶을 수 없습니다.')
const script = scripts[0].code,
  css = styles[0].source
if (/<\/script/i.test(script) || /<\/style/i.test(css)) throw Error('인라인 태그 충돌')
// Prevent any store-supplied string from escaping the JSON tag.
const data = JSON.stringify(report).replaceAll('<', '\\u003c')
const html = readFileSync('index.html', 'utf8')
  .replace('</head>', () => '<style>' + css + '</style></head>')
  .replace(
    '<script type="module" src="/src/main.jsx"></script>',
    () =>
      '<script id="report-data" type="application/json">' +
      data +
      '</script><script>' +
      script +
      '</script>',
  )
mkdirSync('dist-dashboard', { recursive: true })
writeFileSync('dist-dashboard/Scout-ASO.html', html)
console.log('dist-dashboard/Scout-ASO.html', report.asOf, report.markets.length, 'markets')
