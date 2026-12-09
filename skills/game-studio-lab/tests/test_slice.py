"""垂直切片: 清單解析與整條流程(假 claude + 假 codex)。"""
import json
from pathlib import Path

import pytest
from PIL import Image

from lab.checker import NodeChecker
from lab.codex import FakeCodex, fit_asset, fit_texture, is_transparent, make_seamless
from lab.fake import FakeRunner
from lab.graph import Deps, build_graph
from lab.renderer import FakeRenderer
from lab.slice import (build_gallery, fit_sheet, parse_anims, parse_assets, parse_elements, parse_notes,
                       parse_scenes, set_manifest)
from langgraph.checkpoint.sqlite import SqliteSaver
from test_graph import Lab, count, interrupt_of


def test_parse_scenes_default_size():
    got = parse_scenes("## level — 關卡\n說明: 關卡\n\n## map — 地圖\n尺寸: 1680x720\n說明: 地圖\n")
    assert [(s["code"], s["size"]) for s in got] == [("level", (1280, 720)), ("map", (1680, 720))]


def test_parse_elements_checks_scenes():
    got = parse_elements("## ram — 羊\n場景: level、map\n說明: ram\n\n## bg — 背景\n場景: level\n說明: bg\n透明: 否\n",
                         ["level", "map"])
    assert got[0]["scenes"] == ["level", "map"] and got[0]["transparent"] and not got[1]["transparent"]
    with pytest.raises(ValueError, match="boss"):
        parse_elements("## ram — 羊\n場景: boss\n說明: ram\n", ["level"])


ASSETS = "說明段\n\n## hero — 主角\n類型: 圖片\n尺寸: 40x40\n說明: h\n方案: 多\n\n## bg — 背景\n類型: 背景\n尺寸: 1280x720\n說明: b\n方案: 單\n批次: 2\n"


def test_parse_assets():
    got = parse_assets(ASSETS)
    assert got[0] == {"code": "hero", "name": "主角", "kind": "圖片", "size": (40, 40), "desc": "h", "plan": "multi",
                      "batch": 1, "transparent": True, "ref": "", "base": ""}
    assert got[1]["batch"] == 2 and not got[1]["transparent"]


@pytest.mark.parametrize("extra,word", [("依據: cat\n", "cat"), ("依據: bg\n", None), ("依據: hero\n方案: 多\n", "單")])
def test_parse_assets_base(extra, word):
    md = ASSETS + "\n## hero-run — 跑\n類型: 圖片\n尺寸: 40x40\n說明: run\n" + ("" if "方案" in extra else "方案: 單\n") + extra
    if word is None:
        assert parse_assets(md)[-1]["base"] == "bg"
        return
    with pytest.raises(ValueError, match=word):
        parse_assets(md)
    chain = ASSETS.replace("方案: 單\n批次: 2", "方案: 單\n依據: hero\n批次: 2") + "\n## x — x\n類型: 圖片\n尺寸: 4x4\n說明: x\n方案: 單\n依據: bg\n"
    with pytest.raises(ValueError, match="自己也有依據"):
        parse_assets(chain)


@pytest.mark.parametrize("old,new,word", [("尺寸: 40x40", "尺寸: 大", "尺寸"), ("方案: 多", "方案: 三", "方案"),
                                          ("類型: 圖片", "類型: 動畫", "類型"), ("## hero", "## Hero", "Hero")])
def test_parse_assets_rejects(old, new, word):
    with pytest.raises(ValueError, match=word):
        parse_assets(ASSETS.replace(old, new, 1))


def test_parse_anims():
    text = "## run — 跑\n素材: hero\n做法: 序列圖\n影格: 6\n說明: r\n\n## bob — 浮\n素材: hero\n做法: 簡單\n說明: b\n"
    got = parse_anims(text, ["hero"])
    assert [(a["way"], a["frames"]) for a in got] == [("sheet", 6), ("simple", 0)]
    with pytest.raises(ValueError, match="影格"):
        parse_anims(text.replace("影格: 6", "影格: 1"), ["hero"])
    with pytest.raises(ValueError, match="素材"):
        parse_anims(text, ["boss"])


def test_parse_notes():
    assert parse_notes("ram: 改成貓\nbg：更暗\n", ["ram", "bg"]) == {"ram": "改成貓", "bg": "更暗"}
    with pytest.raises(ValueError):
        parse_notes("\n", ["ram"])
    with pytest.raises(ValueError, match="cat"):
        parse_notes("cat: x\n", ["ram"])


def test_fit_asset_trims_and_caps(tmp_path):
    src = tmp_path / "a.png"
    im = Image.new("RGBA", (400, 400), (0, 0, 0, 0))
    for x in range(100, 300):
        for y in range(50, 350):
            im.putpixel((x, y), (255, 0, 0, 255))
    im.save(src)
    assert is_transparent(src)
    assert fit_asset(src, tmp_path / "o.png", (20, 30), 2.0) == (40, 60)   # 裁成 200×300 再縮到 2 倍上限
    assert fit_asset(src, tmp_path / "o2.png", (500, 500), 2.0) == (200, 300)  # 不放大


def test_fit_texture_is_seamless(tmp_path):
    src = tmp_path / "t.png"
    im = Image.new("RGB", (300, 200))
    im.putdata([(x % 256, y % 256, 80) for y in range(200) for x in range(300)])   # 對邊顏色差很多
    im.save(src)
    assert fit_texture(src, tmp_path / "o.png", (40, 40), 2.0) == (80, 80)   # 中央裁成正方形再縮到 2 倍
    raw = make_seamless(Image.open(src).crop((50, 0, 250, 200)))
    diff = lambda a, b: sum(abs(p - q) for p, q in zip(a, b))
    for i in range(0, 200, 20):   # 每條邊的像素跟對邊相近, 拼起來沒有接縫
        assert diff(raw.getpixel((0, i)), raw.getpixel((199, i))) < 40
        assert diff(raw.getpixel((i, 0)), raw.getpixel((i, 199))) < 40


def test_fit_sheet_keeps_frames(tmp_path):
    src = tmp_path / "s.png"
    Image.new("RGBA", (1030, 200), (0, 0, 0, 0)).save(src)
    fw, fh = fit_sheet(src, tmp_path / "o.png", 5, 40)
    assert fh == 80 and Image.open(tmp_path / "o.png").width == fw * 5


def test_fit_sheet_keeps_content_resolution(tmp_path):
    """每格留白多時不能照格高縮: 角色內容要保留遊戲尺寸 × 2(否則遊戲裡放大就糊)。"""
    src = tmp_path / "s.png"
    im = Image.new("RGBA", (1200, 400), (0, 0, 0, 0))
    for i in range(6):
        im.paste((200, 100, 50, 255), (i * 200 + 70, 250, i * 200 + 130, 330))   # 每格 60×80 的角色
    im.save(src)
    fw, fh = fit_sheet(src, tmp_path / "o.png", 6, 32, 48)   # 遊戲畫 48×32: 寬要 ≥ 96, 已超過原圖, 不縮
    assert (fw, fh) == (200, 400)


def test_manifest_js(tmp_path):
    set_manifest(tmp_path, "hero", {"src": "assets/hero.png", "w": 40, "h": 40})
    js = (tmp_path / "manifest.js").read_text(encoding="utf-8")
    assert js.count("window.SLICE_ASSETS") == 1 and '"hero"' in js


def test_gallery_embeds_images(tmp_path):
    FakeCodex().image("x", [], tmp_path / "a.png", True, tmp_path)
    FakeCodex().image("x", [], tmp_path / "b.png", False, tmp_path)
    out = build_gallery(tmp_path / "p.html", "標題", "說明", [{"title": "s", "items": [
        {"label": "A", "images": [(tmp_path / "a.png", "透明"), (tmp_path / "b.png", "")]},
        {"label": "B", "sheet": {"path": tmp_path / "a.png", "frames": 4}}]}])
    html = out.read_text(encoding="utf-8")
    assert "data:image/webp;base64" in html and "放大" in html and "data:image/jpeg;base64" in html and "--n:4" in html


class SliceLab(Lab):
    def __init__(self, tmp_path, runner, codex=None):
        super().__init__(tmp_path, runner)
        self.codex = codex or FakeCodex()

    def _graph(self, conn):
        return build_graph(Deps(self.runner, NodeChecker(), FakeRenderer(), self.codex), SqliteSaver(conn))

    def write(self, name, text):
        p = self.project / "slice" / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8")
        return str(p)

    def to_polish(self):
        self.start()
        self.resume(choice="next", feedback=self.feedback("explore-1"))
        self.resume(choice="next", feedback=self.feedback("deepen-1"))
        self.resume(choice="confirm")
        snap, err = self.resume(choice="pick", feedback=self.visual_pick())
        assert err is None and interrupt_of(snap)["stage"] == "polish"


def outs(codex, prefix):
    return [n for n, *_ in codex.calls if n.startswith(prefix)]


def test_slice_full_flow(tmp_path):
    lab = SliceLab(tmp_path, FakeRunner())
    lab.to_polish()
    sd = lab.project / "slice"
    snap, err = lab.resume(choice="slice", feedback=str(lab.project / "polish" / "game" / "spec.md"))
    v = interrupt_of(snap)
    assert err is None and v["kind"] == "waiting_slice_mockup" and Path(v["options_page"]).exists()
    assert (sd / "game" / "game" / "index.html").exists() and (sd / "shots" / "level.png").exists()
    assert len(outs(lab.codex, "A-") + outs(lab.codex, "B-") + outs(lab.codex, "C-")) == 6
    assert snap.values["stage"] == "slice" and snap.values["round_dir"] == "slice"

    # 重做示意圖: 帶意見重擬 prompt
    snap, err = lab.resume(choice="redo", feedback=lab.write("pick-mockup.md", "mockup: 更暗\n"))
    assert err is None and interrupt_of(snap)["kind"] == "waiting_slice_mockup" and count(lab.runner, "slice-mockup") == 2
    snap, err = lab.resume(choice="pick", feedback=lab.write("pick-mockup.md", "mockup: B\n"))
    v = interrupt_of(snap)
    assert err is None and v["kind"] == "waiting_slice_elements"
    assert (sd / "mockup" / "current-level.png").read_bytes() == (sd / "mockup" / "B-level.png").read_bytes()
    assert (sd / "elements" / "hero.png").exists() and is_transparent(sd / "elements" / "hero.png")
    assert not is_transparent(sd / "elements" / "bg-level.png")

    # 換元素: 出方案(含每個方案換完的整個畫面)→ 重做 → 挑 → 新示意圖直接用挑中方案的整體預覽
    snap, err = lab.resume(choice="replace", feedback=lab.write("replace.md", "hero: 改成貓\n"))
    assert err is None and interrupt_of(snap)["kind"] == "waiting_slice_element_pick"
    previews = sorted(p.name for p in (sd / "replace").glob("preview-*.png"))
    assert previews == [f"preview-{i}-{c}.png" for i in "ABC" for c in ("level", "map")]   # hero 在兩個場景
    snap, err = lab.resume(choice="redo", feedback=lab.write("pick-el.md", "hero: 更圓\n"))
    assert err is None and count(lab.runner, "slice-replace") == 2
    assert snap.values["slice_pending"] == {"hero": "更圓"}
    assert len([n for n in outs(lab.codex, "preview-")]) == 12   # 重做時整體預覽跟著重產
    snap, err = lab.resume(choice="pick", feedback=lab.write("pick-el.md", "hero: C\n"))
    assert err is None and interrupt_of(snap)["kind"] == "waiting_slice_elements"
    assert outs(lab.codex, "edit1-") == []   # 單一方案: 不再另外合成
    assert (sd / "mockup" / "current-map.png").read_bytes() == (sd / "replace" / "preview-C-map.png").read_bytes()
    assert (sd / "elements" / "history" / "hero-1.png").exists()
    assert (sd / "elements" / "hero.png").read_bytes() == (sd / "replace" / "hero-C.png").read_bytes()

    # HUD: 兩個 codex 方案 + 一個程式畫
    snap, err = lab.resume(choice="confirm")
    assert err is None and interrupt_of(snap)["kind"] == "waiting_slice_hud"
    assert sorted(outs(lab.codex, "hud-")) == ["hud-A-level.png", "hud-C-level.png"]
    assert (sd / "hud" / "hud-B-level.png").exists()
    snap, err = lab.resume(choice="pick", feedback=lab.write("pick-hud.md", "hud: B\n"))
    v = interrupt_of(snap)
    assert err is None and v["kind"] == "waiting_slice_assets" and v["batch"] == 1
    page = Path(v["options_page"]).read_text(encoding="utf-8")   # 清單頁: 使用者看得到每項的多 / 單
    assert "ground-forest" in page and "張要生的圖" in page

    # 美術把批次當製作順序(填 2)→ 確認時擋下, 改回目前批次才放行
    md = sd / "assets.md"
    good = md.read_text(encoding="utf-8")
    md.write_text(good.replace("說明: stone\n方案: 單\n批次: 1", "說明: stone\n方案: 單\n批次: 2"), encoding="utf-8")
    snap, err = lab.resume(choice="confirm")
    assert err and "批次" in str(err) and "stone" in str(err)
    md.write_text(good, encoding="utf-8")

    # 素材: 只有「多」的 hero 要挑; 其他直接定案
    snap, err = lab.resume(choice="confirm")
    assert err is None and interrupt_of(snap)["kind"] == "waiting_slice_asset_pick"
    # 依據 hero 的跳躍姿勢還沒產: 要等 hero 挑定
    assert sorted(p.name for p in (sd / "assets" / "options").glob("hero-*")) == ["hero-A.png", "hero-B.png", "hero-C.png"]
    hero_call = [c for c in lab.codex.calls if c[0] == "hero-A.png"][-1]
    assert hero_call[1][-1] == "hero.png"   # 參考圖: 拆出來的元素
    snap, err = lab.resume(choice="pick", feedback=lab.write("pick-assets.md", "hero: B\n"))
    v = interrupt_of(snap)
    assert err is None and v["kind"] == "waiting_feedback" and v["slice_step"] == "assets"
    jump_call = [c for c in lab.codex.calls if c[0] == "hero-jump-from-hero-B.png"][-1]
    assert jump_call[1][-1] == "hero-B.png"   # 參考圖最後一張: 挑中的代表狀態
    assets = sd / "game" / "game" / "assets"
    assert {p.name for p in assets.glob("*.png")} == {"hero.png", "hero-jump.png", "bg-level.png", "stone.png", "ground-forest.png"}
    assert "assets/manifest.js" in (sd / "game" / "game" / "index.html").read_text(encoding="utf-8")
    assert Image.open(assets / "hero.png").width <= 80   # 縮到遊戲尺寸 2 倍內

    # 試玩後重產單一素材, 不經 RD
    rd_before = count(lab.runner, "slice-rd")
    snap, err = lab.resume(choice="adjust", feedback=lab.write("adjust.md", "stone: 照 hero 的畫風重畫, 更亮\n"))
    assert err is None and interrupt_of(snap)["slice_step"] == "assets"
    assert (sd / "adjust" / "1" / "stone.png").exists() and count(lab.runner, "slice-rd") == rd_before
    stone_call = [c for c in lab.codex.calls if c[0] == "stone.png"][-1]
    assert stone_call[1][:2] == ["hero.png", "stone.png"]   # 意見點名的素材排最前面當參考圖

    # 動態
    snap, err = lab.resume(choice="next", feedback=str(sd / "game" / "spec.md"))
    v = interrupt_of(snap)
    assert err is None and v["kind"] == "waiting_slice_anims" and "hero-run" in Path(v["options_page"]).read_text(encoding="utf-8")
    snap, err = lab.resume(choice="confirm")
    assert err is None and interrupt_of(snap)["kind"] == "waiting_slice_anim_pick"
    snap, err = lab.resume(choice="confirm")   # 序列圖只生一個方案, 全部採用
    v = interrupt_of(snap)
    assert err is None and v["kind"] == "waiting_feedback" and v["slice_step"] == "anim"
    manifest = json.loads((assets / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["hero-run"]["frames"] == 4 and manifest["hero-run"]["fw"] * 4 == Image.open(assets / "hero-run.png").width
    assert {k for k, _, _ in lab.runner.calls if k == "slice-rd"} and count(lab.runner, "slice-rd") == 2

    # 加內容: 設計 → 新素材確認(全是單, 不停)→ 動態確認 → 挑 → RD → 試玩
    snap, err = lab.resume(choice="content", feedback=lab.write("content.md", "加一種寶石\n"))
    v = interrupt_of(snap)
    assert err is None and v["kind"] == "waiting_slice_assets" and v["batch"] == 2
    assert "gem2" in Path(v["options_page"]).read_text(encoding="utf-8")   # 加內容直接跳到確認, 清單頁也要有
    snap, err = lab.resume(choice="confirm")
    assert err is None and interrupt_of(snap)["kind"] == "waiting_slice_anims"
    assert (assets / "gem2.png").exists()
    snap, err = lab.resume(choice="confirm")
    assert err is None and interrupt_of(snap)["kind"] == "waiting_slice_anim_pick"
    snap, err = lab.resume(choice="pick", feedback=lab.write("pick-anims2.md", "gem2-spin: A\n"))
    v = interrupt_of(snap)
    assert err is None and v["slice_step"] == "content" and (assets / "gem2-spin.png").exists()
    assert count(lab.runner, "slice-anims") == 1   # 加內容的動態由設計追加, 不再叫美術列清單
    snap, err = lab.resume(choice="end", feedback=str(sd / "game" / "spec.md"))
    assert err is None and snap.next == ()
    assert count(lab.runner, "review") == 2   # 探索、深掘各一次; 進垂直切片與垂直切片內都不跑檢討假設


def test_slice_resume_skips_done_images(tmp_path):
    lab = SliceLab(tmp_path, FakeRunner(), FakeCodex(fail_once={"B-map.png"}))
    lab.to_polish()
    snap, err = lab.resume(choice="slice", feedback=str(lab.project / "polish" / "game" / "spec.md"))
    assert err is not None and "B-map.png" in str(err)
    n = len(lab.codex.calls)
    snap, err = lab.call(None)
    assert err is None and interrupt_of(snap)["kind"] == "waiting_slice_mockup"
    assert len(lab.codex.calls) == n + 1   # 只補產當掉的那張


def test_slice_release_uses_slice_game(tmp_path):
    lab = SliceLab(tmp_path, FakeRunner(touch="keys"))
    lab.to_polish()
    lab.resume(choice="slice", feedback=str(lab.project / "polish" / "game" / "spec.md"))
    lab.resume(choice="pick", feedback=lab.write("p.md", "mockup: A\n"))
    lab.resume(choice="confirm")
    lab.resume(choice="pick", feedback=lab.write("h.md", "hud: A\n"))
    lab.resume(choice="confirm")
    lab.resume(choice="pick", feedback=lab.write("a.md", "hero: A\n"))
    lab.resume(choice="next", feedback=str(lab.project / "slice" / "game" / "spec.md"))
    lab.resume(choice="confirm")
    snap, err = lab.resume(choice="pick", feedback=lab.write("n.md", "hero-run: A\n"))
    info = lab.project / "slice" / "release-info.md"
    info.write_text("標籤: 橫向＋放置\n玩法: 打怪蒐素材\n代號: test-game\n介紹: 一款打怪收集素材後修路越跑越快的橫向動作放置遊戲。\n",
                    encoding="utf-8")
    snap, err = lab.resume(choice="release", feedback=str(info))
    assert err is None and interrupt_of(snap)["kind"] == "waiting_release_pick"
    assert (lab.project / "release" / "game" / "assets" / "hero.png").exists()
    art_ctx = [c for c in lab.runner.calls if c[0] == "release-art"]
    assert art_ctx


def test_slice_commit_messages():
    from lab.cli import commit_message
    s = {"stage": "slice", "rounds": {"slice": 1}, "round_dir": "slice"}
    p = {"stage": "polish", "rounds": {"polish": 2}, "round_dir": "polish"}
    msg = lambda b, a, st, ch, k=None: commit_message(Path("WebGame_X"), b, a, st, ch, k)
    assert msg(p, s, "waiting_slice_mockup", "slice", "waiting_feedback") == "[feat] [WebGame_X] 垂直切片產出示意圖方案"
    assert msg(s, s, "waiting_slice_elements", "pick", "waiting_slice_mockup") == "[feat] [WebGame_X] 垂直切片定案示意圖並拆出元素"
    assert msg(s, {**s, "slice_step": "assets"}, "waiting_feedback", "pick", "waiting_slice_asset_pick") \
        == "[feat] [WebGame_X] 垂直切片換上新素材"
    assert msg(s, s, "waiting_feedback", "adjust", "waiting_feedback") == "[feat] [WebGame_X] 垂直切片依試玩回饋重產素材"
    assert "發布" in msg(s, s, "waiting_release_pick", "release", "waiting_feedback")
    assert "修正" in msg(s, s, "waiting_feedback", "fix", "waiting_feedback")
    assert "垂直切片" not in msg(p, p, "waiting_feedback", "continue", "waiting_feedback")


def _rl(p5, p7):
    return {"primary": {"used_percent": p5, "window_minutes": 300, "resets_at": 1796589998},
            "secondary": {"used_percent": p7, "window_minutes": 10080, "resets_at": 1796915411}}


def test_over_limit_either_window():
    from lab.codex import over_limit
    assert over_limit(_rl(50, 80)) is None
    assert over_limit(None) is None
    assert "5 小時" in over_limit(_rl(90, 10))
    assert "7 天" in over_limit(_rl(10, 95))


def test_read_usage_from_latest_session(tmp_path):
    import datetime
    from lab.codex import read_usage
    d = datetime.date.today()
    day = tmp_path / f"{d:%Y}" / f"{d:%m}" / f"{d:%d}"
    day.mkdir(parents=True)
    (day / "a.jsonl").write_text(json.dumps({"type": "event_msg", "payload": {"rate_limits": _rl(42, 7)}}) + "\n",
                                 encoding="utf-8")
    assert read_usage(tmp_path)["primary"]["used_percent"] == 42
    assert read_usage(tmp_path / "none") is None


def test_run_jobs_stops_at_quota(tmp_path, monkeypatch):
    from lab.codex import CodexError, run_jobs
    monkeypatch.setenv("LAB_CODEX_PARALLEL", "1")
    seen = []

    def usage():   # 第二張開始前達 91%
        seen.append(1)
        return _rl(91 if len(seen) >= 2 else 10, 10)

    codex = FakeCodex(usage=usage)
    jobs = [{"prompt": "x", "out": str(tmp_path / f"{i}.png"), "transparent": True} for i in range(4)]
    with pytest.raises(CodexError, match="額度保護.*還有 3 張"):
        run_jobs(codex, jobs, tmp_path / "logs")
    assert len(codex.calls) == 1


def test_is_transparent_allows_edge_touching_tiles(tmp_path):
    im = Image.new("RGBA", (40, 40), (0, 0, 0, 0))
    for x in range(40):
        for y in range(12):
            im.putpixel((x, y), (200, 120, 40, 255))   # 橋面貼齊上緣, 碰到上面兩角
    im.save(tmp_path / "plank.png")
    assert is_transparent(tmp_path / "plank.png")
    Image.new("RGBA", (40, 40), (255, 255, 255, 255)).save(tmp_path / "white.png")
    assert not is_transparent(tmp_path / "white.png")


def test_wrapper_forbids_resizing():
    from lab.codex import wrap_prompt
    assert "do NOT resize" in wrap_prompt("x", [], Path("o.png"), True)


def test_gallery_sheet_not_cropped(tmp_path):
    """序列圖內嵌時不裁透明邊: 裁了整條變窄, 除以影格數後每格切點會跑掉。"""
    import base64
    import io
    import re
    im = Image.new("RGBA", (400, 100), (0, 0, 0, 0))
    im.paste((255, 0, 0, 255), (30, 20, 370, 80))
    im.save(tmp_path / "s.png")
    out = tmp_path / "p.html"
    build_gallery(out, "t", "n", [{"title": "x", "items": [{"label": "A", "sheet": {"path": tmp_path / "s.png", "frames": 4}}]}])
    uri = re.search(r"url\('data:image/\w+;base64,([^']+)'\)", out.read_text(encoding="utf-8")).group(1)
    assert Image.open(io.BytesIO(base64.b64decode(uri))).size == (400, 100)
    assert "steps(var(--n)" in out.read_text(encoding="utf-8")   # CSS 動畫切格, 不靠會被 iframe 限速的計時器
