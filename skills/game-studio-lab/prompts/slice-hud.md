# 任務: 垂直切片 — HUD 的 3 個方案

示意圖已定案(不含 HUD)。現在要定 HUD 的樣子, 做 3 個方案讓使用者挑。

- 使用者對上一批的意見: $redo_note(「無」表示第一批)

## 請讀取
- `$slice_dir/shots/scenes.md`、每張 `$slice_dir/mockup/current-<場景>.png`(用 Read 看圖)
- `$slice_dir/mockup/prompts.json` + `pick.json`(定案方案的 style)
- `$game_dir/spec.md`(HUD 要顯示的資訊)與 `$game_dir/game/art/art.js` 的 HUD 繪製函式(目前顯示哪些資訊、放在哪)

## 要做的事
寫 `$hud_dir/plan.json`:
```json
{"scenes": ["有 HUD 的場景代號"],
 "options": [
   {"id": "A", "mode": "codex", "note": "一句中文", "prompt": "English prompt"},
   {"id": "B", "mode": "canvas", "note": "一句中文"},
   {"id": "C", "mode": "codex", "note": "...", "prompt": "..."}]}
```
- 每個方案套在每個有 HUD 的場景上。HUD 顯示的資訊、數量、大略位置**照目前遊戲**(不加不減), 換的是外觀
- `codex`: 流程把該場景示意圖當圖 1, 照 prompt 在上面加 HUD。prompt 要寫: 保留圖 1 的一切, 只在對應位置疊上 HUD(逐項列出資訊與位置), HUD 的風格與示意圖一致
- `canvas`: 你自己用 Canvas 2D 畫, 每個場景寫一頁 `$hud_dir/hud-<id>-<場景>.html`: 頁面尺寸 = 場景尺寸, `body{margin:0;overflow:hidden}`, 先把 `../mockup/current-<場景>.png` 畫滿畫布(用 `new Image()`, onload 後畫), 再畫 HUD; 靜態、不載入其他外部檔
- 三個方案外觀方向明顯不同; 至少一個 codex、一個 canvas
- 不生圖、不改遊戲檔案
