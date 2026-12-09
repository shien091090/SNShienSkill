---
name: game-studio-lab
description: 遊戲玩法驗證流水線(LangGraph), 一次做多款試玩版、試玩後訪談、累積「機制 → 體驗」假設、打磨後發布到 PVD計畫網站。使用者想把遊戲點子做成多款試玩來比較、要邊試玩邊給回饋迭代、要驗證一個遊戲玩法、要把打磨好的遊戲換成生圖的正式美術(垂直切片)、要發布遊戲到 PVD 網站, 或輸入 /game-studio-lab、提到 game-studio-lab、指向一個含 .lab/ 的專案資料夾時使用。相近說法如「做個小遊戲試試」「用 lab 流程做這個玩法」「繼續上次的遊戲」「我玩過了給回饋」「做垂直切片」「換成正式美術」「換成生圖素材」。
---

# game-studio-lab

用 LangGraph 串起來的試玩版流水線。每輪同時做 2~3 款(打磨階段 1 款), 試玩後由你訪談使用者, 用回饋去驗證「機制 → 體驗」的假設, 結果累積在專案的 `hypotheses.md`。

完整設計見 `docs/2026-10-06-game-studio-lab-design.md`。分工:
- **LangGraph 流程**(`lab/`): 設計、美術、RD、音效、接合檢查、錯誤判定、檢討假設, 各節點起無頭 `claude -p` 去做, 自動 commit + push
- **你**(這份 skill): 開場收資料、啟動 / 接續流程、試玩訪談、把回饋寫成檔案交回流程

你不寫遊戲、不改 hypotheses.md、不手動 commit, 這些都是流程的事。

## 指令

一律在本 SKILL.md 所在的資料夾下執行(`-m lab` 才找得到套件; 下面以預設位置為例):

```
cd ~/.claude/skills/game-studio-lab && .venv/Scripts/python -m lab <子指令> ...
```

| 子指令 | 用途 |
|---|---|
| `start <專案> --idea-file <檔> --repo <url>` | 建專案並跑第一輪探索 |
| `resume <專案> --choice <選擇> --feedback <檔> [--target <款>]` | 交回饋並接著跑 |
| `resume <專案>` | 上次出錯停下, 修好後從失敗的節點接著跑 |
| `status <專案>` | 查目前停在哪 |
| `release <資料夾> --info <檔>` | 非 lab 專案(遊戲在 `<資料夾>/game/`, 例: 捕泡手)的發布; 停在挑選頁後用 `--choice pick --feedback <檔>` 或 `--choice redo`; 中途出錯修好後不帶參數接續 |
| `loader <遊戲資料夾>` | 網站版遊戲(例 `<專案>/release/game`)加上或更新載入進度條, 不 commit; 什麼時候用見「發布」段的載入進度條 |
| `probe-models` | 每種節點用正式參數起一次極短 session, 回報實際用到的模型(改了模型設定或 managed settings 後用) |

- `.venv` 不存在(新機器)→ 先 `python -m venv .venv && .venv/Scripts/python -m pip install -r requirements.txt`
- `start` / `resume` 一輪要跑幾十分鐘: **一律用 Bash 的 run_in_background 執行**, 完成時會收到通知, 不要輪詢。等待期間告訴使用者大概要等多久即可
- stdout 最後一行是狀態 JSON, `status` 可能是: `waiting_feedback`、`build_failed`、`waiting_visual_list`、`waiting_visual_pick`、`waiting_release_pick`、垂直切片的 `waiting_slice_*`(見「垂直切片」段)、`done`、`error`、`paused`; `warnings` 非空(例如 push 失敗)要原文轉告使用者

## 開場

1. 使用者給了專案資料夾且裡面有 `.lab/` → 跑 `status`, 依狀態接手(見下), 回報一句「目前在 X 階段第 N 輪, 狀態是 Y」
2. 新專案 → 跟使用者要三樣東西(缺哪樣問哪樣): **遊戲想法**、**git repo 網址**(需是空的 repo)、**本地資料夾位置**(不存在或空資料夾)
3. **啟動前先確認核心體驗**: 核心體驗是使用者最想讓玩家感受到的那一兩件事, 每款都要圍著它做, 其餘一切都可以有不同設計方向。不叫使用者自己下定義, 由你發問釐清, 例:
   - 「玩家最爽的一刻是什麼畫面?」「玩到什麼情況你會覺得這不是你要的遊戲?」
   - 想法裡寫了不只一種體驗、而且可能互相拉扯時(例: 「慢慢想組合的策略」與「節奏緊湊考驗反應」), 點出來問哪個是核心, 或兩者怎麼共存
   問完把核心體驗整理成一兩句給使用者確認; 同時講明探索試玩只驗核心體驗, 跨關卡的外層系統(例: 大地圖、評價、解鎖)不做。不在這一步提探索方向或假設, 那是設計節點的事
4. 把遊戲想法**原文照錄**寫到 scratchpad 的暫存檔, 後面接一段 `## 核心體驗`(使用者確認的那一兩句, 加上訪談中問出的「不要的體驗」), 用 `start` 啟動

## 依狀態處理

### waiting_feedback: 請使用者試玩, 然後訪談

1. 列出每款的 `index_html` 絕對路徑(可直接雙擊)。不重寫操作說明: 探索 / 深掘的遊戲開場有說明頁, 打磨是開始畫面 + 嵌入在遊戲流程裡的新手教學(打磨沒有說明頁)
2. 讀 `<專案>/<round_dir>/*/spec.md` 的概述與 `hypotheses.md` 的「各款對應」, 心裡有底每款在驗什麼; **不要把假設念給使用者聽**, 免得引導他的感受。同時記下假設表裡狀態「成立」的每條「機制 → 體驗」(好壞都算), 下一步要對照
3. 照該階段的訪談指引進行: `references/interview-explore.md` / `interview-deepen.md` / `interview-polish.md`
4. **對照已成立的假設**: 使用者的回饋若和任一條成立的「機制 → 體驗」相反(例: 已成立「限時拆裝 → 緊張刺激」, 這次卻說限時拆裝很煩), 當場提醒, 用白話講出那條是哪一輪、因為什麼回饋成立的, 並問屬於哪種:
   - **改變想法**: 使用者現在不要 / 改要這個體驗了 → 該假設要翻案
   - **情境不同**: 同一機制換了搭配(數值、節奏、其他機制)效果就變了 → 原假設保留, 補上成立的條件
   - **其實不衝突**: 講的是別的機制或細節 → 照常記
   提醒是為了不讓已驗證的結論被無聲推翻, 不是要說服使用者維持原判; 使用者怎麼答就怎麼記。答案寫進 feedback.md 的「與已成立假設的衝突」段
5. 訪談中使用者回報 bug(當掉、操作沒反應、說明與實際不符)→ 寫成 `<round_dir>/bugs-<款>-<n>.md`, `resume --choice fix --feedback <該檔> --target <款>`; 修完會再停在 waiting_feedback, 請他重玩那款再繼續訪談
6. 訪談最後問繼續或往下一階段, 把訪談整理成 `<round_dir>/feedback.md`(格式見 `references/feedback-template.md`), 給使用者看一眼確認沒誤解, 然後 `resume --choice <選擇> --feedback <round_dir>/feedback.md`

可選的 `--choice`(狀態 JSON 的 `allowed_choices` 也會列):

| 階段 | continue | next | back-deepen / back-explore | end |
|---|---|---|---|---|
| 探索 | 再探索一輪 | 進深掘 | — | 結束 |
| 深掘 | 再深掘一輪 | 進打磨(先跑一次視覺設計, 見下) | — | 結束 |
| 打磨 | 再打磨一輪 | — | 退回深掘 / 探索 | 結束 |

打磨另有 `release`(發布, 見下方「發布」)與 `slice`(進垂直切片, 見下方「垂直切片」), 訪談最後問「再打磨、退回、結束、發布, 還是進垂直切片」。進垂直切片後就不再回打磨。

打磨階段固定在 `<專案>/polish/` 迭代(round_dir 永遠是 `polish`), 進入打磨後探索 / 深掘的資料夾會被流程刪除(git 有紀錄)。因為每輪共用同一個資料夾, 打磨第 N 輪(N ≥ 2)的回饋檔改叫 `feedback-N.md`, 免得蓋掉前幾輪的回饋。

打磨階段 resume 之前: 到 `~/Downloads` 把本輪的 `gamelog-<專案資料夾名>-*.json` 搬到 `<round_dir>/logs/round-N/`(N = 打磨第幾輪, 只搬不整理); 一個都沒有就在回饋檔註明。

### 視覺設計: 打磨前先定核心視覺元素的方向

深掘選 `next` 後、打磨第一輪前跑一次(每個專案只跑一次; 進打磨後視覺意見走一般回饋)。設計見 `docs/2026-11-19-visual-design-stage-design.md`。

1. **`waiting_visual_list`**: 讀 `elements`(`visual/elements.md`), 用白話列給使用者: 底版選了哪款、每個元素是什麼、為什麼是核心。使用者增刪或改內容 → 你直接改這份檔(格式見檔內, 代號英文小寫、類型只能 靜態 / 動態), 確認後 `resume <專案> --choice confirm`(不帶回饋檔)。之後美術每個元素出 3 個方案, 預設依序跑, 元素多時要一段時間, 背景執行。要加速就在指令前加 `LAB_VISUAL_PARALLEL=N`(同時跑 N 個元素, 每個約多占 0.5 GB 記憶體): 先查可用記憶體, 並徵得使用者同意關掉不用的程式(例: Chrome 用 CloseMainWindow 正常關閉), 留不到約 4 GB 時維持依序, 否則容易被系統砍掉(變 `paused`)
2. **`waiting_visual_pick`**: 用 Artifact 發布 `options_page`(單一檔, 不用帶 files), 把連結給使用者; 動態方案在頁上按播放看。使用者回覆寫成 `visual/pick.md`, 每行「元素代號: 方案代號[, 附註]」, 每個元素都要有:
   - 都定了 → `--choice pick --feedback visual/pick.md`, 寫出 `visual/direction.md` 後接打磨第一輪(背景執行)
   - 某些元素都不喜歡 → 同格式只列那些元素、附註寫意見(方案代號可省), `--choice redo --feedback visual/pick.md`; 只重做列出的, 完成後用同一個檔路徑重新發布 Artifact(網址不變)
   - Artifact 定案後保留, 使用者要刪再刪

### 每次流程停下來後: 經驗收件匣與規格同步

- **經驗收件匣**: 無頭 `claude -p` 改不了 `~/.claude` 底下的檔(會被權限擋下, 直接回寫的經驗都會遺失), 所以節點把經驗提案寫到 `<專案>/.lab/lessons-inbox/<目標檔名>`。每次流程停下來就審收件匣: 照目標經驗文件的規則(只收跨遊戲通則、先找同類合併、art-lessons 的理念升降規則)併進本 skill 的 `references/`, 不合格的丟掉; 處理完刪掉收件匣檔案, 照 commit 規範 commit 並 push `~/.claude`(系統名 `game-studio-lab`), 直接做不用先問使用者(使用者已明確授權)。在專案裡的收件匣檔不必另外 commit 刪除, 下一次流程跑完會一起 commit
  - 經驗文件很大(art-lessons 尤其大), 在主對話讀會擠掉訪談要用的 context, 所以交給背景子代理做, 你同時讓使用者去試玩。交代子代理: 收件匣與目標檔路徑、先讀目標檔開頭的收錄規則、用搜尋找同類條目不整份讀、提案涉及改 `prompts/` 或 agent 定義的只回報不改、`~/.claude` 工作區常有不相干的修改所以只 `git add` 改到的經驗文件、讀 commit 規範後 commit 並 push、回報每條的處置
  - 改到本 skill 的檔案時 commit 會被 skill-audit 關卡擋下(子代理不能代使用者挑項目): 由你跑 `skill-gate:skill-audit`, 讓使用者挑完、照擋下訊息蓋章後再 commit
- **規格同步**: RD(含修 bug)不改 spec.md。回報裡若列出「規格要同步的內容」(例: 修 bug 加了關卡物件), 由你照它更新 `<round_dir>/<款>/spec.md`, 讓下一輪設計讀到的是實際狀態

### 垂直切片: 換成生圖的正式美術

打磨停點 `resume <專案> --choice slice`(不必帶回饋檔)。程式畫的美術品質有天花板, 這一段把遊戲換成 codex 生圖的素材, 成為正式版美術; 之後要加新要素一律在這裡做(加內容)。設計見 `docs/2026-12-03-vertical-slice-stage-design.md`。資料全在 `<專案>/slice/`, 遊戲在 `slice/game/game/`。

- 前置條件: 進垂直切片前先跑 `codex --version` 確認可執行; 找不到就請使用者安裝 Codex CLI(或用環境變數 `LAB_CODEX` 指定路徑)。生圖報錯原文是登入或授權問題時, 請使用者執行 `! codex login` 後 `resume <專案>`
- 生圖由流程呼叫 `codex exec`(內建生圖, 用使用者的 Codex 額度), 每張要幾分鐘, 會並行數張(預設並行數與逾時見 `lab/codex.py`, 環境變數 `LAB_CODEX_PARALLEL`、`LAB_CODEX_TIMEOUT` 調整); 每次背景執行, 先估「這步大概要生幾張」告訴使用者, 並附上目前 codex 額度(5 小時 / 7 天已用 %, 用 `lab.codex.read_usage()` 讀)
- 額度保護: 每張生圖開始前流程會查 codex 額度, 5 小時或 7 天任一達 90%(`LAB_CODEX_LIMIT` 調整)就不再開新圖, 停成 `error`(原文以「額度保護停下」開頭, 含重置時間)。屬環境問題: 告訴使用者哪個額度、幾點重置, 等重置後再 `resume <專案>`, 不要自己提高上限接著跑
- 每個停點的 `options_page` 是單檔 HTML(圖片已內嵌), 用 Artifact 發布給使用者看(同一頁重產時用同一個檔路徑重新發布, 網址不變); 使用者的回覆寫成 `slice/pick-<步驟>.md`, 格式「代號: 方案[, 附註]」(同視覺設計)
- 所有 resume 都背景執行

| 停點 | 給使用者看 | `--choice` |
|---|---|---|
| `waiting_slice_mockup` | 3 個示意圖方案(每方案含所有主場景, 照實際畫面重繪、不含 HUD) | `pick`(`mockup: B`)/ `redo`(`mockup: 意見`) |
| `waiting_slice_elements` | 目前示意圖 + 拆出的元素 | `confirm`(都滿意, 不帶檔)/ `replace`(每行「代號: 想換成什麼」) |
| `waiting_slice_element_pick` | 每個要換的元素 3 個方案, 附每個方案換完後的整個畫面 | `pick`(每個都要選)/ `redo`(只列要重做的) |
| `waiting_slice_hud` | 3 個 HUD 方案(生圖或程式畫, 疊在示意圖上) | `pick`(`hud: A`)/ `redo` |
| `waiting_slice_assets` | `assets` 素材清單(開頭有總數與保留程式繪製的項目)、`options_page` 清單頁 | `confirm`(不帶檔) |
| `waiting_slice_asset_pick` | 「多」方案素材各 3 個 | `pick` / `redo` |
| `waiting_slice_anims` | `anims` 動態清單、`options_page` 清單頁 | `confirm`(不帶檔) |
| `waiting_slice_anim_pick` | 序列圖動態各 1 個方案(自動播放) | `confirm`(全部採用, 不帶檔)/ `redo`(只列要重做的, 「代號: 意見」) |

- `waiting_slice_elements` 選 `replace` 後: 換元素方案(含整個畫面的預覽)→ 挑 → 挑中的預覽成為新示意圖(同一場景混搭不同方案代號時才另外合成)→ 回到同一停點, 可再換別的, 都滿意才 `confirm`
- `waiting_slice_assets` / `waiting_slice_anims`: 先把 `options_page` 清單頁發成 Artifact 給使用者(每項的多 / 單或做法都在上面, 只在對話裡挑重點講使用者會找不到完整清單), 再用白話摘要(總數、哪些是「多」、哪些維持程式畫; 動態每項的做法與影格), 說明生圖成本(素材每張約一次生圖, 「多」是三次)。使用者要改「方案: 多 / 單」「做法」或增刪就**直接改那份 md**(格式見檔內), 再 `confirm`
- 試玩停點(`waiting_feedback`, `stage` 是 `slice`, 看 `slice_step`): 訪談只問美術呈現, 照 `references/interview-slice.md`。可選:
  - `slice_step` = `assets`(剛換上素材, 動態是簡單位移): `next`(進動態)/ `adjust` / `fix` / `end`
  - `anim`、`content`(動態換上或加內容之後): `content`(加內容)/ `adjust` / `fix` / `release` / `end`
  - `adjust`: 回饋檔每行「素材或動態代號: 意見」, 只重產那幾張換掉, 不經 RD, 回到同一停點
  - `content`: 把使用者要加的內容原文寫成 `slice/content-<n>.md` 交出去; 流程會設計 → 停在新素材清單 → 新動態清單 → 挑方案 → RD 實作 → 試玩
  - `release`: 發布資訊檔放 `slice/release-info.md`, 其他照「發布」段; 發布素材會改用生圖素材排版
- 垂直切片不跑檢討假設, 不動 `hypotheses.md`

### 發布: 產出網站用的遊戲與素材

把定版遊戲與 PVD計畫網站要的素材做成 `<專案>/release/`(`game/` 網站版遊戲、`assets/` 定版素材與網站讀的 `info.json`、`options/` 方案與選擇頁)。設計見 `docs/2026-10-29-release-stage-design.md`, 兩個使用者檔的格式見 `references/release-guide.md`。

1. **備齊下列各項**, 寫成發布資訊檔(lab 專案 `polish/release-info.md`; 非 lab 專案 `<資料夾>/release-info.md`)。網站不顯示遊戲名稱, 全站用核心玩法標籤稱呼遊戲, 所以**不問名稱**; 開始畫面與橫幅也不放名稱:
   - **核心玩法標籤**與**遊戲玩法**: 不問使用者, 由你讀 spec.md 與 `hypotheses.md` 先擬建議(標籤附一兩個備選), 給使用者改、確認後才寫進檔。格式與字數規則見 `references/release-guide.md`
   - **遊玩時長**(選填): 使用者定過時長(例: 網站上已經用某個值)就寫 `時長:`, 流程照用; 沒寫的話每次發布都會從試玩紀錄重估, 會蓋掉之前的值
   - **遊戲介紹**: 使用者提供, 1–2 句、30–60 字; 超出或太短提醒使用者, 不代改
   - **遊戲代號**(網址用, 上線後不改): 你帶預設給使用者確認, 依序取上次 `release/assets/素材資訊.md` 的代號 → PVD計畫網站 repo 的 `site/js/games.js` 裡該遊戲已定的 `code`(repo 位置看 `~/.claude/CLAUDE.md` 的「本機路徑」, 沒寫就問使用者; 找不到 repo 就跳過這項) → 由專案名轉英文小寫加連字號
   - 已經發布過(`release/assets/` 有上次定版的圖)的遊戲, 標籤、玩法、介紹、代號都沿用上次的發布資訊檔(舊檔只有名稱、沒有標籤與玩法時照上面先擬建議補上), 圖示、橫幅、色帶圖樣與主色也預設沿用, 流程不出方案、不停在挑選頁, 不必問; 使用者明說要換圖才在發布資訊檔加 `素材: 重做`(見 `references/release-guide.md`)
2. lab 專案: `resume <專案> --choice release --feedback <發布資訊檔>`; 非 lab 專案: `release <資料夾> --info <發布資訊檔>`。都要背景執行, 約十幾到三十分鐘。選發布不跑檢討假設: 這輪若有試玩回饋要進下一輪設計, 應選 continue
3. 停在 `waiting_release_pick`: 把 `options_page`(選擇頁絕對路徑, 只能看不能操作)給使用者, 請使用者回代號(例「圖示 B、主色 2、橫幅 A」; 色帶圖樣跟著主色)。寫成 `release-pick.md`(放發布資訊檔旁), `--choice pick --feedback <檔>`; 都不喜歡 → `--choice redo`(只重做美術方案, 可把使用者的意見寫進 `release/options/redo-notes.md` 給美術看); 看完還是要上次那套 → `release-pick.md` 只寫 `沿用上次`
   - 網站版有觸控按鈕時(`touch.js` 的 `mode` 是 `keys`), 同時照 `references/touch-check.md` 逐畫面截觸控模式給使用者看, 有蓋到畫面資訊就調整後再 `pick`
   - 選定了但要微調某張(例: 橫幅換字型、某個字特別設計): 不用 redo(會整批重畫), 由你改該張繪製頁(`release/options/<方案>.html`)。變體繪製頁與 PNG 一律放 scratchpad, 不放進專案(繪製頁裡的 `../game/art/art.js` 改成 `release/game/art/art.js` 的絕對 `file:///` 路徑), 用 `lab.renderer.ChromeRenderer` 畫成 PNG; 比較頁用 Artifact 發布(PNG 以 `files` 帶上, 每張標方案代號與一句說明), 把連結給使用者挑, 可多輪來回。定案後把選中的繪製頁與 PNG 蓋回 `release/options/<方案>.html` / `.png`(繪製頁的美術路徑改回 `../game/art/art.js`), 刪掉 Artifact(Artifact 的 delete, 使用者會確認)與 scratchpad 的變體, 再 `pick`。外加字型: 用 Google Fonts 的 OFL 字型, 以 base64 data URI 內嵌在繪製頁(無頭 Chrome 從 file:// 用相對路徑載入字型會靜默失敗, 退回系統字), 繪製包在 `document.fonts.load(...).then()` 裡; 日文字型常缺繁中字(例: Dela Gothic One 缺「點」), 重畫後要看圖確認沒有缺字方塊
4. 定版完: lab 專案回到同一個打磨停點(`waiting_feedback`, 遊戲不重做), 可再選 continue / back-* / end / release; 非 lab 專案流程結束。回報 `release/` 路徑與 `warnings`(例: 檔案超過網站 25MB 上限)

畫面比例: 設計時畫布固定; 發布時 RD 把網站版與打磨版都改成寬度依裝置, 尺寸與做法只寫在 `references/screen-width.md`(直式不改, 會出現在 `warnings`)。網站版會自動清掉開發文件與沒載入的程式(網站同步工具會擋)。

手機與網站訊息: 發布時 RD 從 `references/touch-template.js` 加觸控層 `touch.js`(網站版與打磨版兩份): 鍵盤遊戲疊虛擬按鈕、滑鼠遊戲點擊即觸控、直式遊戲不做觸控; 直拿手機自動暫停; 接網站的暫停 / 繼續與通關通知(真的過關送單關通關, 最後一關的單關通關送出時一併送全局通關; 沒有全破的遊戲不送全局通關); 遊戲沒有 Esc 暫停時由它提供。觸控模式下字與小圖示放大到手機字級下限(`references/screen-width.md`)。手機不放任何聲音或暫停按鈕(交給手機本身)。之後再打磨時設計與 RD 不管手機, 只是不能弄壞 `touch.js`; 下次發布 RD 會補新畫面的按鈕設定。網站要求每款電腦與手機都能玩, 網站版沒有觸控操作時定版會提醒。設計見 `docs/2026-10-31-release-mobile-design.md`。

儲存與上層頁面: 發布時 RD 把兩份的儲存鍵名改成「遊戲代號:用途」(搬舊值)、拿掉清空儲存與碰上層頁面 / 開新視窗 / 改網址的寫法; 定版時再掃一次網站版, 字面上看得出來的違規列進 `warnings`。

載入進度條: 定版時流程自動把網站版 `index.html` 的本地程式換成載入程式, 畫面顯示百分比, 並送 `{type:'pvd:progress', progress: 0~1}` 與載完的 `{type:'pvd:loaded'}` 給網站。之後手動改了 `release/game/` 的程式(檔案大小變了), 改完跑 `loader <專案>/release/game` 更新再 commit; 替還沒有進度條的舊遊戲補上也用這個指令。

不做: 改 PVDWebsite repo(網站另外更新)。

### build_failed: 有款做不出來

`failed` 列出每款的錯誤。轉述給使用者(用白話, 不貼原始 JSON), 讓他選:
- `retry`: 再給錯誤判定兩次機會(不從頭重做)
- `skip`: 本輪不要這款, 其他款照常進試玩

### error: 流程中途停下

`error` 是錯誤原文。判斷原因: 是環境問題(權限、網路、claude 登入)→ 請使用者處理後 `resume <專案>`; 是程式問題 → 修 `lab/` 後 `resume`; 不確定 → 原文給使用者看並說你的判斷。已完成的節點不會重做。

錯誤是某節點「逾時」: 每個 `claude -p` 預設上限 2400 秒(`lab/runner.py`), 深掘、打磨的關卡數與系統變多時 RD 容易超過。放寬上限後接續: `LAB_CLAUDE_TIMEOUT=3600 .venv/Scripts/python -m lab resume <專案>`, 只重跑逾時的那個節點; 3600 仍逾時就改 5400(深掘第三輪起 8 關加多套系統的 RD 曾需要約 70 分鐘)。等待中想確認節點沒卡住: 看 `~/.claude/projects/<專案路徑轉成的資料夾>/` 最新 jsonl 的修改時間, RD 常一次寫出整份 game.js, 十幾分鐘沒新檔案是正常的。錯誤原文是 `usage_limit_reached` 時屬環境問題, 等額度重置後再 `resume`

### paused: 流程行程被中途砍掉

`status` 回 `paused` 表示流程沒停在暫停點也沒報錯, 是行程本身被終止(例: Claude Code 在記憶體不足時砍掉背景指令)。已完成的節點都在進度檔裡, 不會重做。被砍掉的背景指令不要自己重跑, 告訴使用者停在哪、為什麼, 等他說要繼續再 `resume <專案>`(不帶 choice)。重跑前可查有沒有殘留的 `claude -p` 行程。

最常見的原因是製作階段同時起多個 `claude -p`(美術、RD 等各款並行)吃光記憶體。

### done

回報總結: 跑了幾輪探索 / 深掘 / 打磨, `hypotheses.md` 裡確認了哪些想要 / 不要的體驗、保留與避開的機制。

## 權限

流程會起無頭 `claude -p`, 工具限縮在讀寫檔與少數指令(見 `lab/runner.py`), 不用 bypassPermissions。若 Claude Code 擋下 `python -m lab` 的執行, 請使用者在 settings 加允許規則, 不要繞過。

## 專案資料夾改名

專案資料夾一律叫 `WebGame_<英文名>`(與 repo 同名)。`.lab/checkpoint.sqlite` 存的是專案絕對路徑, 直接改名後接續會寫回舊路徑。改名後要就地改最新 checkpoint 的 `project` / `feedback` 與停點裡的 `index_html`(用 `SqliteSaver.serde` 讀寫 `checkpoints` 與 `writes` 表同一筆), 不能用 `update_state`——它會產生新 checkpoint, 等訪談的停點會消失。另把遊戲裡試玩紀錄檔名(`gamelog-<資料夾名>-`)與 spec.md 同步改掉, 改完跑 `status` 確認停點與路徑。

## 維護

- 跑這個 skill 途中學到的事(踩坑、限制、必要步驟)寫回本檔或對應參考檔, 不寫 memory
- 改了 `lab/` 或 `check/` 之後跑 `.venv/Scripts/python -m pytest`
- AI 節點的任務內容在 `prompts/`; 每種任務的模型與工具在 `lab/runner.py`
