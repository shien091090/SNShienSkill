import { expect, mock, test } from 'claude-code/testing'
import { folderName, taskSummary, toastText } from './notify'
import { addTodo, parseTodos, removeTodo, todayText } from './todo'
import { isRemoteDisconnectRow, isUnityRootNotification, latestTitle, strWidth, fmtTokens, hp, hpColor, infoText, layout, MODEL_OPTIONS, pctText, prettyModel, QUICK_ACTIONS, resetText, SAVE_STATE_PROMPT, SEP, shimmer, spinnerAt, toGauges, toUsageRecord, unityProjectFromText } from './register'

const sample = toGauges(
  [
    { kind: 'five_hour', percentUsed: 40, resetsAt: '2026-10-04T18:00:00' },
    { kind: 'seven_day', percentUsed: 10, resetsAt: '2026-10-09T08:00:00' },
  ],
  { window: 200000, tokens: 50000, percent: 25 },
)

const INFO = infoText({ input: 1_234_567, output: 45_600 }, 3.21)

// 第二、三行實際畫出來的寬度, 與 register.tsx 的排版一致
function rowWidths(cols: number): [number, number] {
  const { bar, showReset, pad } = layout(sample, cols, INFO)
  const limits = sample.filter(g => g.label !== 'ctx')
  const row2 = 4 + bar + 5 + pad + SEP.length + strWidth(INFO)
  const row3 =
    limits.reduce((sum, g) => sum + 4 + bar + 5 + (showReset ? resetText(g).length : 0), 0) +
    SEP.length * (limits.length - 1)
  return [row2, row3]
}

test('血量是 100 減已用, 夾在範圍內', () => {
  expect(hp(23.5)).toBe(76.5)
  expect(hp(120)).toBe(0)
  expect(hp(-5)).toBe(100)
})

test('血量顏色依剩餘量變化', () => {
  expect(hpColor(80)).toBe('green')
  expect(hpColor(30)).toBe('yellow')
  expect(hpColor(10)).toBe('red')
})

test('排序為 ctx、5h、7d', () => {
  expect(sample.map(x => x.label)).toEqual(['ctx', '5h', '7d'])
})

test('重置時間: 5h 顯示時分, 7d 顯示月日', () => {
  expect(resetText(sample[1]!)).toBe(' ↻ 18:00')
  expect(resetText(sample[2]!)).toBe(' ↻ 10/9')
  expect(resetText(sample[0]!)).toBe('')
})

test('半寬視窗(80、95 欄)每行都放得下, 且顯示重置時間', () => {
  for (const cols of [80, 95]) {
    for (const w of rowWidths(cols)) expect(w).toBeLessThanOrEqual(cols)
    expect(layout(sample, cols, INFO).showReset).toBe(true)
  }
})

test('更窄時先拿掉重置時間', () => {
  expect(layout(sample, 40, INFO).showReset).toBe(false)
})

test('寬視窗血條不會無限拉長', () => {
  expect(layout(sample, 300, INFO).bar).toBe(12)
})

test('%數固定 5 格寬', () => {
  expect(pctText(5)).toBe('   5%')
  expect(pctText(79.4)).toBe('  79%')
  expect(pctText(100)).toBe(' 100%')
})

test('模型識別字轉成好讀的名字', () => {
  expect(prettyModel('claude-opus-5-5')).toBe('Opus 5.5')
  expect(prettyModel('claude-opus-5-5[1m]')).toBe('Opus 5.5')
  expect(prettyModel('claude-haiku-4-5-20251001')).toBe('Haiku 4.5')
  expect(prettyModel('Opus 5.5')).toBe('Opus 5.5')
})

test('亮光每個字一個顏色, 且會隨時間移動', () => {
  const a = shimmer('Opus 5.5', 0)
  const b = shimmer('Opus 5.5', 400)
  expect(a.length).toBe(8)
  expect(a.every(c => /^#[0-9a-f]{6}$/.test(c))).toBe(true)
  expect(a).not.toEqual(b)
  expect(spinnerAt(0)).not.toBe(spinnerAt(100))
})

test('token 數縮寫', () => {
  expect(fmtTokens(950)).toBe('950')
  expect(fmtTokens(12_345)).toBe('12.3k')
  expect(fmtTokens(2_000)).toBe('2k')
  expect(fmtTokens(1_234_567)).toBe('1.2M')
})

test('資訊文字: token 與預估金額, 沒有金額時只顯示 token', () => {
  expect(INFO).toBe(`Token消耗 in 1.2M  out 45.6k${SEP}~$3.21`)
  expect(infoText({ input: 0, output: 0 }, null)).toBe('Token消耗 in 0  out 0')
})

test('中文字佔 2 格寬', () => {
  expect(strWidth('Token消耗')).toBe(9)
  expect(strWidth('abc')).toBe(3)
})

test('第二行分隔線與第三行第一個分隔線對齊', () => {
  for (const cols of [80, 95]) {
    const { bar, showReset, pad } = layout(sample, cols, INFO)
    const limits = sample.filter(g => g.label !== 'ctx')
    const row2Sep = 4 + bar + 5 + pad
    const row3Sep = 4 + bar + 5 + (showReset ? resetText(limits[0]!).length : 0)
    expect(row2Sep).toBe(row3Sep)
  }
})

const PROPS = {
  hasSurvey: false,
  isWorking: false,
  maxRows: 10,
  bodyColumns: 80,
  scroll: { offset: 0, bodyRows: 10 },
  view: {},
}

test('改名按鈕: 按下出現輸入框, 送出後名稱顯示在模型旁邊', async ($, on) => {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000 }, rateLimits: [] } }))
  await $.session.start({ cwd: 'C:\proj', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ plugin: 'dashboard', surface: 'terminal', component: 'AbovePrompt', props: PROPS })
  expect((await ui.find({ key: 'title-input' }))).toBeUndefined()
  await ui.press({ key: 'title-rename' })
  expect(await ui.find({ key: 'title-input' })).toBeDefined()
  await ui.input({ key: 'title-input', text: '資格賽修正' })
  expect(await ui.find({ key: 'title-input' })).toBeUndefined()
  expect(await ui.find({ text: '資格賽修正' })).toBeDefined()
})

test('改名按鈕送出後立刻跑 /rename 寫進 session, 不等下次送訊息', async ($, on) => {
  const renames: (string | undefined)[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000 }, rateLimits: [] } }))
  on('command.run', (_, e) => {
    if (e.command === 'rename') renames.push(e.args)
    return { text: '' }
  })
  await $.session.start({ cwd: 'C:\proj', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ plugin: 'dashboard', surface: 'terminal', component: 'AbovePrompt', props: PROPS })
  await ui.press({ key: 'title-rename' })
  await ui.input({ key: 'title-input', text: '  資格賽修正 ' })
  expect(renames).toEqual(['資格賽修正'])
})

test('自己打 /rename 後儀表板名稱立刻跟著換', async ($, on) => {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000 }, rateLimits: [] } }))
  on('command.run', () => ({ text: '' }))
  await $.session.start({ cwd: 'C:\proj', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ plugin: 'dashboard', surface: 'terminal', component: 'AbovePrompt', props: PROPS })
  await ui.press({ key: 'title-rename' })
  await ui.input({ key: 'title-input', text: '舊名稱' })
  await $.command.run({ command: 'rename', args: '測試名稱' })
  expect(await ui.find({ text: '測試名稱' })).toBeDefined()
  expect(await ui.find({ text: '舊名稱' })).toBeUndefined()
})

test('從對話紀錄讀名稱: 手動改的優先, 其次是最新的 AI 標題', () => {
  const ai = (t: string) => JSON.stringify({ type: 'ai-title', aiTitle: t })
  const custom = (t: string) => JSON.stringify({ type: 'custom-title', customTitle: t })
  const msg = JSON.stringify({ type: 'user', message: 'hi' })
  expect(latestTitle([msg, ai('舊標題'), msg, ai('新標題')].join('\n'))).toEqual({ title: '新標題', isAuto: true })
  expect(latestTitle([ai('AI 標題'), custom('我取的'), ai('之後的 AI 標題')].join('\n'))).toEqual({
    title: '我取的',
    isAuto: false,
  })
  expect(latestTitle(msg)).toBeNull()
  expect(latestTitle('{"type":"ai-title","aiTi')).toBeNull()
})

test('通知內文: 回覆段落接成一段, 去掉 markdown 符號, 太長截斷', () => {
  expect(taskSummary('## 完成\n\n- 改好**按鈕**\n- 加上測試')).toBe('完成 改好按鈕 加上測試')
  expect(taskSummary('字'.repeat(200)).length).toBe(90)
})

test('通知標題是 session 名稱, 沒有名稱時用資料夾名', () => {
  expect(toastText('資格賽修正', 'D:\\Git\\MYS-808', 'answer', '好了').title).toBe('資格賽修正')
  expect(toastText('', 'D:\\Git\\MYS-808', 'answer', '好了').title).toBe('未命名 · MYS-808')
  expect(folderName('/home/u/proj/')).toBe('proj')
})

test('通知內文依結束原因加上狀態', () => {
  expect(toastText('a', 'c', 'answer', '改好了').body).toBe('改好了')
  expect(toastText('a', 'c', 'aborted', '').body).toBe('已中斷')
  expect(toastText('a', 'c', 'error', '連線失敗').body).toBe('出錯了: 連線失敗')
  expect(toastText('a', 'c', 'answer', '').body).toBe('回應完成')
})

test('用 /model 換模型後, 不必送出訊息, 儀表板一秒內就換成新名字', async ($, on) => {
  const clock = mock.clock(on)
  let current = 'claude-sonnet-5'
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.model', () => ({ value: current }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000 }, rateLimits: [] } }))
  await $.session.start({ cwd: 'C:\proj', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ plugin: 'dashboard', surface: 'terminal', component: 'AbovePrompt', props: PROPS })
  expect(await ui.find({ text: 'Sonnet 5' })).toBeDefined()
  current = 'claude-opus-5-5'
  await clock.advance(1_000)
  expect(await ui.find({ text: 'Opus 5.5' })).toBeDefined()
})

for (const surface of ['terminal', 'desktop'] as const) {
  test(`${surface}: 快捷按鈕展開後, 記憶工作狀態送出 prompt、啟動RemoteControl 執行指令`, async ($, on) => {
    const prompts: string[] = []
    const commands: string[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.model', () => ({ value: 'claude-opus-5-5' }))
    on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000 }, rateLimits: [] } }))
    on('prompt.submit', (_, e) => {
      prompts.push(e.text)
      return { text: e.text } as never
    })
    on('command.run', (_, e) => {
      commands.push(e.command)
      return { text: '' }
    })
    await $.session.start({ cwd: 'C:\proj', surface, isInteractive: true })
    const ui = await $.ui.mount({ plugin: 'dashboard', surface, component: 'AbovePrompt', props: PROPS })

    expect(await ui.find({ key: 'quick-save-state' })).toBeUndefined()
    await ui.press({ key: 'quick-toggle' })
    for (const a of QUICK_ACTIONS) expect(await ui.find({ key: a.key })).toBeDefined()

    await ui.press({ key: 'quick-save-state' })
    expect(prompts).toEqual([SAVE_STATE_PROMPT])
    expect(await ui.find({ key: 'quick-save-state' })).toBeUndefined()

    await ui.press({ key: 'quick-toggle' })
    await ui.press({ key: 'quick-remote-control' })
    expect(commands).toEqual(['remote-control'])
  })

  test(`${surface}: 按啟動RemoteControl 後按鈕改成 RemoteControl 狀態`, async ($, on) => {
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.model', () => ({ value: 'claude-opus-5-5' }))
    on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000 }, rateLimits: [] } }))
    on('command.run', () => ({ text: '' }))
    await $.session.start({ cwd: 'C:\proj', surface, isInteractive: true })
    const ui = await $.ui.mount({ plugin: 'dashboard', surface, component: 'AbovePrompt', props: PROPS })

    await ui.press({ key: 'quick-toggle' })
    expect(await ui.find({ text: '啟動RemoteControl' })).toBeDefined()
    await ui.press({ key: 'quick-remote-control' })
    await ui.press({ key: 'quick-toggle' })
    expect(await ui.find({ text: 'RemoteControl 狀態' })).toBeDefined()
    expect(await ui.find({ text: '啟動RemoteControl' })).toBeUndefined()
  })

  test(`${surface}: 自己打 /remote-control 後按鈕也改成 RemoteControl 狀態`, async ($, on) => {
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.model', () => ({ value: 'claude-opus-5-5' }))
    on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000 }, rateLimits: [] } }))
    on('command.run', () => ({ text: '' }))
    await $.session.start({ cwd: 'C:\proj', surface, isInteractive: true })
    await $.command.run({ command: 'remote-control' })
    const ui = await $.ui.mount({ plugin: 'dashboard', surface, component: 'AbovePrompt', props: PROPS })
    await ui.press({ key: 'quick-toggle' })
    expect(await ui.find({ text: 'RemoteControl 狀態' })).toBeDefined()
  })

  test(`${surface}: 按鈕進狀態面板斷開後, 按鈕改回啟動RemoteControl`, async ($, on) => {
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.model', () => ({ value: 'claude-opus-5-5' }))
    on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000 }, rateLimits: [] } }))
    const outputs = ['', 'Remote Control disconnected.']
    on('command.run', () => ({ text: outputs.shift() ?? '' }))
    await $.session.start({ cwd: 'C:\proj', surface, isInteractive: true })
    const ui = await $.ui.mount({ plugin: 'dashboard', surface, component: 'AbovePrompt', props: PROPS })

    await ui.press({ key: 'quick-toggle' })
    await ui.press({ key: 'quick-remote-control' })
    await ui.press({ key: 'quick-toggle' })
    expect(await ui.find({ text: 'RemoteControl 狀態' })).toBeDefined()
    await ui.press({ key: 'quick-remote-control' })
    await ui.press({ key: 'quick-toggle' })
    expect(await ui.find({ text: '啟動RemoteControl' })).toBeDefined()
  })

  test(`${surface}: 自己打 /remote-control 斷開後, 按鈕也改回啟動RemoteControl`, async ($, on) => {
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.model', () => ({ value: 'claude-opus-5-5' }))
    on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000 }, rateLimits: [] } }))
    const outputs = ['', 'Remote Control disconnected.']
    on('command.run', () => ({ text: outputs.shift() ?? '' }))
    await $.session.start({ cwd: 'C:\proj', surface, isInteractive: true })
    await $.command.run({ command: 'remote-control' })
    await $.command.run({ command: 'remote-control' })
    const ui = await $.ui.mount({ plugin: 'dashboard', surface, component: 'AbovePrompt', props: PROPS })
    await ui.press({ key: 'quick-toggle' })
    expect(await ui.find({ text: '啟動RemoteControl' })).toBeDefined()
  })
}

test('面板裡斷開時指令沒回傳文字, 靠對話紀錄裡的指令輸出那行判斷已斷開', () => {
  const text = (t: string) => [{ type: 'text', text: t }]
  expect(isRemoteDisconnectRow({ type: 'user', content: text('<local-command-stdout>Remote Control disconnected.</local-command-stdout>') })).toBe(true)
  expect(isRemoteDisconnectRow({ type: 'system', name: 'local_command', content: text('Remote Control disconnected.') })).toBe(true)
  // 使用者或模型自己打出這句話不算
  expect(isRemoteDisconnectRow({ type: 'user', content: text('Remote Control disconnected 之後按鈕沒變') })).toBe(false)
  expect(isRemoteDisconnectRow({ type: 'assistant', content: text('<local-command-stdout>Remote Control disconnected.</local-command-stdout>') })).toBe(false)
})

test('待辦檔: 解析、新增、刪除, 其他行原樣保留', () => {
  const md = '# TODO\n\n手寫備註\n- [ ] 問 PM 返水上限 (2026-10-05)\n- [x] 已勾的也算 (2026-10-01)\n'
  expect(parseTodos(md)).toEqual(['問 PM 返水上限 (2026-10-05)', '已勾的也算 (2026-10-01)'])
  const added = addTodo(md, '寫規格書', '2026-10-06')
  expect(parseTodos(added)).toEqual(['問 PM 返水上限 (2026-10-05)', '已勾的也算 (2026-10-01)', '寫規格書 (2026-10-06)'])
  const removed = removeTodo(added, '問 PM 返水上限 (2026-10-05)')
  expect(parseTodos(removed)).toEqual(['已勾的也算 (2026-10-01)', '寫規格書 (2026-10-06)'])
  expect(removed).toContain('手寫備註')
  expect(removeTodo(md, '不存在')).toBe(md)
})

test('待辦檔還不存在時, 第一筆會補上標題', () => {
  expect(addTodo('', '第一件事', '2026-10-06')).toBe('# TODO\n\n- [ ] 第一件事 (2026-10-06)\n')
  expect(todayText(new Date(2026, 0, 5))).toBe('2026-01-05')
})

test('Todo 按鈕: 打開待辦面板, 可新增與刪除, 寫回 ~/.claude/TODO.md', async ($, on) => {
  const files: Record<string, string> = { 'C:/Users/me/.claude/TODO.md': '# TODO\n\n- [ ] 舊的一件 (2026-10-01)\n' }
  const opened: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000 }, rateLimits: [] } }))
  on('env.get', (_, e) => ({ value: e.name === 'USERPROFILE' ? 'C:\\Users\\me' : undefined }))
  // 引擎會把路徑轉成反斜線, 比對前統一成正斜線
  const slash = (p: string) => p.replace(/\\/g, '/')
  on('fs.exists', (_, e) => ({ value: slash(e.path) in files }))
  on('fs.read', (_, e) => ({ value: files[slash(e.path)]! }))
  on('fs.write', (_, e) => {
    files[slash(e.path)] = e.text
    return { value: undefined }
  })
  on('ui.open', (_, e) => {
    opened.push(e.id)
    return { value: { isPlaced: true } } as never
  })
  await $.session.start({ cwd: 'C:\proj', surface: 'terminal', isInteractive: true })
  const bar = await $.ui.mount({ plugin: 'dashboard', surface: 'terminal', component: 'AbovePrompt', props: PROPS })
  await bar.press({ key: 'quick-toggle' })
  await bar.press({ key: 'quick-todo' })
  expect(opened).toEqual(['dashboard-todo'])

  const pane = await $.ui.mount({
    plugin: 'dashboard',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'dashboard-todo',
    props: { title: '待辦', isFocused: true, bodyColumns: 60, placement: 'inline', scroll: { offset: 0, bodyRows: 10 }, view: {} },
  })
  expect(await pane.find({ text: '1. 舊的一件 (2026-10-01)' })).toBeDefined()

  await pane.input({ key: 'todo-input', text: '新的一件' })
  expect(parseTodos(files['C:/Users/me/.claude/TODO.md']!).map(t => t.replace(/ \(.*\)$/, ''))).toEqual(['舊的一件', '新的一件'])
  expect(await pane.find({ key: 'todo-del-1' })).toBeDefined()

  await pane.press({ key: 'todo-del-0' })
  expect(parseTodos(files['C:/Users/me/.claude/TODO.md']!).map(t => t.replace(/ \(.*\)$/, ''))).toEqual(['新的一件'])
  expect(await pane.find({ key: 'todo-del-1' })).toBeUndefined()
})

for (const surface of ['terminal', 'desktop'] as const) {
  test(`${surface}: 點模型名稱旁的選單按鈕展開選單, 選擇後切換模型並收起選單`, async ($, on) => {
    const commands: { command: string; args?: string }[] = []
    let current = 'claude-sonnet-5-5'
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.model', () => ({ value: current }))
    on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000 }, rateLimits: [] } }))
    on('command.run', (_, e) => {
      commands.push({ command: e.command, args: e.args })
      if (e.command === 'model') current = 'claude-opus-5-5'
      return { text: '' }
    })
    await $.session.start({ cwd: 'C:\proj', surface, isInteractive: true })
    const ui = await $.ui.mount({ plugin: 'dashboard', surface, component: 'AbovePrompt', props: PROPS })

    expect(await ui.find({ key: 'model-opus' })).toBeUndefined()
    await ui.press({ key: 'model-switch' })
    for (const opt of MODEL_OPTIONS) expect(await ui.find({ key: opt.key })).toBeDefined()

    await ui.press({ key: 'model-opus' })
    expect(commands).toEqual([{ command: 'model', args: 'opus' }])
    expect(await ui.find({ key: 'model-opus' })).toBeUndefined()
    expect(await ui.find({ text: 'Opus 5.5' })).toBeDefined()
  })
}

test('問 Unity 專案的背景通知被擋下, 一般訊息照常送出', async ($, on) => {
  const entered: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000 }, rateLimits: [] } }))
  on('prompt.submit', (_, e) => {
    entered.push(e.text)
    return { text: e.text }
  })
  await $.session.start({ cwd: 'C:\proj', surface: 'terminal', isInteractive: true })
  const note = '<task-notification>MCP task (unity-mcp/Unity_ManageEditor) completed. {"data":{"projectRoot":"D:/x"}}</task-notification>'
  const dropped = await $.prompt.submit({ text: note, origin: { kind: 'task-notification' } } as never)
  expect('drop' in dropped).toBe(true)
  await $.prompt.submit({ text: '你好' } as never)
  expect(entered).toEqual(['你好'])
})

test('Unity 通知判斷: 只認 GetProjectRoot 的結果', () => {
  expect(isUnityRootNotification('(unity-mcp/Unity_ManageEditor) {"projectRoot":"D:/x"}')).toBe(true)
  expect(isUnityRootNotification('(unity-mcp/Unity_ManageScene) completed')).toBe(false)
})

test('Unity GetProjectRoot 回傳成功就取路徑最後一段當名稱', () => {
  const text = JSON.stringify({ success: true, data: { projectRoot: 'D:/Git/MYS-808/Slot_Lobby' } })
  expect(unityProjectFromText(text)).toEqual({ name: 'Slot_Lobby', path: 'D:/Git/MYS-808/Slot_Lobby' })
})

test('Unity 路徑用反斜線也能取出名稱', () => {
  const text = JSON.stringify({ success: true, data: { projectRoot: 'D:\\Git\\MYS-808\\Slot_Lobby\\' } })
  expect(unityProjectFromText(text)).toEqual({ name: 'Slot_Lobby', path: 'D:/Git/MYS-808/Slot_Lobby/' })
})

test('Unity 沒開專案、呼叫失敗、或格式不對都回 null', () => {
  expect(unityProjectFromText(undefined)).toBeNull()
  expect(unityProjectFromText(JSON.stringify({ success: false }))).toBeNull()
  expect(unityProjectFromText(JSON.stringify({ success: true, data: {} }))).toBeNull()
  expect(unityProjectFromText('不是 JSON')).toBeNull()
})

test('額度存檔: 每種額度存已用%與重置時間, 附更新時間', () => {
  const record = toUsageRecord(
    [
      { kind: 'five_hour', percentUsed: 40, resetsAt: '2026-10-04T18:00:00' },
      { kind: 'seven_day', percentUsed: 10, resetsAt: '2026-10-09T08:00:00' },
    ],
    Date.UTC(2026, 9, 4, 10, 0, 0),
  )
  expect(record).toEqual({
    updatedAt: '2026-10-04T10:00:00.000Z',
    five_hour: { percentUsed: 40, resetsAt: '2026-10-04T18:00:00' },
    seven_day: { percentUsed: 10, resetsAt: '2026-10-09T08:00:00' },
  })
})
