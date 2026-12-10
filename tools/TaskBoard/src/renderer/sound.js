// 音效: Web Audio 即時合成(不放音檔)。設定「播放音效」關掉時完全不出聲; 音訊不可用時安靜略過, 絕不丟錯
const PEAK = 0.2;          // 單音最大音量
const IDLE_SUSPEND_MS = 1500; // 播完一段時間沒聲音就暫停音訊引擎, 閒置不耗 CPU

// 單一音: 起音 10ms, 指數衰減; freqEnd 有給 = 滑音
function tone(ctx, out, { freq, freqEnd, at = 0, dur, type = 'sine', peak = PEAK }) {
  const t0 = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (freqEnd) osc.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(peak, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(out);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

// 每種音效總長 ≤ 600ms
export const RECIPES = {
  // 完成: 明亮的兩音「叮咚」(C6 → G6)
  complete: (ctx, out) => {
    tone(ctx, out, { freq: 1046.5, dur: 0.22, type: 'triangle', peak: 0.18 });
    tone(ctx, out, { freq: 1568, at: 0.11, dur: 0.38, type: 'triangle', peak: 0.2 });
  },
  // 新增: 輕柔的「啵」
  add: (ctx, out) => {
    tone(ctx, out, { freq: 620, freqEnd: 260, dur: 0.12, type: 'sine', peak: 0.2 });
  },
  // 成長: 往上爬的閃亮琶音
  evolve: (ctx, out) => {
    [880, 1175, 1480, 1760].forEach((f, i) => {
      tone(ctx, out, { freq: f, at: i * 0.07, dur: 0.18, type: 'triangle', peak: 0.12 });
    });
    tone(ctx, out, { freq: 2637, at: 0.28, dur: 0.3, type: 'sine', peak: 0.06 });
  },
  // 時間到回來: 溫和的鈴聲(基音 + 不和諧泛音)
  wake: (ctx, out) => {
    tone(ctx, out, { freq: 880, dur: 0.55, type: 'sine', peak: 0.16 });
    tone(ctx, out, { freq: 880 * 2.76, dur: 0.3, type: 'sine', peak: 0.05 });
    tone(ctx, out, { freq: 1318.5, at: 0.12, dur: 0.45, type: 'sine', peak: 0.1 });
  },
};

/**
 * opts: { isEnabled(): boolean, createContext?(): AudioContext }
 * 回傳 { play(name), configure(opts) }
 */
export function createSound(opts = {}) {
  let isEnabled = opts.isEnabled ?? (() => true);
  let createContext = opts.createContext ?? (() => {
    const AC = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    return AC ? new AC() : null;
  });
  let ctx = null;
  let failed = false;
  let idleTimer = null;

  function context() {
    if (ctx || failed) return ctx;
    try {
      ctx = createContext();
    } catch {
      ctx = null;
    }
    if (!ctx) failed = true;
    return ctx;
  }

  function scheduleSuspend() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      try { Promise.resolve(ctx?.suspend?.()).catch(() => {}); } catch { /* 略過 */ }
    }, IDLE_SUSPEND_MS);
  }

  function play(name) {
    try {
      if (!isEnabled()) return;
      const recipe = RECIPES[name];
      if (!recipe) return;
      const c = context();
      if (!c) return;
      const run = () => {
        try {
          recipe(c, c.destination);
          scheduleSuspend();
        } catch { /* 音訊失敗不影響其他功能 */ }
      };
      if (c.state === 'suspended' && c.resume) {
        Promise.resolve(c.resume()).then(run, () => {});
      } else {
        run();
      }
    } catch { /* 同上 */ }
  }

  function configure(o) {
    if (o.isEnabled) isEnabled = o.isEnabled;
    if (o.createContext) createContext = o.createContext;
  }

  return { play, configure };
}

export const sound = createSound();
