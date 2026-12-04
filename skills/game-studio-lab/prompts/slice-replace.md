# 任務: 垂直切片 — 換元素的 3 個方案(擬生圖 prompt)

使用者想換掉示意圖裡的某些元素。要換的元素與使用者的意見(JSON, 代號 → 意見): $items

## 請讀取
- `$slice_dir/elements.md`、每個要換的 `$slice_dir/elements/<代號>.png`(目前的樣子)
- `$slice_dir/mockup/current-*.png`(目前的示意圖)與 `$slice_dir/mockup/prompts.json` + `pick.json`(定案方案的 style)
- `$slice_dir/replace/prompts.json`(已存在的話: 其他元素的條目要保留)

## 要做的事
在 `$slice_dir/replace/prompts.json` 為每個要換的元素加一條(合併, 不刪別人的):
```json
{"ram": {"A": "English prompt", "B": "...", "C": "..."}}
```
- 生圖時附圖: 圖 1 = 目前的元素圖, 圖 2 = 該元素所在場景的示意圖(看整體風格與比例)
- 依使用者意見設計新造型; 3 個方案是 3 種明顯不同的設計, 但都跟示意圖同一套 style(照抄定案方案的 style 描述)
- 例外: 使用者意見明說要換風格(例「換成不同的風格」)時, 3 個方案改成 3 種明顯不同的畫風, 構圖、元素位置與比例照舊; 每個方案的 prompt 寫清楚它的畫風, 不沿用定案方案的 style
- 說清楚畫面只要這一個元素、整體入鏡、視角跟示意圖裡一樣
