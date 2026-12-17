#!/usr/bin/env python3
"""
Processa o Pacote C de arte IA (Nano Banana) — 16 upgrades plug-and-play HD 3x:
  - C1 (2x2): Mutantes (stalker_idle/move 108x84, brute_idle/move 132x144)
  - C2 (2x2): Boss Boiler Warden (body 156x192, backpack 84x102, foot 60x42, hand 42x42)
  - C3 (4x2): Heavy Juggernaut + Hazmat Researcher (body 108x132, backpack 60x72, foot 42x30, hand 30x30)

100% plug-and-play: preserva chaves, paths, dimensões lógicas, pixelDensity: 3,
pivots e sockets do asset_catalog.json, removendo apenas a tag "ai-upgrade-pending"
ao rodar com --publish. Sprites apoiados no chão (pivot.y == height) são alinhados
na borda inferior do canvas HD 3x para pisar exatamente em y = 0.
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
STAGED_DIR = ROOT / "art-raw" / "p5" / "staged_ai_c"
QA_DIR = ROOT / "art-raw" / "p5" / "qa"
PUB_ASSETS = ROOT / "public" / "assets"
CATALOG_PATH = PUB_ASSETS / "asset_catalog.json"

PIXEL_DENSITY = 3


@dataclass(frozen=True)
class PackCSpec:
    key: str
    rel_path: str
    logical_w: int
    logical_h: int
    align_bottom: bool = False


C1_MUTANTS: list[PackCSpec] = [
    PackCSpec("enemy_mutant_stalker_idle", "characters/mutants/stalker_idle.png", 36, 28, True),
    PackCSpec("enemy_mutant_stalker_move", "characters/mutants/stalker_move.png", 36, 28, True),
    PackCSpec("enemy_mutant_brute_idle", "characters/mutants/brute_idle.png", 44, 48, True),
    PackCSpec("enemy_mutant_brute_move", "characters/mutants/brute_move.png", 44, 48, True),
]

C2_BOSS: list[PackCSpec] = [
    PackCSpec("boss_warden_body", "characters/boss_warden/body.png", 52, 64, True),
    PackCSpec("boss_warden_backpack", "characters/boss_warden/backpack.png", 28, 34, False),
    PackCSpec("boss_warden_foot", "characters/boss_warden/foot.png", 20, 14, True),
    PackCSpec("boss_warden_hand", "characters/boss_warden/hand.png", 14, 14, False),
]

C3_HEAVY_RESEARCHER: list[PackCSpec] = [
    PackCSpec("char_heavy_body", "characters/heavy/body.png", 36, 44, True),
    PackCSpec("char_heavy_backpack", "characters/heavy/backpack.png", 20, 24, False),
    PackCSpec("char_heavy_foot", "characters/heavy/foot.png", 14, 10, True),
    PackCSpec("char_heavy_hand", "characters/heavy/hand.png", 10, 10, False),
    PackCSpec("char_researcher_body", "characters/researcher/body.png", 36, 44, True),
    PackCSpec("char_researcher_backpack", "characters/researcher/backpack.png", 20, 24, False),
    PackCSpec("char_researcher_foot", "characters/researcher/foot.png", 14, 10, True),
    PackCSpec("char_researcher_hand", "characters/researcher/hand.png", 10, 10, False),
]

ALL_SPECS = C1_MUTANTS + C2_BOSS + C3_HEAVY_RESEARCHER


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

    # Remove eventuais ilhas internas magenta (ex.: entre pernas/braços/tubos)
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a > 0 and r > 145 and b > 135 and (min(r, b) - g) > 65:
                px[x, y] = (0, 0, 0, 0)

    # Despill de 2 passos nas bordas adjacentes ao transparente (preserva vermelhos puros de visores/olhos!)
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


def process_sheet(
    path: Path,
    cols: int,
    rows: int,
    specs: list[PackCSpec],
    row_splits: list[float] | None = None,
) -> dict[str, Image.Image]:
    sheet = Image.open(path).convert("RGBA")
    cw = sheet.width / cols
    y_edges = (
        [int(round(f * sheet.height)) for f in row_splits]
        if row_splits is not None
        else [int(round(i * sheet.height / rows)) for i in range(rows + 1)]
    )
    out: dict[str, Image.Image] = {}
    for idx, spec in enumerate(specs):
        r, c = divmod(idx, cols)
        cell = sheet.crop((int(round(c * cw)), y_edges[r], int(round((c + 1) * cw)), y_edges[r + 1]))
        cut = remove_magenta_chroma(cell)
        hd = fit_to_hd_canvas(cut, spec.logical_w * PIXEL_DENSITY, spec.logical_h * PIXEL_DENSITY, spec.align_bottom)
        dst = STAGED_DIR / spec.rel_path
        dst.parent.mkdir(parents=True, exist_ok=True)
        hd.save(dst, format="PNG", optimize=True)
        out[spec.key] = hd
        print(f"  [OK] {spec.key:28s} -> {spec.rel_path:44s} HD {hd.width}x{hd.height}")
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
    cols, rows = 4, 4
    cell_w, cell_h = 215, 200
    margin = 20
    header_h = 44
    w = margin * 2 + cols * cell_w
    h = header_h + rows * cell_h + margin
    canvas = Image.new("RGBA", (w, h), (11, 15, 14, 255))
    draw = ImageDraw.Draw(canvas)
    draw.text((margin, 14), "QA PACOTE C IA (STAGING | MUTANTES + BOSS WARDEN + HEAVY + RESEARCHER HD 3x)", fill=(210, 232, 220, 255))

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
        scale = min((bw - 14) / im.width, (bh - 14) / im.height, 2.2)
        pw, ph = max(1, int(round(im.width * scale))), max(1, int(round(im.height * scale)))
        prev = im.resize((pw, ph), Image.Resampling.LANCZOS)
        canvas.paste(prev, (x0 + (bw - pw) // 2, y0 + (bh - ph) // 2), prev)
        draw.text((x0 + 2, y0 + bh + 4), spec.key[:26], fill=(208, 228, 218, 255))
        draw.text((x0 + 2, y0 + bh + 18), f"{spec.logical_w}x{spec.logical_h} -> {im.width}x{im.height}", fill=(128, 156, 144, 255))

    out_qa = QA_DIR / "contact_sheet_p5_ai_pack_c.png"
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

    assets = catalog["assets"]
    for spec in ALL_SPECS:
        if spec.key in assets:
            entry = assets[spec.key]
            entry["tags"] = [t for t in entry.get("tags", []) if t != "ai-upgrade-pending"]
            entry["available"] = True

    with open(CATALOG_PATH, "w", encoding="utf-8") as f:
        json.dump(catalog, f, indent=2, ensure_ascii=False)
        f.write("\n")

    print(f"[PUBLISH OK] {len(ALL_SPECS)} upgrades IA do Pacote C publicados (plug-and-play). Total catálogo: {len(assets)}.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Processa Pacote C IA (Nano Banana).")
    parser.add_argument("--publish", action="store_true", help="Publica em public/assets e remove ai-upgrade-pending do catálogo.")
    args = parser.parse_args()

    imgs: dict[str, Image.Image] = {}
    imgs.update(process_sheet(AI_RAW_DIR / "sheet_c1_mutants_raw.jpg", 2, 2, C1_MUTANTS))
    imgs.update(process_sheet(AI_RAW_DIR / "sheet_c2_boss_warden_raw.jpg", 2, 2, C2_BOSS, row_splits=[0.0, 0.615, 1.0]))
    imgs.update(process_sheet(AI_RAW_DIR / "sheet_c3_heavy_researcher_raw.jpg", 4, 2, C3_HEAVY_RESEARCHER))
    build_qa_sheet(imgs)
    if args.publish:
        publish_to_public()


if __name__ == "__main__":
    main()
