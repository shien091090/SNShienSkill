import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionContextUsage, SessionRateLimit } from 'claude-code'

import type { Gauge, ReleaseBoard, ReleaseEntry, Tokens, UnityProject } from '../types'
import { TAG_CHARS, TOAST_SCRIPT, toastText } from './notify'
import {
  buildBoard, daysUntil, DEFAULT_CREDENTIALS, isCompanyEdition, LOBBY_REPO, parseLsRemote, parseSheet, parseSheetRows,
  shortDate, signJwt, SUBMISSION_CSV, SUBMISSION_SHEET_VALUES, TOKEN_URL,
} from './release'
import type { ServiceAccount } from './release'
import { addTodo, parseTodos, removeTodo, todayText } from './todo'

const gauges = atom({ plugin: 'dashboard', key: 'gauges' } as const, [] as Gauge[])
const model = atom({ plugin: 'dashboard', key: 'model' } as const, '')
const tokens = atom({ plugin: 'dashboard', key: 'tokens' } as const, { input: 0, output: 0 } as Tokens)
const cost = atom({ plugin: 'dashboard', key: 'cost' } as const, null as number | null)
// 目前 Unity MCP 連接到的專案; 沒有 Unity Editor 連線時是 null
const unityProject = atom({ plugin: 'dashboard', key: 'unityProject' } as const, null as UnityProject | null)
// 公司版才有: 進測中的版本與送審日; 還沒抓過是 null
const release = atom({ plugin: 'dashboard', key: 'release' } as const, null as ReleaseBoard | null)
// session 名稱: 改名時直接跑 /rename 寫進 session, 遠端(Remote Control)也會跟著換
const title = atom({ plugin: 'dashboard', key: 'title' } as const, '')
const isEditing = atom({ plugin: 'dashboard', key: 'isEditing' } as const, false)
// 自動命名: Claude Code 本身會替 session 取 AI 標題並寫進對話紀錄檔, 還沒有名稱時讀那個來用
const transcriptPath = atom({ plugin: 'dashboard', key: 'transcriptPath' } as const, '')
const isAutoTitle = atom({ plugin: 'dashboard', key: 'isAutoTitle' } as const, false)
// 快捷按鈕列: 按「⋯ 快捷」展開, 選了其中一項就收起來
const isMenuOpen = atom({ plugin: 'dashboard', key: 'isMenuOpen' } as const, false)
// 點模型名稱展開的選單: 選了其中一個就收起來
const isModelMenuOpen = atom({ plugin: 'dashboard', key: 'isModelMenuOpen' } as const, false)
// 這個 session 跑過 /remote-control 就當作已啟動; 外掛讀不到真正的連線狀態, 再跑一次只會開狀態面板(斷開也在那裡)
// 在面板裡斷開時指令會印出 "Remote Control disconnected.", 看到就改回未啟動
const isRemoteOn = atom({ plugin: 'dashboard', key: 'isRemoteOn' } as const, false)
// 待辦面板顯示的清單; 檔案才是正本, 每次開面板與增刪後都重讀
const todos = atom({ plugin: 'dashboard', key: 'todos' } as const, [] as string[])
const TODO_PANE = 'dashboard-todo'
export const isRemoteDisconnected = (text: string | undefined) => /disconnected/i.test(text ?? '')
// 面板裡斷開時指令早已跑完, 那行字只會以指令輸出寫進對話紀錄, 要從那裡接
export const isRemoteDisconnectRow = (message: { type: string; name?: string; content: readonly unknown[] }) => {
  if (message.type === 'assistant') return false
  const text = JSON.stringify(message.content)
  const isCommandOutput = message.name === 'local_command' || text.includes('<local-command-stdout>')
  return isCommandOutput && /Remote Control disconnected/i.test(text)
}
// 快捷按鈕列的項目: 送出一段固定的 prompt, 或執行一個斜線指令
export const SAVE_STATE_PROMPT =
  '請記憶目前工作狀態,我要重開一個新的session再繼續,並給我重開session後要講什麼關鍵字才能繼續'
export const QUICK_ACTIONS = [
  { key: 'quick-save-state', label: '記憶工作狀態', prompt: SAVE_STATE_PROMPT },
  { key: 'quick-remote-control', label: '啟動RemoteControl', onLabel: 'RemoteControl 狀態', command: 'remote-control' },
  { key: 'quick-todo', label: 'Todo', pane: TODO_PANE },
] as const

// 點模型名稱展開的選單: label 要跟 prettyModel() 轉出來的名字一致, 才能標出目前選到哪個
export const MODEL_OPTIONS = [
  { key: 'model-sonnet', label: 'Sonnet 5.5', arg: 'sonnet' },
  { key: 'model-opus', label: 'Opus 5.5', arg: 'opus' },
  { key: 'model-haiku', label: 'Haiku 4.5', arg: 'haiku' },
  { key: 'model-fable', label: 'Fable 5.1', arg: 'fable' },
] as const

// 第一輪結束時 AI 標題可能還沒寫好, 晚一點再讀一次
const TITLE_RETRY_MS = 8_000

// 從對話紀錄找最新的名稱: 手動改的(custom-title)優先於 AI 取的(ai-title)
export function latestTitle(jsonl: string): { title: string; isAuto: boolean } | null {
  const lines = jsonl.split('\n')
  let ai: string | null = null
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!
    if (!line.includes('-title"')) continue
    try {
      const row = JSON.parse(line) as { type?: string; customTitle?: string; aiTitle?: string }
      if (row.type === 'custom-title' && row.customTitle) return { title: row.customTitle, isAuto: false }
      if (row.type === 'ai-title' && row.aiTitle && ai === null) ai = row.aiTitle
    } catch {
      // 不是完整的一列就略過
    }
  }
  return ai ? { title: ai, isAuto: true } : null
}

const LABELS: Record<string, string> = {
  five_hour: '5h',
  seven_day: '7d',
  spend_limit: '$$',
}
const ORDER = ['ctx', '5h', '7d']

// 區塊之間的分隔線
export const SEP = ' │ '
const MIN_BAR = 4
const MAX_BAR = 12
const EMPTY_BG = '#3a3a3a'

// 模型名稱: 平常是底色, 工作中有一道亮光從左掃到右, 前面加轉圈符號
const MODEL_BASE = '#d97757'
const MODEL_SHINE = '#ffe3d3'
const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']
const IDLE_MARK = '⠿'
const FRAME_MS = 100
const MODEL_POLL_MS = 1_000

// 模型識別字轉成好讀的名字: claude-opus-5-5[1m] → Opus 5.5
export function prettyModel(id: string): string {
  const m = id.match(/claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?/i)
  if (!m) return id.replace(/^claude\s+/i, '').trim()
  const name = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1)
  return m[3] ? `${name} ${m[2]}.${m[3]}` : `${name} ${m[2]}`
}

function mix(a: string, b: string, t: number): string {
  const pa = [1, 3, 5].map(i => parseInt(a.slice(i, i + 2), 16))
  const pb = [1, 3, 5].map(i => parseInt(b.slice(i, i + 2), 16))
  return '#' + pa.map((v, i) => Math.round(v + (pb[i]! - v) * t).toString(16).padStart(2, '0')).join('')
}

// 每個字的顏色: 亮光位置隨時間移動, 離亮光越近越亮
export function shimmer(name: string, now: number): string[] {
  const span = name.length + 6
  const pos = ((now / 80) % span) - 3
  return Array.from(name, (_, i) => mix(MODEL_BASE, MODEL_SHINE, Math.max(0, 1 - Math.abs(i - pos) / 2.5)))
}

export function spinnerAt(now: number): string {
  return SPINNER[Math.floor(now / FRAME_MS) % SPINNER.length]!
}

// token 數縮寫: 950 / 12.3k / 1.2M
export function fmtTokens(n: number): string {
  const short = (v: number, unit: string) => `${v.toFixed(1).replace(/\.0$/, '')}${unit}`
  if (n >= 1_000_000) return short(n / 1_000_000, 'M')
  if (n >= 1_000) return short(n / 1_000, 'k')
  return String(n)
}

// 終端機顯示寬度: 中日韓全形字佔 2 格
export function strWidth(text: string): number {
  let w = 0
  for (const ch of text) {
    const c = ch.codePointAt(0)!
    const isWide =
      (c >= 0x1100 && c <= 0x115f) ||
      (c >= 0x2e80 && c <= 0xa4cf) ||
      (c >= 0xac00 && c <= 0xd7a3) ||
      (c >= 0xf900 && c <= 0xfaff) ||
      (c >= 0xfe30 && c <= 0xfe4f) ||
      (c >= 0xff00 && c <= 0xff60) ||
      (c >= 0xffe0 && c <= 0xffe6)
    w += isWide ? 2 : 1
  }
  return w
}

// 第二行血條右邊的資訊: 本 session 的 token 與預估金額
export function infoText(t: Tokens, usd: number | null): string {
  const parts = [`Token消耗 in ${fmtTokens(t.input)}  out ${fmtTokens(t.output)}`]
  if (usd !== null) parts.push(`~$${usd.toFixed(2)}`)
  return parts.join(SEP)
}

export function toGauges(rateLimits: SessionRateLimit[], context: SessionContextUsage): Gauge[] {
  const list: Gauge[] = rateLimits.map(r => ({
    label: LABELS[r.kind] ?? r.kind,
    used: r.percentUsed,
    resetsAt: r.resetsAt,
  }))
  if (context.percent !== undefined) {
    list.push({ label: 'ctx', used: context.percent })
  }
  const rank = (l: string) => (ORDER.includes(l) ? ORDER.indexOf(l) : ORDER.length)
  return list.sort((a, b) => rank(a.label) - rank(b.label))
}

// 額度存進外掛存檔(~/.claude/plugins/store/dashboard_*.json 的 usage), 讓長任務的 AI 讀得到要不要停
const USAGE_KEY = 'usage'
export function toUsageRecord(rateLimits: SessionRateLimit[], now: number): Record<string, unknown> {
  const record: Record<string, unknown> = { updatedAt: new Date(now).toISOString() }
  for (const r of rateLimits) record[r.kind] = { percentUsed: r.percentUsed, resetsAt: r.resetsAt ?? null }
  return record
}
async function saveUsage($: EngineInterface, rateLimits: SessionRateLimit[]): Promise<void> {
  if (rateLimits.length === 0) return
  await $.store.set(USAGE_KEY, toUsageRecord(rateLimits, Date.now()))
}

// 剩餘血量: 100 - 已用, 夾在 0~100
export function hp(used: number): number {
  return Math.max(0, Math.min(100, 100 - used))
}

export function hpColor(left: number): string {
  if (left > 50) return 'green'
  if (left > 20) return 'yellow'
  return 'red'
}

// 重置時間: 5h 只顯示時分, 其他顯示月/日
export function resetText(g: Gauge): string {
  if (!g.resetsAt) return ''
  const d = new Date(g.resetsAt)
  if (g.label === '5h') {
    return ` ↻ ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  }
  return ` ↻ ${d.getMonth() + 1}/${d.getDate()}`
}

// 半格高細條: 下半格方塊, 上下兩行血條之間自然留出半格空隙
const THIN = '▄'

// 血條後的%數, 固定 5 格寬( 100%)
export function pctText(left: number): string {
  return ' ' + String(Math.round(left)).padStart(3) + '%'
}

// 依可用寬度決定血條長度: 第二行 ctx + 資訊, 第三行 5h/7d; 所有血條等長, 太窄時先拿掉重置時間
export function layout(
  list: Gauge[],
  cols: number,
  info: string,
): { bar: number; showReset: boolean; pad: number } {
  const limits = list.filter(g => g.label !== 'ctx')
  const hasCtx = list.some(g => g.label === 'ctx')
  // ctx 後補空白, 讓第二行的分隔線對齊第三行第一個分隔線
  const padFor = (showReset: boolean) => (showReset && limits[0] ? resetText(limits[0]).length : 0)
  const row2 = (showReset: boolean) =>
    hasCtx ? cols - 4 - 5 - padFor(showReset) - (info ? SEP.length + strWidth(info) : 0) : MAX_BAR
  const row3 = (showReset: boolean) => {
    if (limits.length === 0) return MAX_BAR
    const fixed =
      limits.reduce((sum, g) => sum + 4 + 5 + (showReset ? resetText(g).length : 0), 0) +
      SEP.length * (limits.length - 1)
    return Math.floor((cols - fixed) / limits.length)
  }
  const clampBar = (v: number) => Math.max(MIN_BAR, Math.min(MAX_BAR, v))

  if (Math.min(row2(true), row3(true)) >= MIN_BAR + 2) {
    return { bar: clampBar(Math.min(row2(true), row3(true))), showReset: true, pad: padFor(true) }
  }
  return { bar: clampBar(Math.min(row2(false), row3(false))), showReset: false, pad: 0 }
}

// 名稱沒變就不寫, 免得每次輪詢都觸發重畫
async function runQuickAction($: EngineInterface, action: (typeof QUICK_ACTIONS)[number]) {
  // 開面板要在按下的當下、任何 await 之前呼叫, 引擎才算是使用者按出來的;
  // 晚了會被當成外掛自己開的, 終端機不到 144 欄就不畫
  const opening = 'pane' in action ? $.ui.open({ id: action.pane, title: '待辦', focus: true }) : null
  await update($, isMenuOpen, () => false)
  try {
    if ('prompt' in action) await $.prompt.submit({ text: action.prompt, asUser: true })
    else if (opening) {
      const opened = await opening
      await reloadTodos($)
      if (!opened.isPlaced) $.ui.toast(`待辦面板沒有開出來: ${opened.reason}`)
    } else {
      const result = await $.command.run({ command: action.command })
      // 自己呼叫的指令不會經過自己的 command.run 鉤子, 這裡直接記下
      if (action.command === 'remote-control') await update($, isRemoteOn, () => !isRemoteDisconnected(result.text))
    }
  } catch (err) {
    $.ui.toast(`${action.label} 失敗: ${err instanceof Error ? err.message : String(err)}`)
  }
}

async function runModelSwitch($: EngineInterface, option: (typeof MODEL_OPTIONS)[number]) {
  await update($, isModelMenuOpen, () => false)
  try {
    // 自己呼叫 /model 不會經過自己的 command.run 鉤子, 這裡直接重讀一次模型名稱
    await $.command.run({ command: 'model', args: option.arg })
    await refreshModel($)
  } catch (err) {
    $.ui.toast(`切換成 ${option.label} 失敗: ${err instanceof Error ? err.message : String(err)}`)
  }
}

// 待辦存在 ~/.claude/TODO.md, 跟著 ~/.claude 的 git 同步到各台裝置
async function todoPath($: EngineInterface): Promise<string> {
  const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? ''
  return `${home.replace(/\\/g, '/')}/.claude/TODO.md`
}

async function readTodoFile($: EngineInterface): Promise<string> {
  const path = await todoPath($)
  return (await $.fs.exists(path)) ? String(await $.fs.read(path)) : ''
}

async function reloadTodos($: EngineInterface) {
  const list = parseTodos(await readTodoFile($))
  await update($, todos, () => list)
}

// 增刪前先重讀檔案, 對話裡或手動改過的內容不會被面板蓋掉
async function editTodos($: EngineInterface, label: string, edit: (md: string) => string) {
  try {
    const path = await todoPath($)
    const md = edit(await readTodoFile($))
    await $.fs.write(path, md)
    await update($, todos, () => parseTodos(md))
  } catch (err) {
    $.ui.toast(`${label}失敗: ${err instanceof Error ? err.message : String(err)}`)
  }
}

async function refreshModel($: EngineInterface) {
  const name = prettyModel(await $.session.model())
  if (name !== (await read($, model))) await update($, model, () => name)
}

// Unity_ManageEditor GetProjectRoot 的文字內容轉成顯示用的專案名稱與路徑; 沒開專案或格式不對就回 null
export function unityProjectFromText(text: string | undefined): UnityProject | null {
  if (!text) return null
  let parsed: { success?: boolean; data?: { projectRoot?: string } }
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  const root = parsed.success ? parsed.data?.projectRoot : undefined
  if (!root) return null
  const path = root.replace(/\\/g, '/')
  return { name: path.split('/').filter(Boolean).pop() ?? path, path }
}

export const isUnityRootNotification = (text: string) =>
  text.includes('Unity_ManageEditor') && text.includes('projectRoot')

// 問 Unity MCP 目前專案根目錄; 沒連線或沒開專案就清空, 不跳錯誤
async function refreshUnityProject($: EngineInterface) {
  let next: UnityProject | null = null
  try {
    const result = await $.mcp.call('unity-mcp', 'Unity_ManageEditor', { Action: 'GetProjectRoot' })
    next = unityProjectFromText(result.content.find(b => b.type === 'text')?.text)
  } catch {
    // Unity MCP 沒設定或沒連線: 當作目前沒有專案
  }
  const current = await read($, unityProject)
  if (next?.path !== current?.path) await update($, unityProject, () => next)
}

// 進測版號: 開 session 時先顯示上次存下的結果, 再每 30 分鐘問一次 GitLab 與送審日表
const RELEASE_POLL_MS = 30 * 60_000
const RELEASE_KEY = 'release'
// master 最新 commit 沒有 tag 時沿用的 tag
const MASTER_TAG_KEY = 'masterTag'

// 上次讀到的送審日表; 這次讀不到就沿用, 版號照樣更新
const SHEET_KEY = 'submissionSheet'
// service account 換到的 token, 到期前 5 分鐘重換
let sheetToken: { value: string; expiresAt: number } | null = null

async function credentialsPath($: EngineInterface): Promise<string> {
  const fromEnv = await $.env.get('GOOGLE_SHEETS_CREDENTIALS')
  if (fromEnv) return fromEnv
  const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? ''
  return `${home.replace(/\\/g, '/')}/${DEFAULT_CREDENTIALS}`
}

async function serviceAccountToken($: EngineInterface, account: ServiceAccount): Promise<string> {
  if (sheetToken && Date.now() < sheetToken.expiresAt) return sheetToken.value
  const assertion = await signJwt(account, Math.floor(Date.now() / 1000))
  const res = await $.http.fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${assertion}`,
  })
  if (!res.ok) throw new Error(`送審日表換 token HTTP ${res.status}`)
  const { access_token, expires_in } = JSON.parse(res.text) as { access_token: string; expires_in: number }
  sheetToken = { value: access_token, expiresAt: Date.now() + (expires_in - 300) * 1000 }
  return access_token
}

// 有 service account 憑證就用它讀; 沒有就退回公開 CSV(表若重新公開也讀得到)
async function fetchSheet($: EngineInterface): Promise<Record<string, string | null>> {
  const year = new Date().getFullYear()
  const path = await credentialsPath($)
  if (!(await $.fs.exists(path))) {
    const csv = await $.http.fetch(SUBMISSION_CSV)
    if (!csv.ok) throw new Error(`送審日表 HTTP ${csv.status}(找不到憑證 ${path})`)
    return parseSheet(csv.text, year)
  }
  const account = JSON.parse(String(await $.fs.read(path))) as ServiceAccount
  const token = await serviceAccountToken($, account)
  const res = await $.http.fetch(SUBMISSION_SHEET_VALUES, { headers: { Authorization: `Bearer ${token}` } })
  if (!res.ok) {
    if (res.status === 401) sheetToken = null
    throw new Error(`送審日表 HTTP ${res.status}`)
  }
  return parseSheetRows((JSON.parse(res.text) as { values?: string[][] }).values ?? [], year)
}

async function refreshRelease($: EngineInterface) {
  try {
    const [git, fetched] = await Promise.all([
      $.process.run(['git', 'ls-remote', LOBBY_REPO, 'refs/heads/master', 'refs/tags/*'], {
        env: { GIT_TERMINAL_PROMPT: '0' },
        timeoutMs: 30_000,
      }),
      fetchSheet($).catch((err: unknown) => err instanceof Error ? err : new Error(String(err))),
    ])
    if (git.exitCode !== 0) throw new Error(git.stderr.trim() || `git ls-remote 結束碼 ${git.exitCode}`)
    let sheet: Record<string, string | null>
    if (fetched instanceof Error) {
      // 表讀不到時沿用上次的送審日, 免得版號跟著卡住
      const cached = (await $.store.get(SHEET_KEY)) as Record<string, string | null> | undefined
      if (!cached) throw fetched
      $.ui.log(`送審日表讀取失敗, 沿用上次的送審日: ${fetched.message}`, { to: 'debug' })
      sheet = cached
    } else {
      sheet = fetched
      await $.store.set(SHEET_KEY, sheet)
    }
    const last = (await $.store.get(MASTER_TAG_KEY)) as string | undefined
    const board = buildBoard(parseLsRemote(git.stdout), sheet, last ?? null)
    if (board.masterTag) await $.store.set(MASTER_TAG_KEY, board.masterTag)
    const next: ReleaseBoard = { current: board.current, others: board.others, fetchedAt: Date.now(), isStale: false }
    await $.store.set(RELEASE_KEY, next)
    await update($, release, () => next)
  } catch (err) {
    // 沒開 VPN 等: 保留上次的資料, 畫面標出是多久前的
    $.ui.log(`進測版號抓取失敗: ${err instanceof Error ? err.message : String(err)}`, { to: 'debug' })
    await update($, release, b => ({ ...(b ?? { current: null, others: [], fetchedAt: 0 }), isStale: true }))
  }
}

// 抓失敗時標在第一行後面: 12 分鐘前 / 3 小時前
export function agoText(fetchedAt: number, now: number): string {
  const min = Math.max(0, Math.floor((now - fetchedAt) / 60_000))
  return min < 60 ? `${min} 分鐘前` : `${Math.floor(min / 60)} 小時前`
}

// 送審日與剩幾天; 已經過了用紅字
export function dueText(date: string | null, now: Date): { text: string; isOverdue: boolean } {
  if (!date) return { text: '未定', isOverdue: false }
  const days = daysUntil(date, now)
  const left = days > 0 ? `還有 ${days} 天` : days === 0 ? '今天' : `已過 ${-days} 天`
  return { text: `${shortDate(date)}（${left}）`, isOverdue: days < 0 }
}

export const entryText = (e: ReleaseEntry) => `${e.minor} ${e.date ? shortDate(e.date) : '未定'} (${e.tag})`

// 還沒有名稱時從對話紀錄讀 Claude Code 取的標題; 有名稱後就不再讀, 免得每輪讀一次大檔案
async function syncTitleFromTranscript($: EngineInterface): Promise<boolean> {
  if (await read($, title)) return true
  const path = await read($, transcriptPath)
  if (!path || !(await $.fs.exists(path))) return false
  const found = latestTitle(await $.fs.read(path))
  if (!found) return false
  await update($, title, () => found.title)
  await update($, isAutoTitle, () => found.isAuto)
  return true
}

// 回應完成的 Windows 通知; 不等它跑完, 避免拖慢回應結束
async function sendToast($: EngineInterface, sessionTitle: string, reason: string, answer: string) {
  const { title: toastTitle, body } = toastText(sessionTitle, await $.session.cwd(), reason, answer)
  const tag = (await $.session.id()).slice(0, TAG_CHARS)
  void $.process
    .run(['powershell', '-NoProfile', '-NonInteractive', '-Command', '-'], {
      stdin: TOAST_SCRIPT,
      env: { CC_TOAST_TITLE: toastTitle, CC_TOAST_BODY: body, CC_TOAST_TAG: tag },
      timeoutMs: 15_000,
    })
    .catch(() => {})
}

export const register: Register = on => {
  // 工作中才需要逐格重畫; 重載時重來無妨
  let isWorking = false

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    const u = await $.session.usage()
    await update($, gauges, () => toGauges(u.rateLimits, u.context))
    await saveUsage($, u.rateLimits)
    await update($, cost, () => u.cost?.usd ?? null)
    await refreshModel($)
    await refreshUnityProject($)

    if (isCompanyEdition($.plugin.root)) {
      const saved = (await $.store.get(RELEASE_KEY)) as ReleaseBoard | undefined
      if (saved) await update($, release, () => saved)
      void refreshRelease($)
      $.clock.every(RELEASE_POLL_MS, () => void refreshRelease($))
    }

    $.clock.every(FRAME_MS, () => {
      if (isWorking) $.ui.invalidate('ui.render')
    })
    // 換模型沒有事件可接(/model 選單選完才生效), 定時檢查一次
    $.clock.every(MODEL_POLL_MS, () => void refreshModel($).catch(() => {}))

    return result
  })

  on('prompt.submit', async ($, e, next) => {
    // 問 Unity 專案的呼叫會被當成背景工作, 完成時送一則通知進對話; 擋下來, 不讓它喚醒模型
    if (e.origin.kind === 'task-notification' && isUnityRootNotification(e.text)) return { drop: '' }
    await refreshModel($)
    // Unity 開/關專案沒有事件可接, 改成使用者送訊息時順便問一次(不定時輪詢, 免得通知洗版)
    if (e.origin.kind !== 'task-notification') void refreshUnityProject($).catch(() => {})
    return next(e)
  })

  // 直接帶參數的 /model opus 跑完就生效, 立刻更新不等輪詢
  // 手動打 /remote-control 也算啟動, 按鈕文字跟著換
  on('command.run', { command: 'remote-control' }, async ($, e, next) => {
    // 外掛呼叫的指令可能沒帶參數, 補空字串才傳得下去
    const result = await next({ ...e, args: e.args ?? '' })
    await update($, isRemoteOn, () => !isRemoteDisconnected(result.text))
    return result
  })

  on('session.append', async ($, e, next) => {
    const result = await next(e)
    if (!e.agentId && isRemoteDisconnectRow(e.message)) await update($, isRemoteOn, () => false)
    return result
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'model' }, async ($, e, next) => {
    // 外掛呼叫的指令可能沒帶參數, 補空字串才傳得下去
    const result = await next({ ...e, args: e.args ?? '' })
    await refreshModel($)
    return result
  })

  on('classic.SessionStart', async ($, e, next) => {
    const result = await next(e)
    await update($, transcriptPath, () => e.transcript_path)
    if (e.session_title) await update($, title, () => e.session_title!)
    else await syncTitleFromTranscript($)
    return result
  })

  // 自己打 /rename 改名: 儀表板立刻跟著換; 不帶參數時名稱是自動取的, 從對話紀錄讀回來
  on('command.run', { command: 'rename' }, async ($, e, next) => {
    const result = await next(e)
    const name = (e.args ?? '').trim()
    if (name) {
      await update($, title, () => name)
      await update($, isAutoTitle, () => false)
    } else {
      await update($, title, () => '')
      await syncTitleFromTranscript($)
    }
    return result
  })

  // 送出訊息時: 同步其他方式改的名稱
  on('classic.UserPromptSubmit', async ($, e, next) => {
    const result = await next(e)
    await update($, transcriptPath, () => e.transcript_path)
    if (e.session_title && e.session_title !== (await read($, title))) {
      await update($, title, () => e.session_title!)
      await update($, isAutoTitle, () => false)
    }
    return result
  })

  on('turn.complete', async ($, e, next) => {
    // 主對話與子代理的每一輪都算進本 session 的 token
    const u = e.usage
    if (u) {
      await update($, tokens, t => ({
        input: t.input + u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens,
        output: t.output + u.output_tokens,
      }))
    }
    const result = await next(e)
    if (e.agentId) return result

    // 先讀名稱再發通知, 讓第一輪的通知標題就是 Claude Code 取的名字
    if (!(await syncTitleFromTranscript($))) {
      $.clock.after(TITLE_RETRY_MS, () => void syncTitleFromTranscript($).catch(() => {}))
    }
    await sendToast($, await read($, title), e.reason, e.answer)
    return result
  })

  on('session.measure', async ($, e, next) => {
    await update($, gauges, () => toGauges(e.rateLimits, e.context))
    await saveUsage($, e.rateLimits)
    await update($, cost, () => e.cost?.usd ?? null)
    await refreshModel($)
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: TODO_PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    // 手機版沒有輸入框元件, 只能看與刪除
    const Input = e.surface === 'mobile' ? null : $.ui.resolve(e).Input
    const list = await read($, todos)
    return (
      <Box flexDirection="column">
        {Input ? (
          <Input
            key="todo-input"
            label="新增 "
            placeholder="輸入待辦, Enter 加入"
            value=""
            submitLabel="加入"
            autoFocus
            onSubmit={(value: string) => {
              const text = value.trim()
              if (text) void editTodos($, '新增待辦', md => addTodo(md, text, todayText(new Date())))
            }}
          />
        ) : null}
        {list.length === 0 ? <Text dimColor>目前沒有待辦</Text> : null}
        {list.map((item, i) => (
          <Box key={`todo-row-${i}`} flexDirection="row" gap={1}>
            <Text>{`${i + 1}. ${item}`}</Text>
            <Button key={`todo-del-${i}`} label="刪除" dimColor onPress={() => void editTodos($, '刪除待辦', md => removeTodo(md, item))} />
          </Box>
        ))}
        <Button key="todo-close" label="關閉" dimColor onPress={() => void $.ui.close({ id: TODO_PANE })} />
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const list = await read($, gauges)
    const name = await read($, model)
    const info = infoText(await read($, tokens), await read($, cost))
    isWorking = e.props.isWorking
    if (e.props.hasSurvey || (list.length === 0 && !name)) {
      return next(e)
    }

    const { Box, Text, Button } = $.ui.resolve(e)
    // 手機版沒有輸入框元件, 只顯示名稱不提供改名
    const Input = e.surface === 'mobile' ? null : $.ui.resolve(e).Input
    const sessionTitle = await read($, title)
    const editing = await read($, isEditing)
    const autoNamed = await read($, isAutoTitle)
    const menuOpen = await read($, isMenuOpen)
    const remoteOn = await read($, isRemoteOn)
    const modelMenuOpen = await read($, isModelMenuOpen)
    const unity = await read($, unityProject)
    const board = await read($, release)
    const requestId = e.requestId
    const { bar, showReset, pad } = layout(list, e.props.bodyColumns, info)
    const now = Date.now()
    const ctx = list.find(g => g.label === 'ctx')
    const limits = list.filter(g => g.label !== 'ctx')

    const gauge = (g: Gauge, withSep: boolean) => {
      const left = hp(g.used)
      const color = hpColor(left)
      const filled = Math.round((left / 100) * bar)
      return (
        <Box key={g.label} flexDirection="row">
          {withSep ? <Text dimColor>{SEP}</Text> : null}
          <Text bold>{g.label.padEnd(3)} </Text>
          <Text color={color}>{THIN.repeat(filled)}</Text>
          <Text color={EMPTY_BG}>{THIN.repeat(bar - filled)}</Text>
          <Text color={color}>{pctText(left)}</Text>
          {showReset ? <Text dimColor>{resetText(g)}</Text> : null}
        </Box>
      )
    }

    return (
      <Box flexDirection="column">
        {name ? (
          <Box key="model" flexDirection="row" gap={1}>
            <Box key="model-name" flexDirection="row">
            {isWorking ? (
              <Text color={MODEL_SHINE}>{spinnerAt(now)} </Text>
            ) : (
              <Text color={MODEL_BASE} dimColor>{IDLE_MARK} </Text>
            )}
            {isWorking ? (
              shimmer(name, now).map((c, i) => (
                <Text key={`m${i}`} color={c} bold>
                  {name[i]}
                </Text>
              ))
            ) : (
              <Text color={MODEL_BASE} bold>{name}</Text>
            )}
            </Box>
            <Button
              key="model-switch"
              label="▾"
              plain
              dimColor
              onPress={() => update($, isModelMenuOpen, open => !open)}
            />
            <Text dimColor>│</Text>
            {editing && Input ? (
              <Box key="title-edit" flexDirection="row" gap={1}>
                <Input
                  key="title-input"
                  label="名稱 "
                  placeholder="輸入 session 名稱, Enter 確定"
                  value={sessionTitle}
                  submitLabel="確定"
                  autoFocus
                  onSubmit={(value: string) => {
                    const newTitle = value.trim()
                    void (async () => {
                      await update($, isEditing, () => false)
                      if (!newTitle) return
                      await update($, title, () => newTitle)
                      await update($, isAutoTitle, () => false)
                      // 自己呼叫的指令不會經過自己的 command.run 鉤子, 名稱上面已先更新
                      await $.command.run({ command: 'rename', args: newTitle }).catch((err: unknown) => {
                        $.ui.toast(`改名沒有寫進 session: ${err instanceof Error ? err.message : String(err)}`)
                      })
                    })()
                  }}
                />
                <Button key="title-cancel" label="取消" onPress={() => update($, isEditing, () => false)} />
              </Box>
            ) : (
              <Box key="title-view" flexDirection="row" gap={1}>
                {sessionTitle ? (
                  <Text bold={!autoNamed} italic={autoNamed}>
                    {sessionTitle}
                  </Text>
                ) : (
                  <Text dimColor>未命名</Text>
                )}
                {Input ? (
                <Button
                  key="title-rename"
                  label="改名"
                  onPress={() => {
                    void (async () => {
                      await update($, isEditing, () => true)
                      await $.ui.focus({ requestId, key: 'title-input' }).catch(() => {})
                    })()
                  }}
                />
                ) : null}
                <Button
                  key="quick-toggle"
                  label={menuOpen ? '⋯ 收起' : '⋯ 快捷'}
                  dimColor={!menuOpen}
                  onPress={() => update($, isMenuOpen, open => !open)}
                />
              </Box>
            )}
          </Box>
        ) : null}
        {modelMenuOpen ? (
          <Box key="model-menu-row" flexDirection="row" gap={1}>
            {MODEL_OPTIONS.map(opt => (
              <Button
                key={opt.key}
                label={opt.label}
                dimColor={opt.label !== name}
                onPress={() => void runModelSwitch($, opt)}
              />
            ))}
          </Box>
        ) : null}
        {unity ? (
          <Box key="unity-row" flexDirection="row" gap={1}>
            <Text dimColor>Unity</Text>
            <Text bold>{unity.name}</Text>
            <Text dimColor>{unity.path}</Text>
          </Box>
        ) : null}
        {board ? (
          <Box key="release-row" flexDirection="row" gap={1}>
            <Text dimColor>送審</Text>
            {board.current ? (
              <Box key="release-current" flexDirection="row" gap={1}>
                <Text bold>{board.current.minor}</Text>
                <Text color={dueText(board.current.date, new Date(now)).isOverdue ? 'red' : undefined}>
                  {dueText(board.current.date, new Date(now)).text}
                </Text>
                <Text dimColor>({board.current.tag})</Text>
              </Box>
            ) : (
              <Text dimColor>{board.fetchedAt === 0 && board.isStale ? '版號抓取失敗' : 'master 版號無法判定'}</Text>
            )}
            {board.isStale && board.fetchedAt > 0 ? <Text dimColor>{agoText(board.fetchedAt, now)}</Text> : null}
          </Box>
        ) : null}
        {board?.current ? (
          <Box key="testing-row" flexDirection="row" gap={1}>
            <Text dimColor>進測</Text>
            {board.others.length === 0 ? <Text dimColor>無</Text> : <Text>{board.others.map(entryText).join(SEP)}</Text>}
          </Box>
        ) : null}
        {menuOpen ? (
          <Box key="quick-row" flexDirection="row" gap={1}>
            {QUICK_ACTIONS.map(action => (
              <Button
                key={action.key}
                label={'onLabel' in action && remoteOn ? action.onLabel : action.label}
                onPress={() => void runQuickAction($, action)}
              />
            ))}
          </Box>
        ) : null}
        <Box key="ctx-row" flexDirection="row">
          {ctx ? gauge(ctx, false) : null}
          {ctx && pad > 0 ? <Text>{' '.repeat(pad)}</Text> : null}
          {ctx ? <Text dimColor>{SEP}</Text> : null}
          <Text>{info}</Text>
        </Box>
        {limits.length > 0 ? (
          <Box key="limit-row" flexDirection="row">
            {limits.map((g, i) => gauge(g, i > 0))}
          </Box>
        ) : null}
      </Box>
    )
  })
}
