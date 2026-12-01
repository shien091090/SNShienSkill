"""raw.png -> image.png: 置中裁成目標比例再縮放。像素風加 --pixel 會吸附到原生像素格。
usage: python post.py <round dir> --size 1280x720 [--pixel 640x360 --colors 32]
像素格做法 (實測過, 不要改回去): 先在原尺寸減色, 再用最近鄰取每格中心點, 最後整數倍放大。
平均法 (BOX) 縮圖會在色塊交界混出過渡色, 評審會判像素品質 4~6 分; 眾數濾波會把人物細節抹掉。"""
import argparse, sys
from PIL import Image

sys.stdout.reconfigure(encoding="utf-8"); sys.stderr.reconfigure(encoding="utf-8")

ap = argparse.ArgumentParser()
ap.add_argument("round_dir")
ap.add_argument("--size", required=True)
ap.add_argument("--pixel")
ap.add_argument("--colors", type=int, default=32)
a = ap.parse_args()
W, H = map(int, a.size.lower().split("x"))

try:
    im = Image.open(f"{a.round_dir}/raw.png").convert("RGB")
except FileNotFoundError:
    raise SystemExit(f"找不到 {a.round_dir}/raw.png: 生圖沒有成功, 看 {a.round_dir}/.gen_log.txt")
w, h = im.size
if w / h > W / H:
    tw, th = round(h * W / H), h
else:
    tw, th = w, round(w * H / W)
l, t = (w - tw) // 2, (h - th) // 2
im = im.crop((l, t, l + tw, t + th))

if a.pixel:
    pw, ph = map(int, a.pixel.lower().split("x"))
    if W % pw or H % ph or W // pw != H // ph:
        raise SystemExit(f"--size {a.size} 必須是 --pixel {a.pixel} 的同一個整數倍")
    small = im.quantize(colors=a.colors, dither=Image.Dither.NONE).convert("RGB").resize((pw, ph), Image.NEAREST)
    out = small.resize((W, H), Image.NEAREST)
else:
    out = im.resize((W, H), Image.LANCZOS)
out.save(f"{a.round_dir}/image.png")
print(f"{a.round_dir}: raw {w}x{h} -> image.png {W}x{H}" + (f" (grid {a.pixel})" if a.pixel else ""))
