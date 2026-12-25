import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import * as schema from './schema'

const dbPath = process.env.DB_PATH ?? './data/app.db'
if (dbPath !== ':memory:') {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })
}

const sqlite = new Database(dbPath)
sqlite.pragma('journal_mode = WAL')
sqlite.pragma('foreign_keys = ON')
sqlite.pragma('busy_timeout = 5000')
sqlite.pragma('synchronous = NORMAL')
// checkpoint 后把空闲的 -wal 文件截断到 64MB 以内，避免长期运行无限增长
sqlite.pragma('journal_size_limit = 67108864')

export const db = drizzle(sqlite, { schema })
export { sqlite }
export * from './schema'
