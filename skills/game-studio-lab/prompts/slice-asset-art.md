# 任務: 垂直切片 — 素材的生圖 prompt

素材清單已定案。替以下素材擬生圖 prompt(JSON 代號清單): $items
使用者對上一批的意見(JSON, 代號 → 意見, 可能是空的): $notes

## 請讀取
- `$slice_dir/assets.md`(每個素材的類型、尺寸、說明、方案、參考)
- `$slice_dir/mockup/prompts.json` + `pick.json`(定案方案的 style)、`$slice_dir/mockup/current-*.png`、`$slice_dir/hud/final-*.png`
- 各素材的參考圖
- `$slice_dir/assets/prompts.json`(已存在的話: 其他素材的條目要保留)

## 要做的事
在 `$slice_dir/assets/prompts.json` 為每個素材加一條(合併):
```json
{"ram": {"A": "English prompt", "B": "...", "C": "..."}, "stone": {"A": "..."}}
```
- 方案「多」寫 A、B、C 三個明顯不同的設計; 「單」只寫 A, 直接照示意圖裡的樣子
- 生圖時附圖順序: 先是每個場景的示意圖(scenes.md 的順序), 再來是該素材的參考圖; prompt 裡要指出「照圖幾的哪個東西」
- 每段都要: 只畫這一個素材、整個入鏡、視角與示意圖一致、跟示意圖同一套 style(照抄 style 描述); 透明素材不畫地面與陰影
- 地形方格: 寫明 seamless tileable square tile, edge-to-edge, no border(依遊戲); 背景: 寫明 no characters, no platforms or terrain, no items, no UI
- 不生圖、不改遊戲檔案
