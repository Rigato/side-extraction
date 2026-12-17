#!/usr/bin/env python3
"""
Processa o Pacote A de arte IA (Nano Banana) — 13 sprites HD 3x:
  - Prancha A1 (3x1): upgrade IA plug-and-play dos 3 retratos dos NPCs da Base:
      * ui_portrait_mechanic    (96x112 -> 288x336)
      * ui_portrait_medic       (96x112 -> 288x336)
      * ui_portrait_pet_handler (96x112 -> 288x336)
  - Prancha A2 (5x2): 10 novos itens valiosos de loot (venda 100% CR):
      * icon_loot_copper_coil, icon_loot_ration_tin, icon_loot_dosimeter,
        icon_loot_pressure_valve, icon_loot_data_tape, icon_loot_silver_watch,
        icon_loot_gold_relay, icon_loot_turbine_core, icon_loot_cryo_vial,
        icon_loot_blackbox (todos 32x32 -> 96x96)

Remove chroma-key magenta #FF00FF com flood-fill + despill de borda JPEG,
gera folha QA em art-raw/p5/qa/contact_sheet_p5_ai_pack_a.png e publica
em public/assets/ + public/assets/asset_catalog.json com --publish.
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
STAGED_DIR = ROOT / "art-raw" / "p5" / "staged_ai_a"
QA_DIR = ROOT / "art-raw" / "p5" / "qa"
PUB_ASSETS = ROOT / "public" / "assets"
CATALOG_PATH = PUB_ASSETS / "asset_catalog.json"

PIXEL_DENSITY = 3


@dataclass(frozen=True)
class AssetOut:
    key: str
    rel_path: str
    logical_w: int
    logical_h: int
    fallback_color: str
    fallback_label: str
    tags: list[str]
    is_upgrade: bool = False


A1_PORTRAITS: list[AssetOut] = [
    AssetOut("ui_portrait_mechanic", "ui/icons/portrait_mechanic.png", 96, 112, "#8b6a48", "MECH", ["ui", "portrait", "npc", "base", "p3"], True),
    AssetOut("ui_portrait_medic", "ui/icons/portrait_medic.png", 96, 112, "#4f7c6b", "MED", ["ui", "portrait", "npc", "base", "p3"], True),
    AssetOut("ui_portrait_pet_handler", "ui/icons/portrait_pet_handler.png", 96, 112, "#3a7d8a", "DRONE", ["ui", "portrait", "npc", "base", "p3"], True),
]

A2_VALUABLES: list[AssetOut] = [
    AssetOut("icon_loot_copper_coil", "ui/icons/icon_loot_copper_coil.png", 32, 32, "#b86b3a", "COIL", ["ui", "icon", "loot", "valuable", "p5"]),
    AssetOut("icon_loot_ration_tin", "ui/icons/icon_loot_ration_tin.png", 32, 32, "#6a7552", "RAT", ["ui", "icon", "loot", "valuable", "p5"]),
    AssetOut("icon_loot_dosimeter", "ui/icons/icon_loot_dosimeter.png", 32, 32, "#a89844", "DOSI", ["ui", "icon", "loot", "valuable", "p5"]),
    AssetOut("icon_loot_pressure_valve", "ui/icons/icon_loot_pressure_valve.png", 32, 32, "#7c7268", "VALV", ["ui", "icon", "loot", "valuable", "p5"]),
    AssetOut("icon_loot_data_tape", "ui/icons/icon_loot_data_tape.png", 32, 32, "#4d5955", "TAPE", ["ui", "icon", "loot", "valuable", "p5"]),
    AssetOut("icon_loot_silver_watch", "ui/icons/icon_loot_silver_watch.png", 32, 32, "#b5a064", "WTCH", ["ui", "icon", "loot", "valuable", "p5"]),
    AssetOut("icon_loot_gold_relay", "ui/icons/icon_loot_gold_relay.png", 32, 32, "#d4a644", "GOLD", ["ui", "icon", "loot", "valuable", "p5"]),
    AssetOut("icon_loot_turbine_core", "ui/icons/icon_loot_turbine_core.png", 32, 32, "#8c6848", "TURB", ["ui", "icon", "loot", "valuable", "p5"]),
    AssetOut("icon_loot_cryo_vial", "ui/icons/icon_loot_cryo_vial.png", 32, 32, "#56c4d4", "CRYO", ["ui", "icon", "loot", "valuable", "p5"]),
    AssetOut("icon_loot_blackbox", "ui/icons/icon_loot_blackbox.png", 32, 32, "#d97a2b", "BBOX", ["ui", "icon", "loot", "valuable", "p5"]),
]


def is_magenta_bg(r: int, g: int, b: int) -> bool:
    """Detecta fundo magenta #FF00FF com folga para compressão JPEG."""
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

    # Remove eventuais ilhas internas puramente magenta (ex.: entre alça e caixa)
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a > 0 and r > 195 and b > 185 and g < 85 and (r - g) > 120 and (b - g) > 110:
                px[x, y] = (0, 0, 0, 0)

    # Despill de 2 passos nas bordas adjacentes ao transparente (remove halo rosa JPEG)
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
                if magenta_excess > 24:
                    if step == 0 and magenta_excess > 65 and g < 110:
                        to_adjust.append((x, y, (0, 0, 0, 0)))
                    else:
                        # Neutraliza spill magenta sem alterar o contorno escuro
                        nr = max(0, min(r, g + 16))
                        nb = max(0, min(b, g + 16))
                        na = int(a * (0.45 if magenta_excess > 50 else 0.78))
                        to_adjust.append((x, y, (nr, g, nb, na)))
        for x, y, val in to_adjust:
            px[x, y] = val

    return im


def fit_to_hd_canvas(cutout: Image.Image, target_w: int, target_h: int, margin_ratio: float = 0.04) -> Image.Image:
    bbox = cutout.getchannel("A").getbbox()
    if bbox is None:
        raise RuntimeError("Sprite vazio após chroma-key!")
    cropped = cutout.crop(bbox)

    pad_x = max(2, int(round(target_w * margin_ratio)))
    pad_y = max(2, int(round(target_h * margin_ratio)))
    avail_w = target_w - pad_x * 2
    avail_h = target_h - pad_y * 2

    scale = min(avail_w / cropped.width, avail_h / cropped.height)
    nw = max(1, int(round(cropped.width * scale)))
    nh = max(1, int(round(cropped.height * scale)))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)

    canvas = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
    ox = (target_w - nw) // 2
    oy = (target_h - nh) // 2
    canvas.paste(resized, (ox, oy), resized)
    return canvas


def process_sheet(sheet_path: Path, cols: int, rows: int, specs: list[AssetOut], margin_ratio: float) -> dict[str, Image.Image]:
    sheet = Image.open(sheet_path).convert("RGBA")
    cw = sheet.width / cols
    ch = sheet.height / rows
    out: dict[str, Image.Image] = {}
    for idx, spec in enumerate(specs):
        r, c = divmod(idx, cols)
        x0 = int(round(c * cw))
        y0 = int(round(r * ch))
        x1 = int(round((c + 1) * cw))
        y1 = int(round((r + 1) * ch))
        cell = sheet.crop((x0, y0, x1, y1))
        cut = remove_magenta_chroma(cell)
        hd = fit_to_hd_canvas(cut, spec.logical_w * PIXEL_DENSITY, spec.logical_h * PIXEL_DENSITY, margin_ratio=margin_ratio)
        dst = STAGED_DIR / spec.rel_path
        dst.parent.mkdir(parents=True, exist_ok=True)
        hd.save(dst, format="PNG", optimize=True)
        out[spec.key] = hd
        print(f"  [OK] {spec.key:26s} -> {spec.rel_path:40s} HD {hd.width}x{hd.height}")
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
    all_specs = A1_PORTRAITS + A2_VALUABLES
    cols = 5
    rows = 3
    cell_w, cell_h = 196, 224
    margin = 20
    header_h = 44
    w = margin * 2 + cols * cell_w
    h = header_h + rows * cell_h + margin
    canvas = Image.new("RGBA", (w, h), (11, 15, 14, 255))
    draw = ImageDraw.Draw(canvas)
    draw.text((margin, 14), "QA PACOTE A IA (NANO BANANA | 3 RETRATOS NPC + 10 ITENS VALIOSOS HD 3x)", fill=(210, 232, 220, 255))

    for idx, spec in enumerate(all_specs):
        r, c = divmod(idx, cols)
        x0 = margin + c * cell_w
        y0 = header_h + r * cell_h
        bw, bh = cell_w - 10, cell_h - 38
        bg = draw_checkerboard(bw, bh, tile=8)
        ImageDraw.Draw(bg).rectangle([bw // 2, 0, bw, bh], fill=(17, 23, 21, 255))
        canvas.paste(bg, (x0, y0))
        draw.rectangle([x0, y0, x0 + bw, y0 + bh], outline=(62, 82, 74, 255))

        im = images[spec.key]
        scale = min((bw - 14) / im.width, (bh - 14) / im.height, 1.5)
        pw, ph = max(1, int(round(im.width * scale))), max(1, int(round(im.height * scale)))
        prev = im.resize((pw, ph), Image.Resampling.LANCZOS)
        canvas.paste(prev, (x0 + (bw - pw) // 2, y0 + (bh - ph) // 2), prev)
        draw.text((x0 + 2, y0 + bh + 4), spec.key[:26], fill=(208, 228, 218, 255))
        draw.text((x0 + 2, y0 + bh + 18), f"{spec.logical_w}x{spec.logical_h} -> {im.width}x{im.height}", fill=(128, 156, 144, 255))

    out_qa = QA_DIR / "contact_sheet_p5_ai_pack_a.png"
    canvas.save(out_qa, format="PNG", optimize=True)
    print(f"[QA SHEET] {out_qa}")
    return out_qa


def publish_to_public() -> None:
    all_specs = A1_PORTRAITS + A2_VALUABLES
    for spec in all_specs:
        src = STAGED_DIR / spec.rel_path
        dst = PUB_ASSETS / spec.rel_path
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)

    with open(CATALOG_PATH, "r", encoding="utf-8") as f:
        catalog = json.load(f)

    assets = catalog["assets"]
    for spec in all_specs:
        if spec.is_upgrade and spec.key in assets:
            entry = assets[spec.key]
            entry["tags"] = [t for t in entry.get("tags", []) if t != "ai-upgrade-pending"]
            entry["available"] = True
        else:
            assets[spec.key] = {
                "key": spec.key,
                "category": "ui/icons",
                "path": f"assets/{spec.rel_path}",
                "width": spec.logical_w,
                "height": spec.logical_h,
                "pixelDensity": PIXEL_DENSITY,
                "pivot": {"x": spec.logical_w // 2, "y": spec.logical_h // 2},
                "sockets": {},
                "fallback": {"shape": "rect", "color": spec.fallback_color, "label": spec.fallback_label},
                "tags": spec.tags,
                "available": True,
            }

    with open(CATALOG_PATH, "w", encoding="utf-8") as f:
        json.dump(catalog, f, indent=2, ensure_ascii=False)
        f.write("\n")

    print(f"[PUBLISH OK] 3 retratos NPC atualizados para IA + 10 valuables publicados. Total no catálogo: {len(assets)}.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Processa Pacote A IA (Nano Banana).")
    parser.add_argument("--publish", action="store_true", help="Publica em public/assets e asset_catalog.json.")
    args = parser.parse_args()

    imgs: dict[str, Image.Image] = {}
    imgs.update(process_sheet(AI_RAW_DIR / "sheet_a1_npc_portraits_raw.jpg", 3, 1, A1_PORTRAITS, margin_ratio=0.02))
    imgs.update(process_sheet(AI_RAW_DIR / "sheet_a2_valuables_raw.jpg", 5, 2, A2_VALUABLES, margin_ratio=0.05))
    build_qa_sheet(imgs)
    if args.publish:
        publish_to_public()


if __name__ == "__main__":
    main()
