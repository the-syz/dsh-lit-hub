// 把早期 lit-hub 建在 lh- 前缀下的论文会话，迁移成与伴读同一套的 dpr- 前缀。
//
// 为什么需要：伴读的工具用 paperFromSessionId(exec.agent.id) 反解当前论文，
// 只认 dpr-<base64url(topic/name)>[-n]。lh- 会话在界面上还能看到，但工具定位不到论文。
//
// 用法：
//   node tools/migrate-session-ids.mjs                 # 只看会怎么改（dry-run）
//   node tools/migrate-session-ids.mjs --apply         # 真的改（DSH 必须先完全退出）
//   node tools/migrate-session-ids.mjs --wait --apply  # 等 DSH 进程消失后再改，并写报告
//
// 改的东西（三处，缺一不可）：
//   1) ~/.dsh/sessions/<scope>/<oldId>/  → <newId>/（目录改名）
//   2) 会话文件内部首行的 "id"（session.v4.jsonl.zstd，zstd 解压→换 id→重压）
//   3) ~/.dsh/storages/**.json(,jsonl) 里出现的旧 id → 新 id
// 旧目录不删除，整体移到 ~/.dsh/lit-hub/migrated-sessions/<oldId>/ 以便回滚。

import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import zlib from 'node:zlib'
import { execFileSync } from 'node:child_process'

const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
const SESSIONS = path.join(DSH_HOME, 'sessions')
const STORAGES = path.join(DSH_HOME, 'storages')
const BACKUP = path.join(DSH_HOME, 'lit-hub', 'migrated-sessions')
const REPORT = path.join(DSH_HOME, 'lit-hub', 'session-migration-report.txt')

const argv = process.argv.slice(2)
const APPLY = argv.includes('--apply')
const WAIT = argv.includes('--wait')
const FORCE = argv.includes('--force')

const log = (msg) => {
  const line = `[${new Date().toISOString()}] ${msg}`
  console.log(line)
  try {
    fs.mkdirSync(path.dirname(REPORT), { recursive: true })
    fs.appendFileSync(REPORT, line + '\n', 'utf8')
  } catch { /* 报告写不进去不影响迁移 */ }
}

function appRunning() {
  try {
    const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq DeepSeek Harness.exe'], { encoding: 'utf8' })
    return /DeepSeek Harness\.exe/i.test(out)
  } catch {
    return false
  }
}

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64url')

/** lh-<b64>[-n] → { b64part, n } */
function parseOld(id) {
  const rest = id.slice('lh-'.length)
  const m = /^(.*)-(\d+)$/.exec(rest)
  if (m && m[1]) return { body: m[1], n: Number(m[2]) }
  return { body: rest, n: 1 }
}

/** 某个 scope 目录里已占用的 dpr-<body>-[n] */
function usedNumbers(dir, body) {
  const prefix = `dpr-${body}`
  const used = new Set()
  let entries = []
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return used }
  for (const e of entries) {
    if (!e.isDirectory()) continue
    if (e.name === prefix) used.add(1)
    else if (e.name.startsWith(prefix + '-')) {
      const n = Number(e.name.slice(prefix.length + 1))
      if (Number.isFinite(n) && n > 0) used.add(n)
    }
  }
  return used
}

function nextFree(used, start) {
  let n = start
  while (used.has(n)) n += 1
  return n
}

function recompressWithNewId(file, oldId, newId) {
  const buf = fs.readFileSync(file)
  const raw = zlib.zstdDecompressSync(buf).toString('utf8')
  const lines = raw.split('\n')
  const head = JSON.parse(lines[0])
  if (head.id !== oldId) throw new Error(`首行 id 不是 ${oldId}：${head.id}`)
  head.id = newId
  lines[0] = JSON.stringify(head)
  const out = zlib.zstdCompressSync(Buffer.from(lines.join('\n'), 'utf8'))
  fs.writeFileSync(file, out)
  return head
}

function collectStorages() {
  const files = []
  const walk = (dir) => {
    let entries = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const full = path.join(dir, e.name)
      if (e.isDirectory()) walk(full)
      else if (/\.(json|jsonl)$/i.test(e.name)) files.push(full)
    }
  }
  walk(STORAGES)
  return files
}

function plan() {
  const moves = []
  let scopes = []
  try { scopes = fs.readdirSync(SESSIONS, { withFileTypes: true }).filter((e) => e.isDirectory()) } catch { /* 无会话目录 */ }
  for (const scope of scopes) {
    const dir = path.join(SESSIONS, scope.name)
    let entries = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { continue }
    for (const e of entries) {
      if (!e.isDirectory() || !e.name.startsWith('lh-')) continue
      const { body, n } = parseOld(e.name)
      const used = usedNumbers(dir, body)
      const target = nextFree(used, n)
      const newId = `dpr-${body}-${target}`
      moves.push({ scope: scope.name, dir, oldId: e.name, newId, body, from: n, to: target })
    }
  }
  return moves
}

function applyMove(mv) {
  const src = path.join(mv.dir, mv.oldId)
  const dst = path.join(mv.dir, mv.newId)
  if (fs.existsSync(dst)) throw new Error('目标已存在：' + dst)
  fs.mkdirSync(dst, { recursive: true })
  for (const f of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, f.name)
    const d = path.join(dst, f.name)
    fs.copyFileSync(s, d)
  }
  // 会话文件内部首行 id
  const main = fs.readdirSync(dst).find((n) => /^session\..*\.zstd$/.test(n))
  if (main) recompressWithNewId(path.join(dst, main), mv.oldId, mv.newId)
  // 旧目录挪到备份区（不删，可回滚）
  fs.mkdirSync(BACKUP, { recursive: true })
  const backupDir = path.join(BACKUP, mv.oldId)
  if (fs.existsSync(backupDir)) fs.rmSync(backupDir, { recursive: true, force: true })
  fs.renameSync(src, backupDir)
  log(`moved ${mv.oldId} → ${mv.newId}（旧目录备份在 ${backupDir}）`)
}

function patchStorages(moves) {
  const map = new Map(moves.map((m) => [m.oldId, m.newId]))
  if (!map.size) return 0
  let touched = 0
  for (const file of collectStorages()) {
    let text = ''
    try { text = fs.readFileSync(file, 'utf8') } catch { continue }
    let next = text
    for (const [oldId, newId] of map) {
      if (next.includes(oldId)) next = next.split(oldId).join(newId)
    }
    if (next !== text) {
      fs.writeFileSync(file, next, 'utf8')
      touched += 1
      log(`patched ${path.relative(DSH_HOME, file)}`)
    }
  }
  return touched
}

async function main() {
  if (WAIT) {
    log('等待 DeepSeek Harness 退出…')
    const started = Date.now()
    while (appRunning()) {
      if (Date.now() - started > 30 * 60 * 1000) { log('等待超时（30 分钟），放弃。'); return }
      await new Promise((r) => setTimeout(r, 3000))
    }
    // 退出后等它把文件刷完
    await new Promise((r) => setTimeout(r, 4000))
    log('检测到 DSH 已退出，开始迁移。')
  }

  const moves = plan()
  if (!moves.length) { log('没有需要迁移的 lh- 会话。'); return }
  for (const m of moves) log(`plan ${m.scope}/${m.oldId} → ${m.newId}  (n ${m.from} → ${m.to})`)

  if (!APPLY) { log('dry-run：加 --apply 才会真的改。'); return }
  if (appRunning() && !FORCE) {
    log('DSH 还在运行，拒绝写入（会和运行中的会话状态打架）。先完全退出，或用 --wait / --force。')
    process.exitCode = 2
    return
  }
  if (appRunning() && FORCE) log('注意：DSH 仍在运行，按 --force 继续（只动磁盘上没人打开过的会话）。')
  for (const m of moves) applyMove(m)
  const touched = patchStorages(moves)
  log(`完成：迁移 ${moves.length} 个会话，改到 ${touched} 个 storages 文件。`)
}

main().catch((err) => { log('失败：' + (err && err.stack || err)); process.exitCode = 1 })
