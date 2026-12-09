# game-studio-lab 垂直切片階段設計

日期: 2026-12-03

## 目的

程式畫的美術(Canvas 2D 的 art.js)跟生圖美術有本質上的品質差異, 遊戲要再漂亮只能換成生圖素材。打磨定好玩法後加一個**垂直切片**階段: 由美術擬 prompt、呼叫 codex 生圖, 一路從整體示意圖定到每個素材與動態, 最後換進遊戲, 成為正式版美術。

成功的樣子: 打磨停點選「進垂直切片」後, 使用者先挑一張遊戲示意圖(每個主場景一張), 可以只換其中某個元素並看到合成預覽, 再挑 HUD; 之後美術盤點全部素材、產圖換進遊戲, 使用者實際玩一遍確認美術, 再定動態(序列圖), 換上後可發布。

## 範圍

要做:
- 新階段 `slice`(垂直切片), 從打磨停點的 `slice` 選擇進入; **進入後不再回打磨**(停點不提供 continue / back-*)
- 九個子步驟(下方流程), 每個需要使用者決定的地方都是正式停點, 可中斷接續
- 之後要加新要素一律用垂直切片規模做(「加內容」, 走「一次到位」: 設計 → 照現有風格產素材 → 動態 → RD 實作 → 試玩)
- 發布改讀垂直切片的遊戲(`slice/game`), 發布素材(圖示、橫幅)改用生圖素材與定案示意圖排版

不做:
- 已在打磨的專案以外的入口(非 lab 專案)
- 音效(打磨已做, 垂直切片不動)
- 示意圖自由構想: 一律照實際遊戲畫面重繪(構圖、物件位置與大小照截圖, 只換美術風格), 拆出來的素材尺寸才對得上遊戲

反目標:
- 示意圖跟遊戲對不上(鏡頭、比例不同), 換圖時要重調玩法畫面
- 素材不乾淨: 每張素材都要是獨立、透明背景(背景類除外)、可直接套進物件的圖
- 方案只是同一個東西換顏色

## 做法比較

| 做法 | 取捨 |
|---|---|
| **A. LangGraph 正式子流程(採用)** | 跟視覺設計 / 發布一致, 可中斷接續、挑選有紀錄; 程式與測試最多 |
| B. 主 session 直接帶 | 最快能用、互動靈活; 每次做法不一, 不能 status 查進度 |
| C. 混合 | 互動段最順; 兩套機制並存, 出錯難判斷停在哪 |

使用者選 A。加內容的做法使用者選「一次到位」(不先用暫代圖試玩法)。示意圖使用者選「照實際畫面重繪」。

## 小試結論(2026-12-03, LoopRaider 第 4 關)

- `codex exec`(codex-cli 0.172.0)內建 `image_gen` 工具, 不需要 OPENAI_API_KEY; `-i` 附參考圖, prompt 從 stdin 給(`-i` 吃多個值, prompt 不能放在它後面當位置參數)
- 示意圖: 約 90 秒、2.3 萬 token, 構圖與物件位置幾乎照截圖, HUD 拿得掉
- 拆圖: 透明背景是生圖工具直接產生的真 alpha; 造型忠於示意圖; 2 個元素約 7.5 分鐘、8.4 萬 token(比示意圖慢很多, 要並行)
- 生出來的圖約 1000px 見方, 要裁掉透明邊、縮到遊戲用的尺寸, 網站版才不會太大
- 換元素預覽不能只把新元素貼回(原元素還在背景上), 改用 codex 編輯示意圖「把 X 換成參考圖 2 的設計」

## 流程

```
打磨 --slice--> 垂直切片
 1 截主場景(RD 寫截圖頁, 程式用無頭 Chrome 截, 不含 HUD)
   → 美術擬 3 個方案的 prompt(每方案含所有主場景)→ codex 生圖
   停 waiting_slice_mockup: pick / redo
 2 美術列出示意圖的元素清單 → codex 逐一拆成獨立圖
 3 停 waiting_slice_elements: confirm(都滿意) / replace(列出要換的元素與意見)
   replace → 美術擬每元素 3 個 prompt → codex 產元素, 再依方案代號把新元素編進各場景示意圖(整體預覽)→ 停 waiting_slice_element_pick: pick / redo
          → 挑中的整體預覽成為新示意圖(同場景混搭代號才另外合成)→ 回到 3
 4 美術擬 3 個 HUD 方案(codex 生圖或程式畫在示意圖上)
   停 waiting_slice_hud: pick / redo
 5 美術掃遊戲列出全部素材清單(預設標每項「多」或「單」)
   停 waiting_slice_assets: confirm(主 session 依使用者意見改清單)
   → 美術擬 prompt(多 = 3 個, 單 = 1 個)→ codex
   停 waiting_slice_asset_pick(有「多」的項目才停): pick / redo
   → 程式裁邊縮圖, 放進遊戲 assets/
 6 RD 把素材換進遊戲, 動態先用位移 / 變形代替 → 接合檢查
   停 waiting_feedback(stage slice): next(進動態)/ adjust(列出要重產的素材與意見)/ fix / end
 7 美術列動態清單(每項建議 序列圖 / 簡單 / 不做)
   停 waiting_slice_anims: confirm
   → 序列圖項目每項 3 個方案 → codex 生橫排影格圖
   停 waiting_slice_anim_pick: confirm / redo(序列圖只生一個方案)
 8 RD 換上序列圖 → 接合檢查
   停 waiting_feedback(stage slice): content(加內容)/ adjust / fix / release / end
 9 加內容: 設計改規格並在素材 / 動態清單追加新批次 → 5 的確認起(只處理新批次)→ 7 的確認起 → RD 實作新內容 → 試玩停點
```

- 停點選擇:
  - 試玩停點(waiting_feedback, stage slice): 換素材後(步驟 6)可選 `next` `adjust` `fix` `end`; 動態換上後與加內容之後可選 `content` `adjust` `fix` `release` `end`
  - `adjust`: 回饋檔每行「代號: 意見」, 代號是素材或動態; 美術重擬 prompt、codex 重產、換掉遊戲裡的檔(代號與尺寸不變, 不用 RD), 回到同一個試玩停點
  - `release`: 跟打磨的發布相同(發布資訊檔放 `slice/release-info.md`), 定版後回到同一個試玩停點
- 垂直切片不跑檢討假設(不動 hypotheses.md); 加內容的回饋直接交給設計

## 資料夾與檔案

全放 `<專案>/slice/`:

| 路徑 | 誰寫 | 內容 |
|---|---|---|
| `game/` | 程式從 `polish/game` 複製 | 垂直切片版遊戲(spec.md、interface.json、game/) |
| `shots/scenes.md`、`shots/<場景>.html` | RD(slice-shots) | 主場景清單與截圖頁 |
| `shots/<場景>.png` | 程式 | 截圖 |
| `mockup/prompts.json` | 美術 | `{"A": {"note", "scenes": {"<場景>": "prompt"}}, ...}` |
| `mockup/<方案>-<場景>.png` | codex | 方案圖 |
| `mockup/current-<場景>.png` | 程式 / codex | 目前定案的示意圖(換元素後更新) |
| `elements.md` | 美術 | 示意圖元素清單 |
| `elements/<代號>.png` | codex | 拆出的元素 |
| `replace/prompts.json`、`replace/<代號>-<方案>.png` | 美術 / codex | 換元素方案 |
| `hud/plan.json`、`hud/hud-<方案>-<場景>.(png|html)` | 美術 / codex / 程式 | HUD 方案 |
| `assets.md` | 美術(主 session 依使用者改) | 素材清單 |
| `assets/prompts.json`、`assets/options/<代號>-<方案>.png` | 美術 / codex | 素材方案 |
| `anims.md`、`anims/prompts.json`、`anims/options/<代號>-<方案>.png` | 美術 / codex | 動態清單與方案 |
| `pages/<步驟>.html` | 程式 | 方案頁(單檔, 圖片內嵌, 主 session 發成 Artifact) |
| `pick-*.md` | 主 session | 使用者的選擇 |
| `game/game/assets/<代號>.png`、`manifest.js` | 程式 | 定案素材與清單(`window.SLICE_ASSETS`) |

清單格式(元素 / 素材 / 動態 / 場景都用同一種「## 代號 — 名稱」+ 欄位):

```
## ram — 羊怪
場景: level
說明: 白色毛球羊, 金色彎角
透明: 是
```

素材清單另有 `類型`(圖片 / 背景 / 紋理; 紋理是地形內部的材質, 定案時自動做成四邊無縫, 地形邊緣另列透明的邊緣零件)、`尺寸: 寬x高`(遊戲裡的像素)、`方案: 多 | 單`、`批次: N`、`依據: <代表狀態代號>`(選填: 同一角色 / 物件的其他狀態, 等代表狀態挑定後照挑中的圖產); 動態清單另有 `素材: <素材代號>`、`做法: 序列圖 | 簡單 | 不做`、`影格: N`、`批次: N`。

## 生圖

- `lab/codex.py` 的 `CodexRunner.image(prompt, refs, out, transparent)`: 包一層固定指示(用內建 image_gen、只產一張、透明時要真 alpha、存到指定路徑), 起 `codex exec --skip-git-repo-check -s workspace-write -C <輸出資料夾> -i <參考圖>... -`; 紀錄寫 `.lab/logs/`
- 並行: 環境變數 `LAB_CODEX_PARALLEL`(預設 3); 每張圖有完成標記(檔案存在即跳過), 中斷接續不重產
- 逾時 `LAB_CODEX_TIMEOUT`(預設 900 秒)
- 透明圖檢查四角 alpha, 不透明就報錯
- 素材定案時程式裁掉透明邊, 等比縮到不超過遊戲尺寸的 2 倍

## 發布

- 發布子圖的來源資料夾跟著 round_dir 走(`slice/game`), 不用改流程
- 發布美術讀 `slice/mockup/current-*.png` 與 `slice/game/game/assets/`, 繪製頁可用 `<img>` / drawImage 載入這些圖重新排版(相對路徑 `../game/assets/...`、`../../slice/mockup/...`)
- 網站版清檔只刪 .md 與沒載入的 .js, 圖片不受影響

## 測試

- `FakeCodex` 用 Pillow 寫出指定大小、透明或不透明的 PNG; FakeRunner 補上新任務
- 流程測試: 打磨 → slice → 每個停點走一次(含 replace、redo、adjust、content、release)
