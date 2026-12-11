import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'

const dbPath = process.env.DB_PATH ?? './data/app.db'
const outDir = process.env.BACKUP_DIR ?? path.join(path.dirname(dbPath), 'backups')
fs.mkdirSync(outDir, { recursive: true })

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
const target = path.join(outDir, `app-${stamp}.db`)

const db = new Database(dbPath, { fileMustExist: true, timeout: 5000 })
await db.backup(target)
db.close()

console.log(`backup saved: ${target}`)
