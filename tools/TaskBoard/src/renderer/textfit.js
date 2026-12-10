// 任務名稱兩行限制: 用隱藏量測元素判斷排版是否超過兩行
// 一律以「子任務名稱」的規格量(最窄、字最小但最粗), 任務被拖成子任務後也不會超過兩行
import { clampToLines } from '../core/textLimit.js';

const COPY = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight',
  'letterSpacing', 'wordBreak', 'overflowWrap', 'fontFeatureSettings', 'fontKerning'];
// 與 styles.css 對應: 子任務列縮排 22px、子任務名稱 13px; 用顯示時最粗的 900(主任務)量
const CHILD_INDENT = 22;
const CHILD_FONT_SIZE = '13px';
const FIT_WEIGHT = '900';
const meters = {};

function getMeter(name) {
  if (!meters[name]) {
    const m = document.createElement('div');
    m.className = 'text-meter';
    m.setAttribute('aria-hidden', 'true');
    document.body.appendChild(m);
    meters[name] = m;
  }
  return meters[name];
}

const measure = (m) => (s) => {
  m.textContent = `${s}\u200b`;
  return m.offsetHeight;
};

// el: 輸入框(新增框或改名框)。height 用 el 自己的字體與寬度(調整輸入框高度用);
// fits 用子任務名稱的寬度與字級判斷是否在兩行內
export function measurerFor(el) {
  const cs = getComputedStyle(el);
  const width = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);

  const own = getMeter('own');
  for (const k of COPY) own.style[k] = cs[k];
  own.style.width = `${width}px`;

  const fit = getMeter('fit');
  for (const k of COPY) fit.style[k] = cs[k];
  fit.style.fontSize = CHILD_FONT_SIZE;
  fit.style.fontWeight = FIT_WEIGHT;
  fit.style.lineHeight = '1.35';
  const isChild = !!el.closest('.card.child');
  fit.style.width = `${isChild ? width : width - CHILD_INDENT}px`;
  const fitLine = parseFloat(getComputedStyle(fit).lineHeight);
  const fitHeight = measure(fit);

  return {
    height: measure(own),
    fits: (s) => fitHeight(s) <= fitLine * 2 + 1,
  };
}

const oneLine = (s) => s.replace(/\r?\n/g, ' ');

// 綁在 textarea 上: 超過兩行就不接受新輸入(含貼上: 只留放得下的部分), 並依行數調整高度
// 與上一次接受的內容比對出「這次插入的字」, 只截這段, 原本的字不動
export function attachTwoLineLimit(ta, onChange = () => {}) {
  let prev = ta.value;
  let composing = false;

  const fitHeight = () => {
    const { height } = measurerFor(ta);
    ta.style.height = `${height(ta.value)}px`;
  };

  function enforce() {
    const { fits } = measurerFor(ta);
    const value = oneLine(ta.value);
    let result = value;
    let caret = null;
    if (!fits(value)) {
      let p = 0;
      while (p < prev.length && p < value.length && prev[p] === value[p]) p++;
      let q = 0;
      while (q < prev.length - p && q < value.length - p
        && prev[prev.length - 1 - q] === value[value.length - 1 - q]) q++;
      const head = value.slice(0, p);
      const tail = value.slice(value.length - q);
      // 只截這次插入的字; 原本的字就算已超過兩行(舊資料)也絕不刪
      const kept = fits(head + tail)
        ? clampToLines(value.slice(p, value.length - q), (x) => fits(head + x + tail))
        : '';
      result = head + kept + tail;
      caret = head.length + kept.length;
    }
    if (result !== ta.value) {
      if (caret == null) caret = ta.selectionStart;
      ta.value = result;
      ta.setSelectionRange(caret, caret);
    }
    prev = ta.value;
    fitHeight();
    onChange(ta.value);
  }

  ta.addEventListener('compositionstart', () => { composing = true; });
  ta.addEventListener('compositionend', () => { composing = false; enforce(); });
  ta.addEventListener('input', (e) => { if (!composing && !e.isComposing) enforce(); });

  return {
    // 程式改了 value 後呼叫, 重設比對基準與高度
    reset() { prev = ta.value; fitHeight(); },
  };
}
