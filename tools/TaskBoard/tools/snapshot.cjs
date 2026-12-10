// 不開可見視窗截圖: electron tools/snapshot.cjs [--demo=1] [--out=路徑.png] [--height=900] [--width=340] [--eval="頁面內執行的 JS" | --eval-file=檔案] [--wait=800(執行完到截圖的毫秒)]
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const arg = (name, def) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : def;
};
const root = path.join(__dirname, '..');
const demo = arg('demo', '1');
const out = path.resolve(arg('out', path.join(root, '.superpowers/sdd/2026-12-10-taskboard/shots/task7.png')));
const height = Number(arg('height', '900'));
const width = Number(arg('width', '340')); // 大於 340 = 模擬 setExtraWidth 往左加寬
const evalFile = arg('eval-file', '');
const settle = Number(arg('wait', '800'));
const script = evalFile ? fs.readFileSync(evalFile, 'utf8') : arg('eval', '');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width, height, show: false, paintWhenInitiallyHidden: true,
    transparent: false, backgroundColor: '#2E3644', frame: false,
    webPreferences: { backgroundThrottling: false, offscreen: true },
  });
  await win.loadFile(path.join(root, 'src/renderer/index.html'), { query: { demo } });
  await win.webContents.executeJavaScript(
    'new Promise(r => { const f = () => document.body.dataset.ready ? r() : setTimeout(f, 50); f(); })');
  if (script) {
    const result = await win.webContents.executeJavaScript(script);
    if (result !== undefined) console.log('eval:', JSON.stringify(result));
  }
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
  win.webContents.invalidate();
  await wait(settle);
  const img = await win.webContents.capturePage();
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, img.toPNG());
  console.log(out);
  app.quit();
}).catch((err) => { console.error(err); app.exit(1); });
