"""垂直切片節點: 示意圖 → 拆圖 → 換元素(可重複)→ HUD → 素材盤點與產圖 → RD 換素材 → 試玩 → 動態 → RD 換動態 → 試玩。

打磨停點選 slice 進來, 之後不再回打磨。生圖交給 codex(lab/codex.py), prompt 由美術節點(claude -p)擬。
每步都是主圖節點(不包子圖): 同一子圖裡有兩個停點時, 中途當掉後接續會把上一個停點的回答錯配給下一個停點。
設計見 docs/2026-12-03-vertical-slice-stage-design.md。
"""
import filecmp
import json
import re
import shutil
from pathlib import Path

from langgraph.graph import END
from langgraph.types import Command, interrupt

from lab.codex import CodexError, CodexRunner, fit_slice_asset, run_jobs
from lab.graph import LabError
from lab.projectfiles import update_state_md
from lab.renderer import ChromeRenderer
from lab.slice import (build_gallery, build_list_page, fit_sheet, option_prompts, parse_anims, parse_assets, parse_elements,
                       parse_notes, parse_scenes, read_json, set_manifest)
from lab.visual import OPTION_IDS, parse_visual_pick

SLICE_DIR = "slice"
SLICE_GITIGNORE = ("pages/\nmockup/[ABC]-*.png\nmockup/edit*-*.png\nreplace/*.png\nhud/hud-*.png\n"
                   "assets/options/\nanims/options/\nadjust/\n*.tmp.png\n")

EXTRACT = ("Extract this element from the attached game mockup image(s) as a clean standalone game asset: {name} — {desc}. "
           "Keep exactly the same design, proportions, colors and painting style as in the mockup; show the whole element "
           "(full body / whole object) in the same view angle as in the mockup, centered, nothing else in the frame.")
EXTRACT_BG = ("From the attached game mockup, produce the clean background plate: {name} — {desc}. Keep the same composition, "
              "camera, painting style and lighting, but remove every character, monster, item, pickup and UI element; "
              "fill the removed areas so the background looks complete.")
EDIT = ("Image 1 is the current game art mockup. Replace every instance of the following element(s) with the new design "
        "shown in the given reference image, matching the original position, size, facing and lighting:\n{lines}\n"
        "Keep everything not listed above exactly the same as in image 1 (composition, camera, every other object and its "
        "style). Same aspect ratio as image 1. No HUD or UI.")
# 背景這類不透明元素換的是整個底圖: 前景(地形、角色、物件)留著, 只把它們後面的畫面換成新設計
EDIT_LINE = "- {name} ({desc}) → new design in image {k}"
EDIT_BG_LINE = ("- the backdrop {name} ({desc}): repaint everything behind the terrain, characters and objects to match "
                "image {k} (its art style, colors and content), keeping the same layout")


def edit_job(scene: str, base: Path, items: list[tuple[dict, Path]], out: Path) -> dict:
    """把示意圖 base 裡的元素換成新圖: items = [(元素, 新圖路徑)]。"""
    lines = "\n".join((EDIT_LINE if el["transparent"] else EDIT_BG_LINE).format(name=el["name"], desc=el["desc"], k=k)
                      for k, (el, _) in enumerate(items, 2))
    return {"prompt": EDIT.format(lines=lines), "refs": [base] + [p for _, p in items], "out": out,
            "transparent": False, "scene": scene}
# 有「依據」的素材: 參考圖最後一張是代表狀態定案的圖, 造型照它
FOLLOW = ("Follow the exact design of the subject in the LAST reference image: same character or object, proportions, colors, "
          "costume, accessories and details. Only change what this request asks for (pose, state or part). If the text below "
          "conflicts with that design, the last reference image wins.\n")
SHEET = ("A horizontal sprite-sheet strip of exactly {frames} animation frames of equal width placed side by side in one "
         "row (no gaps, no borders, no frame numbers), the same character size and the same ground line in every frame. "
         "The anchor part stays at exactly the same position inside every frame (feet on the ground, roots of a plant, "
         "the grip on a ceiling, or the body center of a flyer); only the moving parts change. ")


def sdir(s) -> Path:
    return Path(s["project"]) / SLICE_DIR


def gdir(s) -> Path:
    """垂直切片版遊戲的 game/ 資料夾(index.html 所在)。"""
    return sdir(s) / "game" / "game"


def adir(s) -> Path:
    return gdir(s) / "assets"


def wrap(fn):
    """節點內的資料格式錯誤與生圖失敗一律轉成 LabError(CLI 原文交給使用者)。"""
    def node(s):
        try:
            return fn(s)
        except (ValueError, CodexError) as e:
            raise LabError(str(e)) from e
    node.__name__ = fn.__name__
    return node


def read_text(p: Path) -> str:
    return Path(p).read_text(encoding="utf-8")


def add_slice_nodes(g, deps) -> str:
    """把垂直切片各步加進主圖 g; 回傳入口節點名。試玩停點用主圖的 interview。"""
    codex = getattr(deps, "codex", None) or CodexRunner()
    renderer = getattr(deps, "renderer", None) or ChromeRenderer()

    def logs(s) -> Path:
        return Path(s["project"]) / ".lab" / "logs"

    def ctx(s, **extra) -> dict:
        return {"project": s["project"], "stage": "slice", "round_dir": SLICE_DIR, "slice_dir": str(sdir(s)),
                "game_dir": str(sdir(s) / "game"), "batch": s.get("slice_batch", 1), **extra}

    def gen(s, jobs):
        run_jobs(codex, jobs, logs(s))

    def scenes(s) -> list[dict]:
        p = sdir(s) / "shots" / "scenes.md"
        if not p.exists():
            raise ValueError("截圖節點沒有寫出 slice/shots/scenes.md")
        return parse_scenes(read_text(p))

    def scene_codes(s) -> list[str]:
        return [x["code"] for x in scenes(s)]

    def current(s, scene: str) -> Path:
        return sdir(s) / "mockup" / f"current-{scene}.png"

    def elements(s) -> list[dict]:
        p = sdir(s) / "elements.md"
        if not p.exists():
            raise ValueError("拆圖節點沒有寫出 slice/elements.md")
        return parse_elements(read_text(p), scene_codes(s))

    def assets(s) -> list[dict]:
        p = sdir(s) / "assets.md"
        if not p.exists():
            raise ValueError("缺 slice/assets.md")
        return parse_assets(read_text(p))

    def anims(s) -> list[dict]:
        p = sdir(s) / "anims.md"
        if not p.exists():
            raise ValueError("缺 slice/anims.md")
        return parse_anims(read_text(p), [a["code"] for a in assets(s)])

    def page(s, name) -> Path:
        return sdir(s) / "pages" / f"{name}.html"

    def status(s, text, log=None):
        update_state_md(Path(s["project"]), {**s, "stage": "slice"}, text, log)

    # ---- 0 進入 ----
    def setup(s):
        project = Path(s["project"])
        if not (sdir(s) / "game").exists():
            src = project / "polish" / "game"
            if not (src / "game" / "index.html").exists():
                raise ValueError("找不到打磨版遊戲 polish/game/game/index.html")
            shutil.copytree(src, sdir(s) / "game",
                            ignore=shutil.ignore_patterns(".done-*", "check-*", "triage.json", "logs"))
        # codex 原圖一張 1~2MB: 方案圖與方案頁只留本機, git 只收定案的圖與清單
        (sdir(s) / ".gitignore").write_text(SLICE_GITIGNORE, encoding="utf-8")
        rounds = {**(s.get("rounds") or {}), "slice": 1}
        new = {"stage": "slice", "round_dir": SLICE_DIR, "games": ["game"], "rounds": rounds,
               "slice_batch": 1, "slice_flow": "main", "slice_step": "", "slice_pending": {},
               "slice_edit_n": 0, "slice_adjust_n": 0}
        update_state_md(project, {**s, **new}, "垂直切片: 截主場景", "進入垂直切片, 複製打磨版遊戲到 slice/game")
        return new

    # ---- 1 截圖 + 示意圖 ----
    def shots(s):
        sh = sdir(s) / "shots"
        sh.mkdir(parents=True, exist_ok=True)
        ok = (sh / "scenes.md").exists() and all((sh / f"{c}.html").exists() for c in scene_codes(s))
        if not ok:
            deps.runner.run("slice-shots", ctx(s, shots_dir=str(sh)))
        for sc in scenes(s):
            html, png = sh / f"{sc['code']}.html", sh / f"{sc['code']}.png"
            if not html.exists():
                raise ValueError(f"缺截圖頁 slice/shots/{html.name}")
            if not png.exists():
                renderer.render(html, png, sc["size"])
        return {}

    def mockup_art(s):
        mk = sdir(s) / "mockup"
        mk.mkdir(parents=True, exist_ok=True)
        prompts = mk / "prompts.json"
        if not prompts.exists():
            redo = mk / "redo.md"
            deps.runner.run("slice-mockup", ctx(s, redo_note=read_text(redo).strip() if redo.exists() else "無"))
        data, codes = read_json(prompts, "示意圖 prompt"), scene_codes(s)
        jobs, items = [], []
        for i in OPTION_IDS:
            opt = data.get(i) or {}
            sc = opt.get("scenes") or {}
            miss = [c for c in codes if not str(sc.get(c, "")).strip()]
            if miss:
                raise ValueError(f"mockup/prompts.json 方案 {i} 缺場景 {', '.join(miss)}")
            for c in codes:
                jobs.append({"prompt": sc[c], "refs": [sdir(s) / "shots" / f"{c}.png"],
                             "out": mk / f"{i}-{c}.png", "transparent": False})
            items.append({"label": f"方案 {i}", "note": opt.get("note", ""),
                          "images": [(mk / f"{i}-{c}.png", c) for c in codes]})
        gen(s, jobs)
        build_gallery(page(s, "mockup"), "遊戲示意圖方案", "每個方案包含所有主場景。回覆例「mockup: B」; 都不喜歡就說意見重做。",
                      [{"title": "示意圖", "min": 520, "items": items}])
        status(s, "垂直切片: 等使用者挑示意圖")
        return {}

    def mockup_pick(s):
        mk = sdir(s) / "mockup"
        ans = interrupt({"kind": "waiting_slice_mockup", "options_page": str(page(s, "mockup"))})
        text = read_text(ans["feedback"])
        if ans["choice"] == "redo":
            note = parse_visual_pick(text, ["mockup"], redo=True)["mockup"]["note"]
            (mk / "redo.md").write_text(note or "換不同方向", encoding="utf-8")
            (mk / "prompts.json").unlink(missing_ok=True)
            for p in mk.glob("[ABC]-*.png"):
                p.unlink()
            return Command(goto="slice_mockup_art")
        pick = parse_visual_pick(text, ["mockup"])["mockup"]
        for c in scene_codes(s):
            for name in ("current", "chosen"):
                shutil.copyfile(mk / f"{pick['id']}-{c}.png", mk / f"{name}-{c}.png")
        (mk / "pick.json").write_text(json.dumps(pick, ensure_ascii=False), encoding="utf-8")
        status(s, "垂直切片: 拆圖中", f"垂直切片定案示意圖方案 {pick['id']}")
        return Command(goto="slice_split")

    # ---- 2 拆圖 + 3 換元素 ----
    def elements_page(s):
        els = elements(s)
        build_gallery(page(s, "elements"), "目前示意圖與元素",
                      "都滿意就繼續; 要換某些元素就列出「代號: 想換成什麼」。",
                      [{"title": "目前示意圖", "min": 520,
                        "items": [{"label": c, "images": [(current(s, c), "目前"), (sdir(s) / "mockup" / f"chosen-{c}.png", "原本選的")]}
                                  for c in scene_codes(s)]},
                       {"title": "元素", "min": 200,
                        "items": [{"label": f"{e['code']}({e['name']})", "small": True,
                                   "images": [(sdir(s) / "elements" / f"{e['code']}.png", "")]} for e in els]}])

    def split(s):
        if not (sdir(s) / "elements.md").exists():
            deps.runner.run("slice-elements", ctx(s))
        jobs = []
        for e in elements(s):
            tpl = EXTRACT if e["transparent"] else EXTRACT_BG
            jobs.append({"prompt": tpl.format(name=e["name"], desc=e["desc"]),
                         "refs": [current(s, c) for c in e["scenes"]],
                         "out": sdir(s) / "elements" / f"{e['code']}.png", "transparent": e["transparent"]})
        gen(s, jobs)
        elements_page(s)
        status(s, "垂直切片: 等使用者決定要不要換元素", "垂直切片拆圖完成")
        return {}

    def elements_stop(s):
        ans = interrupt({"kind": "waiting_slice_elements", "options_page": str(page(s, "elements")),
                         "elements": str(sdir(s) / "elements.md")})
        if ans["choice"] == "confirm":
            status(s, "垂直切片: HUD 方案製作中", "垂直切片示意圖定案")
            return Command(goto="slice_hud_art")
        notes = parse_notes(read_text(ans["feedback"]), [e["code"] for e in elements(s)])
        rp = sdir(s) / "replace"
        rp.mkdir(parents=True, exist_ok=True)
        data = json.loads(read_text(rp / "prompts.json")) if (rp / "prompts.json").exists() else {}
        for code in notes:
            data.pop(code, None)
            for p in rp.glob(f"{code}-[ABC].png"):
                p.unlink()
        for p in rp.glob("preview-*.png"):   # 上一輪換元素的整體預覽不沿用
            p.unlink()
        (rp / "prompts.json").write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        return Command(goto="slice_replace_art", update={"slice_pending": notes})

    def replace_art(s):
        rp, pending = sdir(s) / "replace", s.get("slice_pending") or {}
        prompts = rp / "prompts.json"
        data = json.loads(read_text(prompts)) if prompts.exists() else {}
        todo = {c: n for c, n in pending.items() if c not in data}
        if todo:
            deps.runner.run("slice-replace", ctx(s, items=json.dumps(todo, ensure_ascii=False)))
        data = option_prompts(read_json(prompts, "換元素 prompt"), list(pending), lambda c: OPTION_IDS)
        els = {e["code"]: e for e in elements(s)}
        jobs, sections = [], []
        for code, opts in data.items():
            e = els[code]
            for i, pr in opts.items():
                jobs.append({"prompt": pr, "refs": [sdir(s) / "elements" / f"{code}.png", current(s, e["scenes"][0])],
                             "out": rp / f"{code}-{i}.png", "transparent": e["transparent"]})
            sections.append({"title": f"{e['name']}({code}): {pending[code]}", "min": 320,
                             "items": [{"label": "目前", "small": True, "images": [(sdir(s) / "elements" / f"{code}.png", "")]}]
                             + [{"label": f"方案 {i}", "small": True, "images": [(rp / f"{code}-{i}.png", "")]} for i in OPTION_IDS]})
        gen(s, jobs)
        # 整體預覽: 每個場景 × 每個方案代號, 把該場景裡要換的元素都換成同一代號的新圖, 讓使用者看換完整個畫面的樣子
        previews, scene_secs = [], []
        names = {x["code"]: x["name"] for x in scenes(s)}
        for c in scene_codes(s):
            codes = [code for code in data if c in els[code]["scenes"]]
            if not codes:
                continue
            for i in OPTION_IDS:
                previews.append(edit_job(c, current(s, c), [(els[code], rp / f"{code}-{i}.png") for code in codes],
                                         rp / f"preview-{i}-{c}.png"))
            scene_secs.append({"title": f"整個畫面: {names.get(c, c)}(換 {', '.join(codes)})", "min": 900,
                               "items": [{"label": "目前", "images": [(current(s, c), "")]}]
                               + [{"label": f"方案 {i}", "images": [(rp / f"preview-{i}-{c}.png", "")]} for i in OPTION_IDS]})
        gen(s, previews)
        build_gallery(page(s, "replace"), "換元素方案",
                      "回覆例「ram: B」, 每個元素都要選; 都不喜歡就「ram: 意見」重做。上半是換完後的整個畫面, 下半是元素本身。",
                      scene_secs + sections)
        status(s, "垂直切片: 等使用者挑新元素")
        return {}

    def replace_pick(s):
        rp, pending = sdir(s) / "replace", s.get("slice_pending") or {}
        ans = interrupt({"kind": "waiting_slice_element_pick", "options_page": str(page(s, "replace"))})
        text = read_text(ans["feedback"])
        if ans["choice"] == "redo":
            picks = parse_visual_pick(text, list(pending), redo=True)
            data = json.loads(read_text(rp / "prompts.json"))
            els = {e["code"]: e for e in elements(s)}
            for code, p in picks.items():
                data.pop(code, None)
                for f in rp.glob(f"{code}-[ABC].png"):
                    f.unlink()
                for c in els[code]["scenes"]:   # 這個元素所在場景的整體預覽也要重做
                    for f in rp.glob(f"preview-[ABC]-{c}.png"):
                        f.unlink()
            (rp / "prompts.json").write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
            return Command(goto="slice_replace_art",
                           update={"slice_pending": {**pending, **{c: p["note"] or pending[c] for c, p in picks.items()}}})
        picks = parse_visual_pick(text, list(pending))
        # 記下每個元素挑了哪個方案: 之後擬素材 prompt 時, 換過畫風的元素要照這個方案的 prompt(見 prompts/slice-asset-art.md)
        old = json.loads(read_text(rp / "picks.json")) if (rp / "picks.json").exists() else {}
        (rp / "picks.json").write_text(json.dumps({**old, **{c: p["id"] for c, p in picks.items()}}, ensure_ascii=False, indent=1),
                                       encoding="utf-8")
        els = {e["code"]: e for e in elements(s)}
        hist = sdir(s) / "elements" / "history"
        hist.mkdir(parents=True, exist_ok=True)
        n = s.get("slice_edit_n", 0) + 1
        for code, p in picks.items():
            chosen, cur = rp / f"{code}-{p['id']}.png", sdir(s) / "elements" / f"{code}.png"
            if not filecmp.cmp(chosen, cur, shallow=False):   # 中斷接續重跑本節點時不重複存舊版
                shutil.copyfile(cur, hist / f"{code}-{n}.png")
                shutil.copyfile(chosen, cur)
        # 新示意圖: 場景裡挑的都是同一方案代號 → 直接用整體預覽; 混搭(例 ram: A、hawk: B)才再請 codex 合成一張
        jobs, done = [], []
        for c in scene_codes(s):
            codes = [code for code in picks if c in els[code]["scenes"]]
            if not codes:
                continue
            out, ids = sdir(s) / "mockup" / f"edit{n}-{c}.png", {picks[code]["id"] for code in codes}
            preview = rp / f"preview-{ids.pop()}-{c}.png" if len(ids) == 1 else None
            if preview and preview.exists():
                if not out.exists():
                    shutil.copyfile(preview, out)
                done.append((c, out))
            else:
                jobs.append(edit_job(c, current(s, c), [(els[code], sdir(s) / "elements" / f"{code}.png") for code in codes], out))
        gen(s, jobs)
        for c, out in done + [(j["scene"], j["out"]) for j in jobs]:
            shutil.copyfile(out, current(s, c))
        elements_page(s)
        status(s, "垂直切片: 等使用者決定要不要換元素", f"垂直切片換元素: {', '.join(picks)}")
        return Command(goto="slice_elements_stop", update={"slice_pending": {}, "slice_edit_n": n})

    # ---- 4 HUD ----
    def hud_art(s):
        hd = sdir(s) / "hud"
        hd.mkdir(parents=True, exist_ok=True)
        if not (hd / "plan.json").exists():
            redo = hd / "redo.md"
            deps.runner.run("slice-hud", ctx(s, hud_dir=str(hd),
                                             redo_note=read_text(redo).strip() if redo.exists() else "無"))
        plan = read_json(hd / "plan.json", "HUD 方案")
        all_scenes = {x["code"]: x for x in scenes(s)}
        hs = plan.get("scenes") or []
        bad = [c for c in hs if c not in all_scenes]
        if not hs or bad:
            raise ValueError(f"hud/plan.json 的 scenes 要列出有 HUD 的場景(可用: {', '.join(all_scenes)})")
        opts = {str(o.get("id", "")).upper(): o for o in plan.get("options") or []}
        if sorted(opts) != list(OPTION_IDS):
            raise ValueError("hud/plan.json 的 options 要有 A、B、C 三個方案")
        jobs, items = [], []
        for i, o in opts.items():
            if o.get("mode") not in ("codex", "canvas"):
                raise ValueError(f"HUD 方案 {i} 的 mode 只能是 codex 或 canvas")
            for c in hs:
                out = hd / f"hud-{i}-{c}.png"
                if o["mode"] == "codex":
                    if not str(o.get("prompt", "")).strip():
                        raise ValueError(f"HUD 方案 {i} 是 codex, 要有 prompt")
                    jobs.append({"prompt": o["prompt"], "refs": [current(s, c)], "out": out, "transparent": False})
                elif not out.exists():
                    html = hd / f"hud-{i}-{c}.html"
                    if not html.exists():
                        raise ValueError(f"HUD 方案 {i} 是 canvas, 缺 hud/{html.name}")
                    renderer.render(html, out, all_scenes[c]["size"])
            items.append({"label": f"方案 {i}({'生圖' if o['mode'] == 'codex' else '程式畫'})", "note": o.get("note", ""),
                          "images": [(hd / f"hud-{i}-{c}.png", c) for c in hs]})
        gen(s, jobs)
        build_gallery(page(s, "hud"), "HUD 方案", "回覆例「hud: A」; 都不喜歡就說意見重做。",
                      [{"title": "HUD", "min": 520, "items": items}])
        status(s, "垂直切片: 等使用者挑 HUD")
        return {}

    def hud_pick(s):
        hd = sdir(s) / "hud"
        ans = interrupt({"kind": "waiting_slice_hud", "options_page": str(page(s, "hud"))})
        text = read_text(ans["feedback"])
        if ans["choice"] == "redo":
            note = parse_visual_pick(text, ["hud"], redo=True)["hud"]["note"]
            (hd / "redo.md").write_text(note or "換不同方向", encoding="utf-8")
            for p in [hd / "plan.json", *hd.glob("hud-*")]:
                p.unlink(missing_ok=True)
            return Command(goto="slice_hud_art")
        pick = parse_visual_pick(text, ["hud"])["hud"]
        plan = read_json(hd / "plan.json", "HUD 方案")
        for c in plan["scenes"]:
            shutil.copyfile(hd / f"hud-{pick['id']}-{c}.png", hd / f"final-{c}.png")
        opt = next(o for o in plan["options"] if str(o["id"]).upper() == pick["id"])
        (hd / "pick.json").write_text(json.dumps({**pick, "option": opt}, ensure_ascii=False, indent=1), encoding="utf-8")
        status(s, "垂直切片: 盤點素材", f"垂直切片定案 HUD 方案 {pick['id']}")
        return Command(goto="slice_assets_list")

    # ---- 5 素材 ----
    def check_batches(s, items: list[dict], what: str):
        """批次是「第幾輪加內容」, 不是製作先後: 填超過目前批次的項目這輪不會產, 也不會有下一輪自動補上。"""
        batch = s.get("slice_batch", 1)
        over = [a["code"] for a in items if a["batch"] > batch]
        if over:
            raise ValueError(f"{what}有 {len(over)} 項的批次大於目前的 {batch}(例: {', '.join(over[:5])}): "
                             f"批次是加內容的輪次, 不是製作順序, 這輪要做的一律填 {batch}")

    def assets_page(s):
        items = [a for a in assets(s) if a["batch"] == s.get("slice_batch", 1)]
        multi = sum(a["plan"] == "multi" for a in items)
        secs = []
        for kind in ("背景", "紋理", "圖片"):
            rows = [{"hl": a["plan"] == "multi",
                     "cells": [("img", sdir(s) / next((r.strip() for r in a["ref"].split(",") if r.strip().startswith("elements/")), "-")),
                               ("name", a["name"], a["code"]), f"{a['size'][0]}×{a['size'][1]}",
                               ("tag", "多" if a["plan"] == "multi" else "單", a["plan"] == "multi"), a["base"]]}
                    for a in items if a["kind"] == kind]
            if rows:
                secs.append({"title": kind, "cols": ["參考", "素材", "遊戲尺寸", "方案", "依據"], "rows": rows})
        build_list_page(page(s, "assets-list"), "素材清單",
                        "「多」出 3 個方案讓你挑, 「單」照定案風格直接產 1 張。要改就回覆例「boar: 單」; "
                        "文字、數字、血條、特效這類會變動的維持程式畫(見 assets.md 開頭)。",
                        [(len(items), "個素材"), (multi, "個「多」"), (len(items) + 2 * multi, "張要生的圖")], secs)

    def assets_list(s):
        if not (sdir(s) / "assets.md").exists():
            deps.runner.run("slice-assets", ctx(s))
        check_batches(s, assets(s), "素材清單")
        status(s, "垂直切片: 等使用者確認素材清單", "垂直切片列出素材清單")
        return {}

    def assets_confirm(s):
        assets_page(s)   # 加內容流程從設計節點直接跳來這裡, 清單頁在這裡產才不會漏
        interrupt({"kind": "waiting_slice_assets", "assets": str(sdir(s) / "assets.md"),
                   "options_page": str(page(s, "assets-list")), "batch": s.get("slice_batch", 1)})
        check_batches(s, assets(s), "素材清單")   # 主 session 依使用者意見改了清單, 這裡重新驗
        return Command(goto="slice_assets_art")

    def batch_assets(s) -> list[dict]:
        return [a for a in assets(s) if a["batch"] == s.get("slice_batch", 1)]

    def asset_refs(s, a) -> list[Path]:
        refs = [current(s, c) for c in scene_codes(s)]
        for r in [x.strip() for x in a["ref"].split(",") if x.strip()]:
            p = sdir(s) / r
            if not p.exists():
                raise ValueError(f"素材 {a['code']} 的參考 {r} 不存在(路徑相對於 slice/)")
            refs.append(p)
        return refs

    def assets_art(s):
        ad = sdir(s) / "assets"
        ad.mkdir(parents=True, exist_ok=True)
        items = batch_assets(s)
        prompts = ad / "prompts.json"
        data = json.loads(read_text(prompts)) if prompts.exists() else {}
        todo = [a["code"] for a in items if a["code"] not in data]
        if todo:
            redo = json.loads(read_text(ad / "redo.json")) if (ad / "redo.json").exists() else {}
            deps.runner.run("slice-asset-art", ctx(s, items=json.dumps(todo, ensure_ascii=False),
                                                   notes=json.dumps({c: redo[c] for c in todo if c in redo}, ensure_ascii=False) or "{}"))
        plans = {a["code"]: a["plan"] for a in items}
        data = option_prompts(read_json(prompts, "素材 prompt"), [a["code"] for a in items],
                              lambda c: OPTION_IDS if plans[c] == "multi" else ("A",))
        # 有依據的素材先不產: 等代表狀態挑定後才照挑中的圖產(素材挑選節點), 不然同一角色的各姿勢長相對不起來
        jobs = [{"prompt": pr, "refs": asset_refs(s, a), "out": ad / "options" / f"{a['code']}-{i}.png",
                 "transparent": a["transparent"]} for a in items if not a["base"] for i, pr in data[a["code"]].items()]
        gen(s, jobs)
        multi = [a for a in items if a["plan"] == "multi"]
        if not multi:
            return Command(goto="slice_assets_pick", update={"slice_pending": {"__auto__": True}})
        build_gallery(page(s, "assets"), "素材方案", "回覆例「ram: B」, 每個「多」方案的素材都要選; 不喜歡就「ram: 意見」重做。"
                      "同一角色 / 物件的其他狀態(清單的「依據」)會在挑完後照挑中的設計產。",
                      [{"title": f"{a['name']}({a['code']}, 遊戲裡 {a['size'][0]}×{a['size'][1]})", "min": 220,
                        "items": [{"label": f"方案 {i}", "small": True, "images": [(ad / "options" / f"{a['code']}-{i}.png", "")]}
                                  for i in OPTION_IDS]} for a in multi])
        status(s, "垂直切片: 等使用者挑素材")
        return Command(goto="slice_assets_pick", update={"slice_pending": {}})

    def follower_out(s, a, picks: dict) -> Path:
        """依據素材的輸出檔名帶代表狀態挑的方案: 代表狀態重挑後會產新檔, 不會沿用照舊設計產的圖。"""
        b = a["base"]
        return sdir(s) / "assets" / "options" / f"{a['code']}-from-{b}-{(picks.get(b) or {}).get('id', 'A')}.png"

    def gen_followers(s, picks: dict):
        ad = sdir(s) / "assets"
        items = batch_assets(s)
        followers = [a for a in items if a["base"]]
        if not followers:
            return
        data = option_prompts(read_json(ad / "prompts.json", "素材 prompt"), [a["code"] for a in followers], lambda c: ("A",))
        jobs = [{"prompt": FOLLOW + data[a["code"]]["A"],
                 "refs": asset_refs(s, a) + [ad / "options" / f"{a['base']}-{(picks.get(a['base']) or {}).get('id', 'A')}.png"],
                 "out": follower_out(s, a, picks), "transparent": a["transparent"]} for a in followers]
        gen(s, jobs)

    def finalize_assets(s, picks: dict):
        ad = sdir(s) / "assets"
        for a in batch_assets(s):
            i = (picks.get(a["code"]) or {}).get("id", "A")
            src = follower_out(s, a, picks) if a["base"] else ad / "options" / f"{a['code']}-{i}.png"
            w, h = fit_slice_asset(a, src, adir(s) / f"{a['code']}.png")
            set_manifest(adir(s), a["code"], {"src": f"assets/{a['code']}.png", "w": a["size"][0], "h": a["size"][1],
                                              "imgW": w, "imgH": h, "kind": a["kind"]})
        old = json.loads(read_text(ad / "picks.json")) if (ad / "picks.json").exists() else {}
        (ad / "picks.json").write_text(json.dumps({**old, **picks}, ensure_ascii=False, indent=1), encoding="utf-8")

    def assets_pick(s):
        ad = sdir(s) / "assets"
        if (s.get("slice_pending") or {}).get("__auto__"):   # 全部是「單」: 不停, 直接定案
            picks = {}
        else:
            multi = [a["code"] for a in batch_assets(s) if a["plan"] == "multi"]
            ans = interrupt({"kind": "waiting_slice_asset_pick", "options_page": str(page(s, "assets"))})
            text = read_text(ans["feedback"])
            if ans["choice"] == "redo":
                redo = parse_visual_pick(text, multi, redo=True)
                data = json.loads(read_text(ad / "prompts.json"))
                notes = json.loads(read_text(ad / "redo.json")) if (ad / "redo.json").exists() else {}
                for code, p in redo.items():
                    data.pop(code, None)
                    notes[code] = p["note"] or "換不同方向"
                    for f in (ad / "options").glob(f"{code}-[ABC].png"):
                        f.unlink()
                (ad / "prompts.json").write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
                (ad / "redo.json").write_text(json.dumps(notes, ensure_ascii=False, indent=1), encoding="utf-8")
                return Command(goto="slice_assets_art")
            picks = parse_visual_pick(text, multi)
        gen_followers(s, picks)
        finalize_assets(s, picks)
        if s.get("slice_flow") == "content":
            status(s, "垂直切片: 等使用者確認動態清單", "垂直切片加內容: 新素材定案")
            return Command(goto="slice_anims_confirm", update={"slice_pending": {}})
        status(s, "垂直切片: RD 換素材", "垂直切片素材定案")
        return Command(goto="slice_rd", update={"slice_pending": {}, "slice_rd_mode": "swap"})

    # ---- 6 / 8 RD ----
    def rd(s):
        mode = s.get("slice_rd_mode") or "swap"
        base = ctx(s, mode=mode, feedback=s.get("feedback") or "無")
        deps.runner.run("slice-rd", base)
        for attempt in range(2):
            result = deps.checker.check(gdir(s), "polish")
            (sdir(s) / "game" / "check-report.json").write_text(json.dumps(result, ensure_ascii=False, indent=1),
                                                                 encoding="utf-8")
            if result["ok"]:
                break
            if attempt == 0:
                deps.runner.run("rd-fix", {"project": s["project"], "stage": "slice", "round_dir": SLICE_DIR, "game": "game",
                                           "game_dir": str(sdir(s) / "game"), "fix": "垂直切片換素材後接合腳本沒過, 錯誤見報告",
                                           "report": str(sdir(s) / "game" / "check-report.json")})
        else:
            raise LabError(f"垂直切片 RD({mode})後接合腳本仍不過: {result['errors']}")
        step = {"swap": "assets", "anim": "anim", "content": "content"}[mode]
        label = {"swap": "換上新素材", "anim": "換上動態", "content": "加內容完成"}[mode]
        status(s, "等待試玩回饋", f"垂直切片 RD {label}")
        return Command(goto="interview", update={"slice_step": step})

    # ---- 7 動態 ----
    def anims_list(s):
        batch = s.get("slice_batch", 1)
        p = sdir(s) / "anims.md"
        if not p.exists() or not any(a["batch"] == batch for a in anims(s)):
            deps.runner.run("slice-anims", ctx(s))
        check_batches(s, anims(s), "動態清單")
        status(s, "垂直切片: 等使用者確認動態清單", "垂直切片列出動態清單")
        return {}

    def anims_page(s):
        items = [a for a in anims(s) if a["batch"] == s.get("slice_batch", 1)]
        ways = {"sheet": "序列圖", "simple": "簡單", "none": "不做"}
        sheets = [a for a in items if a["way"] == "sheet"]
        rows = [{"hl": a["way"] == "sheet",
                 "cells": [("img", adir(s) / f"{a['asset']}.png"), ("name", a["name"], a["code"]), a["asset"],
                           ("tag", ways[a["way"]], a["way"] == "sheet"), str(a["frames"]) if a["way"] == "sheet" else "", a["desc"]]}
                for a in items]
        build_list_page(page(s, "anims-list"), "動態清單",
                        "「序列圖」會生一張多影格的圖, 「簡單」由程式做位移 / 變形, 「不做」維持靜止。要改就回覆例「ram-walk: 簡單」。",
                        [(len(items), "項動態"), (len(sheets), "項序列圖"), (len(sheets), "張要生的圖")],
                        [{"title": "動態", "cols": ["素材", "動態", "素材代號", "做法", "影格", "說明"], "rows": rows}])

    def anims_confirm(s):
        if (sdir(s) / "anims.md").exists():
            anims_page(s)
        interrupt({"kind": "waiting_slice_anims", "anims": str(sdir(s) / "anims.md"),
                   "options_page": str(page(s, "anims-list")), "batch": s.get("slice_batch", 1)})
        if (sdir(s) / "anims.md").exists():
            check_batches(s, anims(s), "動態清單")
        return Command(goto="slice_anims_art")

    def batch_sheets(s) -> list[dict]:
        if not (sdir(s) / "anims.md").exists():
            return []
        return [a for a in anims(s) if a["batch"] == s.get("slice_batch", 1) and a["way"] == "sheet"]

    def after_anims(s):
        mode = "content" if s.get("slice_flow") == "content" else "anim"
        status(s, "垂直切片: RD 換動態" if mode == "anim" else "垂直切片: RD 實作新內容")
        return Command(goto="slice_rd", update={"slice_rd_mode": mode, "slice_pending": {}})

    def anims_art(s):
        items = batch_sheets(s)
        if not items:
            return after_anims(s)
        nd = sdir(s) / "anims"
        nd.mkdir(parents=True, exist_ok=True)
        prompts = nd / "prompts.json"
        data = json.loads(read_text(prompts)) if prompts.exists() else {}
        todo = [a["code"] for a in items if a["code"] not in data]
        if todo:
            redo = json.loads(read_text(nd / "redo.json")) if (nd / "redo.json").exists() else {}
            deps.runner.run("slice-anim-art", ctx(s, items=json.dumps(todo, ensure_ascii=False),
                                                  notes=json.dumps({c: redo[c] for c in todo if c in redo}, ensure_ascii=False)))
        # 序列圖各方案只差在動作詮釋, 試下來看不出差別, 所以只生一個方案(仍先發方案頁給使用者看)
        data = option_prompts(read_json(prompts, "動態 prompt"), [a["code"] for a in items], lambda c: ("A",))
        jobs = [{"prompt": SHEET.format(frames=a["frames"]) + pr,
                 "refs": [adir(s) / f"{a['asset']}.png"] + [current(s, c) for c in scene_codes(s)],
                 "out": nd / "options" / f"{a['code']}-{i}.png", "transparent": True}
                for a in items for i, pr in data[a["code"]].items()]
        gen(s, jobs)
        build_gallery(page(s, "anims"), "動態方案", "每個動態自動播放。都可以就全部採用; 不喜歡的回「ram-walk: 意見」重做。",
                      [{"title": f"{a['name']}({a['code']}, {a['frames']} 格)", "min": 240,
                        "items": [{"label": "動態", "sheet": {"path": nd / "options" / f"{a['code']}-A.png",
                                                              "frames": a["frames"]}}]}
                       for a in items])
        status(s, "垂直切片: 等使用者挑動態")
        return Command(goto="slice_anims_pick")

    def finalize_sheet(s, a: dict, src: Path):
        size = next(x["size"] for x in assets(s) if x["code"] == a["asset"])
        fw, fh = fit_sheet(src, adir(s) / f"{a['code']}.png", a["frames"], size[1], size[0])
        set_manifest(adir(s), a["code"], {"src": f"assets/{a['code']}.png", "frames": a["frames"], "fw": fw, "fh": fh,
                                          "asset": a["asset"], "w": size[0], "h": size[1]})

    def anims_pick(s):
        nd, items = sdir(s) / "anims", batch_sheets(s)
        codes = [a["code"] for a in items]
        ans = interrupt({"kind": "waiting_slice_anim_pick", "options_page": str(page(s, "anims"))})
        text = read_text(ans["feedback"]) if ans["choice"] != "confirm" else ""
        if ans["choice"] == "redo":
            redo = parse_visual_pick(text, codes, redo=True)
            data = json.loads(read_text(nd / "prompts.json"))
            notes = json.loads(read_text(nd / "redo.json")) if (nd / "redo.json").exists() else {}
            for code, p in redo.items():
                data.pop(code, None)
                notes[code] = p["note"] or "換不同方向"
                for f in (nd / "options").glob(f"{code}-[ABC].png"):
                    f.unlink()
            (nd / "prompts.json").write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
            (nd / "redo.json").write_text(json.dumps(notes, ensure_ascii=False, indent=1), encoding="utf-8")
            return Command(goto="slice_anims_art")
        # confirm = 全部採用唯一的方案 A; pick 留給舊進度(當時每個動態有 3 個方案)
        picks = parse_visual_pick(text, codes) if ans["choice"] == "pick" else {c: {"id": "A"} for c in codes}
        for a in items:
            finalize_sheet(s, a, nd / "options" / f"{a['code']}-{picks[a['code']]['id']}.png")
        return after_anims(s)

    # ---- 試玩停點的 adjust / content ----
    def adjust(s):
        n = s.get("slice_adjust_n", 0) + 1
        sheets = {a["code"]: a for a in (anims(s) if (sdir(s) / "anims.md").exists() else []) if a["way"] == "sheet"
                  and (adir(s) / f"{a['code']}.png").exists()}
        alist = {a["code"]: a for a in assets(s) if (adir(s) / f"{a['code']}.png").exists()}
        notes = parse_notes(read_text(s["feedback"]), [*alist, *sheets])
        jd = sdir(s) / "adjust" / str(n)
        jd.mkdir(parents=True, exist_ok=True)
        if not (jd / "prompts.json").exists():
            deps.runner.run("slice-adjust", ctx(s, items=json.dumps(notes, ensure_ascii=False), adjust_dir=str(jd)))
        data = read_json(jd / "prompts.json", "調整 prompt")
        miss = [c for c in notes if not str(data.get(c, "")).strip()]
        if miss:
            raise ValueError(f"adjust/{n}/prompts.json 缺 {', '.join(miss)}")
        jobs = []
        for code in notes:
            # 意見裡點名的其他素材(例「照 chest-closed 重畫」)排最前面當參考圖: 同一物件的各狀態才畫得像同一個東西
            named = [c for c in alist if c != code and re.search(rf"(?<![\w-]){re.escape(c)}(?![\w-])", notes[code])]
            refs = [adir(s) / f"{c}.png" for c in named] + [adir(s) / f"{code}.png"] + [current(s, c) for c in scene_codes(s)]
            if code in sheets:
                prompt = SHEET.format(frames=sheets[code]["frames"]) + data[code]
                transparent = True
            else:
                prompt, transparent = data[code], alist[code]["transparent"]
            jobs.append({"prompt": prompt, "refs": refs, "out": jd / f"{code}.png", "transparent": transparent})
        gen(s, jobs)
        for code in notes:
            if code in sheets:
                finalize_sheet(s, sheets[code], jd / f"{code}.png")
            else:
                a = alist[code]
                w, h = fit_slice_asset(a, jd / f"{code}.png", adir(s) / f"{code}.png")
                set_manifest(adir(s), code, {"src": f"assets/{code}.png", "w": a["size"][0], "h": a["size"][1],
                                             "imgW": w, "imgH": h, "kind": a["kind"]})
        status(s, "等待試玩回饋", f"垂直切片依試玩回饋重產素材: {', '.join(notes)}")
        return Command(goto="interview", update={"slice_adjust_n": n})

    def design(s):
        batch = s.get("slice_batch", 1) + 1
        deps.runner.run("design", {"project": s["project"], "stage": "slice", "round_dir": SLICE_DIR, "round_no": batch,
                                   "prev_round": SLICE_DIR, "visual_base": "無", "slice_dir": str(sdir(s)),
                                   "batch": batch, "feedback": s.get("feedback") or "無"})
        assets(s)
        status({**s, "slice_batch": batch}, "垂直切片: 等使用者確認新素材", f"垂直切片加內容第 {batch - 1} 次: 設計完成")
        return Command(goto="slice_assets_confirm", update={"slice_batch": batch, "slice_flow": "content"})

    nodes = [("slice_setup", setup, None), ("slice_shots", shots, None), ("slice_mockup_art", mockup_art, None),
             ("slice_mockup_pick", mockup_pick, ("slice_mockup_art", "slice_split")),
             ("slice_split", split, None),
             ("slice_elements_stop", elements_stop, ("slice_hud_art", "slice_replace_art")),
             ("slice_replace_art", replace_art, None),
             ("slice_replace_pick", replace_pick, ("slice_replace_art", "slice_elements_stop")),
             ("slice_hud_art", hud_art, None), ("slice_hud_pick", hud_pick, ("slice_hud_art", "slice_assets_list")),
             ("slice_assets_list", assets_list, None), ("slice_assets_confirm", assets_confirm, ("slice_assets_art",)),
             ("slice_assets_art", assets_art, ("slice_assets_pick",)),
             ("slice_assets_pick", assets_pick, ("slice_assets_art", "slice_anims_confirm", "slice_rd")),
             ("slice_rd", rd, ("interview",)),
             ("slice_anims_list", anims_list, None), ("slice_anims_confirm", anims_confirm, ("slice_anims_art",)),
             ("slice_anims_art", anims_art, ("slice_anims_pick", "slice_rd")),
             ("slice_anims_pick", anims_pick, ("slice_anims_art", "slice_rd")),
             ("slice_adjust", adjust, ("interview",)), ("slice_design", design, ("slice_assets_confirm",))]
    for name, fn, dest in nodes:
        if dest:
            g.add_node(name, wrap(fn), destinations=dest)
        else:
            g.add_node(name, wrap(fn))
    for a, b in [("slice_setup", "slice_shots"), ("slice_shots", "slice_mockup_art"),
                 ("slice_mockup_art", "slice_mockup_pick"), ("slice_split", "slice_elements_stop"),
                 ("slice_replace_art", "slice_replace_pick"), ("slice_hud_art", "slice_hud_pick"),
                 ("slice_assets_list", "slice_assets_confirm"), ("slice_anims_list", "slice_anims_confirm")]:
        g.add_edge(a, b)
    return "slice_setup"


SLICE_INTERVIEW_GOTO = {"next": "slice_anims_list", "adjust": "slice_adjust", "content": "slice_design", "end": END}
