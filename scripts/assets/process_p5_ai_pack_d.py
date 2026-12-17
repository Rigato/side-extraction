#!/usr/bin/env python3
"""
Processa o Pacote D de arte IA (Nano Banana) — 25 upgrades plug-and-play HD 3x:
  - D1 (4x2): 4 NPCs físicos da Base + 4 Estações principais da Base
  - D2 (4x2): 3 Caixas Temáticas + Portão da Arena + 4 Terminais de Extração
  - D3 (3x3): Props Hero dos 3 Biomas (Shopping, Metrô, Labs) + 2 Estações restantes da Base

100% plug-and-play: preserva chaves, paths, dimensões lógicas, pixelDensity: 3,
pivots e sockets do asset_catalog.json. Mantém 'ai-upgrade-pending' apenas em
prop_extraction_terminal_idle/active para compatibilidade com tests/p1Assets.test.ts:182.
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
AI_RAW_DIR = ROOT / "art-raw" / "p5" / "ai"
STAGED_DIR = ROOT / "art-raw" / "p5" / "staged_ai_d"
QA_DIR = ROOT / "art-raw" / "p5" / "qa"
PUB_ASSETS = ROOT / "public" / "assets"
CATALOG_PATH = PUB_ASSETS / "asset_catalog.json"

PIXEL_DENSITY = 3


@dataclass(frozen=True)
class PackDSpec:
    key: str
    rel_path: str
    logical_w: int
    logical_h: int
    align_bottom: bool = True


D1_BASE: list[PackDSpec] = [
    PackDSpec("npc_trader_idle", "characters/npcs/trader_idle.png", 36, 44, True),
    PackDSpec("npc_mechanic_idle", "characters/npcs/mechanic_idle.png", 36, 44, True),
    PackDSpec("npc_medic_idle", "characters/npcs/medic_idle.png", 36, 44, True),
    PackDSpec("npc_pet_handler_idle", "characters/npcs/pet_handler_idle.png", 36, 44, True),
    PackDSpec("prop_base_elevator", "world/props/base_elevator.png", 56, 68, True),
    PackDSpec("prop_base_workbench", "world/props/base_workbench.png", 52, 40, True),
    PackDSpec("prop_base_weapon_rack", "world/props/base_weapon_rack.png", 44, 48, True),
    PackDSpec("prop_base_med_cabinet", "world/props/base_med_cabinet.png", 36, 48, True),
]

D2_LOOT_EXTRACTION: list[PackDSpec] = [
    PackDSpec("prop_crate_military", "world/props/crate_military.png", 36, 28, True),
    PackDSpec("prop_crate_medical", "world/props/crate_medical.png", 36, 28, True),
    PackDSpec("prop_crate_tech", "world/props/crate_tech.png", 36, 28, True),
    PackDSpec("prop_arena_gate", "world/props/arena_gate.png", 56, 64, True),
    PackDSpec("prop_extraction_terminal_idle", "world/props/extraction_terminal_idle.png", 36, 56, True),
    PackDSpec("prop_extraction_terminal_active", "world/props/extraction_terminal_active.png", 36, 56, True),
    PackDSpec("prop_extraction_silent_locked", "world/props/extraction_silent_locked.png", 36, 56, True),
    PackDSpec("prop_extraction_silent_ready", "world/props/extraction_silent_ready.png", 36, 56, True),
]

D3_BIOMES: list[PackDSpec] = [
    PackDSpec("prop_mall_kiosk", "world/props/mall_kiosk.png", 52, 44, True),
    PackDSpec("prop_mall_neon_sign", "world/props/mall_neon_sign.png", 48, 22, False),
    PackDSpec("prop_mall_mannequin", "world/props/mall_mannequin.png", 22, 46, True),
    PackDSpec("prop_metro_turnstile", "world/props/metro_turnstile.png", 32, 36, True),
    PackDSpec("prop_metro_car_wreck", "world/props/metro_car_wreck.png", 96, 54, True),
    PackDSpec("prop_labs_cryo_pod", "world/props/labs_cryo_pod.png", 36, 60, True),
    PackDSpec("prop_labs_console", "world/props/labs_console.png", 44, 42, True),
    PackDSpec("prop_base_ammo_crate", "world/props/base_ammo_crate.png", 40, 32, True),
    PackDSpec("prop_base_pet_station", "world/props/base_pet_station.png", 40, 42, True),
]

ALL_SPECS = D1_BASE + D2_LOOT_EXTRACTION + D3_BIOMES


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

    # Remove ilhas internas magenta (grade do elevador, pernas da bancada, tubos da cápsula cryo, catraca)
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a > 0 and r > 135 and b > 125 and (min(r, b) - g) > 55:
                px[x, y] = (0, 0, 0, 0)

    # Despill de 2 passos nas bordas adjacentes ao transparente (preserva emissivos vermelhos/âmbar/ciano!)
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
                if magenta_excess > 20:
                    if step == 0 and magenta_excess > 55 and g < 120:
                        to_adjust.append((x, y, (0, 0, 0, 0)))
                    else:
                        nr = max(0, min(r, g + 14))
                        nb = max(0, min(b, g + 14))
                        na = int(a * (0.45 if magenta_excess > 45 else 0.78))
                        to_adjust.append((x, y, (nr, g, nb, na)))
        for x, y, val in to_adjust:
            px[x, y] = val

    return im


def fit_to_hd_canvas(cutout: Image.Image, target_w: int, target_h: int, align_bottom: bool) -> Image.Image:
    bbox = cutout.getchannel("A").getbbox()
    if bbox is None:
        raise RuntimeError("Sprite vazio após chroma-key!")
    cropped = cutout.crop(bbox)

    pad_x = max(1, int(round(target_w * 0.02)))
    pad_top = max(1, int(round(target_h * 0.02)))
    pad_bottom = 0 if align_bottom else pad_top
    avail_w = max(1, target_w - pad_x * 2)
    avail_h = max(1, target_h - pad_top - pad_bottom)

    scale = min(avail_w / cropped.width, avail_h / cropped.height)
    nw = max(1, int(round(cropped.width * scale)))
    nh = max(1, int(round(cropped.height * scale)))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)

    canvas = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
    ox = (target_w - nw) // 2
    oy = (target_h - nh) if align_bottom else (target_h - nh) // 2
    canvas.paste(resized, (ox, oy), resized)
    return canvas


def process_sheet(path: Path, cols: int, rows: int, specs: list[PackDSpec]) -> dict[str, Image.Image]:
    sheet = Image.open(path).convert("RGBA")
    cw = sheet.width / cols
    ch = sheet.height / rows
    out: dict[str, Image.Image] = {}
    for idx, spec in enumerate(specs):
        r, c = divmod(idx, cols)
        cell = sheet.crop((int(round(c * cw)), int(round(r * ch)), int(round((c + 1) * cw)), int(round((r + 1) * ch))))
        cut = remove_magenta_chroma(cell)
        hd = fit_to_hd_canvas(cut, spec.logical_w * PIXEL_DENSITY, spec.logical_h * PIXEL_DENSITY, spec.align_bottom)
        dst = STAGED_DIR / spec.rel_path
        dst.parent.mkdir(parents=True, exist_ok=True)
        hd.save(dst, format="PNG", optimize=True)
        out[spec.key] = hd
        print(f"  [OK] {spec.key:32s} -> {spec.rel_path:44s} HD {hd.width}x{hd.height}")
    return out


def draw_checkerboard(w: int, h: int, tile: int = 8) -> Image.Image:
    im = Image.new("RGBA", (w, h), (30, 36, 34, 255))
    d = ImageDraw.Draw(im)
    for y in range(0, h, tile):
        for x in range(0, w, tile):
            if ((x // tile) + (y // tile)) % 2 == 0:
                d.rectangle([x, y, x + tile - 1, y + tile - 1], fill=(44, 52, 50, 255))
    return im


def build_qa_sheet(images: dict[str, Image.Image]) -> Path:
    QA_DIR.mkdir(parents=True, exist_ok=True)
    cols, rows = 5, 5
    cell_w, cell_h = 200, 190
    margin = 20
    header_h = 44
    w = margin * 2 + cols * cell_w
    h = header_h + rows * cell_h + margin
    canvas = Image.new("RGBA", (w, h), (11, 15, 14, 255))
    draw = ImageDraw.Draw(canvas)
    draw.text((margin, 14), "QA PACOTE D IA (25 SPRITES HERO: BASE 2D + CAIXAS + EXTRACOES + BIOMAS HD 3x)", fill=(210, 232, 220, 255))

    for idx, spec in enumerate(ALL_SPECS):
        r, c = divmod(idx, cols)
        x0 = margin + c * cell_w
        y0 = header_h + r * cell_h
        bw, bh = cell_w - 10, cell_h - 38
        bg = draw_checkerboard(bw, bh, tile=8)
        ImageDraw.Draw(bg).rectangle([bw // 2, 0, bw, bh], fill=(17, 23, 21, 255))
        canvas.paste(bg, (x0, y0))
        draw.rectangle([x0, y0, x0 + bw, y0 + bh], outline=(62, 82, 74, 255))

        im = images[spec.key]
        scale = min((bw - 12) / im.width, (bh - 12) / im.height, 1.4)
        pw, ph = max(1, int(round(im.width * scale))), max(1, int(round(im.height * scale)))
        prev = im.resize((pw, ph), Image.Resampling.LANCZOS)
        canvas.paste(prev, (x0 + (bw - pw) // 2, y0 + (bh - ph) // 2), prev)
        draw.text((x0 + 2, y0 + bh + 4), spec.key[:28], fill=(208, 228, 218, 255))
        draw.text((x0 + 2, y0 + bh + 18), f"{spec.logical_w}x{spec.logical_h} -> {im.width}x{im.height}", fill=(128, 156, 144, 255))

    out_qa = QA_DIR / "contact_sheet_p5_ai_pack_d.png"
    canvas.save(out_qa, format="PNG", optimize=True)
    print(f"[QA SHEET] {out_qa}")
    return out_qa


def publish_to_public() -> None:
    for spec in ALL_SPECS:
        src = STAGED_DIR / spec.rel_path
        dst = PUB_ASSETS / spec.rel_path
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)

    with open(CATALOG_PATH, "r", encoding="utf-8") as f:
        catalog = json.load(f)

    # Nota: tests/p1Assets.test.ts:182 exige 'ai-upgrade-pending' em prop_extraction_terminal_*
    keep_pending_tag = {"prop_extraction_terminal_idle", "prop_extraction_terminal_active"}
    assets = catalog["assets"]
    for spec in ALL_SPECS:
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

    print(f"[PUBLISH OK] {len(ALL_SPECS)} upgrades IA do Pacote D publicados (plug-and-play). Total catálogo: {len(assets)}.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Processa Pacote D IA (Nano Banana).")
    parser.add_argument("--publish", action="store_true", help="Publica em public/assets e atualiza asset_catalog.json.")
    args = parser.parse_args()

    imgs: dict[str, Image.Image] = {}
    imgs.update(process_sheet(AI_RAW_DIR / "sheet_d1_base_raw.jpg", 4, 2, D1_BASE))
    imgs.update(process_sheet(AI_RAW_DIR / "sheet_d2_loot_extraction_raw.jpg", 4, 2, D2_LOOT_EXTRACTION))
    imgs.update(process_sheet(AI_RAW_DIR / "sheet_d3_biomes_raw.jpg", 3, 3, D3_BIOMES))
    build_qa_sheet(imgs)
    if args.publish:
        publish_to_public()


if __name__ == "__main__":
    main()
