# 任務: 垂直切片 — 修試玩回報的問題($game)

這款遊戲在做垂直切片: 程式畫的美術已換成生圖素材(`$game_dir/game/assets/`, 清單 `assets/manifest.js`)。使用者試玩後回報的問題清單在 `$bugs`, 多半出在素材怎麼畫上畫面, 所以這個任務**可以改 `art/art.js`**(以及 `index.html` / `game.js` / `style.css`)。

## 請讀取
- `$bugs`
- `$game_dir/spec.md`、`$game_dir/game/art/style.md`
- `$game_dir/game/` 下的程式(`art/art.js`、`game.js`、`index.html`)與 `assets/manifest.js`
- `$studio_refs/rd-lessons.md`

## 要做的事
逐條找原因並修好:
- 素材圖檔(`assets/*.png`)不重畫、不覆寫; 問題若只能靠重產素材解決(例: 圖本身的草皮厚度不一致、兩張狀態圖畫得不像), 在回報裡列出素材代號與要怎麼改, 由製作人用 adjust 重產
- `art.js` 裡程式畫法是素材沒載入時的後備, 保留不刪; 它也是「換素材前的大小」的依據
- 要求「和換素材前程式版大小一致」時: 在 Node vm 用會記錄座標的假 canvas(追蹤 translate / scale / rotate 與 fillRect、arc、moveTo / lineTo 等的座標)跑程式版畫法, 算出它實際畫出的範圍(寬、高、腳底位置); 生圖素材以不透明範圍(manifest 的資料或讀 PNG 算出)對齊到同樣的寬高與腳底。判定框與玩法數值不動
- 同一物件的多狀態素材: 以底邊中點對齊、共用同一個縮放比例, 切換時不動的部分不跳動
- 不能開瀏覽器, 也不用截圖(製作人會截); 用 Node vm 重現並驗證, 遊戲主迴圈跑數秒不拋錯
- 修 bug 屬於「卡住又解掉」, 依經驗文件規則判斷要不要寫經驗提案到收件匣(見共同守則)

## 回報
逐條: 原因、怎麼修、自測結果(有量測的附「程式版 / 改後」的寬高與腳底數值); 不能修的說明原因; 要用 adjust 重產的素材另列一節。
