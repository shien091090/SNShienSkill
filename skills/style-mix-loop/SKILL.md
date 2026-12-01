---
name: style-mix-loop
description: 觸發詞「混風格產圖」或 /style-mix-loop <資料夾>。使用者給一到三張參考圖, 指定要從哪張圖取哪個面向 (視角、像素畫風、上色方式、配色、輪廓、攝影機距離等), 畫一張內容不同的新圖時使用。相近說法如「參考 A 的視角和 B 的風格畫一張 XX」「混合這兩張圖的畫風」「照這張圖的配色畫一個新場景」「幫我調出一組能穩定重現這個風格的 prompt」「讓 AI 自己反覆調 prompt 直到達標」, 或說「繼續混風格產圖」並指向含 run.json 的資料夾。有參考圖、且指定要取哪張圖的哪個面向時用本 skill, 不用 fal-generate; 沒有參考圖的單純生圖不適用。
---

# style-mix-loop

把「參考圖 A 的某些面向 + 參考圖 B 的某些面向 + 新內容」變成一張達標的圖, 以及一組寫得出這張圖的 prompt。

最後交付:
- **成品**: `<工作資料夾>/final.png` (沒達標時是 `best_round<N>_未達標.png`)
- **紀錄頁**: 用 Artifact 發佈, 內容是每一輪的 prompt、圖片、雙評審分數、改了什麼
- **這次學到什麼**: 直接寫在對話裡, 講對精準控制 prompt 學到的事

腳本都在本 SKILL.md 所在目錄的 `scripts/`, 下文的 `scripts/...` 都指那裡; 一律用直譯器呼叫 (`bash scripts/gen.sh`、`python scripts/post.py`)。

**達標門檻與上限**: 每項判定分數 ≥ `run.json` 的 `threshold` (預設 8) 才算達標; 最多跑 6 輪。設上限是因為每一輪都要消耗一次 codex 生圖加兩次評分額度, 而且實測中, 卡住的項目多半到第 4 輪就不再進步。

## 工作資料夾

```
<工作資料夾>/            參考圖直接放這層 (A.jpg、B.jpg...)
  run.json               需求、參考圖分工、評分項目名稱、最佳輪次與結論 (紀錄頁與跨 session 接續都讀它)
  rubric.txt             給 codex 的英文評分表, 一行一項, 順序與 run.json 的 criteria 一致
  round1/ round2/ ...    prompt.txt → raw.png → image.png → codex_1.json codex_2.json → me.json
  round3b/               「只換流程、不換 prompt」的對照實驗輪 (見步驟 6)
  final.png
  report/                build_report.py 產出, 發佈用
```

`run.json` 格式見 `scripts/build_report.py` 檔頭。跨 session 接續時讀 `run.json` 與最後一個 round 資料夾, 從下一輪繼續。

使用者指定的資料夾裡已經有 `round*` 或 `run.json` (上一次的結果), 而這次是新需求時: 開一個子資料夾 (例如 `測試3/`) 當工作資料夾, 把這次用到的參考圖複製進去。紀錄頁從工作資料夾讀參考圖, 參考圖不在那層就會失敗。

裁切放大的檢查圖一律存在 `<工作資料夾>/.zoom/`, 再用 Read 看。

## 流程

### 0. 環境檢查

```bash
codex features list | grep -E "^image_generation\s.*true" && python -c "import PIL; print('PIL', PIL.__version__)"
```

任一項失敗就停下來告訴使用者: 沒有 `codex` 或 `image_generation` 不是 `true` → 請使用者安裝 Codex CLI 並登入, 或用 `codex --enable image_generation`; 沒有 PIL → `pip install pillow`。

### 1. 拆解參考圖, 問清楚衝突

逐張看參考圖, 把使用者要的每個面向拆成**看得到、量得到**的描述。例如「視角 = 高角度斜俯視, 沒有消失點, 屋頂佔建築可見高度約 50%」, 不要只寫「俯視」。

接著用 AskUserQuestion 問清楚以下問題。沒先問清楚的取捨, 評分時兩邊都想要, 永遠不會過:
- **參考圖之間的衝突**: 一張有描邊一張沒有、細節密度、光影方向、目標比例與參考圖不同、參考圖裡有 UI 或浮水印
- **使用者沒指定的面向**: 例如只說「A 的視角 + B 的配色」, 那光影、細節密度、上色方式要跟哪張
- **像素格大小** (像素風才需要): 原生格寬 = 輸出寬 ÷ 整數倍 (2~6)。從參考圖數一個已知物件 (例如人物) 佔幾格, 換算成「新圖裡同樣物件也佔這麼多格」的格寬; 參考圖被縮放過、數不出格子時, 列 2~3 個格寬讓使用者選。`--colors` 取接近參考圖有效色數 (量化取樣時佔比 >2% 的色數), 介於 16~32

### 2. 量測參考圖、寫評分表、用參考圖驗證

量測型的評分項 (比例、尺寸、色彩) 必須從參考圖實際量出來, 不能憑印象:
- **比例與尺寸**: 裁切放大參考圖去數像素, 例如人物高幾 px、屋頂與牆各佔多少
- **色彩**: 從參考圖取樣主色, 寫進 prompt 與評分表

```bash
python -c "
from PIL import Image
im = Image.open('B.jpg').convert('RGB').resize((300, 200))
q = im.quantize(colors=14, dither=Image.Dither.NONE); pal = q.getpalette()
for c, i in sorted(q.getcolors(), reverse=True):
    print('#%02x%02x%02x' % tuple(pal[3*i:3*i+3]), round(100*c/60000, 1), '%')"
```

把量測結果寫成評分表 `rubric.txt`: 5~8 項, 英文, 一行一項, 每項標明 `(from A)`; 最後一項固定是「內容與完整度」, 不加來源標記。每一項要寫成**跟媒材無關**, 只判那個面向本身。例如從非像素的 B 取描邊時, 寫「連續、粗細一致、近黑、包住每個物件」, 不寫「2 像素粗」; 否則 B 自己就過不了驗證。

接著讓 codex 拿**參考圖本身**去評它負責的那幾項 (腳本會自動只評標了 `(from A)` 的項目, 並忽略 JPG 壓縮雜訊):

```bash
bash scripts/judge.sh <工作資料夾> A.jpg <工作資料夾>/rubric.txt 1 <工作資料夾>/A.jpg
```

- 剛好 7 分: 再跑一次, 兩次都 <8 才算不成立
- 參考圖在自己的項目上拿不到 8 分, 就代表那一項的標準寫錯了; 依 codex 給的量測數字修正

驗證完再把評分表 (翻成中文給使用者看) 交給使用者確認一次, 確認後寫入 `run.json` 與 `rubric.txt`。

### 3. 寫 prompt (英文), 依這個順序組成

1. **一句話總述**: 比例 + 主題 + `pure scene, no UI`
2. **參考圖分工**: `Image A (...) is used ONLY for X. Image B (...) is used ONLY for Y. Do not copy the content of either image.` 每張圖只取指定的面向, 並禁止搬它的內容
3. **每個取用面向一段**, 段首標 `(from A)`, 寫法如下:
   - 視角: 寫成**畫面上量得到的比例** (屋頂佔建築可見高度幾 %、車看到車頂而非側面、人看到頭肩), 不要寫攝影機角度數字
   - 攝影機距離: 以人為單位, 把**互相牽連的尺寸寫在同一句、加總要一致** (`a building is 6 people tall: roof 3.3 + wall 2.7; a door is 1.4 people`)。分散在不同段各自規定, 常會變成「牆要窄」對上「門要高」的矛盾
   - 色彩: 直接給步驟 2 取樣的色碼, 加上「哪些東西也要套這個色調」 (例如柏油、玻璃)
   - 禁止事項: 要具體到物件 (`no dark lines around car windows, people, clothing`), 並給一個效果比喻 (`reads like a sticker`)。最重要的那條標上 `this is the most important style rule`
   - 像素風要描邊時: 描邊寫成**至少 2 格粗**。後處理只取每格中心點的顏色, 1 格粗的線會被跳過, 變得斷斷續續
4. **內容段**: 列出元素, 只列評分要用到的。容易糊成一團的小物件 (腳踏車、欄杆) 能不放就不放。直式或極寬比例的圖, 生圖模型給的比例不會剛好 (例如 2:3), 後處理會裁掉兩側或上下, 所以要寫 `keep everything important in the central area`
5. **結尾**: `No text, no letters, no numbers, no watermark, no HUD.`

寫入 `round1/prompt.txt`。

### 4. 生圖與後處理

```bash
bash scripts/gen.sh <工作資料夾>/round1 landscape <工作資料夾>/A.jpg <工作資料夾>/B.jpg
python scripts/post.py <工作資料夾>/round1 --size 1280x720 --pixel 640x360 --colors 32   # 像素風
python scripts/post.py <工作資料夾>/round1 --size 1280x720                               # 非像素風
```

生圖模型畫不出真正的像素格。像素風**一定要用 `--pixel`**, 讓後處理把圖吸附到原生像素格上; 這一項交給後處理保證, prompt 的篇幅留給模型真正會受影響的項目。

### 5. 雙評審打分

codex 評 2 次 (平行跑) 取平均, 因為同一張圖評兩次常差 ±1 分:

```bash
bash scripts/judge.sh <工作資料夾>/round1 image.png <工作資料夾>/rubric.txt 2 <工作資料夾>/A.jpg <工作資料夾>/B.jpg
```

同時自己評分: 先看全圖, 再把 2~3 個重點區域裁切後用最近鄰放大檢查。不放大看, 會漏掉描邊、黏連、過渡色這類小問題。把分數、這輪改了什麼、評審重點寫進 `round1/me.json`。

**判定分數 = min(我的分數, codex 平均)**, 每項都達門檻才算達標。把兩位評審的分數並排給使用者看, codex 指出而我漏看的問題要明講。

### 6. 沒達標: 改 prompt 開下一輪

把上一輪的 `prompt.txt` 複製到新的 round 資料夾再修改, 依以下規則:

- **只改沒過的項目那幾段, 已經過的段落一字不動。** 加長一段會稀釋其他段的效果, 已達標的項目會退步
- 每一處改動都要對應評審講的具體問題 (哪個物件、哪裡錯), 不要泛泛加強語氣
- 某一項連續 2 輪分數卡住, 先懷疑**流程**而不是 prompt: 開一個 `<N>b` 對照輪, 用同一張 `raw.png` 只換流程 (後處理參數等) 重評。分數因此改變, 問題就在流程
- 評審的扣分理由跟參考圖本身的樣子對不上時 (例如要求比參考圖更極端), 回到步驟 2 重量參考圖。評分標準要改, 必須先問過使用者; 改了之後, **prompt 對應段落要在同一輪一起改**, 否則 prompt 和標準會互相打架

### 7. 停止條件與交付

以下任一情況就停止:
- **全部達標**: 把該輪 `image.png` 複製成 `final.png`
- **碰到輪數上限**: 挑判定分數最低分最高的那輪, 複製成 `best_round<N>_未達標.png`
- **同一項連續 3 輪沒進步**: 先停下來, 用 AskUserQuestion 問使用者要放寬標準、換做法, 還是接受目前最佳。不要繼續消耗 codex 額度

接著:
1. 更新 `run.json` 的 `best` 與 `result` (一句話結論, 寫明是否達標、卡在哪幾項)
2. 跑 `python scripts/build_report.py <工作資料夾>`, 用 Artifact 發佈 `report/index.html`, `files` 帶上 `report/img/` 下每個檔案
3. 在對話中回報: 成品路徑、紀錄頁連結、各輪判定分數表, 以及這次學到的 prompt 控制經驗。經驗要講具體證據 (哪一輪改了什麼, 分數怎麼變)

## 常見錯誤

| 錯誤 | 後果 | 做法 |
|---|---|---|
| 只有自己評分 | 評分者和寫 prompt 的是同一人, 剛好過線的都放過 | 每輪都跑 codex 2 次評分 |
| 評分標準憑印象定 | 標準比參考圖本身還極端, 連續數輪卡關 | 步驟 2 用參考圖驗證評分表 |
| 視角寫角度數字 | 模型畫成店面正視圖 | 寫畫面上量得到的比例 |
| 尺寸規則分散在不同段 | 規則互相矛盾, 修好一項另一項就退步 | 互相牽連的數字寫在同一句 |
| 一輪改很多段 | 已達標的項目退步, 也看不出是哪個改動有效 | 只改沒過的段落 |
| 一直在 prompt 補像素限制 | 像素分數卡在 5~6 分 | 用 `post.py --pixel`; 懷疑流程時開對照輪 |
| 改了評分標準沒改 prompt | prompt 還在推舊標準, 新標準下反而退步 | 同一輪一起改 |
| 用「最暗色」之類的間接規則禁止描邊 | 黑色消失了, 但評審仍把線狀暗色判成描邊 | 直接描述邊緣該長怎樣: 兩個平塗色塊直接相接 |
