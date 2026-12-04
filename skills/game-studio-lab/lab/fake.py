"""假執行器: 不呼叫 Claude, 直接寫出固定內容的檔案。測試與 LAB_FAKE_CLAUDE=1 時使用。

break_once: {(kind, game)} 該任務第一次寫出壞掉的產物(讓接合腳本抓到)
fail_once:  {(kind, game)} 該任務第一次直接拋錯(模擬 claude -p 當掉)
triage_target: 錯誤判定一律退回給誰(預設看哪個檔壞了)
fail_nth:   {kind: n} 該任務第 n 次呼叫時拋錯一次(測中斷接續)
"""
import json
import shutil
import threading
from pathlib import Path

FIXTURE = Path(__file__).resolve().parent.parent / "tests" / "fixtures" / "good"
STUDIO_REFS = Path(__file__).resolve().parent.parent / "references"


class FakeRunner:
    def __init__(self, break_once=None, fail_once=None, games_per_round=2, drop_option=None, touch="none",
                 fail_nth=None):
        self.fail_nth = dict(fail_nth or {})
        self.drop_option = drop_option  # 發布美術少寫的那張繪製頁(例 "banner-c.html")
        self.touch = touch  # 發布 RD 寫進 touch.js 的 CONFIG.mode; None = 沒加觸控層
        self.break_once = set(break_once or ())
        self.fail_once = set(fail_once or ())
        self.games_per_round = games_per_round
        self.calls = []
        self._lock = threading.Lock()

    def run(self, kind: str, ctx: dict) -> str:
        key = (kind, ctx.get("game"))
        with self._lock:
            self.calls.append((kind, ctx.get("round_dir"), ctx.get("game")))
            if key in self.fail_once:
                self.fail_once.discard(key)
                raise RuntimeError(f"假的 claude 當掉: {key}")
            if self.fail_nth.get(kind) == sum(1 for k, _, _ in self.calls if k == kind):
                del self.fail_nth[kind]
                raise RuntimeError(f"假的 claude 當掉: 第 {sum(1 for k, _, _ in self.calls if k == kind)} 次 {kind}")
            broken = key in self.break_once
            self.break_once.discard(key)
        getattr(self, "_" + kind.replace("-", "_"))(ctx, broken)
        return f"fake {kind} done"

    # ---- 各任務 ----
    def _design(self, ctx, broken):
        project = Path(ctx["project"])
        if ctx["stage"] == "visual":
            base = sorted(p.name for p in (project / ctx["round_dir"]).iterdir() if (p / "interface.json").exists())[0]
            (Path(ctx["visual_dir"]) / "elements.md").write_text(
                f"底版: {ctx['round_dir']}/{base}\n\n## title — 開始畫面\n類型: 動態\n內容: 主視覺小動畫\n"
                "為什麼是核心: 第一眼\n\n## hero — 主角\n類型: 靜態\n內容: 主角造型\n", encoding="utf-8")
            return
        if ctx["stage"] == "slice":   # 加內容: 追加一個新素材與它的動態
            sd, b = Path(ctx["slice_dir"]), ctx["batch"]
            with open(sd / "assets.md", "a", encoding="utf-8") as f:
                f.write(f"\n## gem{b} — 寶石\n類型: 圖片\n尺寸: 20x20\n說明: gem\n方案: 單\n批次: {b}\n")
            with open(sd / "anims.md", "a", encoding="utf-8") as f:
                f.write(f"\n## gem{b}-spin — 寶石轉\n素材: gem{b}\n做法: 序列圖\n影格: 4\n說明: spin\n批次: {b}\n")
            return
        round_dir = project / ctx["round_dir"]
        names = ["game"] if ctx["stage"] == "polish" else \
            [f"game-{c}" for c in "abc"[: self.games_per_round]]
        for name in names:
            d = round_dir / name
            d.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(FIXTURE / "interface.json", d / "interface.json")
            (d / "spec.md").write_text(f"# {name} 規格\n", encoding="utf-8")
            if ctx["stage"] != "polish":
                (d / "guide.md").write_text(f"# {name} 說明\n", encoding="utf-8")
        with open(project / "hypotheses.md", "a", encoding="utf-8") as f:
            f.write(f"- {ctx['round_dir']} 設計: 加入假設\n")

    def _art(self, ctx, broken):
        dest = Path(ctx["game_dir"]) / "game" / "art"
        dest.mkdir(parents=True, exist_ok=True)
        text = (FIXTURE / "game" / "art" / "art.js").read_text(encoding="utf-8")
        if broken:
            text = text.replace("drawCoin(ctx, state)", "drawCoinBroken(ctx, state)")
        (dest / "art.js").write_text(text, encoding="utf-8")
        (dest / "style.md").write_text("# 風格\n", encoding="utf-8")

    _art_fix = _art

    def _rd(self, ctx, broken):
        dest = Path(ctx["game_dir"]) / "game"
        dest.mkdir(parents=True, exist_ok=True)
        html = (FIXTURE / "game" / "index.html").read_text(encoding="utf-8")
        js = (FIXTURE / "game" / "game.js").read_text(encoding="utf-8")
        if ctx["stage"] != "polish":
            html = html.replace('<script src="audio/sound.js"></script>\n', "")
            js = "\n".join(ln for ln in js.splitlines() if "Sound." not in ln)
        if broken:
            js = js.replace("const ctx =", "const ctx = notDefined +")
        (dest / "index.html").write_text(html, encoding="utf-8")
        (dest / "game.js").write_text(js, encoding="utf-8")

    _rd_fix = _rd

    def _audio(self, ctx, broken):
        dest = Path(ctx["game_dir"]) / "game" / "audio"
        dest.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(FIXTURE / "game" / "audio" / "sound.js", dest / "sound.js")
        (dest / "sound.md").write_text("# 音效\n", encoding="utf-8")
        (dest / "credits.md").write_text("# 授權\n", encoding="utf-8")

    _audio_fix = _audio

    def _triage(self, ctx, broken):
        report = json.loads(Path(ctx["report"]).read_text(encoding="utf-8"))
        if "art" in {e["step"] for e in report["errors"]}:
            targets = {"art": "補上介面上的函式"}
        else:
            targets = {"rd": "修正 game.js 的錯誤"}
        Path(ctx["out"]).write_text(json.dumps({"targets": targets}, ensure_ascii=False), encoding="utf-8")

    def _bugfix(self, ctx, broken):
        p = Path(ctx["game_dir"]) / "game" / "game.js"
        p.write_text(p.read_text(encoding="utf-8") + "\n// bug fixed\n", encoding="utf-8")

    def _review(self, ctx, broken):
        with open(Path(ctx["project"]) / "hypotheses.md", "a", encoding="utf-8") as f:
            f.write(f"- {ctx['round_dir']} 檢討: 選擇 {ctx['choice']}\n")

    def _visual_art(self, ctx, broken):
        opts, code = Path(ctx["visual_dir"]) / "options", ctx["element"]
        for i in "ABC":
            (opts / f"{code}-{i}.js").write_text(
                f"window.VISUAL_OPTION={{element:'{code}',id:'{i}',kind:'{ctx['element_kind']}',size:[320,180],"
                "duration:2,loop:true,draw(ctx,t){ctx.fillRect(0,0,10+t*10,10)}};", encoding="utf-8")
        (opts / f"{code}.md").write_text(f"A: {code} 一\nB: {code} 二\nC: {code} 三\n", encoding="utf-8")

    # ---- 發布 ----
    def _release_game(self, ctx, broken):
        release = Path(ctx["release_dir"])
        p = release / "game" / "game.js"
        p.write_text(p.read_text(encoding="utf-8") + "\n// release\n", encoding="utf-8")
        if self.touch:  # 照發布任務: 範本複製成 touch.js、改 CONFIG.mode、index.html 在 game.js 之後載入
            tpl = (STUDIO_REFS / "touch-template.js").read_text(encoding="utf-8")
            (release / "game" / "touch.js").write_text(tpl.replace("mode: 'keys',", f"mode: '{self.touch}',", 1), encoding="utf-8")
            p.write_text(p.read_text(encoding="utf-8") + "if (window.PVDX) { PVDX.levelClear(1); PVDX.gameClear(); }\n", encoding="utf-8")  # 通關通知鉤子
            idx = release / "game" / "index.html"
            idx.write_text(idx.read_text(encoding="utf-8").replace(
                '<script src="game.js"></script>', '<script src="game.js"></script>\n<script src="touch.js"></script>'), encoding="utf-8")
        if not (release / "interface.json").exists():
            shutil.copyfile(FIXTURE / "interface.json", release / "interface.json")

    def _release_info(self, ctx, broken):
        out = Path(ctx["release_dir"]) / "options" / "info.json"
        out.write_text(json.dumps({"time": "5–10 分鐘", "time_estimated": True},
                                  ensure_ascii=False), encoding="utf-8")

    def _release_art(self, ctx, broken):
        opts = Path(ctx["release_dir"]) / "options"
        for n in ("icon-a", "icon-b", "icon-c", "banner-a", "banner-b", "banner-c", "pattern-1", "pattern-2", "pattern-3"):
            if f"{n}.html" != self.drop_option:
                (opts / f"{n}.html").write_text(f"<!doctype html><title>{n}</title>", encoding="utf-8")
        colors = [{"id": str(i), "bg": bg, "fg": "#2d2144", "note": "假"}
                  for i, bg in enumerate(("#f29cac", "#aaefd5", "#e0c64f"), 1)]
        (opts / "colors.json").write_text(json.dumps(colors), encoding="utf-8")

    # ---- 垂直切片 ----
    @staticmethod
    def _merge(path: Path, entries: dict):
        data = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
        data.update(entries)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")

    def _slice_shots(self, ctx, broken):
        d = Path(ctx["shots_dir"])
        (d / "scenes.md").write_text("## level — 關卡\n尺寸: 320x180\n說明: 關卡\n\n## map — 大地圖\n說明: 地圖\n",
                                     encoding="utf-8")
        for c in ("level", "map"):
            (d / f"{c}.html").write_text(f"<!doctype html><title>{c}</title>", encoding="utf-8")

    def _slice_mockup(self, ctx, broken):
        sd = Path(ctx["slice_dir"])
        data = {i: {"note": f"方向 {i}", "style": "s", "scenes": {"level": f"level {i}", "map": f"map {i}"}} for i in "ABC"}
        (sd / "mockup" / "prompts.json").write_text(json.dumps(data), encoding="utf-8")

    def _slice_elements(self, ctx, broken):
        (Path(ctx["slice_dir"]) / "elements.md").write_text(
            "## hero — 主角\n場景: level, map\n說明: hero\n\n## bg-level — 關卡背景\n場景: level\n說明: bg\n透明: 否\n",
            encoding="utf-8")

    def _slice_replace(self, ctx, broken):
        codes = json.loads(ctx["items"])
        self._merge(Path(ctx["slice_dir"]) / "replace" / "prompts.json",
                    {c: {i: f"{c} {i}" for i in "ABC"} for c in codes})

    def _slice_hud(self, ctx, broken):
        d = Path(ctx["hud_dir"])
        plan = {"scenes": ["level"], "options": [{"id": "A", "mode": "codex", "note": "a", "prompt": "hud a"},
                                                 {"id": "B", "mode": "canvas", "note": "b"},
                                                 {"id": "C", "mode": "codex", "note": "c", "prompt": "hud c"}]}
        (d / "plan.json").write_text(json.dumps(plan), encoding="utf-8")
        (d / "hud-B-level.html").write_text("<!doctype html><title>hud</title>", encoding="utf-8")

    def _slice_assets(self, ctx, broken):
        (Path(ctx["slice_dir"]) / "assets.md").write_text(
            "共 5 個, 多 1 個; 保留程式繪製: 文字\n\n"
            "## hero — 主角\n類型: 圖片\n尺寸: 40x40\n說明: hero\n方案: 多\n參考: elements/hero.png\n批次: 1\n\n"
            "## hero-jump — 主角跳躍\n類型: 圖片\n尺寸: 40x40\n說明: jump pose\n方案: 單\n依據: hero\n批次: 1\n\n"
            "## bg-level — 關卡背景\n類型: 背景\n尺寸: 320x180\n說明: bg\n方案: 單\n批次: 1\n\n"
            "## stone — 石頭\n類型: 圖片\n尺寸: 20x20\n說明: stone\n方案: 單\n批次: 1\n\n"
            "## ground-forest — 森林地形紋理\n類型: 紋理\n尺寸: 40x40\n說明: dirt\n方案: 單\n批次: 1\n", encoding="utf-8")

    def _slice_asset_art(self, ctx, broken):
        sd = Path(ctx["slice_dir"])
        from lab.slice import parse_assets
        plans = {a["code"]: a["plan"] for a in parse_assets((sd / "assets.md").read_text(encoding="utf-8"))}
        self._merge(sd / "assets" / "prompts.json",
                    {c: {i: f"{c} {i}" for i in ("ABC" if plans[c] == "multi" else "A")} for c in json.loads(ctx["items"])})

    def _slice_rd(self, ctx, broken):
        game = Path(ctx["game_dir"]) / "game"
        idx = game / "index.html"
        html = idx.read_text(encoding="utf-8")
        if "assets/manifest.js" not in html:
            idx.write_text(html.replace('<script src="art/art.js">', '<script src="assets/manifest.js"></script>\n<script src="art/art.js">'),
                           encoding="utf-8")
        p = game / "game.js"
        p.write_text(p.read_text(encoding="utf-8") + f"\n// slice {ctx['mode']}\n", encoding="utf-8")

    def _slice_anims(self, ctx, broken):
        with open(Path(ctx["slice_dir"]) / "anims.md", "a", encoding="utf-8") as f:
            f.write(f"\n## hero-run — 主角跑\n素材: hero\n做法: 序列圖\n影格: 4\n說明: run\n批次: {ctx['batch']}\n\n"
                    f"## stone-bob — 石頭浮\n素材: stone\n做法: 簡單\n說明: bob\n批次: {ctx['batch']}\n")

    def _slice_anim_art(self, ctx, broken):
        self._merge(Path(ctx["slice_dir"]) / "anims" / "prompts.json",
                    {c: {i: f"{c} {i}" for i in "ABC"} for c in json.loads(ctx["items"])})

    def _slice_adjust(self, ctx, broken):
        self._merge(Path(ctx["adjust_dir"]) / "prompts.json", {c: f"adjust {c}" for c in json.loads(ctx["items"])})
