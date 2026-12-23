#!/usr/bin/env python3
"""Deterministic generator for igloo's Penguin TUI project artwork WebPs and wallpaper.

Uses local Pillow + JetBrainsMono Nerd Font Mono + cwebp/img2webp (no npm deps).
Supports incremental caching via SHA-256 hashes of inputs.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "project-artwork"
BG_OUT = ROOT / "public" / "assets" / "backgrounds" / "nord_valley.webp"
PORTRAIT = ROOT / "public/assets/profile-picture.jpg"
CACHE_PATH = ROOT / "scripts" / ".artwork-cache.json"

# Exact ~/.config/ghostty/themes/penguin palette
P = {
    "bg": "#1a1b26",
    "bg_dark": "#16161e",
    "black": "#15161e",
    "panel": "#1f2335",
    "border": "#3b4261",
    "fg": "#e2e2e3",
    "muted": "#a9b1d6",
    "dim": "#565f89",
    "red": "#f7768e",
    "green": "#9ece6a",
    "yellow": "#e0af68",
    "blue": "#7aa2f7",
    "magenta": "#9d7cd8",
    "cyan": "#73daca",
    "orange": "#ff9e64",
    "br_magenta": "#bb9af7",
    "br_cyan": "#89ddff",
    "sel_bg": "#41a6b5",
    "white": "#ffffff",
}

W, H = 640, 360
FRAME_COUNT = 8


def find_font(bold: bool = False) -> str | None:
    env_key = "IGLOO_FONT_BOLD" if bold else "IGLOO_FONT_REGULAR"
    env_path = os.environ.get(env_key)
    if env_path and os.path.exists(env_path):
        return env_path

    candidates = (
        [
            # macOS
            "/Library/Fonts/JetBrainsMonoNerdFontMono-Bold.ttf",
            "/Library/Fonts/JetBrainsMonoNLNerdFontMono-Bold.ttf",
            "/System/Library/Fonts/Menlo.ttc",
            # Linux
            "/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Bold.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf",
            "/usr/share/fonts/truetype/noto/NotoSansMono-Bold.ttf",
            "/usr/share/fonts/TTF/JetBrainsMono-Bold.ttf",
            "/usr/share/fonts/TTF/DejaVuSansMono-Bold.ttf",
        ]
        if bold
        else [
            # macOS
            "/Library/Fonts/JetBrainsMonoNerdFontMono-Regular.ttf",
            "/Library/Fonts/JetBrainsMonoNLNerdFontMono-Regular.ttf",
            "/System/Library/Fonts/Menlo.ttc",
            # Linux
            "/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Regular.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf",
            "/usr/share/fonts/truetype/noto/NotoSansMono-Regular.ttf",
            "/usr/share/fonts/TTF/JetBrainsMono-Regular.ttf",
            "/usr/share/fonts/TTF/DejaVuSansMono.ttf",
        ]
    )
    weight = "Bold" if bold else "Regular"
    candidates.insert(0, str(Path.home() / "Library/Fonts" / f"JetBrainsMonoNerdFontMono-{weight}.ttf"))
    for c in candidates:
        if os.path.exists(c):
            return c
    return None


FONT_REG_PATH = find_font(bold=False)
FONT_BOLD_PATH = find_font(bold=True)


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    path = FONT_BOLD_PATH if bold else FONT_REG_PATH
    if not path:
        raise RuntimeError(
            "No usable monospace TrueType font found. Set IGLOO_FONT_REGULAR and IGLOO_FONT_BOLD "
            "or install JetBrainsMono / DejaVu Sans Mono / Liberation Mono."
        )
    return ImageFont.truetype(path, size * SCALE)


def hex_rgb(value: str) -> tuple[int, int, int]:
    v = value.lstrip("#")
    return int(v[0:2], 16), int(v[2:4], 16), int(v[4:6], 16)


def blend_hex(c1: str, c2: str, t: float) -> tuple[int, int, int]:
    a = hex_rgb(c1)
    b = hex_rgb(c2)
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))  # type: ignore[return-value]


# Keep layout coordinates in logical pixels and rasterize glyphs at display density.
SCALE = 3


class ArtworkDraw:
    def __init__(self, image):
        self.draw = ImageDraw.Draw(image)

    def text(self, xy, text, **kwargs):
        self.draw.text(tuple(round(v * SCALE) for v in xy), text, **kwargs)

    def textlength(self, text, **kwargs):
        return self.draw.textlength(text, **kwargs) / SCALE

    def rectangle(self, box, width=1, **kwargs):
        self.draw.rectangle([v * SCALE for v in box], width=width * SCALE, **kwargs)

    def line(self, points, width=1, **kwargs):
        self.draw.line([v * SCALE for v in points], width=width * SCALE, **kwargs)

    def ellipse(self, box, **kwargs):
        self.draw.ellipse([v * SCALE for v in box], **kwargs)


def new_canvas(title: str, active_win: str = "1:main", inactive_win: str = "2:docs", frame: int = 0) -> tuple[Image.Image, ArtworkDraw]:
    img = Image.new("RGB", (W * SCALE, H * SCALE), hex_rgb(P["bg"]))
    d = ArtworkDraw(img)

    # Outer terminal frame border
    d.rectangle([0, 0, W - 1, H - 1], outline=hex_rgb(P["border"]), width=2)

    # tmux-style top status bar
    bar_h = 24
    d.rectangle([2, 2, W - 3, bar_h], fill=hex_rgb(P["bg_dark"]))
    d.line([2, bar_h, W - 3, bar_h], fill=hex_rgb(P["border"]), width=1)

    # Blue session badge
    badge_w = 88
    d.rectangle([2, 2, badge_w, bar_h], fill=hex_rgb(P["blue"]))
    f_sm = font(12, bold=True)
    d.text((12, 6), f"> {title}", fill=hex_rgb(P["bg_dark"]), font=f_sm)

    # Window tab
    f_tab = font(11, bold=True)
    d.rectangle([badge_w + 6, 3, badge_w + 96, bar_h - 1], fill=hex_rgb(P["bg"]))
    d.text((badge_w + 14, 6), f"● {active_win}", fill=hex_rgb(P["blue"]), font=f_tab)
    d.text((badge_w + 106, 6), inactive_win, fill=hex_rgb(P["dim"]), font=font(11))

    # Right pulse dot
    dot_color = P["cyan"] if frame % 2 == 0 else P["dim"]
    d.ellipse([W - 22, 9, W - 14, 17], fill=hex_rgb(dot_color))

    # Subtle bottom lualine
    foot_y = H - 22
    d.line([2, foot_y, W - 3, foot_y], fill=hex_rgb(P["border"]), width=1)
    d.rectangle([2, foot_y + 1, 74, H - 3], fill=hex_rgb(P["blue"]))
    d.text((12, foot_y + 4), "NORMAL", fill=hex_rgb(P["bg_dark"]), font=font(11, bold=True))
    d.text((84, foot_y + 4), f"~/{title}", fill=hex_rgb(P["muted"]), font=font(11))
    d.text((W - 88, foot_y + 4), "utf-8  tui", fill=hex_rgb(P["dim"]), font=font(11))

    return img, d


def draw_pane(
    d: ArtworkDraw,
    box: tuple[int, int, int, int],
    label: str = "",
    active: bool = False,
) -> None:
    x1, y1, x2, y2 = box
    border = P["cyan"] if active else P["border"]
    d.rectangle([x1, y1, x2, y2], fill=hex_rgb(P["panel"] if active else P["bg"]), outline=hex_rgb(border), width=2 if active else 1)
    if label:
        lw = len(label) * 7 + 14
        d.rectangle([x1 + 10, y1 - 7, x1 + 10 + lw, y1 + 7], fill=hex_rgb(P["bg"]))
        d.text((x1 + 16, y1 - 6), label, fill=hex_rgb(P["cyan"] if active else P["dim"]), font=font(10, bold=active))


def render_igloo(frame: int) -> Image.Image:
    img, d = new_canvas("igloo", "1:home", "2:proj", frame)

    # Subtle drifting snow pixels in background
    snow_coords = [
        (42, 48), (118, 84), (210, 52), (310, 44), (420, 62), (518, 48),
        (588, 92), (76, 178), (566, 198), (336, 260), (144, 290), (496, 286),
    ]
    for i, (sx, sy) in enumerate(snow_coords):
        dy = (frame * 6 + i * 5) % 44
        alpha_t = 0.25 + 0.35 * ((i + frame) % 3) / 2.0
        col = blend_hex(P["bg"], P["br_cyan"], alpha_t)
        d.rectangle([sx, (sy + dy) if sy + dy < H - 30 else 36 + (sy % 20), sx + 2, (sy + dy + 2) if sy + dy < H - 30 else 38 + (sy % 20)], fill=col)

    draw_pane(d, (20, 42, W - 20, H - 36), "neofetch :: michael@igloo", active=True)

    # Match the homepage's square crop, luminance ramp and 72-column grid.
    ramp = " .:-=+*#%@"
    cols, rows = 72, 37
    with Image.open(PORTRAIT) as source:
        portrait = ImageOps.fit(ImageOps.exif_transpose(source), (720, 720)).convert("L").resize((cols, rows), Image.Resampling.BOX)
    d.rectangle([36, 62, 262, 288], fill=hex_rgb(P["bg_dark"]), outline=hex_rgb(P["cyan"]))
    glyph = font(5)
    for y in range(rows):
        line = "".join(ramp[min(9, portrait.getpixel((x, y)) * len(ramp) // 255)] for x in range(cols))
        d.text((41, 66 + y * 216 / rows), line, fill=hex_rgb(P["cyan"]), font=glyph)

    # Neofetch metadata
    ix, iy = 286, 66
    fh = font(15, bold=True)
    fm = font(12, bold=True)
    fr = font(12, bold=False)
    d.text((ix, iy), "michael@igloo", fill=hex_rgb(P["blue"]), font=fh)
    d.text((ix, iy + 22), "────────────────────────", fill=hex_rgb(P["border"]), font=fr)

    rows = [
        ("Stack", "Astro 7 · TS · Tailwind 4", P["cyan"]),
        ("Host", "Cloudflare Workers + KV", P["cyan"]),
        ("Theme", "penguin (#1a1b26 · 90%)", P["br_magenta"]),
        ("Font", "JetBrainsMono Nerd Font", P["green"]),
        ("Routes", "/ /projects /about /photos", P["yellow"]),
        ("Mode", "NORMAL · INSERT · VISUAL", P["orange"]),
    ]
    for idx, (k, v, vc) in enumerate(rows):
        ry = iy + 46 + idx * 24
        d.text((ix, ry), f"{k:<7}", fill=hex_rgb(P["orange"]), font=fm)
        d.text((ix + 64, ry), v, fill=hex_rgb(vc), font=fr)

    # Color swatches
    swatches = [P["black"], P["red"], P["green"], P["yellow"], P["blue"], P["magenta"], P["cyan"], P["orange"]]
    sy = iy + 200
    for i, c in enumerate(swatches):
        active_sw = (i == frame % len(swatches))
        offset = -2 if active_sw else 0
        d.rectangle([ix + i * 28, sy + offset, ix + i * 28 + 20, sy + 14 + offset], fill=hex_rgb(c))

    # Prompt line inside pane
    prompt_y = H - 62
    d.text((38, prompt_y), ":open igloo", fill=hex_rgb(P["fg"]), font=fr)
    if frame % 2 == 0:
        d.rectangle([126, prompt_y, 134, prompt_y + 15], fill=hex_rgb(P["orange"]))

    return img


def render_pengwm(frame: int) -> Image.Image:
    img, d = new_canvas("pengwm", "1:tile", "2:layout", frame)

    # PengWM main-vertical: a 60% main window and a stacked right column.
    gap = 8
    left, top, right, bottom = 18, 42, 344, H - 38
    split = left + round((right - left - gap) * 0.6)
    mid = (top + bottom - gap) // 2
    windows = [
        (left, top, split, bottom),
        (split + gap, top, right, mid),
        (split + gap, mid + gap, right, bottom),
    ]
    focused = frame * len(windows) // FRAME_COUNT
    for i, box in enumerate(windows):
        x1, y1, x2, y2 = box
        active = i == focused
        draw_pane(d, box, active=active)
        color = P["cyan"] if active else P["muted"]
        center = ((x1 + x2) // 2, (y1 + y2) // 2)
        d.text(center, f"{i + 1:02}", anchor="mm", font=font(26, bold=True), fill=hex_rgb(color))

    draw_pane(d, (358, 42, W - 18, 178), "pengwm :: layout")
    details = [
        ("workspace", "1", P["cyan"]),
        ("layout", "main-vertical", P["blue"]),
        ("windows", str(len(windows)), P["green"]),
        ("gap", f"{gap} px", P["orange"]),
    ]
    for i, (label, value, color) in enumerate(details):
        y = 68 + i * 24
        d.text((374, y), label, fill=hex_rgb(P["muted"]), font=font(11, bold=True))
        d.text((470, y), value, fill=hex_rgb(color), font=font(11, bold=True))

    draw_pane(d, (358, 194, W - 18, H - 38), "pengwm :: focus")
    for i in range(len(windows)):
        x = 374 + i * 80
        active = i == focused
        d.rectangle([x, 220, x + 69, 250], fill=hex_rgb(P["cyan"] if active else P["bg_dark"]))
        d.text((x + 35, 235), f"{i + 1:02}", anchor="mm", font=font(13, bold=True),
               fill=hex_rgb(P["bg_dark"] if active else P["muted"]))
    position = ("main", "upper right", "lower right")[focused]
    d.text((374, 271), f"window {focused + 1:02}  ·  {position}", fill=hex_rgb(P["fg"]), font=font(13))

    return img


def render_onotes(frame: int) -> Image.Image:
    img, d = new_canvas("onotes", "3:notes", "4:graph", frame)

    # Left file tree pane
    draw_pane(d, (18, 42, 206, H - 38), "tree :: vault", active=False)
    tree = [
        ("▾ algorithms/", P["blue"]),
        ("  ├─ bfs-dfs.md", P["muted"]),
        ("  ├─ dijkstra.md", P["muted"]),
        ("  └─ bst.md", P["cyan"]),
        ("▾ data-structs/", P["blue"]),
        ("  ├─ heap.md", P["muted"]),
        ("  └─ trie.md", P["muted"]),
        ("▸ systems/", P["dim"]),
        ("▸ math/", P["dim"]),
    ]
    ft = font(11)
    for i, (label, col) in enumerate(tree):
        y = 66 + i * 24
        if i == 3:
            d.rectangle([22, y - 3, 200, y + 17], fill=hex_rgb(P["bg_dark"]))
            d.text((26, y), "›", fill=hex_rgb(P["orange"]), font=font(11, bold=True))
        d.text((36 if i == 3 else 28, y), label, fill=hex_rgb(col), font=ft)

    # Right markdown editor pane
    draw_pane(d, (220, 42, W - 18, H - 38), "bst.md [quartz v4]", active=True)
    lines = [
        ("# Binary Search Trees", P["br_magenta"], True),
        ("", P["fg"], False),
        ("> Ordered binary tree: left < node < right", P["cyan"], False),
        ("", P["fg"], False),
        ("## Complexity", P["blue"], True),
        ("  search  O(log n) avg  |  O(n) worst", P["green"], False),
        ("  insert  O(log n) avg  |  balanced AVL", P["green"], False),
        ("", P["fg"], False),
        ("```rust", P["dim"], False),
        ("match key.cmp(&node.key) {", P["fg"], False),
        ("  Less    => search(&node.left, key),", P["yellow"], False),
        ("  Greater => search(&node.right, key),", P["yellow"], False),
        ("  Equal   => Some(&node.val),", P["cyan"], False),
        ("}", P["fg"], False),
    ]
    typed_chars = min(len("[[self-balancing-trees]]"), 4 + frame * 3)
    f_md = font(11)
    f_mdb = font(13, bold=True)
    for i, (text, col, is_b) in enumerate(lines):
        y = 60 + i * 16 + (4 if i > 0 else 0)
        d.text((236, y), text, fill=hex_rgb(col), font=f_mdb if is_b else f_md)

    link_text = "See: " + "[[self-balancing-trees]]"[:typed_chars]
    ly = H - 64
    d.text((236, ly), link_text, fill=hex_rgb(P["orange"]), font=f_md)
    if frame % 2 == 0:
        cx = 236 + len(link_text) * 7
        d.rectangle([cx, ly, cx + 7, ly + 13], fill=hex_rgb(P["orange"]))

    return img


def render_iceberg(frame: int) -> Image.Image:
    img, d = new_canvas("iceberg", "4:stats", "5:cache", frame)

    # Top pane: Contribution / commit activity graph
    draw_pane(d, (18, 42, W - 18, 198), "commits :: heatmap", active=True)
    cols, rows = 26, 7
    cell = 14
    gap = 6
    gx, gy = 48, 66
    palette = [P["bg_dark"], "#23324a", "#3a5a8c", P["blue"], P["cyan"], P["br_cyan"]]
    sweep_col = (frame * 3) % cols
    for c in range(cols):
        for r in range(rows):
            h = (c * 17 + r * 31 + 7) % 100
            lvl = 0 if h < 32 else 1 if h < 54 else 2 if h < 74 else 3 if h < 88 else 4 if h < 96 else 5
            x1 = gx + c * (cell + gap)
            y1 = gy + r * (cell + 5)
            col = P["orange"] if c == sweep_col and lvl >= 3 else palette[lvl]
            d.rectangle([x1, y1, x1 + cell, y1 + cell - 2], fill=hex_rgb(col))

    # Bottom left: language breakdown bars
    draw_pane(d, (18, 212, 344, H - 38), "languages", active=False)
    langs = [
        ("Rust", 0.44, P["orange"]),
        ("TypeScript", 0.28, P["blue"]),
        ("Python", 0.16, P["green"]),
        ("C++", 0.12, P["magenta"]),
    ]
    for i, (name, share, col) in enumerate(langs):
        y = 232 + i * 20
        d.text((32, y), f"{name:<11}", fill=hex_rgb(P["muted"]), font=font(11))
        bx1, bx2 = 122, 300
        d.rectangle([bx1, y + 3, bx2, y + 11], fill=hex_rgb(P["bg_dark"]))
        pulse = 1.0 + 0.08 * math.sin(frame * 0.8 + i)
        bw = int((bx2 - bx1) * min(1.0, share * 1.9 * pulse))
        d.rectangle([bx1, y + 3, bx1 + bw, y + 11], fill=hex_rgb(col))
        d.text((308, y), f"{int(share * 100)}%", fill=hex_rgb(P["dim"]), font=font(10))

    # Bottom right: API status log
    draw_pane(d, (358, 212, W - 18, H - 38), "edge cache", active=False)
    spin = ["|", "/", "-", "\\"][frame % 4]
    logs = [
        (f"{spin} GET /v2/commits/latest", P["cyan"]),
        ("  200 OK · s-maxage=3600", P["green"]),
        ("  KV snapshot: HIT (1ms)", P["blue"]),
        ("  history_limit=70 limit=5", P["dim"]),
    ]
    for i, (line, col) in enumerate(logs):
        d.text((374, 232 + i * 20), line, fill=hex_rgb(col), font=font(11))

    return img


def render_penguins(frame: int) -> Image.Image:
    img, d = new_canvas("penguins", "1:chat", "2:threads", frame)
    draw_pane(d, (18, 44, 622, 248), "T3 Code :: Penguins", active=True)
    for y, label, text, color in [
        (76, "you", "What changed in this branch?", "cyan"),
        (134, "assistant", "Added keyboard navigation to the thread list.", "blue"),
        (185, "checks", "cargo test   ✓ passed", "green"),
    ]:
        d.text((38, y), label, font=font(14, True), fill=hex_rgb(P[color]))
        d.text((144, y), text, font=font(15), fill=hex_rgb(P["fg"]))
    draw_pane(d, (18, 270, 622, 320), "message")
    message = "Show the diff"[:frame * 2]
    d.text((38, 285), "> " + message + "█", font=font(16), fill=hex_rgb(P["orange"]))
    return img


GENERATORS = {
    "Penguins": render_penguins,
    "igloo": render_igloo,
    "PengWM": render_pengwm,
    "ONotes": render_onotes,
    "Iceberg": render_iceberg,
}


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def load_cache() -> dict:
    if CACHE_PATH.exists():
        try:
            return json.loads(CACHE_PATH.read_text("utf-8"))
        except Exception:
            return {}
    return {}


def save_cache(cache: dict) -> None:
    CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
    CACHE_PATH.write_text(json.dumps(cache, indent=2, sort_keys=True) + "\n", "utf-8")


def encode_animated_webp(frames: list[Image.Image], out_path: Path) -> None:
    img2webp = shutil.which("img2webp")
    if img2webp:
        with tempfile.TemporaryDirectory() as tmp:
            paths = []
            for idx, frame in enumerate(frames):
                p = Path(tmp) / f"f{idx:02d}.png"
                frame.save(p, "PNG")
                paths.append(str(p))
            cmd = [img2webp, "-loop", "0", "-d", "220", "-lossless", "-m", "4"]
            cmd.extend(paths)
            cmd.extend(["-o", str(out_path)])
            subprocess.run(cmd, check=True)
            return

    # Fallback: Pillow animated WebP encoder
    frames[0].save(
        out_path,
        format="WEBP",
        save_all=True,
        append_images=frames[1:],
        duration=220,
        loop=0,
        lossless=True,
        method=4,
    )


def optimize_wallpaper(cache: dict, force: bool, check: bool, bg_src: Path | None) -> bool:
    if bg_src is None or not bg_src.exists():
        if BG_OUT.exists():
            print("[wallpaper] source not configured/present; keeping existing optimized nord_valley.webp")
            return True
        print("[wallpaper] error: nord_valley.webp missing and no --bg-src / IGLOO_BG_SRC provided", file=sys.stderr)
        return False

    src_hash = sha256_bytes(bg_src.read_bytes())
    key = sha256_bytes(f"nord_valley:{src_hash}:1920x1080:q80".encode())
    up_to_date = BG_OUT.exists() and cache.get("wallpaper") == key and not force

    if check:
        if not up_to_date:
            print("[wallpaper] stale or missing")
            return False
        return True

    if up_to_date:
        print("[wallpaper] up to date")
        return True

    BG_OUT.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(bg_src) as src:
        rgb = src.convert("RGB")
        resized = rgb.resize((1920, 1080), Image.Resampling.LANCZOS)
        cwebp = shutil.which("cwebp")
        if cwebp:
            with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tf:
                tmp_png = Path(tf.name)
            try:
                resized.save(tmp_png, "PNG")
                subprocess.run([cwebp, "-q", "80", "-m", "6", str(tmp_png), "-o", str(BG_OUT)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            finally:
                tmp_png.unlink(missing_ok=True)
        else:
            resized.save(BG_OUT, "WEBP", quality=80, method=6)

    cache["wallpaper"] = key
    print(f"[wallpaper] generated {BG_OUT.relative_to(ROOT)} ({BG_OUT.stat().st_size // 1024} KB)")
    return True


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate Penguin TUI project artwork WebPs and wallpaper.")
    parser.add_argument("--force", action="store_true", help="Regenerate all outputs ignoring cache.")
    parser.add_argument("--check", action="store_true", help="Exit non-zero if any asset is stale/missing.")
    parser.add_argument(
        "--bg-src",
        type=Path,
        default=Path(os.environ["IGLOO_BG_SRC"]) if os.environ.get("IGLOO_BG_SRC") else None,
        help="Optional source image for public/assets/backgrounds/nord_valley.webp (or set IGLOO_BG_SRC).",
    )
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    cache = load_cache()
    script_hash = sha256_bytes(Path(__file__).read_bytes())
    ok = True

    if not optimize_wallpaper(cache, args.force, args.check, args.bg_src):
        ok = False

    for name, fn in GENERATORS.items():
        static_path = OUT_DIR / f"{name}.webp"
        anim_path = OUT_DIR / f"{name}-anim.webp"
        portrait_hash = sha256_bytes(PORTRAIT.read_bytes()) if name == "igloo" else ""
        key = sha256_bytes(f"{name}:{portrait_hash}:{script_hash}:{W}x{H}:{FRAME_COUNT}".encode())
        up_to_date = static_path.exists() and anim_path.exists() and cache.get(name) == key and not args.force

        if args.check:
            if not up_to_date:
                print(f"[artwork] {name}: stale or missing")
                ok = False
            continue

        if up_to_date:
            print(f"[artwork] {name}: up to date")
            continue

        frames = [fn(i) for i in range(FRAME_COUNT)]
        frames[0].save(static_path, "WEBP", lossless=True, method=6)
        encode_animated_webp(frames, anim_path)
        cache[name] = key
        print(
            f"[artwork] {name}: generated static ({static_path.stat().st_size // 1024} KB) "
            f"+ anim ({anim_path.stat().st_size // 1024} KB)"
        )

    if not args.check:
        save_cache(cache)

    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
