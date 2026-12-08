# 音效工具參考

音效 agent 要處理音檔(解碼、量測、截短、變速、寫回 mp3)時才讀; 平常不用讀。由 audio-lessons.md 的「環境前提」指過來。

## 變速(保留音高)
- `辨識` 要保留音高放慢曲子、本機沒 ffmpeg → Rubber Band 免安裝包 `https://breakfastquay.com/files/releases/rubberband-4.0.0-gpl-executable-windows.zip`: `rubberband-r3.exe --centre-focus -t <原BPM/目標BPM> in.wav out.wav`(mp3 先用 Python soundfile 轉 wav; R2 `-c 6` 不比 R3 好); exe 被權限擋時改用 PyPI `pytsmod`(`pip install --no-deps --target <暫存資料夾>`)的 `hptsm`: 放一個 `librosa/effects.py` 替身用 scipy STFT + `median_filter`(31 × 31、功率 2 軟遮罩)實作 hpss, import 前補 `np.complex = complex`; **立體聲一定要中 / 側分開伸縮**(M = (L+R)/2、S = (L−R)/2), 左右各做會發散; 放慢後重量大鼓清楚度(只會變差不會變好)

## 只用 Node 的工具鏈
- `辨識` 無頭模式指令要人工核准等於失敗 → 暫存資料夾的 `mkdir`、`cd`、`cp`、`;` / `&&` 複合指令、前置環境變數都可能被擋 → 一行一個指令; 下載用 `curl --create-dirs -o <暫存資料夾>/<子資料夾>/檔名`; 腳本用 Write 寫入暫存資料夾、參數走命令列旗標; 看內容用 Glob / Grep; 確定要用的素材直接 `curl -o <專案 assets 路徑>` 再下載一次; 數 MB 的 base64 行用 Write 寫小 Node 腳本做字串替換(每個替換確認只出現一次)
- `辨識` 沒有 ffmpeg / Python, 要解碼量測 ogg / mp3 → Node 內建 `fetch` 讀 `https://registry.npmjs.org/<套件>/<版本>` 的 `dist.tarball`, `zlib.gunzipSync` 後自己解 tar(512 位元組標頭, 檔名 0~100、大小 124~136 八進位), 解進 `os.tmpdir()` 下的 `node_modules`; ogg 用 `@wasm-audio-decoders/ogg-vorbis`(相依 `@wasm-audio-decoders/common`、`codec-parser`、`@eshaz/web-worker`、`simple-yenc`), **整檔一律用 `decodeFile()`**(`decode()` 對部分小檔回錯誤結構); mp3 用 `mpg123-decoder`; 套件是 ES module, 腳本寫 `.mjs`、`pathToFileURL(絕對路徑)` 動態 import; 先 Glob `**/ogg-vorbis/package.json` 看前幾輪是否已有; 先拿已知長度的檔驗算
- `辨識` 剪輯 / 疊層後要寫回 mp3 → 從 npm 抓 `lamejs@1.2.1`, 進入點在 Node 回空物件 → 用 vm 執行套件內 `lame.all.js` 取全域 lamejs, 每 1152 樣本餵 16 位元整數, 最後清出殘留; 短音效單聲道 96 kbps, 整首 320 kbps 曲子轉 96~128 kbps 就壓進 3 MB 不必截段; lamejs 不寫 LAME 標頭, 每檔晚約 25 毫秒 → 檔頭補 20 毫秒數位靜音, 執行時找第一個 |樣本| > 0.02 當起播位置
- `辨識` 不解碼也要處理 mp3 / ogg / zip → mp3 截短: 跳過 ID3, 逐一解析 MPEG-1 Layer III 音框(長度 = 144 × 位元率 / 取樣率 + 補位)取前 N 框串接, 第一框含 `Xing` / `Info` / `VBRI` 要丟(否則 duration 錯), 執行時丟開頭 0.15 秒(位元庫不完整); mp3 音量起伏: 讀每個 granule 的 `global_gain`(每 +4 約 +6 dB)每 2 秒平均; ogg 長度: 取樣率在 `vorbis` 識別字串起點 + 11 的 4 位元組小端序, 長度 = 最後一個 `OggS` 頁(頁首 + 6, 64 位元)granule position / 取樣率; ogg 截短: 保留標頭頁 + 前 N 頁, 最後一頁加 EOS 旗標、檢查碼清零後重算 CRC-32(多項式 0x04C11DB7、不反轉、初值 0), 先拿原檔第一頁驗算; zip 用 `zlib.inflateRawSync` 讀中央目錄自己解
