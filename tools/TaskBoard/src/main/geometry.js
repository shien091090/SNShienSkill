export function clampToDisplays(pos, width, displays, primaryIndex) {
  if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
    for (const { workArea: w } of displays) {
      const inside = pos.x >= w.x && pos.x < w.x + w.width && pos.y >= w.y && pos.y < w.y + w.height;
      if (inside && pos.x + width <= w.x + w.width) return { x: pos.x, y: pos.y };
    }
  }
  const w = displays[primaryIndex].workArea;
  return { x: w.x + w.width - width, y: w.y };
}

export function nearestEdge(b, workArea) {
  const center = b.x + b.width / 2;
  return center < workArea.x + workArea.width / 2 ? 'left' : 'right';
}

// 彈出框需要額外 extra 螢幕 px 時, 往哪一側加寬: 左邊放得下就往左(預設),
// 不然右邊放得下就往右; 兩邊都放不下選空間大的那一側(再由 widenBounds 夾回工作區)
export function pickSide(base, extra, workArea) {
  const leftRoom = base.x - workArea.x;
  const rightRoom = workArea.x + workArea.width - (base.x + base.width);
  if (extra <= leftRoom) return 'left';
  if (extra <= rightRoom) return 'right';
  return leftRoom >= rightRoom ? 'left' : 'right';
}

// 小卡欄 base 往 side 加寬 extra 後的視窗範圍: 'left' 右緣不動、'right' 左緣不動,
// 再整個夾回工作區內(寬度最多到工作區寬), 彈出框才不會跑出螢幕外
export function widenBounds(base, extra, side, workArea) {
  const width = Math.min(base.width + extra, workArea.width);
  let x = side === 'right' ? base.x : base.x + base.width - width;
  x = Math.max(workArea.x, Math.min(x, workArea.x + workArea.width - width));
  return { x, y: base.y, width, height: base.height };
}
