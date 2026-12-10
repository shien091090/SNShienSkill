import { app, BrowserWindow, ipcMain, screen, Menu } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore, save, normalize } from './store.js';
import { clampToDisplays, nearestEdge, pickSide, widenBounds } from './geometry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE_WIDTH = 340;
const HANDLE_W = 48;
const HANDLE_H = 140;
const MIN_HEIGHT = 200;
const PERSIST_DELAY_MS = 300;

let win = null;
let state = null;
let dataFile = null;
let pending = false; // 記憶體中的狀態尚未成功寫入磁碟
let persistTimer = null;
let scalePct = 100;
let collapsed = false;
let collapsedEdge = null; // 收合時貼的螢幕邊緣: 'left' | 'right'; 展開時 null
let expandedBounds = null; // 收合前(或收合中)展開狀態的視窗位置與大小(不含額外寬度)
let extraCss = 0; // 彈出視窗需要的額外寬度(CSS px)
let extraSide = 'left'; // 額外寬度加在哪一側: 'left' 右緣不動 / 'right' 左緣不動(板子靠螢幕左緣時)
let writable = true; // 讀檔失敗(檔案被鎖住)時 false: 這次執行期間不寫檔, 以免蓋掉真正的資料
let topTimer = null; // 定期重新宣告置頂的計時器

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const scaledWidth = () => Math.round((BASE_WIDTH * scalePct) / 100);
const extraScreen = () => Math.round((extraCss * scalePct) / 100);

function flush() {
  if (persistTimer) { clearTimeout(persistTimer); persistTimer = null; }
  if (!pending || !state) return;
  if (!writable) { pending = false; return; }
  try {
    save(dataFile, state);
    pending = false;
  } catch (err) {
    console.error('save failed', err);
  }
}

function displayFor(bounds) {
  return screen.getDisplayMatching(bounds);
}

function heightFor(x, y, width) {
  const { workArea } = displayFor({ x, y, width, height: MIN_HEIGHT });
  return Math.max(MIN_HEIGHT, workArea.y + workArea.height - y);
}

function schedulePersistPos() {
  pending = true;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(flush, PERSIST_DELAY_MS);
}

// 小卡欄(不含額外寬度)的位置與大小
function baseBounds() {
  const width = scaledWidth();
  const { x, y } = expandedBounds;
  return { x, y, width, height: heightFor(x, y, width) };
}

// 依 expandedBounds + 額外寬度擺放展開中的視窗; 加寬時整個夾回工作區內
function layoutWindow() {
  if (!win || win.isDestroyed() || collapsed) return;
  const base = baseBounds();
  expandedBounds = base;
  win.setBounds(extraCss ? widenBounds(base, extraScreen(), extraSide, displayFor(base).workArea) : base);
}

// 收合把手貼在 expandedBounds 所在螢幕的 collapsedEdge 那一側
function placeHandle() {
  const { workArea: wa } = displayFor(expandedBounds);
  const x = collapsedEdge === 'left' ? wa.x : wa.x + wa.width - HANDLE_W;
  const y = Math.max(wa.y, Math.min(expandedBounds.y, wa.y + wa.height - HANDLE_H));
  win.setBounds({ x, y, width: HANDLE_W, height: HANDLE_H });
}

// 螢幕拔掉、解析度改變、重複開啟時: 把視窗拉回看得到的螢幕上
function ensureOnScreen() {
  if (!win || win.isDestroyed() || !expandedBounds) return;
  const displays = screen.getAllDisplays();
  const primaryIndex = Math.max(0, displays.findIndex((d) => d.id === screen.getPrimaryDisplay().id));
  const pos = clampToDisplays({ x: expandedBounds.x, y: expandedBounds.y }, scaledWidth(), displays, primaryIndex);
  const moved = pos.x !== expandedBounds.x || pos.y !== expandedBounds.y;
  expandedBounds = { ...expandedBounds, ...pos };
  if (collapsed) placeHandle();
  else layoutWindow();
  if (moved) {
    state.ui.pos = { ...pos };
    schedulePersistPos();
  }
}

// 擋掉會讓視窗失控的快捷鍵: 縮放(會跟整體大小設定不同步)、重新整理、關閉視窗(不經確認與存檔)
// 開發模式(未打包)保留 Ctrl+Shift+I 開開發者工具
function blockShortcuts(e, input) {
  if (input.type !== 'keyDown' || !(input.control || input.meta)) return;
  const k = String(input.key).toLowerCase();
  if (input.shift && k === 'i') {
    e.preventDefault();
    if (!app.isPackaged) win.webContents.toggleDevTools();
    return;
  }
  if (['=', '+', '-', '_', '0', 'r', 'w'].includes(k)) e.preventDefault();
}

function createWindow() {
  const loaded = openStore(dataFile);
  state = loaded.state;
  writable = loaded.writable;
  scalePct = isNum(state.settings.scale) ? Math.min(150, Math.max(70, state.settings.scale)) : 100;
  const width = scaledWidth();
  const displays = screen.getAllDisplays();
  const primaryIndex = Math.max(0, displays.findIndex((d) => d.id === screen.getPrimaryDisplay().id));
  const pos = clampToDisplays(state.ui.pos, width, displays, primaryIndex);
  const height = heightFor(pos.x, pos.y, width);
  expandedBounds = { x: pos.x, y: pos.y, width, height };

  win = new BrowserWindow({
    ...expandedBounds,
    transparent: true,
    frame: false,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      autoplayPolicy: 'no-user-gesture-required', // 鬧鐘到點回來時沒有使用者操作, 也要能出聲
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true, { forward: true });
  win.webContents.on('did-start-loading', () => {
    if (win && !win.isDestroyed()) win.setIgnoreMouseEvents(true, { forward: true });
  });
  win.webContents.on('did-finish-load', () => {
    win.webContents.setZoomFactor(scalePct / 100);
    win.webContents.setVisualZoomLevelLimits(1, 1); // 觸控板捏合縮放
  });
  win.webContents.on('before-input-event', blockShortcuts);
  // Ctrl+滾輪縮放: 一律拉回設定的整體大小
  win.webContents.on('zoom-changed', () => win.webContents.setZoomFactor(scalePct / 100));
  win.loadFile(path.join(__dirname, '../renderer/index.html'));
  if (state.ui.collapsed === true) applyCollapsed(true);
  // 定期重新宣告置頂, 避免被其他置頂視窗蓋過(全螢幕程式等可能把置頂層級拿掉)
  topTimer = setInterval(() => {
    if (!win || win.isDestroyed()) return;
    win.setAlwaysOnTop(true, 'screen-saver');
    win.moveTop();
  }, 5000);
}

function applyCollapsed(on) {
  if (!win || win.isDestroyed()) return;
  collapsed = on;
  state.ui.collapsed = on;
  if (on) {
    // 收合前先拿掉額外寬度, 記住的是原本的小卡欄位置
    extraCss = 0;
    expandedBounds = baseBounds();
    const { workArea } = displayFor(expandedBounds);
    collapsedEdge = nearestEdge(expandedBounds, workArea) === 'left' ? 'left' : 'right';
    placeHandle();
  } else {
    collapsedEdge = null;
    const width = scaledWidth();
    const { workArea } = displayFor(win.getBounds());
    const x = Math.min(expandedBounds.x, workArea.x + workArea.width - width);
    expandedBounds = { ...expandedBounds, x: Math.max(workArea.x, x) };
    layoutWindow();
  }
  state.ui.pos = { x: expandedBounds.x, y: expandedBounds.y };
  pending = true;
  flush();
}

ipcMain.handle('tb:load', () => state);

ipcMain.handle('tb:save', (_e, incoming) => {
  if (incoming === null || typeof incoming !== 'object' || Array.isArray(incoming)) return;
  const prevUi = state.ui;
  const next = normalize(incoming);
  state = { ...next, ui: { ...next.ui, pos: prevUi.pos, collapsed: collapsed } };
  pending = true;
  flush();
});

ipcMain.on('tb:setIgnoreMouse', (_e, ignore) => {
  if (typeof ignore !== 'boolean' || !win || win.isDestroyed()) return;
  if (ignore) win.setIgnoreMouseEvents(true, { forward: true });
  else win.setIgnoreMouseEvents(false);
});

ipcMain.on('tb:moveBy', (_e, dx, dy) => {
  if (!isNum(dx) || !isNum(dy) || !win || win.isDestroyed()) return;
  const b = win.getBounds();
  if (collapsed) {
    // 收合時把手固定貼邊, 只允許上下移動
    const y = b.y + Math.round(dy);
    win.setPosition(b.x, y);
    expandedBounds = { ...expandedBounds, y };
    state.ui.pos = { x: expandedBounds.x, y };
  } else {
    // 存的是小卡欄的位置, 不含額外寬度
    const x = expandedBounds.x + Math.round(dx);
    const y = expandedBounds.y + Math.round(dy);
    expandedBounds = { ...expandedBounds, x, y };
    layoutWindow();
    state.ui.pos = { x, y };
  }
  schedulePersistPos();
});

// 回傳收合後貼的邊緣('left' | 'right'), 展開或參數不合法時回傳目前狀態(展開 = null)
ipcMain.handle('tb:setCollapsed', (_e, on) => {
  if (typeof on === 'boolean' && on !== collapsed) applyCollapsed(on);
  return collapsed ? collapsedEdge : null;
});

// renderer 啟動時查詢: 上次關閉時是收合的, main 已在建立視窗時收合
ipcMain.handle('tb:getCollapsed', () => ({ collapsed, edge: collapsed ? collapsedEdge : null }));

ipcMain.on('tb:setScale', (_e, pct) => {
  if (!isNum(pct) || !win || win.isDestroyed()) return;
  scalePct = Math.min(150, Math.max(70, pct));
  win.webContents.setZoomFactor(scalePct / 100);
  if (collapsed) return; // 收合中先記住, 展開時套用
  const width = scaledWidth();
  const { workArea } = displayFor(expandedBounds);
  const x = Math.min(expandedBounds.x, workArea.x + workArea.width - width);
  expandedBounds = { ...expandedBounds, x };
  layoutWindow();
  state.ui.pos = { x, y: expandedBounds.y };
  schedulePersistPos();
});

// 彈出框需要往外多 needCss(CSS px)時該開在小卡欄哪一側: 同步回傳 'left' | 'right'
// 左邊(螢幕工作區內)放得下就往左, 板子靠螢幕左緣時改往右
ipcMain.on('tb:popupSide', (e, needCss) => {
  let side = 'left';
  if (isNum(needCss) && needCss > 0 && win && !win.isDestroyed() && !collapsed) {
    const base = baseBounds();
    side = pickSide(base, Math.round((needCss * scalePct) / 100), displayFor(base).workArea);
  }
  e.returnValue = side;
});

// 彈出框(鬧鐘選單、時鐘、設定卡)需要空間時, 視窗往 side 加寬 px(CSS px × 縮放); 0 = 還原
// side 'left': 右緣不動; 'right': 左緣不動。加寬後整個視窗夾在螢幕工作區內
ipcMain.on('tb:setExtraWidth', (_e, px, side = 'left') => {
  if (!isNum(px) || px < 0 || px > 600 || !win || win.isDestroyed()) return;
  if (side !== 'left' && side !== 'right') return;
  if (collapsed) return;
  extraCss = Math.round(px);
  extraSide = side;
  layoutWindow();
});

ipcMain.on('tb:setAutoStart', (_e, on) => {
  if (typeof on !== 'boolean') return;
  if (state) state.settings.autoStart = on;
  if (!app.isPackaged) return; // 開發模式不註冊 electron.exe
  app.setLoginItemSettings({ openAtLogin: on });
});

ipcMain.on('tb:quit', () => app.quit());

app.on('before-quit', () => {
  clearInterval(topTimer);
  topTimer = null;
  flush();
});
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // 再開一次程式: 不另開視窗, 把現有的板子拉回看得到的地方並移到最上層
  app.on('second-instance', () => {
    if (!win || win.isDestroyed()) return;
    win.show();
    ensureOnScreen();
    win.moveTop();
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null); // 拿掉預設選單(Ctrl+W 關閉、Ctrl+R 重新整理、縮放等快捷鍵)
    dataFile = path.join(app.getPath('userData'), 'data.json');
    createWindow();
    screen.on('display-removed', ensureOnScreen);
    screen.on('display-metrics-changed', ensureOnScreen);
    if (app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: state.settings.autoStart !== false });
    }
  });
}
app.on('window-all-closed', () => app.quit());
