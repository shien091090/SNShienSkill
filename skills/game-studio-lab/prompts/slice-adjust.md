# 任務: 垂直切片 — 依試玩回饋重產素材

使用者試玩後, 想調整這些素材 / 動態(JSON, 代號 → 意見): $items

## 請讀取
- `$slice_dir/assets.md`、`$slice_dir/anims.md`(有的話)
- 每個代號目前的圖 `$game_dir/game/assets/<代號>.png`
- `$slice_dir/mockup/prompts.json` + `pick.json`(style)

## 要做的事
寫 `$adjust_dir/prompts.json`: `{"<代號>": "English prompt"}`, 每個代號一段
- 生圖時附圖: 圖 1 = 目前的圖, 之後是各場景示意圖
- 照意見改, 其他維持(尺寸比例、朝向、風格); 序列圖的項目流程會自動加上影格要求, 你只寫要改的動作或外觀
