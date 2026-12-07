"""生圖執行器: 起無頭 `codex exec`, 用它內建的 image_gen 工具產一張圖, 存到指定路徑。

小試結論(docs/2026-12-03-vertical-slice-stage-design.md): 不需要 OPENAI_API_KEY; 參考圖用 -i 附上,
prompt 走 stdin(-i 吃多個值, prompt 放在它後面會被當成圖檔路徑)。透明背景是生圖工具直接產生的真 alpha。
"""
import datetime
import json
import os
import shutil
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageChops

TIMEOUT_SEC = int(os.environ.get("LAB_CODEX_TIMEOUT", "900"))

WRAPPER = """Use your built-in image generation tool (image_gen) to create exactly ONE image. Do not draw it with code, SVG or scripts.
{refs}
{transparent}
=== IMAGE REQUEST ===
{prompt}
=== END ===

After the image is generated, copy the generated PNG file to this exact path (overwrite if it exists):
{out}
Copy the file byte-for-byte: do NOT resize, downscale, crop, re-encode or convert it, even if the request mentions an in-game size (the pipeline scales it later; a downscaled copy is ruined).
Do not create or modify any other files. Reply with the saved path only."""

TRANSPARENT = ("The output MUST have a real transparent background (alpha channel): only the subject, no backdrop, "
               "no ground, no cast shadow, no checkerboard pattern, small empty margin around the subject.")
OPAQUE = "The output is a full opaque image (no transparency)."


class CodexError(Exception):
    pass


def find_codex() -> str:
    exe = os.environ.get("LAB_CODEX") or shutil.which("codex")
    if not exe:
        raise CodexError("找不到 codex 指令(可用環境變數 LAB_CODEX 指定路徑)")
    return exe


def wrap_prompt(prompt: str, refs: list, out: Path, transparent: bool) -> str:
    ref_text = ("Attached reference images, in order: " + "; ".join(f"image {i} = {Path(r).name}" for i, r in enumerate(refs, 1))
                if refs else "No reference images.")
    return WRAPPER.format(refs=ref_text, transparent=TRANSPARENT if transparent else OPAQUE,
                          prompt=prompt.strip(), out=str(Path(out).resolve()))


def is_transparent(path: Path) -> bool:
    """至少一角透明才算: 生圖工具偶爾會畫出假棋盤格或白底(四角都不透明)。
    不要求四角都透明: 要左右拼接的素材(例 橋面貼齊上緣)本來就會碰到兩個角。"""
    im = Image.open(path)
    if im.mode not in ("RGBA", "LA", "P"):
        return False
    a = im.convert("RGBA").getchannel("A")
    w, h = a.size
    return any(a.getpixel(p) < 16 for p in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)))


def check_output(out: Path, transparent: bool) -> None:
    if not out.exists():
        raise CodexError(f"codex 沒有產出 {out.name}")
    try:
        Image.open(out).verify()
    except Exception as e:  # noqa: BLE001
        raise CodexError(f"{out.name} 不是有效的圖檔: {e}") from e
    if transparent and not is_transparent(out):
        raise CodexError(f"{out.name} 要透明背景, 但四角不是透明的")


class CodexRunner:
    def image(self, prompt: str, refs: list, out: Path, transparent: bool, logs: Path) -> None:
        out = Path(out).resolve()
        out.parent.mkdir(parents=True, exist_ok=True)
        tmp = out.with_name(out.stem + ".tmp.png")   # 先寫暫存檔: 當掉時不會留下半張圖被當成完成
        tmp.unlink(missing_ok=True)
        cmd = [find_codex(), "exec", "--skip-git-repo-check", "-s", "workspace-write", "-C", str(out.parent)]
        for r in refs:
            cmd += ["-i", str(Path(r).resolve())]
        cmd.append("-")
        text = wrap_prompt(prompt, refs, tmp, transparent)
        logs.mkdir(parents=True, exist_ok=True)
        stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        log = logs / f"{stamp}-codex-{out.parent.name}-{out.stem}.json"
        try:
            r = subprocess.run(cmd, input=text, capture_output=True, text=True, encoding="utf-8",
                               errors="replace", timeout=TIMEOUT_SEC)
        except subprocess.TimeoutExpired as e:
            raise CodexError(f"{out.name} 生圖逾時({TIMEOUT_SEC} 秒)") from e
        log.write_text(json.dumps({"cmd": cmd, "prompt": text, "returncode": r.returncode,
                                   "stdout": r.stdout[-20000:], "stderr": r.stderr[-20000:]},
                                  ensure_ascii=False, indent=1), encoding="utf-8")
        if r.returncode != 0:
            raise CodexError(f"{out.name} 生圖失敗(exit {r.returncode}), 紀錄在 {log}: {r.stderr.strip()[-600:]}")
        check_output(tmp, transparent)
        os.replace(tmp, out)


class FakeCodex:
    """測試用: 不呼叫 codex, 寫一張指定透明度的小圖。fail_once: 這些檔名第一次直接拋錯。"""

    def __init__(self, fail_once=None, size=(96, 64), usage=None):
        self.fail_once = set(fail_once or ())
        self.size = size
        self.calls = []
        self._usage = usage   # 額度: dict 或回傳 dict 的函式; None = 不設限

    def usage(self):
        return self._usage() if callable(self._usage) else self._usage

    def image(self, prompt, refs, out, transparent, logs):
        out = Path(out)
        self.calls.append((out.name, [Path(r).name for r in refs], transparent, prompt))
        if out.name in self.fail_once:
            self.fail_once.discard(out.name)
            raise CodexError(f"假的 codex 當掉: {out.name}")
        out.parent.mkdir(parents=True, exist_ok=True)
        w, h = self.size
        im = Image.new("RGBA", (w, h), (0, 0, 0, 0) if transparent else (90, 140, 200, 255))
        k = sum(out.name.encode()) % 200   # 每個檔名顏色不同: 測「換掉 / 沒換」要分得出來
        for x in range(w // 4, w * 3 // 4):
            for y in range(h // 4, h * 3 // 4):
                im.putpixel((x, y), (k, 120, 60, 255))
        im.save(out)


LIMIT_PCT = float(os.environ.get("LAB_CODEX_LIMIT", "90"))
WINDOW_NAMES = {300: "5 小時", 10080: "7 天"}


def read_usage(sessions: Path | None = None) -> dict | None:
    """從 codex 最新的 session 紀錄讀額度(`rate_limits`: primary = 5 小時、secondary = 7 天)。
    回傳 {"primary": {...}, "secondary": {...}}; 讀不到回 None(不擋生圖)。"""
    root = sessions or Path.home() / ".codex" / "sessions"
    today = datetime.date.today()
    files = []
    for d in (today, today - datetime.timedelta(days=1)):
        files += (root / f"{d:%Y}" / f"{d:%m}" / f"{d:%d}").glob("*.jsonl")
    for f in sorted(files, key=lambda p: p.stat().st_mtime, reverse=True)[:5]:
        try:
            lines = f.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            continue
        for line in reversed(lines):
            if '"rate_limits"' not in line:
                continue
            try:
                rl = (json.loads(line).get("payload") or {}).get("rate_limits") or {}
            except ValueError:
                continue
            if rl.get("primary") or rl.get("secondary"):
                return rl
    return None


def over_limit(usage: dict | None, limit: float = LIMIT_PCT) -> str | None:
    """任一額度窗口 >= limit% 時回傳說明(含重置時間), 否則 None。"""
    for key in ("primary", "secondary"):
        w = (usage or {}).get(key) or {}
        pct = w.get("used_percent")
        if pct is None or pct < limit:
            continue
        name = WINDOW_NAMES.get(w.get("window_minutes"), f"{w.get('window_minutes')} 分鐘")
        reset = (datetime.datetime.fromtimestamp(w["resets_at"]).strftime("%m/%d %H:%M")
                 if w.get("resets_at") else "未知")
        return f"codex {name}額度已用 {pct:g}%(上限設 {limit:g}%), {reset} 重置"
    return None


def run_jobs(codex, jobs: list[dict], logs: Path) -> None:
    """jobs: [{"prompt", "refs", "out", "transparent"}]; 已存在的輸出跳過(中斷接續不重產)。
    LAB_CODEX_PARALLEL 張同時跑; 某張失敗時其他照樣跑完, 最後才報第一個錯。
    每張開始前查 codex 額度, 5 小時或 7 天任一達 LAB_CODEX_LIMIT%(預設 90)就不再開新的, 跑完手上的後報錯停下。"""
    todo = [j for j in jobs if not Path(j["out"]).exists()]
    if not todo:
        return
    workers = max(1, int(os.environ.get("LAB_CODEX_PARALLEL", "3") or 1))
    usage = getattr(codex, "usage", read_usage)
    stop = []

    def one(j):
        if stop:
            return
        why = over_limit(usage())
        if why:
            stop.append(why)
            return
        codex.image(j["prompt"], j.get("refs") or [], Path(j["out"]), bool(j.get("transparent")), logs)

    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = [pool.submit(one, j) for j in todo]
    errors = [f.exception() for f in futures if f.exception()]
    if stop:
        left = sum(1 for j in todo if not Path(j["out"]).exists())
        raise CodexError(f"額度保護停下: {stop[0]}; 還有 {left} 張沒產, 重置後 resume 接續")
    if errors:
        raise CodexError(f"{len(errors)} 張圖沒產出; 第一個錯誤: {errors[0]}")


def fit_asset(src: Path, dest: Path, size: tuple[int, int] | None, scale: float = 2.0) -> tuple[int, int]:
    """素材定案: 透明圖裁掉透明邊, 等比縮到不超過遊戲尺寸 × scale(不放大)。回傳輸出尺寸。"""
    im = Image.open(src).convert("RGBA")
    bbox = im.getchannel("A").getbbox()
    if bbox and bbox != (0, 0, *im.size):
        im = im.crop(bbox)
    if size:
        limit = (max(1, int(size[0] * scale)), max(1, int(size[1] * scale)))
        k = min(limit[0] / im.width, limit[1] / im.height, 1.0)
        if k < 1.0:
            im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
    dest.parent.mkdir(parents=True, exist_ok=True)
    im.save(dest, optimize=True)
    return im.size


def _ramp(n: int) -> list[int]:
    """0(兩端)→ 255(中間)的三角形權重, 長度 n。"""
    half = max(1, (n - 1) / 2)
    return [round(255 * (1 - abs(i - half) / half)) for i in range(n)]


def make_seamless(im: Image.Image) -> Image.Image:
    """四邊可無縫拼接: 每個軸把圖捲半圈, 邊緣用捲過的圖(接縫在邊上是連續的)、中間用原圖(蓋掉捲過的接縫), 漸變混合。"""
    im = im.convert("RGB")
    w, h = im.size
    col = Image.new("L", (w, 1)); col.putdata(_ramp(w))
    im = Image.composite(im, ImageChops.offset(im, w // 2, 0), col.resize((w, h)))
    row = Image.new("L", (1, h)); row.putdata(_ramp(h))
    return Image.composite(im, ImageChops.offset(im, 0, h // 2), row.resize((w, h)))


def fit_texture(src: Path, dest: Path, size: tuple[int, int], scale: float = 2.0) -> tuple[int, int]:
    """紋理素材定案: 中央裁成素材的長寬比 → 做成四邊無縫 → 縮到遊戲尺寸 × scale。回傳輸出尺寸。"""
    im = Image.open(src).convert("RGB")
    k = min(im.width / size[0], im.height / size[1])
    cw, ch = round(size[0] * k), round(size[1] * k)
    l, t = (im.width - cw) // 2, (im.height - ch) // 2
    im = make_seamless(im.crop((l, t, l + cw, t + ch)))
    out = (max(1, round(size[0] * scale)), max(1, round(size[1] * scale)))
    if out[0] < im.width:
        im = im.resize(out, Image.LANCZOS)
    dest.parent.mkdir(parents=True, exist_ok=True)
    im.save(dest, optimize=True)
    return im.size


def fit_slice_asset(asset: dict, src: Path, dest: Path) -> tuple[int, int]:
    """依素材類型定案: 紋理做成無縫, 透明圖裁邊後上限 2 倍, 不透明圖上限 1 倍。"""
    if asset["kind"] == "紋理":
        return fit_texture(src, dest, asset["size"])
    return fit_asset(src, dest, asset["size"], 2.0 if asset["transparent"] else 1.0)
