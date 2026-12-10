// 彈出框(鬧鐘選單、時鐘、設定卡、關閉確認)擺在小卡欄旁邊: 預設左側;
// 板子靠螢幕左緣、左邊放不下時改開在右側, 視窗也改往右加寬(由 main 判斷螢幕空間)
const GAP = 8;    // 彈出框與錨點的間距
const MARGIN = 6; // 彈出框與加寬後視窗邊緣的最小距離

/**
 * el: 已掛在 body 底下的彈出框(position: fixed)
 * getAnchor(): 錨點的 DOMRect(小卡或小卡欄), 每次重新量, 因為切換側邊時小卡欄會移動
 * api: { popupSide?(needCss): 'left' | 'right', setExtraWidth?(px, side) }
 * 回傳 { side, extra, anchor }(anchor = 擺放時用的錨點位置, 給呼叫端對齊上緣)
 */
export function placeBeside(el, getAnchor, api) {
  const board = document.querySelector('.board');
  const w = el.offsetWidth;
  const baseW = board.offsetWidth; // 小卡欄原本寬度(未加寬時的視窗寬)
  // 往左 / 往右各需要超出小卡欄多少
  const needs = () => {
    const b = board.getBoundingClientRect();
    const a = getAnchor();
    return {
      a,
      left: Math.ceil(b.right - a.left + GAP + w + MARGIN - baseW),
      right: Math.ceil(a.right - b.left + GAP + w + MARGIN - baseW),
    };
  };
  const n0 = needs();
  const side = api.popupSide?.(Math.max(0, n0.left, n0.right)) === 'right' ? 'right' : 'left';
  // 往右開時小卡欄貼視窗左緣(視窗往右加寬, 左緣不動); 往左開時貼右緣
  document.body.dataset.popside = side;
  const { a, left, right } = needs();
  el.dataset.side = side;
  if (side === 'left') {
    // 用「距視窗右緣」定位: 視窗往左加寬時小卡欄不動, 彈出框也不用重算
    el.style.left = '';
    el.style.right = `${window.innerWidth - a.left + GAP}px`;
  } else {
    el.style.right = '';
    el.style.left = `${a.right + GAP}px`;
  }
  const extra = Math.min(600, Math.max(0, side === 'left' ? left : right));
  return { side, extra, anchor: a };
}
