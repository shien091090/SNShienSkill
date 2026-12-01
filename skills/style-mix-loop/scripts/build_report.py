"""把一次 style-mix-loop 的所有輪次做成紀錄頁 -> <workdir>/report/index.html (+ img/)。
usage: python build_report.py <workdir>
讀取:
  <workdir>/run.json   {"title", "goal", "threshold": 8, "best": "4", "result": "一句話結論",
                        "refs": [{"file": "A.jpg", "role": "視角、像素畫風"}], "criteria": ["視角 (A)", ...]}
  <workdir>/rubric.txt
  <workdir>/roundN/ (資料夾名 round 後面接輪次 id, 可為 3b 這種實驗輪)
      prompt.txt, image.png, codex_*.json (judge.sh 產出)
      me.json  {"scores": [8, 7, ...], "change": "這輪改了什麼", "note": "評審重點"}; 只做後處理實驗可省略 scores
每項的判定分數 = min(我的分數, codex 各次平均), 全部 >= threshold 才算達標。
發佈: Artifact publish report/index.html, files 帶上 report/img/ 下每個檔案。"""
import glob, html, json, os, re, shutil, sys

sys.stdout.reconfigure(encoding="utf-8"); sys.stderr.reconfigure(encoding="utf-8")

wd = sys.argv[1]
run = json.load(open(f"{wd}/run.json", encoding="utf-8"))
TH = run.get("threshold", 8)
CRIT = run["criteria"]
out = f"{wd}/report"
os.makedirs(f"{out}/img", exist_ok=True)
for r in run["refs"]:
    shutil.copy(f"{wd}/{r['file']}", f"{out}/img/{r['file']}")

def rid(path):
    return os.path.basename(path)[5:]

def order(path):
    m = re.match(r"(\d+)(.*)", rid(path))
    return (int(m.group(1)), m.group(2)) if m else (999, rid(path))

rounds = []
for d in sorted(glob.glob(f"{wd}/round*"), key=order):
    if not os.path.isfile(f"{d}/image.png"):
        continue
    i = rid(d)
    me = json.load(open(f"{d}/me.json", encoding="utf-8")) if os.path.isfile(f"{d}/me.json") else {}
    runs = [json.load(open(f, encoding="utf-8")) for f in sorted(glob.glob(f"{d}/codex_*.json"))]
    cx = [sum(r[k]["score"] for r in runs) / len(runs) if runs else None for k in range(len(CRIT))]
    mine = me.get("scores") or [None] * len(CRIT)
    final = [min(x for x in (m, c) if x is not None) if (m is not None or c is not None) else None for m, c in zip(mine, cx)]
    shutil.copy(f"{d}/image.png", f"{out}/img/round{i}.png")
    rounds.append(dict(id=i, me=mine, cx=cx, runs=len(runs), final=final, change=me.get("change", ""), note=me.get("note", ""),
                       prompt=open(f"{d}/prompt.txt", encoding="utf-8-sig").read().strip() if os.path.isfile(f"{d}/prompt.txt") else ""))

def fmt(v):
    return "—" if v is None else (str(int(v)) if float(v).is_integer() else f"{v:.1f}")

def cell(v):
    if v is None:
        return '<td class="na">—</td>'
    return f'<td><span class="sc {"ok" if v >= TH else "bad"}">{fmt(v)}</span></td>'

def name(r):
    t = f"第 {r['id']} 輪"
    return t + (" · 最佳" if str(run.get("best")) == r["id"] else "")

blocks, trend = [], []
for r in rounds:
    vals = [v for v in r["final"] if v is not None]
    mn = min(vals) if vals else None
    ok = mn is not None and mn >= TH and len(vals) == len(CRIT)
    rows = "".join(f"<tr><th scope='row'>{html.escape(c)}</th>{cell(m)}{cell(x)}</tr>" for c, m, x in zip(CRIT, r["me"], r["cx"]))
    notes = "".join(f'<p class="note"><b>{h}</b>{html.escape(t)}</p>' for h, t in (("這輪改了什麼", r["change"]), ("評審重點", r["note"])) if t)
    blocks.append(f"""
<section class="round"><header class="rh"><h2>{name(r)}</h2><span class="verdict {'ok' if ok else 'bad'}">{'達標' if ok else '未達標'} · 最低 {fmt(mn)} 分</span></header>
<div class="rb"><figure class="shot"><img src="img/round{r['id']}.png" alt="{name(r)}的生成圖" loading="lazy"></figure>
<div class="side">{notes}<div class="tw"><table><thead><tr><th>項目</th><th>我</th><th>codex ({r['runs']} 次平均)</th></tr></thead><tbody>{rows}</tbody></table></div></div></div>
<details><summary>完整 prompt</summary><pre>{html.escape(r['prompt'])}</pre></details></section>""")
    trend.append(f"<tr><th scope='row'>{r['id']}</th>{''.join(cell(v) for v in r['final'])}</tr>")

best = str(run.get("best", rounds[-1]["id"] if rounds else ""))
refs = "".join(f'<figure><img src="img/{r["file"]}" alt="參考圖 {html.escape(r["file"])}"><figcaption><b>{html.escape(os.path.splitext(r["file"])[0])}</b> · {html.escape(r["role"])}</figcaption></figure>' for r in run["refs"])
rubric = html.escape(open(f"{wd}/rubric.txt", encoding="utf-8").read().strip()) if os.path.isfile(f"{wd}/rubric.txt") else ""

page = f"""<title>{html.escape(run['title'])}</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DotGothic16&family=Noto+Sans+TC:wght@400;500;700&display=swap">
<style>
/* layout: single column log — refs, result, trend table, then each round */
:root {{ --bg:#f4f2ec; --surface:#fffdf8; --fg:#2a271f; --muted:#6a6455; --line:#e0dbcd; --accent:#7d6b3a;
  --ok:#3b7a3a; --ok-bg:#e2efdc; --bad:#b0452c; --bad-bg:#f7e2da;
  --display:"DotGothic16","Noto Sans TC",system-ui,sans-serif; --body:"Noto Sans TC",system-ui,sans-serif; --mono:ui-monospace,Consolas,monospace; }}
@media (prefers-color-scheme: dark) {{ :root:not([data-theme="light"]) {{ --bg:#1c1b17; --surface:#26241f; --fg:#eeeadf; --muted:#b0a993; --line:#3a382f;
  --accent:#d0bd84; --ok:#8fd08a; --ok-bg:#243a20; --bad:#f09a80; --bad-bg:#45251c; color-scheme:dark }} }}
:root[data-theme="dark"] {{ --bg:#1c1b17; --surface:#26241f; --fg:#eeeadf; --muted:#b0a993; --line:#3a382f;
  --accent:#d0bd84; --ok:#8fd08a; --ok-bg:#243a20; --bad:#f09a80; --bad-bg:#45251c; color-scheme:dark }}
body {{ background:var(--bg); color:var(--fg); font:15px/1.7 var(--body); }}
.wrap {{ max-width:1140px; margin:0 auto; padding-block:40px 64px; padding-left:max(16px,env(safe-area-inset-left,0px)); padding-right:max(16px,env(safe-area-inset-right,0px)); display:grid; gap:34px; }}
h1,h2 {{ font-family:var(--display); font-weight:400; margin:0; text-wrap:balance; }} h1 {{ font-size:clamp(28px,5vw,40px); line-height:1.2; }} h2 {{ font-size:23px; }}
.lede {{ color:var(--muted); max-width:68ch; margin:8px 0 0; }}
img {{ display:block; image-rendering:pixelated; max-width:100%; }}
.refs {{ display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:16px; }} figure {{ margin:0; }}
.refs img {{ width:100%; aspect-ratio:3/2; object-fit:contain; background:var(--surface); border:1px solid var(--line); border-radius:6px; }}
figcaption {{ font-size:13px; color:var(--muted); margin-top:6px; }} figcaption b {{ color:var(--fg); }}
.best img,.shot img {{ width:100%; height:auto; border:1px solid var(--line); border-radius:6px; }}
.label {{ font-size:12px; letter-spacing:.08em; color:var(--accent); font-weight:700; margin-bottom:8px; }}
.status {{ background:var(--surface); border:1px solid var(--line); border-radius:6px; padding:14px 16px; margin:0; max-width:80ch; }}
.tw {{ overflow-x:auto; }} table {{ border-collapse:collapse; width:100%; font-size:14px; }}
th,td {{ padding:6px 8px; border-bottom:1px solid var(--line); text-align:left; vertical-align:top; }}
thead th {{ font-size:12px; color:var(--muted); font-weight:500; white-space:nowrap; }} tbody th {{ font-weight:500; white-space:nowrap; }}
.trend td {{ text-align:center; }}
.sc {{ display:inline-block; min-width:28px; text-align:center; font-weight:700; border-radius:4px; font-variant-numeric:tabular-nums; }}
.sc.ok {{ color:var(--ok); background:var(--ok-bg); }} .sc.bad {{ color:var(--bad); background:var(--bad-bg); }} td.na {{ color:var(--muted); }}
.round {{ display:grid; gap:14px; padding-top:26px; border-top:1px solid var(--line); }}
.rh {{ display:flex; flex-wrap:wrap; gap:12px; align-items:center; }}
.verdict {{ font-size:13px; font-weight:700; padding:2px 10px; border-radius:999px; }} .verdict.ok {{ color:var(--ok); background:var(--ok-bg); }} .verdict.bad {{ color:var(--bad); background:var(--bad-bg); }}
.rb {{ display:grid; grid-template-columns:minmax(0,1.3fr) minmax(0,1fr); gap:20px; align-items:start; }} .side {{ display:grid; gap:12px; min-width:0; }}
.note {{ margin:0; background:var(--surface); border:1px solid var(--line); border-radius:6px; padding:10px 14px; }} .note b {{ display:block; font-size:12px; color:var(--accent); letter-spacing:.06em; }}
details {{ background:var(--surface); border:1px solid var(--line); border-radius:6px; }} summary {{ cursor:pointer; padding:10px 14px; font-weight:500; }}
summary:focus-visible {{ outline:2px solid var(--accent); outline-offset:2px; }}
pre {{ margin:0; padding:0 14px 14px; white-space:pre-wrap; font:13px/1.6 var(--mono); }}
@media (max-width:760px) {{ .rb {{ grid-template-columns:1fr; }} }}
</style>
<div class="wrap">
<header><h1>{html.escape(run['title'])}</h1><p class="lede">{html.escape(run.get('goal', ''))}</p></header>
<section class="refs" aria-label="參考圖">{refs}</section>
<p class="status">{html.escape(run.get('result', ''))}</p>
<section class="best"><div class="label">成品 · 第 {html.escape(best)} 輪</div><figure><img src="img/round{html.escape(best)}.png" alt="成品"></figure></section>
<section><div class="label">各輪判定分數 (我與 codex 平均取低)</div><div class="tw"><table class="trend"><thead><tr><th>輪次</th>{''.join(f'<th>{html.escape(c)}</th>' for c in CRIT)}</tr></thead><tbody>{''.join(trend)}</tbody></table></div></section>
<details><summary>評分表</summary><pre>{rubric}</pre></details>
{''.join(blocks)}
</div>"""
open(f"{out}/index.html", "w", encoding="utf-8").write(page)
print(f"{out}/index.html", "files:", sorted(os.listdir(f"{out}/img")))
