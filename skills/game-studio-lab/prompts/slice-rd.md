# 任務: 垂直切片 — RD($mode)

這款遊戲在做垂直切片: 把程式畫的美術換成生圖素材。素材在 `$game_dir/game/assets/`(清單 `assets/manifest.js`: `window.SLICE_ASSETS[代號] = {src, w, h, imgW, imgH, kind}`; 序列圖另有 `frames, fw, fh, asset`)。

本次模式 `$mode`:
- `swap`: 第一次換素材。把每個 `Art.drawXxx` 的畫法換成畫對應的素材圖; 動態一律先用**簡單的位移或變形**代替(上下浮動、受擊擠壓、走路小幅傾斜、依朝向水平翻轉等)
- `anim`: 換上序列圖。`anims.md` 裡「做法: 序列圖」的項目照 manifest 的影格切格播放(依時間或狀態選格); 「簡單」的項目用位移 / 變形做。同一條序列圖的所有格共用**一個縮放比**, 每格以不動的**錨點**對到同一點(走跑的腳底中點、植物紮根處、倒掛者抓天花板處、飛行物身體中心; 生圖每格裡角色位置會漂, 所以要逐格量錨點), 不可逐格依外框置中: 動作伸出去(揮武器、甩藤鞭)時那格外框變了, 整格就跟著平移, 看起來圖整個跑掉
- `content`: 加內容。照 `spec.md` 最上面「本輪改動」實作新內容, 並用第 $batch 批的新素材與動態畫它們。使用者的需求原文: $feedback

## 請讀取
- `$slice_dir/assets.md`、`$slice_dir/anims.md`(有的話)、`$game_dir/game/assets/manifest.js`
- `$game_dir/spec.md`、`$game_dir/game/art/style.md`、`art/art.js`、`game.js`、`index.html`
- `$slice_dir/hud/pick.json`、`$slice_dir/hud/final-*.png`(HUD 長相)、`$slice_dir/mockup/current-*.png`(整體該長怎樣)
- `$studio_refs/rd-lessons.md`

## 規則
- `index.html` 在 `art/art.js` **之前**載入 `assets/manifest.js`(還沒載就加)
- 在 `art.js` 開頭建一個載圖器: 依 `SLICE_ASSETS` 建 `Image`; 圖還沒載完時該函式照舊用原本的程式畫法(所以原本畫法保留當後備, 不要刪)
- 素材畫在原本物件的位置與大小(manifest 的 w×h 是遊戲裡的尺寸, 圖本身較大, 縮放畫上去); 錨點照原本畫法(例: 腳底對齊地面)
- 地形(`kind: 紋理` 加同主題的邊緣零件)照原本的格子拼: 每格先用紋理鋪滿(用 `createPattern` 或依世界座標取紋理的對應區塊, 相鄰格才接得起來, 不要每格從紋理左上角畫), 再依該格哪幾面外露疊對應的邊緣零件; 缺零件的邊照原本的程式畫法補
- `Art` 的函式名與參數**不改**(game.js 照舊呼叫); 遊戲規則、數值、操作都不改
- 清單開頭「保留程式繪製」的東西維持程式畫, 但顏色往示意圖的配色靠
- HUD 照 `hud/pick.json` 定案的樣子: 框與圖示用素材, 文字數字用程式畫在對應位置
- 不能弄壞 `touch.js`; 存檔鍵名不改
- 自測(禁止開瀏覽器): Node vm + 假 canvas(drawImage 要有)跑遊戲主迴圈數秒不拋錯; 跑 spec.md 的「回歸自測」

## 回報
換了哪些函式、哪些還是程式畫(為什麼)、動態怎麼做; 規格要同步的內容(沒有就說無); 寫了哪條經驗提案(沒有就說無)。
