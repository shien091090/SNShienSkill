# 任務: 垂直切片 — 遊戲示意圖的 3 個方案(擬生圖 prompt)

這款遊戲要把程式畫的美術換成生圖素材。你要擬 **3 個美術方向**, 每個方向替每個主場景寫一段生圖 prompt; 流程會把該場景的截圖當參考圖 1 交給 codex 生圖, 使用者從 3 個方案挑一個。

- 使用者對上一批的意見: $redo_note(「無」表示第一批)

## 請讀取
- `$slice_dir/shots/scenes.md` 與每張 `$slice_dir/shots/<代號>.png`(用 Read 看圖)
- `$game_dir/spec.md`(物件清單、主題)、`$game_dir/game/art/style.md`
- `$studio_refs/art-lessons.md`

## 要做的事
寫 `$slice_dir/mockup/prompts.json`:
```json
{
  "A": {"note": "一句中文: 這個方向是什麼", "style": "English style description (rendering, palette, lighting, line, texture)",
        "scenes": {"<場景代號>": "English prompt"}},
  "B": {}, "C": {}
}
```
每段 prompt(英文)要寫到:
- 參考圖 1 是遊戲實際畫面: **鏡頭、構圖、每個平台 / 地形 / 物件的位置與大小、角色朝向都照參考圖**, 只換美術風格; 比例同參考圖
- 逐類說明畫面上的東西是什麼(例: the small blue knight at bottom-left is the player, the white fluffy ball is a ram monster, grey cubes are stone pickups)——程式畫的圖很抽象, 不講 codex 會畫錯
- 不要任何 HUD、文字、血條、UI 圖示
- 同一方案的各場景用同一段 style, 看起來是同一款遊戲
- 三個方案方向要明顯不同(渲染手法、色調、造型語言), 不是換顏色; 都要適合這款遊戲的題材與可讀性(玩家一眼分得出角色、怪物、可走的地形、可撿的東西)
- 有使用者意見時照意見改

不生圖(流程會叫 codex), 不改遊戲檔案。

## 回報
三個方向各一句; 寫了哪條經驗提案(沒有就說無)。
