// npm run audit             每条一行，有阻止项时退出码为 1
// npm run audit -- --json   输出完整的机器可读报告
import { audit, disk } from './audit.ts'

const report = audit(disk(new URL('../', import.meta.url)))
if (process.argv.includes('--json')) console.log(JSON.stringify(report, null, 1))
else {
  for (const row of report.rows)
    console.log([row.status, row.id, row.name, row.coverage, ...row.doubts, ...row.links.map((l) => `仅外链 ${l.link}`)].join(' | '))
  const doubtful = report.rows.filter((r) => r.doubts.length).length
  console.log(`共 ${report.rows.length} 条，待核 ${doubtful} 条，阻止 ${report.errors.length} 项`)
  for (const text of report.errors) console.error('阻止 | ' + text)
}
process.exitCode = report.errors.length ? 1 : 0
