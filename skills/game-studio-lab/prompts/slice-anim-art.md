# 任務: 垂直切片 — 序列圖動態的生圖 prompt

替以下動態擬 3 個方案的 prompt(JSON 代號清單): $items
使用者對上一批的意見(JSON, 可能是空的): $notes

## 請讀取
- `$slice_dir/anims.md`(素材、影格、說明)、`$slice_dir/assets.md`
- 每個動態對應的 `$game_dir/game/assets/<素材>.png`(角色現在的樣子)
- `$slice_dir/mockup/prompts.json` + `pick.json`(style)
- `$slice_dir/anims/prompts.json`(已存在的話: 其他項目保留)

## 要做的事
在 `$slice_dir/anims/prompts.json` 每個動態加一條(合併): `{"player-run": {"A": "...", "B": "...", "C": "..."}}`
- 流程會在 prompt 前面加上「N 格橫排序列圖、等寬、同基準線」的固定要求, 你只寫動作本身: 每一格的姿勢變化、節奏感
- 圖 1 是該角色的素材圖: 角色造型、顏色、比例、朝向必須跟圖 1 一模一樣, 只有姿勢在變
- 3 個方案是 3 種不同的動作詮釋(例: 輕快小跳 / 厚重踏步 / 誇張前傾), 不是換顏色
