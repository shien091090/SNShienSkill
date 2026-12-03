# 任務: 垂直切片 — 列出示意圖的元素(拆圖清單)

使用者挑好了遊戲示意圖。流程要把示意圖拆成一個個獨立元素圖, 讓使用者之後可以只換某個元素(例: 只換怪物)。你要列出元素清單。

## 請讀取
- `$slice_dir/shots/scenes.md`、每張 `$slice_dir/mockup/current-<場景>.png`(用 Read 看圖)
- `$game_dir/spec.md` 的物件清單

## 要做的事
寫 `$slice_dir/elements.md`, 每個元素一節:
```
## ram — 羊怪
場景: level
說明: (英文為主, 讓生圖看得懂: 外觀、顏色、在畫面哪裡, 例「white woolly ram with golden curled horns, standing on the upper-left platform」)
透明: 是
```
- 列**畫面上看得到、使用者可能想單獨換掉**的東西: 主角、每種怪物、重要道具 / 機關、地形或平台的外觀、各場景的背景(背景寫 `透明: 否`, 說明寫「背景(不含角色與物件)」)
- 同類物件只列一次(例: 三顆一樣的石頭寫一個 `stone`)
- 場景: 出現在哪些場景(逗號分隔, 用 scenes.md 的代號)
- 代號英文小寫、數字、連字號; 一般 8~20 個
