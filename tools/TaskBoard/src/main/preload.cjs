const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('taskboard', {
  load: () => ipcRenderer.invoke('tb:load'),
  save: (state) => ipcRenderer.invoke('tb:save', state),
  setIgnoreMouse: (ignore) => ipcRenderer.send('tb:setIgnoreMouse', ignore),
  moveBy: (dx, dy) => ipcRenderer.send('tb:moveBy', dx, dy),
  // Promise<'left' | 'right' | null>: 收合後貼的螢幕邊緣, 展開 = null
  setCollapsed: (collapsed) => ipcRenderer.invoke('tb:setCollapsed', collapsed),
  // Promise<{ collapsed: boolean, edge: 'left' | 'right' | null }>
  getCollapsed: () => ipcRenderer.invoke('tb:getCollapsed'),
  setScale: (pct) => ipcRenderer.send('tb:setScale', pct),
  // 彈出框往外需要 needCss(CSS px)時該開在哪一側(同步): 'left' | 'right'
  popupSide: (needCss) => ipcRenderer.sendSync('tb:popupSide', needCss),
  // 視窗往 side('left' | 'right')加寬 px(CSS px); 0 = 還原
  setExtraWidth: (px, side = 'left') => ipcRenderer.send('tb:setExtraWidth', px, side),
  setAutoStart: (on) => ipcRenderer.send('tb:setAutoStart', on),
  quit: () => ipcRenderer.send('tb:quit'),
});
