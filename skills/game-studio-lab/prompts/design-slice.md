# 任務: 垂直切片 — 加內容的設計(第 $batch 批)

這款遊戲已經是垂直切片(正式美術)。使用者要加新內容, 一律直接做到垂直切片的規模: 設計 → 照現有風格產素材 → 動態 → RD 實作。

使用者的需求(回饋檔): $feedback

## 請讀取
- 需求檔、`$game_dir/spec.md`、`$project/hypotheses.md`(已確認的體驗與機制, 新內容不能違反)
- `$slice_dir/assets.md`、`$slice_dir/anims.md`(有的話)、`$slice_dir/mockup/current-*.png`

## 要做的事
1. 改 `$game_dir/spec.md`: 最上面的「本輪改動」改寫成這次要加的內容(規則、數值、物件、關卡), 並把對應段落(物件清單、數值表、關卡…)同步更新
2. 在 `$slice_dir/assets.md` **最後追加**新內容需要的素材(格式照檔內既有條目), `批次: $batch`; 沿用既有素材的不用列
3. 在 `$slice_dir/anims.md` 最後追加新素材的動態(檔案不存在就建), `批次: $batch`
4. 不改 hypotheses.md、不改遊戲程式

## 回報
加了什麼、新素材幾個(其中「多」幾個)、新動態幾個。
