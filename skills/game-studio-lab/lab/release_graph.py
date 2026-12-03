"""發布子圖: 遊戲複本 → 素材資訊 → 美術方案 → 輸出 PNG + 選擇頁 → 等使用者挑選 → 定版。

已經發布過(release/assets 留有上次定版的圖示 / 橫幅 / 圖樣)時預設沿用, 素材資訊後直接定版, 不出方案;
發布資訊檔寫「素材: 重做」才重新出方案讓使用者挑。

打磨停點選 release 時掛在主圖底下跑; 非 lab 專案(例: 捕泡手)由 `lab release` 指令單獨編譯。
只有 pick 會停下來等人(interrupt)。
"""
import json
import shutil
from pathlib import Path
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt

from lab.graph import LabError
from lab.loader import add_loader
from lab.release import (ICON, ICON_IDS, MAX_FILE_MB, BANNER, PATTERN, COLOR_IDS, aspect_ratio, pattern_problems, build_options_page,
                         parse_release_info, parse_release_pick, png_size, previous_assets, prune_release_game, site_rule_warnings,
                         touch_mode, write_asset_info,
                         write_site_info)
from lab.renderer import ChromeRenderer


class ReleaseState(TypedDict, total=False):
    project: str
    round_dir: str
    feedback: str        # 發布資訊檔(標籤 / 玩法 / 代號 / 介紹)
    standalone: bool     # True: 非 lab 專案, 遊戲在 <project>/game/
    pick: dict           # 使用者挑的方案 {"icon", "color", "banner"}, 或沿用上次 {"reuse": True}
    release_warnings: list


class ReleaseOutput(TypedDict):
    release_warnings: list


OPTION_PAGES = ([f"icon-{i.lower()}" for i in ICON_IDS] + [f"banner-{i.lower()}" for i in ICON_IDS]
                + [f"pattern-{i}" for i in COLOR_IDS])  # 色帶圖樣跟主色一組, 挑主色就連圖樣一起定


def build_release_graph(deps, checkpointer=None):
    renderer = getattr(deps, "renderer", None) or ChromeRenderer()

    def paths(s):
        project = Path(s["project"])
        src = project if s.get("standalone") else project / s["round_dir"] / "game"
        return project, src, project / "release"

    def ctx(s) -> dict:
        project, src, release = paths(s)
        info = parse_release_info(Path(s["feedback"]).read_text(encoding="utf-8"))
        logs = project / "telemetry.md" if s.get("standalone") else project / "polish" / "logs"
        # 垂直切片的遊戲已換成生圖素材: 發布圖示 / 橫幅改用這些圖排版(見 prompts/release-art.md)
        slice_note = (f"這款遊戲已做過垂直切片, 美術是生圖素材: `{release}/game/assets/`(清單 manifest.js)與定案示意圖 "
                      f"`{project}/slice/mockup/current-*.png`。繪製頁**改用這些圖排版**(用 `new Image()` 以相對路徑載入, "
                      "例 `../game/assets/<代號>.png`、`../../slice/mockup/current-<場景>.png`, 全部 onload 後才畫), "
                      "不要用 art.js 的程式畫法重畫角色。"
                      if s.get("round_dir") == "slice" else "無(照下方規則用 art.js 畫)")
        return {"project": str(project), "stage": "release", "release_dir": str(release), "src_dir": str(src),
                "logs": str(logs), "slice_note": slice_note, **info}

    def game(s: ReleaseState):
        project, src, release = paths(s)
        if (release / "game").exists():
            shutil.rmtree(release / "game")
        release.mkdir(parents=True, exist_ok=True)
        (release / "options" / "redo-notes.md").unlink(missing_ok=True)  # 上一次發布的重做意見不沿用
        shutil.copytree(src / "game", release / "game")
        if (src / "interface.json").exists():
            shutil.copyfile(src / "interface.json", release / "interface.json")
        deps.runner.run("release-game", ctx(s))
        prune_release_game(release / "game")
        if touch_mode(release / "game") is None:
            raise LabError("網站版遊戲沒有觸控層: release/game/touch.js 不存在、index.html 沒載入它, 或 CONFIG.mode 不是 keys / mouse / none")
        targets = [release / "game"] + ([] if s.get("standalone") else [src / "game"])
        for t in targets:
            result = deps.checker.check(t, "polish")
            if not result["ok"]:
                raise LabError(f"{t.relative_to(project)} 發布修改後接合腳本不過: {result['errors']}")
        return {"release_warnings": []}

    def info(s: ReleaseState):
        _, _, release = paths(s)
        (release / "options").mkdir(parents=True, exist_ok=True)
        out = release / "options" / "info.json"
        out.unlink(missing_ok=True)
        c = ctx(s)
        if c.get("time"):   # 發布資訊檔有寫時長就照用, 不跑重估
            out.write_text(json.dumps({"time": c["time"], "time_estimated": False}, ensure_ascii=False), encoding="utf-8")
        else:
            deps.runner.run("release-info", c)
        if not out.exists():
            raise LabError("素材資訊節點沒有寫出 release/options/info.json")
        data = json.loads(out.read_text(encoding="utf-8"))
        iface_path = release / "interface.json"
        iface = json.loads(iface_path.read_text(encoding="utf-8")) if iface_path.exists() else {}
        ratio, is_site, mobile_ratio = aspect_ratio(iface)
        data.update({k: c[k] for k in ("tag", "pitch", "name", "code", "intro")})
        # touch: 網站版有沒有觸控操作(直式遊戲 mode 是 none); 網站要求每款都能在手機玩, 沒有就在定版時提醒
        data.update({"ratio": ratio, "ratio_site": is_site, "mobile_ratio": mobile_ratio,
                     "touch": touch_mode(release / "game") in ("keys", "mouse")})
        out.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        if not c["redo_art"] and previous_assets(release):
            return Command(goto="finalize", update={"pick": {"reuse": True}})
        return Command(goto="art")

    def art(s: ReleaseState):
        _, _, release = paths(s)
        opts = release / "options"
        for p in [*opts.glob("icon-*"), *opts.glob("banner-*"), *opts.glob("pattern-*"), *opts.glob("share-*"), opts / "colors.json"]:
            p.unlink(missing_ok=True)
        deps.runner.run("release-art", ctx(s))
        missing = [f"{n}.html" for n in OPTION_PAGES if not (opts / f"{n}.html").exists()]
        if not (opts / "colors.json").exists():
            missing.append("colors.json")
        if missing:
            raise LabError(f"美術方案缺檔: {', '.join(missing)}")
        colors = json.loads((opts / "colors.json").read_text(encoding="utf-8"))
        if sorted(str(c.get("id")) for c in colors) != ["1", "2", "3"]:
            raise LabError(f"colors.json 應有 id 1~3 三組主色, 實際: {colors}")
        return {}

    def render(s: ReleaseState):
        _, _, release = paths(s)
        opts = release / "options"
        for n in OPTION_PAGES:
            size = ICON if n.startswith("icon") else PATTERN if n.startswith("pattern") else BANNER
            out = opts / f"{n}.png"
            renderer.render(opts / f"{n}.html", out, size)
            if png_size(out) != size:
                raise LabError(f"{n}.png 尺寸是 {png_size(out)}, 應為 {size}")
        build_options_page(release, json.loads((opts / "info.json").read_text(encoding="utf-8")),
                           json.loads((opts / "colors.json").read_text(encoding="utf-8")))
        return {}

    def pick(s: ReleaseState):
        _, _, release = paths(s)
        ans = interrupt({"kind": "waiting_release_pick",
                         "options_page": str(release / "options" / "index.html")})
        if ans["choice"] == "redo":
            return Command(goto="art")
        try:
            chosen = parse_release_pick(Path(ans["feedback"]).read_text(encoding="utf-8"))
        except ValueError as e:
            raise LabError(str(e)) from e
        return Command(goto="finalize", update={"pick": chosen})

    def finalize(s: ReleaseState):
        _, _, release = paths(s)
        opts, assets = release / "options", release / "assets"
        chosen = s["pick"]
        info_data = json.loads((opts / "info.json").read_text(encoding="utf-8"))
        if chosen.get("reuse"):   # 沿用上次定版的圖片, 只重寫兩份素材資訊(標籤、玩法、介紹、時長可能改了)
            color = previous_assets(release)
            if color is None:
                raise LabError("要沿用上次的素材, 但 release/assets 缺 icon.png / banner.png / pattern.png 或讀不到主色; 改挑方案代號")
        else:
            if assets.exists():
                shutil.rmtree(assets)
            assets.mkdir()
            shutil.copyfile(opts / f"icon-{chosen['icon'].lower()}.png", assets / "icon.png")
            shutil.copyfile(opts / f"banner-{chosen['banner'].lower()}.png", assets / "banner.png")
            shutil.copyfile(opts / f"pattern-{chosen['color']}.png", assets / "pattern.png")
            colors = json.loads((opts / "colors.json").read_text(encoding="utf-8"))
            color = next(c for c in colors if str(c["id"]) == chosen["color"])
        write_asset_info(release, info_data, color)
        write_site_info(release, info_data, color)
        try:
            add_loader(release / "game")   # 最後才加: 前面的接合檢查與觸控截圖都讀原本的 <script src>
        except (FileNotFoundError, ValueError) as e:
            raise LabError(f"網站版加載入進度條失敗: {e}; 修好 release/game/index.html 後 resume") from e
        warnings = [] if info_data.get("ratio_site") else [
            f"遊戲畫面是 {info_data.get('ratio', '未知')}, 不是網站的 16:9(寬度依裝置 1280~1680 × 720), 網站會加邊(直式要改橫式需另外討論)"]
        warnings += [f"{p.relative_to(release)} 有 {p.stat().st_size / 1024 / 1024:.1f}MB, 超過網站上限 {MAX_FILE_MB}MB"
                    for d in (release / "game", assets) for p in d.rglob("*")
                    if p.is_file() and p.stat().st_size > MAX_FILE_MB * 1024 * 1024]
        if not info_data.get("touch"):
            warnings.append("網站版沒有觸控操作, 但網站要求每款遊戲電腦與手機都能玩")
        warnings += [f"assets/pattern.png {p}" for p in pattern_problems(assets / "pattern.png", color["bg"])]
        warnings += site_rule_warnings(release / "game", info_data["code"])
        return {"release_warnings": warnings}

    g = StateGraph(ReleaseState, output_schema=ReleaseOutput)
    for name, fn in [("game", game), ("info", info), ("art", art), ("render", render), ("pick", pick),
                     ("finalize", finalize)]:
        g.add_node(name, fn, destinations=("art", "finalize") if name == "info" else None)
    g.add_edge(START, "game")
    g.add_edge("game", "info")
    g.add_edge("art", "render")
    g.add_edge("render", "pick")
    g.add_edge("finalize", END)
    return g.compile(checkpointer=checkpointer)
