# 任務: 垂直切片 — 列出動態清單(第 $batch 批)

素材已換進遊戲, 動態目前都是簡單的位移 / 變形。現在列出**值得做的動態**, 使用者會決定每項做不做、怎麼做。

## 請讀取
- `$slice_dir/assets.md`、`$game_dir/game/assets/manifest.js`
- `$game_dir/game/art/art.js`(原本各物件有哪些動作 / 姿勢狀態)、`$game_dir/spec.md`
- `$slice_dir/anims.md`(已存在的話: 前幾批的項目保留不動, 只在最後追加)

## 要做的事
在 `$slice_dir/anims.md` 追加第 $batch 批, 每個動態一節:
```
## player-run — 主角跑步
素材: player
做法: 序列圖
影格: 6
說明: (英文: 動作內容, 例「run cycle, facing right, 6 frames」)
批次: $batch
```
- 做法: `序列圖`(逐格生圖, 有成本)/ `簡單`(程式位移、旋轉、縮放)/ `不做`。建議: 主角的主要動作、主要怪物的移動與攻擊用序列圖; 其他用簡單
- 影格: 序列圖 4~8 格為主, 最多 16; 簡單與不做寫 0
- 素材: 這個動態屬於哪個素材(assets.md 的代號)
- 批次一律寫 $batch(批次是加內容的輪次, 不是製作先後; 寫更大的數字流程會擋下來)
