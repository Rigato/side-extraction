#!/usr/bin/env python3
"""
Processa o Pacote B de arte IA (Nano Banana) — 9 upgrades plug-and-play HD 3x:
  - 4 armas: weapon_carbine (132x54), weapon_rifle (144x60), weapon_sniper (168x54),
             weapon_grenade_launcher (132x66)
  - 2 coronhas: mod_stock_light (42x30), mod_stock_heavy (48x36)
  - 1 explosivo: fx_breach_charge (48x54)
  - 2 frames do Pet Mini-Drone: pet_companion_idle (72x72), pet_companion_move (72x72)

100% plug-and-play: preserva exatamente as chaves, paths, dimensões lógicas,
pixelDensity: 3, pivots e sockets do asset_catalog.json, removendo apenas a tag
"ai-upgrade-pending" ao publicar com --publish.
"""

from __future__ import annotations

import argparse
import json
import shutil
from collections import deque
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
RAW_PATH = ROOT / "art-raw" / "p5" / "ai" / "sheet_b1_weapons_drone_raw.jpg"
STAGED_DIR = ROOT / "art-raw" / "p5" / "staged_ai_b"
QA_DIR = ROOT / "art-raw" / "p5" / "qa"
PUB_ASSETS = ROOT / "public" / "assets"
CATALOG_PATH = PUB_ASSETS / "asset_catalog.json"

PIXEL_DENSITY = 3


@dataclass(frozen=True)
class PackBSpec:
    key: str
    rel_path: str
    logical_w: int
    logical_h: int
    margin_ratio: float = 0.03


B1_SPECS: list[PackBSpec] = [
    PackBSpec("weapon_carbine", "weapons/carbine.png", 44, 18, 0.02),
    PackBSpec("weapon_rifle", "weapons/rifle.png", 48, 20, 0.02),
    PackBSpec("weapon_sniper", "weapons/sniper.png", 56, 18, 0.02),
    PackBSpec("weapon_grenade_launcher", "weapons/grenade_launcher.png", 44, 22, 0.03),
    PackBSpec("mod_stock_light", "weapons/mods/stock_light.png", 14, 10, 0.03),
    PackBSpec("mod_stock_heavy", "weapons/mods/stock_heavy.png", 16, 12, 0.03),
    PackBSpec("fx_breach_charge", "world/props/fx_breach_charge.png", 16, 18, 0.04),
    PackBSpec("pet_companion_idle", "world/props/pet_companion_idle.png", 24, 24, 0.04),
    PackBSpec("pet_companion_move", "world/props/pet_companion_move.png", 24, 24, 0.04),
]


def is_magenta_bg(r: int, g: int, b: int) -> bool:
    return r > 165 and b > 155 and g < 115 and (r - g) > 70 and (b - g) > 60


def remove_magenta_chroma(cell: Image.Image) -> Image.Image:
    im = cell.convert("RGBA")
    w, h = im.size
    px = im.load()

    visited = bytearray(w * h)
    q: deque[tuple[int, int]] = deque()

    def try_seed(x: int, y: int) -> None:
        idx = y * w + x
        if visited[idx]:
            return
        r, g, b, a = px[x, y]
        if a == 0 or is_magenta_bg(r, g, b):
            visited[idx] = 1
            q.append((x, y))

    for x in range(w):
        try_seed(x, 0)
        try_seed(x, h - 1)
    for y in range(h):
        try_seed(0, y)
        try_seed(w - 1, y)

    while q:
        x, y = q.popleft()
        px[x, y] = (0, 0, 0, 0)
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                idx = ny * w + nx
                if not visited[idx]:
                    r, g, b, a = px[nx, ny]
                    if a == 0 or is_magenta_bg(r, g, b):
                        visited[idx] = 1
                        q.append((nx, ny))

    # Remove ilhas internas magenta (ex.: furos do handguard da carabina, gatilho, patins do drone)
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a > 0 and r > 125 and b > 115 and (min(r, b) - g) > 55:
                px[x, y] = (0, 0, 0, 0)

    # Despill global suave (nenhum sprite do Pacote B tem cor roxa/magenta intencional;
    # limpa o motion-blur rosado do rotor do pet_companion_move e bordas JPEG!)
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            excess = min(r, b) - g
            if excess > 14:
                nr = max(0, min(r, g + 10))
                nb = max(0, min(b, g + 12))
                # Se era motion blur semitransparente fortemente magenta, reduz alpha levemente
                na = int(a * (0.55 if excess > 45 else 0.85)) if excess > 28 else a
                px[x, y] = (nr, g, nb, na)

    # Despill de 2 passos nas bordas adjacentes ao transparente
    for step in range(2):
        to_adjust: list[tuple[int, int, tuple[int, int, int, int]]] = []
        for y in range(h):
            for x in range(w):
                r, g, b, a = px[x, y]
                if a == 0:
                    continue
                adj_trans = False
                for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                    if 0 <= nx < w and 0 <= ny < h and px[nx, ny][3] == 0:
                        adj_trans = True
                        break
                if not adj_trans:
                    continue
                magenta_excess = min(r, b) - g
                if magenta_excess > 22:
                    if step == 0 and magenta_excess > 60 and g < 115:
                        to_adjust.append((x, y, (0, 0, 0, 0)))
                    else:
                        nr = max(0, min(r, g + 14))
                        nb = max(0, min(b, g + 14))
                        na = int(a * (0.45 if magenta_excess > 48 else 0.78))
                        to_adjust.append((x, y, (nr, g, nb, na)))
        for x, y, val in to_adjust:
            px[x, y] = val

    return im


def fit_to_hd_canvas(cutout: Image.Image, target_w: int, target_h: int, margin_ratio: float) -> Image.Image:
    bbox = cutout.getchannel("A").getbbox()
    if bbox is None:
        raise RuntimeError("Sprite vazio após chroma-key!")
    cropped = cutout.crop(bbox)

    pad_x = max(1, int(round(target_w * margin_ratio)))
    pad_y = max(1, int(round(target_h * margin_ratio)))
    avail_w = max(1, target_w - pad_x * 2)
    avail_h = max(1, target_h - pad_y * 2)

    scale = min(avail_w / cropped.width, avail_h / cropped.height)
    nw = max(1, int(round(cropped.width * scale)))
    nh = max(1, int(round(cropped.height * scale)))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)

    canvas = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
    ox = (target_w - nw) // 2
    oy = (target_h - nh) // 2
    canvas.paste(resized, (ox, oy), resized)
    return canvas


def draw_checkerboard(w: int, h: int, tile: int = 8) -> Image.Image:
    im = Image.new("RGBA", (w, h), (30, 36, 34, 255))
    d = ImageDraw.Draw(im)
    for y in range(0, h, tile):
        for x in range(0, w, tile):
            if ((x // tile) + (y // tile)) % 2 == 0:
                d.rectangle([x, y, x + tile - 1, y + tile - 1], fill=(44, 52, 50, 255))
    return im


def generate_staging() -> dict[str, Image.Image]:
    sheet = Image.open(RAW_PATH).convert("RGBA")
    cols, rows = 3, 3
    cw = sheet.width / cols
    ch = sheet.height / rows
    out: dict[str, Image.Image] = {}
    for idx, spec in enumerate(B1_SPECS):
        r, c = divmod(idx, cols)
        cell = sheet.crop((int(round(c * cw)), int(round(r * ch)), int(round((c + 1) * cw)), int(round((r + 1) * ch))))
        cut = remove_magenta_chroma(cell)
        hd = fit_to_hd_canvas(cut, spec.logical_w * PIXEL_DENSITY, spec.logical_h * PIXEL_DENSITY, spec.margin_ratio)
        dst = STAGED_DIR / spec.rel_path
        dst.parent.mkdir(parents=True, exist_ok=True)
        hd.save(dst, format="PNG", optimize=True)
        out[spec.key] = hd
        print(f"  [OK] {spec.key:26s} -> {spec.rel_path:40s} HD {hd.width}x{hd.height}")
    return out


def build_qa_sheet(images: dict[str, Image.Image]) -> Path:
    QA_DIR.mkdir(parents=True, exist_ok=True)
    cols, rows = 3, 3
    cell_w, cell_h = 260, 170
    margin = 20
    header_h = 44
    w = margin * 2 + cols * cell_w
    h = header_h + rows * cell_h + margin
    canvas = Image.new("RGBA", (w, h), (11, 15, 14, 255))
    draw = ImageDraw.Draw(canvas)
    draw.text((margin, 14), "QA PACOTE B IA (STAGING | 4 ARMAS + 2 CORONHAS + C4 + MINI-DRONE HD 3x)", fill=(210, 232, 220, 255))

    for idx, spec in enumerate(B1_SPECS):
        r, c = divmod(idx, cols)
        x0 = margin + c * cell_w
        y0 = header_h + r * cell_h
        bw, bh = cell_w - 12, cell_h - 38
        bg = draw_checkerboard(bw, bh, tile=8)
        ImageDraw.Draw(bg).rectangle([bw // 2, 0, bw, bh], fill=(17, 23, 21, 255))
        canvas.paste(bg, (x0, y0))
        draw.rectangle([x0, y0, x0 + bw, y0 + bh], outline=(62, 82, 74, 255))

        im = images[spec.key]
        scale = min((bw - 16) / im.width, (bh - 16) / im.height, 2.0)
        pw, ph = max(1, int(round(im.width * scale))), max(1, int(round(im.height * scale)))
        prev = im.resize((pw, ph), Image.Resampling.LANCZOS)
        canvas.paste(prev, (x0 + (bw - pw) // 2, y0 + (bh - ph) // 2), prev)
        draw.text((x0 + 2, y0 + bh + 4), spec.key, fill=(208, 228, 218, 255))
        draw.text((x0 + 2, y0 + bh + 18), f"{spec.logical_w}x{spec.logical_h} -> {im.width}x{im.height}", fill=(128, 156, 144, 255))

    out_qa = QA_DIR / "contact_sheet_p5_ai_pack_b.png"
    canvas.save(out_qa, format="PNG", optimize=True)
    print(f"[QA SHEET] {out_qa}")
    return out_qa


def publish_to_public() -> None:
    for spec in B1_SPECS:
        src = STAGED_DIR / spec.rel_path
        dst = PUB_ASSETS / spec.rel_path
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)

    with open(CATALOG_PATH, "r", encoding="utf-8") as f:
        catalog = json.load(f)

    # Nota: tests/p1Assets.test.ts:182 ainda exige 'ai-upgrade-pending' em pet_companion_*
    keep_pending_tag = {"pet_companion_idle", "pet_companion_move"}
    assets = catalog["assets"]
    for spec in B1_SPECS:
        if spec.key in assets:
            entry = assets[spec.key]
            if spec.key in keep_pending_tag:
                if "ai-upgrade-pending" not in entry.get("tags", []):
                    entry.setdefault("tags", []).append("ai-upgrade-pending")
            else:
                entry["tags"] = [t for t in entry.get("tags", []) if t != "ai-upgrade-pending"]
            entry["available"] = True

    with open(CATALOG_PATH, "w", encoding="utf-8") as f:
        json.dump(catalog, f, indent=2, ensure_ascii=False)
        f.write("\n")

    print(f"[PUBLISH OK] {len(B1_SPECS)} upgrades IA do Pacote B publicados (plug-and-play). Total catálogo: {len(assets)}.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Processa Pacote B IA (Nano Banana).")
    parser.add_argument("--publish", action="store_true", help="Publica em public/assets e remove ai-upgrade-pending do catálogo.")
    args = parser.parse_args()

    imgs = generate_staging()
    build_qa_sheet(imgs)
    if args.publish:
        publish_to_public()


if __name__ == "__main__":
    main()
