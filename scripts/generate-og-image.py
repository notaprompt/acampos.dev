#!/usr/bin/env python3
"""
Generate a 1200x630 Open Graph card matching campos.works's live Day theme
(archival paper #ECEAE2, lapis ink #142B6F, vermilion #C9301C, pixel spotlight,
and Bayer-dithered specimen box).

Output: public/og-image.png
"""

from pathlib import Path
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "og-image.png"
SPECIMEN_STRIP = ROOT / "public" / "images" / "thumbs" / "forgeframe-96.png"

W, H = 1200, 630

# Exact Day (archival paper) theme tokens from src/styles/global.css
PAPER = (236, 234, 226)        # #ECEAE2
DEPTH_1 = (227, 224, 214)      # #E3E0D6
LAPIS = (20, 43, 111)          # #142B6F
LAPIS_HOT = (14, 33, 89)       # #0E2159
INK_70 = (41, 63, 126)         # #293F7E
INK_60 = (70, 87, 133)         # #465785
VERMILION = (201, 48, 28)      # #C9301C
RULE_SOFT = (196, 199, 206)    # ~18% lapis on paper
DOT_COL = (210, 208, 199)      # subtle drafting dot grid
HATCH_COL = (183, 188, 199)    # ~24% lapis on paper

BAYER4 = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5],
]


def load_font(paths, size):
    for p in paths:
        if Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def render_spotlight_pixel_art(scale=2):
    """Exact 112x48 pixel gallery spotlight from SpecimenSpotlight.astro."""
    sw, sh = 112, 48
    buf = np.zeros((sh, sw), dtype=np.uint8)
    C_EMPTY, C_INK, C_SPOT, C_AMB, C_BLUE, C_DIM = 0, 1, 2, 3, 4, 5

    def px(x, y, c):
        ix, iy = int(x), int(y)
        if 0 <= ix < sw and 0 <= iy < sh:
            buf[iy, ix] = c

    def hline(x0, x1, y, c):
        for x in range(min(x0, x1), max(x0, x1) + 1):
            px(x, y, c)

    def vline(x, y0, y1, c):
        for y in range(min(y0, y1), max(y0, y1) + 1):
            px(x, y, c)

    def fill_rect(x, y, w, h, c):
        for yy in range(y, y + h):
            for xx in range(x, x + w):
                px(xx, yy, c)

    def dashed_line(x0, y0, x1, y1, c, step_mod):
        ix0, iy0, ix1, iy1 = int(x0), int(y0), int(x1), int(y1)
        dx = abs(ix1 - ix0)
        sx = 1 if ix0 < ix1 else -1
        dy = -abs(iy1 - iy0)
        sy = 1 if iy0 < iy1 else -1
        err = dx + dy
        step = 0
        while True:
            if step % step_mod == 0:
                px(ix0, iy0, c)
            if ix0 == ix1 and iy0 == iy1:
                break
            e2 = 2 * err
            if e2 >= dy:
                err += dy
                ix0 += sx
            if e2 <= dx:
                err += dx
                iy0 += sy
            step += 1

    cx = 55.5
    # 1. Track rail mount flush with masthead bottom border
    hline(44, 67, 0, C_INK)
    fill_rect(50, 1, 12, 2, C_INK)
    px(52, 1, C_EMPTY)
    px(59, 1, C_EMPTY)

    # 2. Drop stem & swivel yoke
    vline(55, 3, 9, C_INK)
    vline(56, 3, 9, C_INK)
    hline(50, 61, 9, C_INK)
    vline(50, 9, 12, C_INK)
    vline(61, 9, 12, C_INK)

    # 3. Stepped gallery spotlight canister
    hline(52, 59, 11, C_INK)
    hline(51, 60, 12, C_INK)
    px(53, 12, C_EMPTY)
    px(58, 12, C_EMPTY)

    hline(49, 62, 13, C_INK)
    vline(49, 13, 16, C_INK)
    vline(62, 13, 16, C_INK)
    hline(49, 62, 16, C_INK)
    hline(51, 53, 14, C_DIM)
    hline(58, 60, 14, C_DIM)
    for lx in (51, 53, 58, 60):
        px(lx, 15, C_INK)
    px(55, 14, C_AMB)
    px(56, 14, C_AMB)

    # Pull-chain toggle switch
    vline(64, 15, 20, C_INK)
    px(64, 21, C_AMB)
    px(65, 21, C_AMB)
    px(64, 22, C_INK)
    px(65, 22, C_INK)

    # Flared baffle hood
    hline(48, 63, 17, C_INK)
    hline(47, 64, 18, C_INK)
    hline(46, 65, 19, C_INK)
    hline(45, 66, 20, C_INK)
    hline(50, 61, 18, C_EMPTY)
    hline(49, 62, 19, C_EMPTY)
    hline(48, 63, 20, C_EMPTY)
    px(49, 19, C_DIM)
    px(62, 19, C_DIM)

    # Aperture lens
    hline(51, 60, 21, C_AMB)
    hline(53, 58, 21, C_INK)

    # 4. 1-bit Bayer-dithered vermilion light cone
    for y in range(22, 48):
        t = (y - 22) / 25.0
        half_w = 10 + t * 42
        x_start = max(0, math.floor(cx - half_w))
        x_end = min(sw - 1, math.ceil(cx + half_w))
        v_fall = ((1 - t * 0.72) ** 1.35) * 0.78
        for x in range(x_start, x_end + 1):
            r = abs(x - cx) / half_w
            if r > 1:
                continue
            rad_fall = 1 - r * r * 0.88
            intensity = v_fall * rad_fall
            threshold = (BAYER4[y & 3][x & 3] + 0.5) / 16.0
            if intensity > threshold:
                core = y <= 26 and r < 0.45 and (intensity - 0.16 > threshold)
                px(x, y, C_INK if core else C_AMB)

    dashed_line(round(cx - 10), 22, round(cx - 52), 47, C_BLUE, 4)
    dashed_line(round(cx + 10), 22, round(cx + 52), 47, C_BLUE, 4)

    palette = {
        C_INK: (*LAPIS, 255),
        C_SPOT: (*VERMILION, 255),
        C_AMB: (*VERMILION, 255),
        C_BLUE: (*INK_60, 255),
        C_DIM: (165, 161, 154, 255),
    }
    rgba = np.zeros((sh, sw, 4), dtype=np.uint8)
    for code, col in palette.items():
        rgba[buf == code] = col

    img = Image.fromarray(rgba)
    return img.resize((sw * scale, sh * scale), Image.Resampling.NEAREST)


def load_specimen_frame(target_size=148):
    """Extract full frame 0 from the 12-frame ForgeFrame Bayer mask and tint vermilion."""
    strip = Image.open(SPECIMEN_STRIP).convert("RGBA")
    fh = strip.height
    fw = strip.width // 12
    frame = strip.crop((0, 0, fw, fh))
    arr = np.array(frame)
    alpha = arr[:, :, 3]
    out = np.zeros_like(arr)
    mask = alpha > 127
    out[mask] = (*VERMILION, 255)
    img = Image.fromarray(out)
    return img.resize((target_size, target_size), Image.Resampling.NEAREST)


def main():
    img = Image.new("RGB", (W, H), PAPER)
    draw = ImageDraw.Draw(img, "RGBA")

    # Fonts matching campos.works
    mono_reg = [
        "/System/Library/Fonts/Supplemental/Courier New.ttf",
        "/System/Library/Fonts/Courier.ttc",
        "/System/Library/Fonts/Menlo.ttc",
    ]
    mono_bold = [
        "/System/Library/Fonts/Supplemental/Courier New Bold.ttf",
        "/System/Library/Fonts/Menlo.ttc",
    ]
    serif_reg = [
        "/System/Library/Fonts/Supplemental/Iowan Old Style.ttc",
        "/System/Library/Fonts/Supplemental/Georgia.ttf",
        "/System/Library/Fonts/Palatino.ttc",
    ]

    f_brand = load_font(mono_bold, 19)
    f_nav = load_font(mono_reg, 15)
    f_h1 = load_font(mono_reg, 43)
    f_bio = load_font(serif_reg, 23)
    f_link = load_font(mono_reg, 15)
    f_spec_meta = load_font(mono_reg, 13)
    f_spec_title = load_font(mono_bold, 16)
    f_foot_bold = load_font(mono_bold, 14)
    f_foot = load_font(mono_reg, 13)

    # Outer editorial plate frame with generous safe margins for social crops
    fx0, fy0, fx1, fy1 = 36, 36, W - 36, H - 36

    # Subtle architectural dot field inside main body area
    mast_y = 88
    foot_y = 540
    for yy in range(mast_y + 18, foot_y - 10, 20):
        for xx in range(fx0 + 20, fx1 - 14, 20):
            draw.rectangle((xx, yy, xx + 1, yy + 1), fill=DOT_COL)

    # Outer frame border
    draw.rectangle((fx0, fy0, fx1, fy1), outline=LAPIS, width=2)

    # Masthead bar (paper ground with crisp bottom rule)
    draw.rectangle((fx0 + 2, fy0 + 2, fx1 - 2, mast_y), fill=PAPER)
    draw.line((fx0, mast_y, fx1, mast_y), fill=LAPIS, width=2)

    # Brand + vermilion chop dot
    brand_x, brand_y = 66, 52
    draw.text((brand_x, brand_y), "campos.works", font=f_brand, fill=LAPIS)
    bw = draw.textlength("campos.works", font=f_brand)
    dot_x = int(brand_x + bw + 11)
    draw.rectangle((dot_x, brand_y + 7, dot_x + 8, brand_y + 15), fill=VERMILION)

    # Right nav items
    nav_items = ["research", "work", "projects", "writing", "about"]
    nav_text = "    ".join(nav_items)
    nw = draw.textlength(nav_text, font=f_nav)
    draw.text((fx1 - 30 - nw, 55), nav_text, font=f_nav, fill=INK_60)

    # ── Left Column: Hero Thesis + Bio + Underlined Links ──
    left_x = 68
    h1_lines = [
        "I work on the gap",
        "between what systems",
        "produce and what you",
        "can actually verify.",
    ]
    y = 128
    for line in h1_lines:
        draw.text((left_x, y), line, font=f_h1, fill=LAPIS)
        y += 53

    bio_lines = [
        "Six years in banking operations. After hours I build",
        "local memory boundaries, evals, and fail-closed",
        "systems from real failure modes.",
    ]
    y = 368
    for line in bio_lines:
        draw.text((left_x, y), line, font=f_bio, fill=INK_70)
        y += 33

    # Cover links with vermilion underlines
    links = ["work and experience", "what broke", "projects", "about"]
    lx = left_x
    ly = 486
    for label in links:
        draw.text((lx, ly), label, font=f_link, fill=LAPIS)
        lw = draw.textlength(label, font=f_link)
        draw.line((lx, ly + 22, lx + lw, ly + 22), fill=VERMILION, width=2)
        lx += lw + 28

    # ── Right Column: Hanging Pixel Gallery Spotlight + Specimen Card ──
    spot_cx = 960
    spotlight = render_spotlight_pixel_art(scale=2)  # 224 x 96
    spot_x = spot_cx - spotlight.width // 2
    spot_y = mast_y  # hangs flush from masthead rail
    img.paste(spotlight, (spot_x, spot_y), spotlight)

    # Specimen card directly under the spotlight cone
    card_w = 248
    card_h = 286
    cx0 = spot_cx - card_w // 2
    cy0 = spot_y + spotlight.height
    cx1 = cx0 + card_w
    cy1 = cy0 + card_h

    # Diagonal hatched cast shadow strictly clipped to [cx0 + 8, cx1 - 8]
    hatch_w = card_w - 16
    hatch_h = 13
    hatch_img = Image.new("RGBA", (hatch_w, hatch_h), (0, 0, 0, 0))
    hdraw = ImageDraw.Draw(hatch_img)
    for hx in range(-hatch_h, hatch_w + hatch_h, 7):
        hdraw.line((hx + hatch_h, 0, hx, hatch_h), fill=(*HATCH_COL, 255), width=1)
    img.paste(hatch_img, (cx0 + 8, cy1 + 1), hatch_img)

    # Card surface with subtle directional top warm wash & bottom depth shade
    draw.rectangle((cx0, cy0, cx1, cy1), fill=PAPER)
    # Soft directional gradient bands
    for row in range(1, card_h - 1):
        t = row / float(card_h)
        if t < 0.35:
            alpha = int((1 - t / 0.35) * 95)
            draw.line((cx0 + 1, cy0 + row, cx1 - 1, cy0 + row), fill=(255, 251, 242, alpha))
        elif t > 0.65:
            alpha = int(((t - 0.65) / 0.35) * 26)
            draw.line((cx0 + 1, cy0 + row, cx1 - 1, cy0 + row), fill=(20, 43, 111, alpha))

    # Crisp bottom inset lip shadow
    draw.rectangle((cx0 + 1, cy1 - 6, cx1 - 1, cy1 - 1), fill=(20, 43, 111, 26))

    # Card borders (lapis sides/bottom, vermilion lit top edge)
    draw.rectangle((cx0, cy0, cx1, cy1), outline=LAPIS, width=2)
    draw.line((cx0, cy0, cx1, cy0), fill=VERMILION, width=2)

    # Paste full Frame 0 of ForgeFrame Bayer specimen (148x148 crisp, centered)
    if SPECIMEN_STRIP.exists():
        spec = load_specimen_frame(148)
        img.paste(spec, (spot_cx - 74, cy0 + 18), spec)

    # Specimen metadata
    draw.text((cx0 + 16, cy0 + 184), "active · ts / node", font=f_spec_meta, fill=INK_60)
    draw.text((cx0 + 16, cy0 + 206), "ForgeFrame", font=f_spec_title, fill=LAPIS_HOT)
    draw.text((cx0 + 16, cy0 + 236), "open", font=f_spec_meta, fill=LAPIS)
    ow = draw.textlength("open", font=f_spec_meta)
    draw.line((cx0 + 16, cy0 + 254, cx0 + 16 + ow, cy0 + 254), fill=LAPIS, width=1)

    # ── Bottom Colophon Strip inside Frame ──
    draw.rectangle((fx0 + 2, foot_y, fx1 - 2, fy1 - 2), fill=DEPTH_1)
    draw.line((fx0, foot_y, fx1, foot_y), fill=LAPIS, width=1)

    draw.text((68, foot_y + 18), "Alexander Campos · Virginia", font=f_foot_bold, fill=LAPIS)
    right_foot = "ForgeFrame · Cloud Backoffice · Assay · Slop Cop · Assistant Axis"
    rfw = draw.textlength(right_foot, font=f_foot)
    draw.text((fx1 - 30 - rfw, foot_y + 19), right_foot, font=f_foot, fill=INK_60)

    img.save(OUT, format="PNG", optimize=True)
    print(f"wrote {OUT} ({OUT.stat().st_size:,} bytes, {W}x{H})")


if __name__ == "__main__":
    main()
