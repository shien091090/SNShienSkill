# 任務: 垂直切片 — 素材的生圖 prompt

素材清單已定案。替以下素材擬生圖 prompt(JSON 代號清單): $items
使用者對上一批的意見(JSON, 代號 → 意見, 可能是空的): $notes

## 請讀取
- `$slice_dir/assets.md`(每個素材的類型、尺寸、說明、方案、參考)
- `$slice_dir/mockup/prompts.json` + `pick.json`(定案方案的 style)、`$slice_dir/mockup/current-*.png`、`$slice_dir/hud/final-*.png`
- `$slice_dir/replace/picks.json` + `replace/prompts.json`(有的話): 換過的元素挑了哪個方案、該方案的 prompt
- 各素材的參考圖
- `$slice_dir/assets/prompts.json`(已存在的話: 其他素材的條目要保留)

## 要做的事
在 `$slice_dir/assets/prompts.json` 為每個素材加一條(合併):
```json
{"ram": {"A": "English prompt", "B": "...", "C": "..."}, "stone": {"A": "..."}}
```
- 方案「多」寫 A、B、C 三個明顯不同的設計; 「單」只寫 A, 直接照示意圖裡的樣子
- 有 `依據` 的素材: 流程會把代表狀態挑中的圖附在參考圖最後, 並要求造型照它; prompt 只寫這個狀態**跟代表狀態不同的地方**(姿勢、動作、破損程度), 不要重新描述服裝、顏色、配件, 以免跟挑中的設計打架
- 生圖時附圖順序: 先是每個場景的示意圖(scenes.md 的順序), 再來是該素材的參考圖; prompt 裡要指出「照圖幾的哪個東西」
- 每段都要: 只畫這一個素材、整個入鏡、視角與示意圖一致、跟示意圖同一套 style(照抄 style 描述; 素材參考的元素換過方案的話, 改照該方案 prompt 的畫風, 示意圖已是換過的樣子); 透明素材不畫地面與陰影
- 紋理(地形內部): 寫明 flat front-facing material texture filling the whole image edge-to-edge, evenly distributed detail, no single focal feature, no edges, no border, no sky, no perspective(流程會再做成四邊無縫, 但大塊特徵會重複得很明顯, 細節要均勻)
- 地形邊緣零件: 寫明它貼在哪一面(例 top cap that sits on top of the ground, hanging down a little)、水平 / 垂直方向可重複延伸、兩端切齊不收尾, 跟同主題紋理同一套材質與光源
- 背景: 寫明 no characters, no platforms or terrain, no items, no UI
- 不生圖、不改遊戲檔案
