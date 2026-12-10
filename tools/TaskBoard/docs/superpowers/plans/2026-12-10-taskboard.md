# 任務板子 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 做一個常駐桌面最上層、麵包坊風格浮動小卡的待辦工具「任務板子」(Windows, Electron)。

**Architecture:** 所有任務規則寫成純函式放在 `src/core/`(不碰 DOM、不碰 Electron),用 Vitest 測。Electron 主程序 `src/main/` 負責透明置頂視窗、滑鼠穿透、存檔、開機啟動。畫面 `src/renderer/` 用原生 ES modules + DOM,不用框架、不用打包工具;每次狀態改變呼叫 core 函式得到新狀態,再重畫並存檔。

**Tech Stack:** Electron(最新穩定版)、Node 24、Vitest、原生 JS ES modules、Web Animations API、Web Audio API。

**Spec:** `E:\Project\TaskBoard\docs\design.md`(視覺參考: https://claude.ai/artifact/RiY7xfm4c7pXokf1cQAdnc 的「定案草稿 · 浮動任務小卡(右側)」「設定介面與任務過多時」「鬧鐘選單與指定時間時鐘」)

## Global Constraints

- 平台 Windows 11;與 `~/.claude/TODO.md` 完全無關
- 用詞一律「任務」,不出現「訂單、烤箱」;隱藏區頁籤名稱固定為「待通知」「已完成」
- 任務最多兩層(主 + 子)
- 任務名稱最多兩行,**輸入時擋住**(含貼上:截掉超出部分),不顯示「…」
- 成長門檻(毫秒): `[0, 30m, 1h, 3h, 5h, 24h, 36h]` → 種子/小麥/麵粉/麵團/麵包/吃掉一半的麵包/空盤子;圖檔 `assets/states/01_seed.png` `02_wheat.png` `03_flour.png` `04_dough.png` `05_bread.png` `06_bread_half.png` `07_empty_plate.png`
- 成長時間 = 實際經過時間,只扣鬧鐘隱藏期間(關機、睡眠、收合照算)
- 鬧鐘選項: 10 分鐘後 / 30 分鐘後 / 1 小時後 / 指定時間…;指定時間已過 → 明天同一時間
- 已完成清單只保留 3 天
- 設定: 整體大小 70~150%(每格 5,預設 100);不透明度 20~100%(每格 5,預設 100);開機自動啟動(預設開);播放音效(預設開);回復預設;關閉程式(自製確認彈窗,按鈕「關閉」「取消」)
- 色票: 奶油 `#FFF8EE`、木頭 `#A86B3F`、深棕描邊 `#7A4E2D`、番茄紅 `#D9583B`、亮黃 `#FFD66B`;字體 Zen Maru Gothic + Noto Sans TC(打包進專案,不連網)
- Commit 格式: `[feat] [任務板子] {內容}` 一行,不寫 body;內容不寫程式識別字;此 repo 無遠端,只 commit 不 push

## Review Focus

1. 存檔損毀或不存在 → 程式照常啟動成空白狀態,損毀檔改名為 `data.json.bak` 保留(Task 6 測試 `load recovers from corrupt file`)
2. 程式關閉期間鬧鐘到期 → 下次啟動第一次 `tick` 就讓任務回來並帶紅點(Task 3 測試 `wake after long absence`)
3. 指定時間 12 AM / 12 PM 與「剛好等於現在」→ 12 AM = 0 點、12 PM = 12 點;等於現在視為已過 → 明天(Task 5 測試 `resolveClockTime edge hours`)
4. 把主任務拖到自己或自己的子任務上 → 什麼都不變,不遺失資料(Task 4 測試 `drop onto self or own child is no-op`)
5. 存檔位置在已拔掉的螢幕上 → 啟動時拉回主螢幕右側(Task 6 測試 `clampToDisplays off-screen`)

---

## 檔案結構

```
package.json            electron, vitest; scripts: start, test, dist
src/core/growth.js      成長階段計算
src/core/model.js       任務狀態的所有純函式操作
src/core/drop.js        拖曳放下規則
src/core/clock.js       時鐘角度與時間換算
src/core/textLimit.js   兩行限制
src/main/main.js        視窗、置頂、穿透、IPC、開機啟動、關閉
src/main/store.js       JSON 原子存讀
src/main/geometry.js    視窗位置夾回螢幕、最近邊緣
src/main/preload.cjs    contextBridge 暴露 window.taskboard
src/renderer/index.html
src/renderer/styles.css
src/renderer/app.js     狀態容器、重畫、存檔節流、tick 計時
src/renderer/cards.js   膠囊鈕、輸入框、小卡、溢出捲動
src/renderer/dragdrop.js 指標拖曳 + 放下目標判定
src/renderer/alarm.js   鬧鐘選單 + 時鐘
src/renderer/panels.js  隱藏區頁籤、收合把手、設定卡、關閉確認
src/renderer/fx.js      動畫與粒子
src/renderer/sound.js   Web Audio 音效
assets/states/*.png  assets/fonts/*
tests/*.test.js
```

## 共用資料型別(所有 Task 以此為準)

```js
// State
{
  tasks: Task[],            // 陣列順序 = 顯示順序;子任務在陣列中的相對順序 = 在主任務底下的順序
  completed: Done[],
  settings: { scale: 100, opacity: 100, autoStart: true, sound: true },
  ui: { collapsed: false, pos: null /* {x,y} | null = 預設右側 */ }
}
// Task
{ id: string, title: string, parentId: string|null,
  growthStart: number /*ms*/, frozenMs: number,
  hiddenAt: number|null, hiddenUntil: number|null, hiddenBy: string|null /* 跟著主任務隱藏時 = 主任務 id */,
  isNew: boolean /* 紅點 */ }
// Done
{ id: string, title: string, completedAt: number, elapsedMs: number }
```

---

### Task 1: 專案骨架與置頂透明視窗

**Files:**
- Create: `package.json`, `.gitignore`, `src/main/main.js`, `src/main/preload.cjs`, `src/renderer/index.html`, `src/renderer/styles.css`, `src/renderer/app.js`, `src/core/growth.js`, `tests/growth.test.js`

**Interfaces:**
- Produces: `npm start` 開出視窗;`npm test` 跑 Vitest;`src/core/growth.js` 匯出 `STAGE_MS: number[]`

- [ ] **Step 1:** `git init`,`.gitignore` 排除 `node_modules/ dist/`;`npm init -y`,安裝 `electron` `vitest` 為 devDependencies;`package.json` 設 `"type": "module"`,scripts `start: electron .`、`test: vitest run`,`main: src/main/main.js`
- [ ] **Step 2: 寫失敗測試** `tests/growth.test.js`:

```js
import { STAGE_MS } from '../src/core/growth.js';
test('stage thresholds', () => {
  const m = 60_000, h = 60 * m;
  expect(STAGE_MS).toEqual([0, 30 * m, h, 3 * h, 5 * h, 24 * h, 36 * h]);
});
```

- [ ] **Step 3:** `npm test` → FAIL(模組不存在)
- [ ] **Step 4:** 建 `src/core/growth.js` 匯出 `STAGE_MS`
- [ ] **Step 5:** `npm test` → PASS
- [ ] **Step 6:** `main.js` 建 `BrowserWindow`:`transparent: true, frame: false, skipTaskbar: true, resizable: false, hasShadow: false, alwaysOnTop: true`,`webPreferences.preload` 指向 `preload.cjs`、`contextIsolation: true`;`setAlwaysOnTop(true, 'screen-saver')`;每 5 秒 `moveTop()` 重新宣告置頂;寬 340、高 = 主螢幕 `workArea.height`,貼齊 `workArea` 右緣。`index.html` 只放一顆「任務」膠囊鈕(樣式照畫布)
- [ ] **Step 7:** `npm start` → 桌面右上出現膠囊鈕,點其他視窗後它仍在最上層
- [ ] **Step 8: Commit** `[feat] [任務板子] 建立專案骨架與置頂透明視窗`

---

### Task 2: 任務基本操作與成長階段

**Files:**
- Modify: `src/core/growth.js`
- Create: `src/core/model.js`, `tests/model.test.js`
- Modify: `tests/growth.test.js`

**Interfaces:**
- Produces:
  - `growth.js`: `elapsedMs(task: Task, now: number): number`、`stageOf(task, now): 0..6`、`resetGrowth(task, now): Task`
  - `model.js`: `emptyState(): State`、`addTask(state, title, now, id?): State`(加在最上面)、`renameTask(state, id, title): State`、`deleteTask(state, id): State`(連子任務一起刪,不進已完成)、`completeTask(state, id, now): State`(只允許沒有任何子任務的任務,含隱藏中子任務;否則回傳原 state)、`hasChildren(state, id): boolean`、`restoreCompleted(state, doneId, now): State`(獨立任務放最上面,`growthStart = now - elapsedMs`,`frozenMs = 0`)、`purgeCompleted(state, now): State`(移除 `completedAt` 早於 3 天的)、`visibleTasks(state): Task[]`(過濾 `hiddenUntil != null`)

- [ ] **Step 1: 寫失敗測試**

```js
// growth.test.js
test('stageOf uses wall time minus frozen and current hidden span', () => {
  const t = { growthStart: 0, frozenMs: 10 * 60_000, hiddenAt: null, hiddenUntil: null };
  expect(stageOf(t, 39 * 60_000)).toBe(0);   // 29 分
  expect(stageOf(t, 40 * 60_000)).toBe(1);   // 30 分
  const hidden = { ...t, hiddenAt: 40 * 60_000, hiddenUntil: 999e9 };
  expect(stageOf(hidden, 50 * 3600_000)).toBe(1); // 隱藏中凍結
  expect(stageOf({ ...t, frozenMs: 0 }, 36 * 3600_000)).toBe(6);
});
test('resetGrowth', () => {
  expect(resetGrowth({ growthStart: 0, frozenMs: 5 }, 1000)).toMatchObject({ growthStart: 1000, frozenMs: 0 });
});
// model.test.js
test('addTask puts new task on top', ...)                       // tasks[0].title === 新的
test('completeTask moves leaf to completed', ...)               // completed[0] 有 completedAt/elapsedMs, tasks 不含它
test('completeTask refuses task with children incl hidden', ...) // 子任務 hiddenUntil 有值仍拒絕
test('deleteTask removes children and skips completed', ...)
test('restoreCompleted returns standalone on top keeping growth', ...) // parentId null, elapsedMs(t, now) === done.elapsedMs
test('purgeCompleted keeps 3 days', ...) // completedAt = now - 3d + 1 保留; now - 3d - 1 移除
```

- [ ] **Step 2:** `npm test` → FAIL
- [ ] **Step 3:** 實作上列函式(全部回傳新物件,不改輸入)。`elapsedMs = now - growthStart - frozenMs - (hiddenAt != null ? now - hiddenAt : 0)`,下限 0
- [ ] **Step 4:** `npm test` → PASS
- [ ] **Step 5: Commit** `[feat] [任務板子] 實作任務新增完成刪除復原與成長階段計算`

---

### Task 3: 鬧鐘隱藏、到期回來、放回

**Files:**
- Modify: `src/core/model.js`
- Create: `tests/snooze.test.js`

**Interfaces:**
- Consumes: Task 2 的 `State/Task`、`elapsedMs`
- Produces:
  - `snooze(state, id, until, now): State` — 該任務 `hiddenAt = now, hiddenUntil = until, hiddenBy = null`;若是主任務,目前**未隱藏**的子任務設 `hiddenAt = now, hiddenUntil = until, hiddenBy = id`;已單獨隱藏的子任務不動
  - `wake(task, now): Task` — `frozenMs += now - hiddenAt`,清空 `hiddenAt/hiddenUntil/hiddenBy`
  - `tick(state, now, collapsed: boolean): { state, woke: string[] }` — 所有 `hiddenUntil <= now` 的任務 `wake` 並設 `isNew = true`;`parentId` 指向已不存在任務的 → 改 `parentId = null` 並移到陣列最前;最後呼叫 `purgeCompleted`
  - `restoreHidden(state, id, now): State` — 主任務:連同 `hiddenBy === id` 的子任務一起 wake;子任務:只 wake 它並設 `parentId = null`、移到陣列最前。手動放回不設紅點
  - `displayRows(state): Array<{ task: Task, depth: 0|1 }>` — 可見任務的顯示列;子任務的主任務隱藏中時,子任務暫時以 `depth 0` 顯示(`parentId` 不變)
  - `clearNew(state, id): State`、`anyNew(state): boolean`
  - `hiddenList(state, now): Array<{ task, remainingMs, children: Task[] }>` — 待通知頁籤資料;`hiddenBy` 的子任務歸在主任務底下,單獨隱藏的子任務自成一筆

- [ ] **Step 1: 寫失敗測試**

```js
test('snooze main hides visible children but not already-hidden child', ...)
test('growth frozen while hidden then resumes', ...)          // 隱藏 2h 後 wake, elapsedMs 不含那 2h
test('wake after long absence', ...)                            // now 遠大於 hiddenUntil → woke 含 id, isNew true
test('woken child of deleted main becomes standalone on top', ...)
test('restoreHidden main brings block; child alone becomes standalone', ...)
test('main shows no checkbox while all children hidden', ...)  // hasChildren true
test('child awake while main hidden shows at depth 0, rejoins when main wakes', ...)
```

- [ ] **Step 2:** `npm test` → FAIL
- [ ] **Step 3:** 實作
- [ ] **Step 4:** `npm test` → PASS
- [ ] **Step 5: Commit** `[feat] [任務板子] 實作鬧鐘隱藏到期回來與放回規則`

---

### Task 4: 拖曳放下規則

**Files:**
- Create: `src/core/drop.js`, `tests/drop.test.js`

**Interfaces:**
- Consumes: `State`
- Produces: `applyDrop(state, dragId, target): State`
  - `target = { kind: 'onto', id }` → 新主任務 = 目標的 `parentId ?? id`。拖曳任務及其所有子任務都變成新主任務的子任務,依序接在該主任務現有子任務最後
  - `target = { kind: 'between', parentId: string|null, beforeId: string|null }` → 插到 `beforeId` 之前(`null` = 該層最後)。`parentId === null`:拖曳任務成為最上層(它的子任務跟著);`parentId` 為某主任務:拖曳任務與它的子任務全部攤平插入該處
  - 新主任務 === 拖曳任務本身,或新主任務是拖曳任務的子任務 → 回傳原 state

- [ ] **Step 1: 寫失敗測試**

```js
test('drop onto standalone makes child', ...)
test('drop onto child joins its parent, never depth 3', ...)
test('drop main with children onto other flattens all into target', ...) // 順序: 被拖主任務, 它的子任務們
test('between at top level detaches child to standalone', ...)
test('between inside parent reorders siblings', ...)
test('drop onto self or own child is no-op', ...) // 回傳 toEqual 原 state
```

- [ ] **Step 2:** `npm test` → FAIL
- [ ] **Step 3:** 實作
- [ ] **Step 4:** `npm test` → PASS
- [ ] **Step 5: Commit** `[feat] [任務板子] 實作拖曳排序與變成子任務的規則`

---

### Task 5: 時鐘換算與兩行限制

**Files:**
- Create: `src/core/clock.js`, `src/core/textLimit.js`, `tests/clock.test.js`, `tests/textLimit.test.js`

**Interfaces:**
- Produces:
  - `clock.js`: `handAngles(h12: 1..12, m: 0..59): { hour: number, minute: number }`(度,12 點方向為 0,順時針;時針含分鐘偏移)、`angleToMinute(deg): 0..59`(四捨五入到整分)、`angleToHour(deg): 1..12`(四捨五入到整點)、`pointToAngle(dx, dy): number`、`resolveClockTime({ h12, m, pm }, now: number): number`(本地時間;`<= now` 則加一天)、`nowToClock(now): { h12, m, pm }`
  - `textLimit.js`: `clampToLines(text: string, fits: (s: string) => boolean): string` — 回傳 `fits` 為真的最長前綴(用二分搜尋)

- [ ] **Step 1: 寫失敗測試**

```js
test('handAngles', () => {
  expect(handAngles(3, 0)).toEqual({ hour: 90, minute: 0 });
  expect(handAngles(12, 30)).toEqual({ hour: 15, minute: 180 });
});
test('angle snapping', () => {
  expect(angleToMinute(359)).toBe(0); expect(angleToMinute(93)).toBe(16);
  expect(angleToHour(0)).toBe(12); expect(angleToHour(100)).toBe(3);
});
test('resolveClockTime edge hours', () => {
  const now = new Date(2026, 11, 10, 15, 0).getTime();
  expect(new Date(resolveClockTime({ h12: 12, m: 0, pm: false }, now)).getHours()).toBe(0); // 明天 0 點
  expect(resolveClockTime({ h12: 12, m: 0, pm: true }, now)).toBe(new Date(2026, 11, 11, 12, 0).getTime());
  expect(resolveClockTime({ h12: 3, m: 0, pm: true }, now)).toBe(new Date(2026, 11, 11, 15, 0).getTime()); // 等於現在 → 明天
  expect(resolveClockTime({ h12: 4, m: 5, pm: true }, now)).toBe(new Date(2026, 11, 10, 16, 5).getTime());
});
test('clampToLines keeps longest fitting prefix', () => {
  expect(clampToLines('abcdefghij', s => s.length <= 6)).toBe('abcdef');
  expect(clampToLines('abc', () => true)).toBe('abc');
});
```

- [ ] **Step 2:** `npm test` → FAIL
- [ ] **Step 3:** 實作
- [ ] **Step 4:** `npm test` → PASS
- [ ] **Step 5: Commit** `[feat] [任務板子] 實作時鐘時間換算與兩行字數限制`

---

### Task 6: 主程序: 存檔、穿透、位置、開機啟動、關閉

**Files:**
- Create: `src/main/store.js`, `src/main/geometry.js`, `tests/store.test.js`, `tests/geometry.test.js`
- Modify: `src/main/main.js`, `src/main/preload.cjs`

**Interfaces:**
- Consumes: `emptyState()`(Task 2)
- Produces:
  - `store.js`: `load(file: string): State`(不存在 → `emptyState()`;JSON 壞掉 → 改名 `file + '.bak'` 後回傳 `emptyState()`;缺欄位用預設補齊)、`save(file, state): void`(寫 `file + '.tmp'` 再 rename)
  - `geometry.js`: `clampToDisplays(pos: {x,y}|null, width, displays: Array<{workArea:{x,y,width,height}}>, primaryIndex): {x,y}`(`null` 或不在任何螢幕內 → 主螢幕右緣頂端)、`nearestEdge(windowBounds, workArea): 'left'|'right'`
  - `window.taskboard`(preload): `load(): Promise<State>`、`save(state): void`、`setIgnoreMouse(ignore: boolean): void`、`moveBy(dx, dy): void`、`setCollapsed(collapsed: boolean): void`、`setScale(pct: number): void`、`setAutoStart(on: boolean): void`、`quit(): void`
  - 存檔位置 `app.getPath('userData')/data.json`

- [ ] **Step 1: 寫失敗測試**(store 用 `fs.mkdtempSync` 暫存目錄)

```js
test('load returns empty state when missing', ...)
test('load recovers from corrupt file', ...)   // 寫入 '{oops' → 回傳 emptyState, .bak 存在且內容為 '{oops'
test('save then load round-trips', ...)
test('clampToDisplays off-screen', ...)         // pos {x: 5000, y: 0}, 只有一個 1920 寬螢幕 → x === 1920 - width
test('nearestEdge', ...)                         // 視窗中心在左半 → 'left'
```

- [ ] **Step 2:** `npm test` → FAIL
- [ ] **Step 3:** 實作 `store.js` `geometry.js`
- [ ] **Step 4:** `npm test` → PASS
- [ ] **Step 5:** `main.js` 接 IPC:
  - 啟動 `setIgnoreMouseEvents(true, { forward: true })`;`setIgnoreMouse` 切換
  - `moveBy` 移動視窗並把新位置存進 `ui.pos`;高度 = 所在螢幕 `workArea` 底部 − 視窗 y
  - `setCollapsed(true)`: 視窗縮成把手大小(寬 48、高 140),貼到 `nearestEdge` 那一側;`false` 還原
  - `setScale(pct)`: 視窗寬 = `340 * pct / 100`,呼叫 `webContents.setZoomFactor(pct / 100)`
  - `setAutoStart` → `app.setLoginItemSettings({ openAtLogin })`
  - `quit`: 等 renderer 回報最後一次存檔完成再 `app.quit()`
- [ ] **Step 6:** `npm start` → 透明處點得到下方視窗;改 `data.json` 為亂碼後重啟,程式照開且 `.bak` 出現
- [ ] **Step 7: Commit** `[feat] [任務板子] 實作存檔滑鼠穿透視窗位置與開機啟動`

---

### Task 7: 畫面: 膠囊鈕、新增、小卡、溢出捲動

**Files:**
- Create: `src/renderer/cards.js`
- Modify: `src/renderer/app.js`, `src/renderer/index.html`, `src/renderer/styles.css`
- Copy: `assets/states/*.png` 已存在;字體放 `assets/fonts/`(Zen Maru Gothic、Noto Sans TC 的 woff2)

**Interfaces:**
- Consumes: core 全部、`window.taskboard`
- Produces:
  - `app.js`: `getState(): State`、`dispatch(fn: (state) => State): void`(套用 → 重畫 → 300ms 節流存檔)、`render(): void`;每 15 秒呼叫 `tick`;任何帶 `.hit` class 的元素 `mouseenter` → `setIgnoreMouse(false)`,離開所有 `.hit` → `true`
  - `cards.js`: `renderStack(root: HTMLElement, state, handlers)`;每張卡根元素 `data-id`,class `card hit`

- [ ] **Step 1:** 膠囊鈕(「任務」+ 可見任務數 + `+` + 齒輪 + 收合鈕),按住膠囊鈕拖曳 → `moveBy`
- [ ] **Step 2:** `+` 開輸入框(`textarea`,寬度與小卡文字區相同、同字級、`rows=2`、不顯示捲軸);`input` 事件用隱藏量測元素判斷是否超過兩行,超過則用 `clampToLines` 截回;Enter 新增、Esc 關閉
- [ ] **Step 3:** 小卡:三條槓把手 → 勾選框(`hasChildren` 為假)或展開箭頭 → 名稱(最多兩行)→ 鬧鐘鈕 → 成長圖示(`stageOf` 對應 png,雙擊 `resetGrowth`);子任務縮排與木頭色彎線;主任務展開/收合狀態只存在記憶體
- [ ] **Step 4:** 紅點: `isNew` 卡片顯示脈動紅點,滑鼠移入 `clearNew`
- [ ] **Step 5:** 雙擊名稱進入編輯(同兩行限制);右鍵選單「刪除」(自製小選單,不用系統選單)
- [ ] **Step 6:** 溢出: 任務區最大高度 = 視窗高 − 膠囊鈕 − 隱藏中按鈕;可滾輪捲動,底部 60px 漸層淡出,「往下還有 N 項」依捲動位置更新,捲到底隱藏
- [ ] **Step 7:** `npm start` 手動驗證: 新增 → 打勾 → 雙擊圖示重置 → 改名 → 刪除;貼上超長文字只留兩行;加 20 筆可捲動
- [ ] **Step 8: Commit** `[feat] [任務板子] 實作任務小卡畫面新增編輯與溢出捲動`

---

### Task 8: 拖曳互動

**Files:**
- Create: `src/renderer/dragdrop.js`, `tests/dropTarget.test.js`

**Interfaces:**
- Consumes: `applyDrop`(Task 4)
- Produces: `resolveDropTarget(rows: Array<{ id, parentId, depth, top, height }>, y: number, dragId: string): Target|null`(純函式,可在 node 測)— 卡片上 25% → 前方 `between`;下 25% → 後方 `between`;中間 50% → `onto`;被拖任務自己及其子任務的列回傳 `null`
- `attachDrag(stackEl, getState, dispatch)`:按住把手開始,卡片跟著指標浮起;插入線(亮黃 4px)或目標卡虛線框;放開呼叫 `applyDrop`;其他卡用 FLIP 平滑讓位

- [ ] **Step 1: 寫失敗測試** `resolveDropTarget`:上緣/中段/下緣三種、拖曳自身回傳 `null`、子任務列中段回傳 `{ kind: 'onto', id: 子任務 id }`
- [ ] **Step 2:** `npm test` → FAIL
- [ ] **Step 3:** 實作 `resolveDropTarget` 與 `attachDrag`
- [ ] **Step 4:** `npm test` → PASS;`npm start` 手動驗證設計文件 7.2 的五種情境
- [ ] **Step 5: Commit** `[feat] [任務板子] 實作拖曳排序與拖成子任務的互動`

---

### Task 9: 鬧鐘選單與時鐘

**Files:**
- Create: `src/renderer/alarm.js`

**Interfaces:**
- Consumes: `snooze`(Task 3)、`clock.js`(Task 5)
- Produces: `openAlarmMenu(cardEl, taskId, dispatch)`

- [ ] **Step 1:** 選單從小卡左側彈出: 10 分鐘後 / 30 分鐘後 / 1 小時後 / 指定時間…;前三項 `snooze(now + n)`;點外面關閉
- [ ] **Step 2:** 指定時間: SVG 時鐘(1~12 數字、粗短時針、細長分針,無秒針),開啟時 `nowToClock(Date.now())`;拖曳離中心近(半徑 < 56%)動時針、遠動分針,用 `pointToAngle` + `angleToHour/angleToMinute`;中央圓圈顯示 `hh:mm`;AM/PM 兩鈕,拖指針不改 AM/PM;「確認」→ `snooze(resolveClockTime(...))`,「取消」關閉
- [ ] **Step 3:** `npm start` 手動驗證: 設 10 分鐘 → 卡片消失並出現在待通知;指定一個已過的時間 → 剩餘時間顯示約 24 小時內
- [ ] **Step 4: Commit** `[feat] [任務板子] 實作鬧鐘選單與指定時間時鐘`

---

### Task 10: 隱藏區、收合、設定、關閉程式

**Files:**
- Create: `src/renderer/panels.js`

**Interfaces:**
- Consumes: `hiddenList` `restoreHidden` `restoreCompleted` `anyNew`、preload 的 `setCollapsed` `setScale` `setAutoStart` `quit`

- [ ] **Step 1:** 最下方「隱藏中 N 項」按鈕 → 展開面板,兩個頁籤「待通知」「已完成」。待通知: `hiddenList`,每秒更新剩餘時間(只在面板開著時計時),「放回」→ `restoreHidden`。已完成: 新的在上,顯示完成時間,「復原」→ `restoreCompleted`
- [ ] **Step 2:** 收合鈕 → `setCollapsed(true)`,只顯示直立把手(「任務」+ 數量);`anyNew` 為真時把手亮紅點;點把手展開
- [ ] **Step 3:** 設定卡(齒輪開、右上 X 關,從任務列左側滑出): 整體大小滑桿 → `setScale`;不透明度滑桿 → 任務列 CSS `opacity`(設定卡本身不套用);開機自動啟動 → `setAutoStart`;播放音效;回復預設;「關閉程式」→ 自製確認彈窗(「關閉」「取消」),按「關閉」→ 存檔後 `quit()`
- [ ] **Step 4:** `npm start` 手動驗證: 收合狀態下讓一個 1 分鐘鬧鐘到期 → 把手出紅點;展開後卡片有紅點、滑過消失;調設定後重啟仍保留
- [ ] **Step 5: Commit** `[feat] [任務板子] 實作隱藏區頁籤收合把手與設定介面`

---

### Task 11: 動態特效與音效

**Files:**
- Create: `src/renderer/fx.js`, `src/renderer/sound.js`
- Modify: `src/renderer/cards.js`, `src/renderer/panels.js`

**Interfaces:**
- Produces: `fx.complete(cardEl): Promise<void>`、`fx.drop(cardEl)`、`fx.evolve(iconEl)`、`fx.wake(cardEl)`、`fx.drawer(el, open: boolean): Promise<void>`、`sound.play(name: 'complete'|'add'|'evolve'|'wake')`(`settings.sound` 為假時不出聲)

- [ ] **Step 1:** 完成: 「完成」印章蓋下 → 卡片彈一下縮小飛走 + 星星粒子;動畫結束才 `dispatch(completeTask)`
- [ ] **Step 2:** 新增: 卡片從上方彈跳落下;成長階段改變: 圖示彈跳縮放 + 小煙粒子(在 `render` 比對前後 `stageOf`);時間到回來: 彈出 + 紅點脈動;收合/展開: 抽屜滑入滑出
- [ ] **Step 3:** `sound.js` 用 Web Audio 合成四種短音效(不放音檔)
- [ ] **Step 4:** `npm start` 手動驗證每種特效;工作管理員看閒置時 CPU 接近 0%
- [ ] **Step 5: Commit** `[feat] [任務板子] 加入動態特效與音效`
