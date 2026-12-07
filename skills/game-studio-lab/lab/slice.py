"""垂直切片的純函式: 清單解析、挑選檔解析、方案頁、素材清單檔。設計見 docs/2026-12-03-vertical-slice-stage-design.md。"""
import base64
import html
import io
import json
import re
from pathlib import Path

from PIL import Image

from lab.visual import CODE_RE, OPTION_IDS, _KV

SIZE_RE = re.compile(r"^\s*(\d+)\s*[x×X*]\s*(\d+)\s*$")
YES = {"是", "yes", "y", "true", "透明"}


def parse_sections(text: str, required: tuple = ()) -> list[dict]:
    """「## 代號 — 名稱」+ 「欄位: 值」的清單 → [{code, name, fields}]; 格式不對丟 ValueError。"""
    out, cur = [], None
    for line in text.splitlines():
        h = re.match(r"^##\s+(\S+)\s*[—–-]+\s*(.+?)\s*$", line)
        if h:
            cur = {"code": h.group(1), "name": h.group(2), "fields": {}}
            out.append(cur)
            continue
        m = _KV.match(line)
        if cur is not None and m and m.group(2):
            cur["fields"][m.group(1)] = m.group(2)
    if not out:
        raise ValueError("清單沒有任何項目(每項一節「## 代號 — 名稱」)")
    seen = set()
    for s in out:
        if not CODE_RE.match(s["code"]):
            raise ValueError(f"代號「{s['code']}」只能用英文小寫、數字與連字號")
        if s["code"] in seen:
            raise ValueError(f"代號「{s['code']}」重複")
        seen.add(s["code"])
        missing = [k for k in required if not s["fields"].get(k)]
        if missing:
            raise ValueError(f"{s['code']} 缺: {'、'.join(missing)}")
    return out


def parse_size(value: str, code: str) -> tuple[int, int]:
    m = SIZE_RE.match(value or "")
    if not m:
        raise ValueError(f"{code} 的尺寸「{value}」要寫成 寬x高(例 40x40)")
    return int(m.group(1)), int(m.group(2))


def split_list(value: str) -> list[str]:
    return [x.strip() for x in re.split(r"[,，、\s]+", value or "") if x.strip()]


def parse_scenes(text: str) -> list[dict]:
    out = []
    for s in parse_sections(text, ("說明",)):
        size = parse_size(s["fields"].get("尺寸", "1280x720"), s["code"])
        out.append({"code": s["code"], "name": s["name"], "desc": s["fields"]["說明"], "size": size})
    return out


def parse_elements(text: str, scenes: list[str]) -> list[dict]:
    out = []
    for s in parse_sections(text, ("場景", "說明")):
        f = s["fields"]
        sc = split_list(f["場景"])
        bad = [x for x in sc if x not in scenes]
        if bad:
            raise ValueError(f"{s['code']} 的場景 {', '.join(bad)} 不在場景清單({', '.join(scenes)})")
        out.append({"code": s["code"], "name": s["name"], "scenes": sc, "desc": f["說明"],
                    "transparent": f.get("透明", "是").strip().lower() in YES})
    return out


ASSET_KINDS = {"圖片", "背景", "紋理"}   # 紋理: 地形內部的無縫拼接材質, 定案時自動做成四邊無縫
PLANS = {"多": "multi", "單": "single"}


def parse_assets(text: str) -> list[dict]:
    out = []
    for s in parse_sections(text, ("類型", "尺寸", "說明", "方案")):
        f = s["fields"]
        if f["類型"] not in ASSET_KINDS:
            raise ValueError(f"{s['code']} 的類型「{f['類型']}」只能是 {' / '.join(sorted(ASSET_KINDS))}")
        if f["方案"] not in PLANS:
            raise ValueError(f"{s['code']} 的方案「{f['方案']}」只能是 多 或 單")
        out.append({"code": s["code"], "name": s["name"], "kind": f["類型"], "size": parse_size(f["尺寸"], s["code"]),
                    "desc": f["說明"], "plan": PLANS[f["方案"]], "batch": int(f.get("批次", "1") or 1),
                    "transparent": f["類型"] == "圖片" and f.get("透明", "是").strip().lower() in YES,
                    "ref": f.get("參考", "").strip("` "), "base": f.get("依據", "").strip("` ")})
    codes = {a["code"]: a for a in out}
    for a in out:   # 依據: 同一角色 / 物件的其他狀態, 等代表狀態定案後照它產(見 slice_graph 的素材節點)
        b = a["base"]
        if not b:
            continue
        if b not in codes or b == a["code"]:
            raise ValueError(f"{a['code']} 的依據「{b}」不是清單裡的其他素材")
        if codes[b]["base"]:
            raise ValueError(f"{a['code']} 的依據 {b} 自己也有依據; 依據要指向代表狀態本身")
        if a["plan"] == "multi":
            raise ValueError(f"{a['code']} 有依據, 方案只能是「單」(設計跟著 {b} 走)")
    return out


ANIM_WAYS = {"序列圖": "sheet", "簡單": "simple", "不做": "none"}


def parse_anims(text: str, asset_codes: list[str]) -> list[dict]:
    out = []
    for s in parse_sections(text, ("素材", "做法", "說明")):
        f = s["fields"]
        if f["素材"] not in asset_codes:
            raise ValueError(f"{s['code']} 的素材「{f['素材']}」不在素材清單")
        if f["做法"] not in ANIM_WAYS:
            raise ValueError(f"{s['code']} 的做法「{f['做法']}」只能是 序列圖 / 簡單 / 不做")
        frames = int(f.get("影格", "0") or 0)
        if ANIM_WAYS[f["做法"]] == "sheet" and not 2 <= frames <= 16:
            raise ValueError(f"{s['code']} 是序列圖, 影格要寫 2~16")
        out.append({"code": s["code"], "name": s["name"], "asset": f["素材"], "way": ANIM_WAYS[f["做法"]],
                    "frames": frames, "desc": f["說明"], "batch": int(f.get("批次", "1") or 1)})
    return out


def parse_notes(text: str, codes: list[str]) -> dict:
    """要換 / 要調的項目: 每行「代號: 意見」→ {code: note}; 至少一行。"""
    out = {}
    for line in text.splitlines():
        m = _KV.match(line)
        if not m or not m.group(2):
            continue
        if m.group(1) not in codes:
            raise ValueError(f"沒有「{m.group(1)}」, 可用: {', '.join(codes)}")
        out[m.group(1)] = m.group(2)
    if not out:
        raise ValueError("至少要列一項, 每行「代號: 意見」")
    return out


def read_json(path: Path, what: str) -> dict:
    if not Path(path).exists():
        raise ValueError(f"缺 {what}({Path(path).name})")
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        raise ValueError(f"{Path(path).name} 不是有效的 JSON: {e}") from e


def option_prompts(data: dict, codes: list[str], ids_of) -> dict:
    """{code: {id: prompt}} 檢查: 每個 code 都要有 ids_of(code) 指定的方案, prompt 不能空。"""
    out = {}
    for code in codes:
        entry = data.get(code)
        if not isinstance(entry, dict):
            raise ValueError(f"prompts.json 缺 {code}")
        need = ids_of(code)
        got = {k.upper(): v for k, v in entry.items() if k.upper() in OPTION_IDS}
        miss = [i for i in need if not str(got.get(i, "")).strip()]
        if miss:
            raise ValueError(f"prompts.json 的 {code} 缺方案 {', '.join(miss)}")
        out[code] = {i: got[i] for i in need}
    return out


# ---- 方案頁 ----

_CSS = """
:root{--bg:#f6f4f8;--fg:#2d2144;--card:#fff}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){--bg:#17131f;--fg:#ece6f6;--card:#231d2f}}
:root[data-theme="dark"]{--bg:#17131f;--fg:#ece6f6;--card:#231d2f}
body{margin:0;padding:24px 16px;background:var(--bg);color:var(--fg);font-family:"Noto Sans TC","Microsoft JhengHei",sans-serif}
main{max-width:1400px;margin:0 auto}
h1{font-size:22px;margin:0 0 4px}h2{font-size:18px;margin:32px 0 6px}
.hint{font-size:14px;opacity:.8;margin:0 0 12px}
.row{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,var(--min,360px)),1fr));gap:16px}
.opt{background:var(--card);border-radius:12px;padding:12px;box-shadow:0 1px 4px rgba(0,0,0,.12);min-width:0}
.opt h3{margin:0 0 8px;font-size:15px}
.imgs{display:grid;gap:8px}
.imgs img,.imgs canvas{display:block;width:100%;height:auto;border-radius:6px}
.th{position:relative}.th img{max-height:240px;object-fit:contain}
.zoom{position:absolute;top:6px;right:6px;font:inherit;font-size:13px;padding:6px 12px;min-height:32px;border:0;border-radius:999px;background:rgba(20,16,30,.78);color:#fff;cursor:pointer}
.zoom:hover,.zoom:focus-visible{background:#c8642a;outline:none}
#lb{position:fixed;inset:0;z-index:9;background:rgba(10,8,16,.92);display:none;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:12px}
#lb.on{display:flex}#lb img{max-width:100%;max-height:calc(100vh - 80px);object-fit:contain;border-radius:6px}
#lb p{color:#fff;margin:0;font-size:14px}#lb .bar{display:flex;gap:8px}
#lb button{font:inherit;padding:8px 16px;min-height:40px;border:0;border-radius:999px;background:#fff;color:#2d2144;cursor:pointer}
.chk{background:repeating-conic-gradient(#ccc 0 25%,#fff 0 50%) 0 0/20px 20px}
.cap{font-size:12px;opacity:.7;margin:2px 0 0}
.note{font-size:13px;margin-top:8px;opacity:.85}
"""

_ANIM_JS = """
document.querySelectorAll('canvas[data-sheet]').forEach(function(c){
  var img = new Image(), n = +c.dataset.frames, fps = +c.dataset.fps || 8, f = 0;
  img.onload = function(){
    var fw = img.width / n; c.width = fw; c.height = img.height;
    var x = c.getContext('2d');
    setInterval(function(){ x.clearRect(0,0,c.width,c.height); x.drawImage(img, f*fw, 0, fw, img.height, 0, 0, fw, img.height); f = (f+1)%n; }, 1000/fps);
  };
  img.src = c.dataset.sheet;
});
(function(){
  var zs = [].slice.call(document.querySelectorAll('.zoom')), k = 0;
  if (!zs.length) return;
  var lb = document.createElement('div'); lb.id = 'lb';
  lb.innerHTML = "<img alt=''><p></p><div class='bar'><button data-d='-1'>上一張</button><button data-d='0'>關閉(Esc)</button><button data-d='1'>下一張</button></div>";
  document.body.appendChild(lb);
  var im = lb.querySelector('img'), tx = lb.querySelector('p');
  function show(i){ k = (i + zs.length) % zs.length; var b = zs[k]; im.src = b.previousElementSibling.src; im.className = b.previousElementSibling.className; tx.textContent = b.dataset.t + '(' + (k+1) + ' / ' + zs.length + ')'; lb.classList.add('on'); }
  zs.forEach(function(b, i){ b.addEventListener('click', function(){ show(i); }); });
  lb.addEventListener('click', function(ev){ var d = ev.target.dataset && ev.target.dataset.d; if (d === '0' || ev.target === lb) lb.classList.remove('on'); else if (d) show(k + (+d)); });
  document.addEventListener('keydown', function(ev){ if (!lb.classList.contains('on')) return; if (ev.key === 'Escape') lb.classList.remove('on'); if (ev.key === 'ArrowLeft') show(k-1); if (ev.key === 'ArrowRight') show(k+1); });
})();
"""


def data_uri(path: Path, max_w: int = 1280) -> tuple[str, bool]:
    """圖片縮小後內嵌: 透明圖轉 WebP(保留 alpha, 比 PNG 小很多), 不透明轉 JPEG(方案頁發成 Artifact, 單檔上限 16 MiB)。"""
    im = Image.open(path)
    has_alpha = im.mode in ("RGBA", "LA", "P") and im.convert("RGBA").getchannel("A").getextrema()[0] < 255
    if has_alpha:   # 裁掉透明邊: 生圖留白不一, 不裁的話同尺寸素材的方案看起來大小不同(定案時也會裁, 見 fit_asset)
        bbox = im.convert("RGBA").getchannel("A").getbbox()
        if bbox:
            im = im.convert("RGBA").crop(bbox)
    if im.width > max_w:
        im = im.resize((max_w, max(1, round(im.height * max_w / im.width))), Image.LANCZOS)
    buf = io.BytesIO()
    if has_alpha:
        im.convert("RGBA").save(buf, "WEBP", quality=90, method=6)
        mime = "image/webp"
    else:
        im.convert("RGB").save(buf, "JPEG", quality=84)
        mime = "image/jpeg"
    return f"data:{mime};base64,{base64.b64encode(buf.getvalue()).decode()}", has_alpha


def build_gallery(out: Path, title: str, hint: str, sections: list[dict]) -> Path:
    """sections: [{"title", "min"(選填, 卡片最小寬), "items": [{"label", "images": [(path, 說明)], "note", "sheet"(選填 {"path","frames"})}]}]"""
    e = html.escape
    parts = [f"<h1>{e(title)}</h1><p class='hint'>{e(hint)}</p>"]
    for sec in sections:
        cards = []
        for it in sec["items"]:
            imgs = []
            for path, cap in it.get("images", []):
                if not Path(path).exists():
                    imgs.append(f"<p class='cap'>（缺圖 {e(Path(path).name)}）</p>")
                    continue
                # 卡片上是縮圖(CSS 縮小), 按「放大」看同一張原尺寸; small 的素材原圖本來就不大, 上限 1024
                uri, alpha = data_uri(Path(path), 1280 if not it.get("small") else 1024)
                zt = e(f"{sec['title']} · {it['label']} {cap}".strip())
                imgs.append(f"<div class='th'><img class='{'chk' if alpha else ''}' src='{uri}' alt=''>"
                            f"<button type='button' class='zoom' data-t='{zt}'>放大</button>"
                            + (f"<p class='cap'>{e(cap)}</p>" if cap else "") + "</div>")
            sheet = it.get("sheet")
            if sheet and Path(sheet["path"]).exists():
                uri, _ = data_uri(Path(sheet["path"]), 2048)
                imgs.append(f"<canvas class='chk' data-sheet='{uri}' data-frames='{sheet['frames']}' data-fps='8'></canvas>"
                            "<p class='cap'>播放中(8 格 / 秒)</p>")
            note = f"<p class='note'>{e(it['note'])}</p>" if it.get("note") else ""
            cards.append(f"<div class='opt'><h3>{e(it['label'])}</h3><div class='imgs'>{''.join(imgs)}</div>{note}</div>")
        parts.append(f"<h2>{e(sec['title'])}</h2><div class='row' style='--min:{sec.get('min', 360)}px'>{''.join(cards)}</div>")
    page = ("<!doctype html><html lang='zh-Hant'><head><meta charset='utf-8'>"
            "<meta name='viewport' content='width=device-width,initial-scale=1'>"
            f"<title>{e(title)}</title><style>{_CSS}</style></head><body><main>{''.join(parts)}</main>"
            f"<script>{_ANIM_JS}</script></body></html>")
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(page, encoding="utf-8")
    return out


# ---- 遊戲裡的素材清單 ----

def write_manifest(assets_dir: Path) -> Path:
    """assets/manifest.json(程式維護)→ manifest.js: window.SLICE_ASSETS = {...}; file:// 讀不到 json, 所以用 js。"""
    assets_dir = Path(assets_dir)
    data = json.loads((assets_dir / "manifest.json").read_text(encoding="utf-8")) if (assets_dir / "manifest.json").exists() else {}
    js = ("// 垂直切片素材清單(由 game-studio-lab 產生, 不要手改)\n"
          f"window.SLICE_ASSETS = {json.dumps(data, ensure_ascii=False, indent=1)};\n")
    (assets_dir / "manifest.js").write_text(js, encoding="utf-8")
    return assets_dir / "manifest.js"


def set_manifest(assets_dir: Path, code: str, entry: dict) -> None:
    assets_dir = Path(assets_dir)
    assets_dir.mkdir(parents=True, exist_ok=True)
    p = assets_dir / "manifest.json"
    data = json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}
    data[code] = entry
    p.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    write_manifest(assets_dir)


def fit_sheet(src: Path, dest: Path, frames: int, frame_h: int, scale: float = 2.0) -> tuple[int, int]:
    """序列圖: 整條等比縮到單格高不超過遊戲高度 × scale; 不裁邊(裁了格子會對不齊)。回傳單格尺寸。"""
    im = Image.open(src).convert("RGBA")
    limit = max(1, int(frame_h * scale))
    if im.height > limit:
        im = im.resize((max(frames, round(im.width * limit / im.height)), limit), Image.LANCZOS)
    w = im.width - im.width % frames   # 寬度整除影格數
    if w != im.width:
        im = im.crop((0, 0, w, im.height))
    dest.parent.mkdir(parents=True, exist_ok=True)
    im.save(dest, optimize=True)
    return w // frames, im.height


# ---- 清單頁(素材 / 動態): 停下來請使用者確認清單時, 給一頁看得到全部項目的表格 ----

_LIST_CSS = """
.sum{display:flex;flex-wrap:wrap;gap:12px;margin:12px 0}
.sum div{background:var(--card);border-radius:10px;padding:8px 16px;box-shadow:0 1px 4px rgba(0,0,0,.12)}
.sum b{display:block;font-size:24px}
table{width:100%;border-collapse:collapse;background:var(--card);border-radius:10px;overflow:hidden}
th,td{padding:6px 10px;border-bottom:1px solid rgba(128,128,128,.25);text-align:left;vertical-align:middle}
th{font-size:13px;opacity:.75;font-weight:500}
td img{width:56px;height:56px;object-fit:contain;display:block}
tr.hl{background:rgba(200,100,42,.10)}
.tag{display:inline-block;padding:1px 12px;border-radius:999px;font-weight:700;white-space:nowrap;border:1px solid currentColor;opacity:.75}
.tag.hl{background:#c8642a;border-color:#c8642a;color:#fff;opacity:1}
code{font-size:13px;opacity:.75}
"""


def build_list_page(out: Path, title: str, hint: str, summary: list[tuple], sections: list[dict]) -> Path:
    """summary: [(數字, 說明)]; sections: [{"title", "cols": [欄名], "rows": [{"hl": bool, "cells": [格]}]}]
    格: 字串, ("img", 路徑), ("tag", 文字, 是否強調), ("name", 名稱, 代號)。"""
    e = html.escape
    thumbs = {}

    def cell(c) -> str:
        if isinstance(c, str):
            return e(c)
        if c[0] == "img":
            p = Path(c[1])
            if not p.exists():
                return ""
            if p not in thumbs:
                im = Image.open(p).convert("RGBA")
                im.thumbnail((112, 112))
                buf = io.BytesIO()
                im.save(buf, "PNG", optimize=True)
                thumbs[p] = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
            return f"<img src='{thumbs[p]}' alt=''>"
        if c[0] == "tag":
            return f"<span class='tag{' hl' if c[2] else ''}'>{e(c[1])}</span>"
        return f"<b>{e(c[1])}</b><br><code>{e(c[2])}</code>"

    parts = [f"<h1>{e(title)}</h1>", "<div class='sum'>" + "".join(f"<div><b>{e(str(n))}</b>{e(t)}</div>" for n, t in summary) + "</div>",
             f"<p class='hint'>{e(hint)}</p>"]
    for sec in sections:
        head = "".join(f"<th>{e(c)}</th>" for c in sec["cols"])
        rows = "".join(f"<tr class='{'hl' if r.get('hl') else ''}'>" + "".join(f"<td>{cell(c)}</td>" for c in r["cells"]) + "</tr>"
                       for r in sec["rows"])
        parts.append(f"<h2>{e(sec['title'])}({len(sec['rows'])})</h2><table><thead><tr>{head}</tr></thead><tbody>{rows}</tbody></table>")
    page = ("<!doctype html><html lang='zh-Hant'><head><meta charset='utf-8'>"
            "<meta name='viewport' content='width=device-width,initial-scale=1'>"
            f"<title>{e(title)}</title><style>{_CSS}{_LIST_CSS}</style></head><body><main>{''.join(parts)}</main></body></html>")
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(page, encoding="utf-8")
    return out
