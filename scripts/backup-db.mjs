import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'

const dbPath = process.env.DB_PATH ?? './data/app.db'
const outDir = process.env.BACKUP_DIR ?? path.join(path.dirname(dbPath), 'backups')
const keepCount = Math.max(1, Number.parseInt(process.env.BACKUP_KEEP ?? '14', 10) || 14)

fs.mkdirSync(outDir, { recursive: true })

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
const target = path.join(outDir, `app-${stamp}.db`)

const db = new Database(dbPath, { fileMustExist: true, timeout: 5000 })
await db.backup(target)
db.close()

// 自动轮转清理旧备份（默认保留最近 14 份），防止长期定时任务写满小规格服务器磁盘
const backups = fs
  .readdirSync(outDir)
  .filter((name) => /^app-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.db$/.test(name))
  .sort()

const expired = backups.slice(0, Math.max(0, backups.length - keepCount))
for (const name of expired) {
  try {
    fs.unlinkSync(path.join(outDir, name))
  } catch {
    // 忽略并发清理或只读残留错误，不影响主备份退出码
  }
}

console.log(
  `backup saved: ${target}${expired.length > 0 ? ` (pruned ${expired.length} old backup(s), keeping ${keepCount})` : ''}`,
)
