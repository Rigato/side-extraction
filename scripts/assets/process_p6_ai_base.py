#!/usr/bin/env python3
"""
Processador do Lote P6.3 — Upgrade IA HD 3x da Arquitetura da Base 2D (4 sprites):
  1. bg_base_bunker      (216x96 logico -> 648x288 HD 3x)
  2. tile_base_floor     (48x48 logico  -> 144x144 HD 3x)
  3. tile_base_wall      (48x48 logico  -> 144x144 HD 3x)
  4. tile_base_platform  (48x48 logico  -> 144x144 HD 3x)

Modos:
  - Padrao (sem flag): copia brutos para art-raw/p6/ai/, processa para
    art-raw/p6/staged_base/ e gera QA contact sheet com testes de tiling
    em art-raw/p6/qa/contact_sheet_p6_ai_base.png (nao toca em public/assets/).
  - --publish: publica os PNGs em public/assets/ e atualiza asset_catalog.json.
"""
from __future__ import annotations

import argparse
import json
import shutil
from collections import deque
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
BRAIN_DIR = Path(
    "/home/cha0s/.gemini/antigravity/brain/83503606-4bda-434d-a1b1-a7020f7dfa99"
)

RAW_BG_SRC = BRAIN_DIR / "bg_base_bunker_1797593493964.jpg"
RAW_TILES_SRC = BRAIN_DIR / "base_bunker_tiles_sheet_1797593490885.jpg"

RAW_DIR = ROOT / "art-raw" / "p6" / "ai"
STAGED_DIR = ROOT / "art-raw" / "p6" / "staged_base"
QA_DIR = ROOT / "art-raw" / "p6" / "qa"
CATALOG_PATH = ROOT / "public" / "assets" / "asset_catalog.json"

TARGETS = {
    "bg_base_bunker": {
        "rel_path": "assets/world/props/bg_base_bunker.png",
        "size": (648, 288),
    },
    "tile_base_floor": {
        "rel_path": "assets/world/tiles/base_floor.png",
        "size": (144, 144),
    },
    "tile_base_wall": {
        "rel_path": "assets/world/tiles/base_wall.png",
        "size": (144, 144),
    },
    "tile_base_platform": {
        "rel_path": "assets/world/tiles/base_platform.png",
        "size": (144, 144),
    },
}


def is_magenta(r: int, g: int, b: int) -> bool:
    return r > 155 and b > 155 and g < 120 and (r - g) > 70 and (b - g) > 70


def is_strong_magenta(r: int, g: int, b: int) -> bool:
    return r > 180 and b > 180 and g < 95 and (r - g) > 105 and (b - g) > 105


def remove_magenta_chroma(img_rgb: Image.Image) -> Image.Image:
    """Remove fundo e buracos magenta com flood-fill + limpeza interna + despill 2-pass."""
    rgba = img_rgb.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()

    visited = bytearray(w * h)
    q: deque[tuple[int, int]] = deque()

    def try_push(x: int, y: int) -> None:
        idx = y * w + x
        if visited[idx]:
            return
        r, g, b, _ = px[x, y]
        if is_magenta(r, g, b):
            visited[idx] = 1
            q.append((x, y))

    for x in range(w):
        try_push(x, 0)
        try_push(x, h - 1)
    for y in range(h):
        try_push(0, y)
        try_push(w - 1, y)

    while q:
        cx, cy = q.popleft()
        if cx > 0:
            try_push(cx - 1, cy)
        if cx + 1 < w:
            try_push(cx + 1, cy)
        if cy > 0:
            try_push(cx, cy - 1)
        if cy + 1 < h:
            try_push(cx, cy + 1)

    # Aplica transparencia no flood-fill + buracos magenta internos (ex: trelica)
    for y in range(h):
        row_off = y * w
        for x in range(w):
            r, g, b, _ = px[x, y]
            if visited[row_off + x] or is_strong_magenta(r, g, b):
                px[x, y] = (0, 0, 0, 0)

    # 2-pass despill nas bordas adjacentes ao transparente
    for _ in range(2):
        updates: list[tuple[int, int, tuple[int, int, int, int]]] = []
        for y in range(h):
            y0 = max(0, y - 1)
            y1 = min(h - 1, y + 1)
            for x in range(w):
                r, g, b, a = px[x, y]
                if a < 128:
                    continue
                if not (r > g + 22 and b > g + 22):
                    continue
                # Checa se tem vizinho transparente
                near_t = False
                x0 = max(0, x - 1)
                x1 = min(w - 1, x + 1)
                for ny in range(y0, y1 + 1):
                    for nx in range(x0, x1 + 1):
                        if px[nx, ny][3] < 128:
                            near_t = True
                            break
                    if near_t:
                        break
                if not near_t:
                    continue
                excess = min(r - g, b - g)
                na = max(0, a - 180) if excess > 55 else a
                nr = max(0, int(r - excess * 0.85))
                nb = max(0, int(b - excess * 0.85))
                updates.append((x, y, (nr, g, nb, na)))
        for x, y, val in updates:
            px[x, y] = val

    return rgba


def make_horizontal_seamless(img: Image.Image, blend_px: int = 28) -> Image.Image:
    """Overlap-blend horizontal real nas bordas esquerda/direita sem espelhamento."""
    rgba = img.convert("RGBA")
    w, h = rgba.size
    b = min(blend_px, w // 6)
    w_new = w - b
    out = rgba.crop((0, 0, w_new, h))
    src_px = rgba.load()
    out_px = out.load()

    for x in range(b):
        t = x / max(1, b - 1)
        inv = 1.0 - t
        rx = w_new + x
        for y in range(h):
            r1, g1, b1, _ = src_px[x, y]
            r2, g2, b2, _ = src_px[rx, y]
            out_px[x, y] = (
                int(round(r1 * t + r2 * inv)),
                int(round(g1 * t + g2 * inv)),
                int(round(b1 * t + b2 * inv)),
                255,
            )
    return out


def process_bg_base_bunker(src_path: Path) -> Image.Image:
    """Recorta e escala bg_base_bunker para 648x288 (2.25:1) seamless horizontal."""
    img = Image.open(src_path).convert("RGBA")
    w, h = img.size  # 1344 x 756
    blend_px = 28
    eff_w = w - blend_px  # 1316
    crop_h = int(round(eff_w / 2.25))  # 585
    y0 = 132
    y1 = min(h, y0 + crop_h)
    y0 = y1 - crop_h
    cropped = img.crop((0, y0, w, y1))
    seamless = make_horizontal_seamless(cropped, blend_px=blend_px)
    final = seamless.resize((648, 288), Image.Resampling.LANCZOS).convert("RGB").convert("RGBA")
    return final


def find_tile_columns(sheet_rgba: Image.Image) -> list[tuple[int, int, int, int]]:
    """Encontra os 3 bounding boxes dos tiles na linha horizontal."""
    w, h = sheet_rgba.size
    px = sheet_rgba.load()
    col_has = [False] * w
    for x in range(w):
        for y in range(h):
            if px[x, y][3] > 32:
                col_has[x] = True
                break

    spans: list[tuple[int, int]] = []
    in_span = False
    start = 0
    for x, val in enumerate(col_has):
        if val and not in_span:
            start = x
            in_span = True
        elif not val and in_span:
            if x - start > 60:
                spans.append((start, x))
            in_span = False
    if in_span and w - start > 60:
        spans.append((start, w))
    assert len(spans) == 3, f"Esperados 3 tiles na prancha, encontrados {len(spans)}: {spans}"

    boxes: list[tuple[int, int, int, int]] = []
    for x0, x1 in spans:
        y_min, y_max = h, 0
        for y in range(h):
            for x in range(x0, x1):
                if px[x, y][3] > 32:
                    if y < y_min:
                        y_min = y
                    if y > y_max:
                        y_max = y
                    break
        boxes.append((x0, y_min, x1, y_max + 1))
    return boxes


def process_tiles_sheet(src_path: Path) -> dict[str, Image.Image]:
    raw = Image.open(src_path).convert("RGB")
    cleaned = remove_magenta_chroma(raw)
    boxes = find_tile_columns(cleaned)
    print("Tiles detectados (x0, y0, x1, y1):", boxes)

    results: dict[str, Image.Image] = {}

    # 1. tile_base_floor (esquerda) — remove o topo trapezoidal 2.5D para ficar 100% quadrado opaco
    x0, y0, x1, y1 = boxes[0]
    floor_crop = cleaned.crop((x0, y0, x1, y1))
    fw, fh = floor_crop.size
    fpx = floor_crop.load()
    y_flat = 0
    for y in range(fh):
        solid = sum(1 for x in range(fw) if fpx[x, y][3] > 180)
        if solid >= fw * 0.985:
            y_flat = y
            break
    inset = 2
    floor_rect = floor_crop.crop((inset, y_flat + 1, fw - inset, fh - inset))
    floor_final = floor_rect.resize((144, 144), Image.Resampling.LANCZOS).convert("RGB").convert("RGBA")
    results["tile_base_floor"] = floor_final

    # 2. tile_base_wall (centro) — quadrado 100% ortografico
    x0, y0, x1, y1 = boxes[1]
    wall_crop = cleaned.crop((x0 + 2, y0 + 2, x1 - 2, y1 - 2))
    wall_final = wall_crop.resize((144, 144), Image.Resampling.LANCZOS).convert("RGB").convert("RGBA")
    results["tile_base_wall"] = wall_final

    # 3. tile_base_platform (direita) — deck+trelica no topo do quadrado 144x144, resto transparente
    x0, y0, x1, y1 = boxes[2]
    plat_crop = cleaned.crop((x0 + 2, y0, x1 - 2, y1))
    pw, ph = plat_crop.size
    target_h = max(32, min(64, int(round(ph * (144.0 / pw)))))
    plat_resized = plat_crop.resize((144, target_h), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (144, 144), (0, 0, 0, 0))
    canvas.paste(plat_resized, (0, 0), plat_resized)
    results["tile_base_platform"] = canvas

    return results


def build_qa_contact_sheet(assets: dict[str, Image.Image], out_path: Path) -> None:
    """Gera contact sheet de QA com previews individuais e testes de tiling 2x1 / 3x1 / 2x2."""
    bg_color = (22, 24, 28, 255)
    W, H = 1360, 740
    sheet = Image.new("RGBA", (W, H), bg_color)
    draw = ImageDraw.Draw(sheet)

    def checker(w: int, h: int, cell: int = 12) -> Image.Image:
        c = Image.new("RGBA", (w, h), (38, 42, 48, 255))
        d = ImageDraw.Draw(c)
        for y in range(0, h, cell):
            for x in range(0, w, cell):
                if ((x // cell) + (y // cell)) % 2 == 0:
                    d.rectangle([x, y, x + cell - 1, y + cell - 1], fill=(52, 56, 64, 255))
        return c

    draw.text((24, 16), "P6.3 AI BASE 2D — QA CONTACT SHEET (STAGING — TILING CHECK)", fill=(235, 195, 110, 255))

    # Row 1: bg_base_bunker tiled 2x1 (1296x288)
    draw.text((24, 48), "bg_base_bunker (648x288) — Tiled 2x1 (red seam marker at x=648):", fill=(210, 215, 220, 255))
    bg = assets["bg_base_bunker"]
    sheet.paste(bg, (24, 70))
    sheet.paste(bg, (24 + 648, 70))
    draw.line([(24 + 648, 64), (24 + 648, 70)], fill=(255, 80, 80, 255), width=2)
    draw.line([(24 + 648, 70 + 288), (24 + 648, 70 + 296)], fill=(255, 80, 80, 255), width=2)

    # Row 2: 3 tiles tiled 3x1 (floor, platform) and 2x2 (wall)
    y_row2 = 392
    draw.text((24, y_row2 - 22), "tile_base_floor (144x144) — Tiled 3x1:", fill=(210, 215, 220, 255))
    fl = assets["tile_base_floor"]
    for i in range(3):
        sheet.paste(fl, (24 + i * 144, y_row2))

    wx = 490
    draw.text((wx, y_row2 - 22), "tile_base_wall (144x144) — Tiled 2x2:", fill=(210, 215, 220, 255))
    wl = assets["tile_base_wall"]
    for gy in range(2):
        for gx in range(2):
            sheet.paste(wl, (wx + gx * 144, y_row2 + gy * 144))

    px = 820
    draw.text((px, y_row2 - 22), "tile_base_platform (144x144) — 3x1 (checker & over bunker):", fill=(210, 215, 220, 255))
    pl = assets["tile_base_platform"]
    chk = checker(144 * 3, 144)
    sheet.paste(chk, (px, y_row2))
    for i in range(3):
        sheet.alpha_composite(pl, (px + i * 144, y_row2))

    bg_slice = bg.crop((0, 144, 144 * 3, 288))
    sheet.paste(bg_slice, (px, y_row2 + 152))
    for i in range(3):
        sheet.alpha_composite(pl, (px + i * 144, y_row2 + 152))

    draw.text((24, y_row2 + 156), "Mockup: bg_base_bunker + tile_base_floor:", fill=(210, 215, 220, 255))
    bg_slice2 = bg.crop((0, 144, 144 * 3, 288))
    sheet.paste(bg_slice2, (24, y_row2 + 178))
    for i in range(3):
        sheet.paste(fl.crop((0, 0, 144, 72)), (24 + i * 144, y_row2 + 178 + 72))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path)
    print(f"QA contact sheet salvo em: {out_path}")


def publish_staged(staged_files: dict[str, Path]) -> None:
    """Publica PNGs do staging em public/assets/ e atualiza asset_catalog.json."""
    for key, staged_path in staged_files.items():
        dest = ROOT / "public" / TARGETS[key]["rel_path"]
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(staged_path, dest)
        print(f"Publicado: {key} -> {dest}")

    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    for key in TARGETS:
        entry = catalog["assets"][key]
        entry["available"] = True
        tags = entry.get("tags", [])
        if "ai-upgrade-pending" in tags:
            tags = [t for t in tags if t != "ai-upgrade-pending"]
        if "ai-production" not in tags:
            tags.append("ai-production")
        entry["tags"] = tags
    CATALOG_PATH.write_text(json.dumps(catalog, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Catalogo atualizado: {CATALOG_PATH}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--publish", action="store_true", help="Publica em public/assets/ e atualiza catalogo")
    args = parser.parse_args()

    RAW_DIR.mkdir(parents=True, exist_ok=True)
    STAGED_DIR.mkdir(parents=True, exist_ok=True)
    QA_DIR.mkdir(parents=True, exist_ok=True)

    raw_bg = RAW_DIR / "bg_base_bunker_raw.jpg"
    raw_tiles = RAW_DIR / "base_bunker_tiles_sheet_raw.jpg"
    if RAW_BG_SRC.exists():
        shutil.copy2(RAW_BG_SRC, raw_bg)
    if RAW_TILES_SRC.exists():
        shutil.copy2(RAW_TILES_SRC, raw_tiles)

    assets: dict[str, Image.Image] = {}
    assets["bg_base_bunker"] = process_bg_base_bunker(raw_bg)
    assets.update(process_tiles_sheet(raw_tiles))

    staged_files: dict[str, Path] = {}
    for key, img in assets.items():
        expected = TARGETS[key]["size"]
        assert img.size == expected, f"{key}: tamanho {img.size} != esperado {expected}"
        out = STAGED_DIR / f"{key}.png"
        img.save(out, format="PNG")
        staged_files[key] = out
        print(f"Staged: {key} {img.size} -> {out}")

    qa_out = QA_DIR / "contact_sheet_p6_ai_base.png"
    build_qa_contact_sheet(assets, qa_out)
    brain_qa = BRAIN_DIR / "contact_sheet_p6_ai_base.png"
    shutil.copy2(qa_out, brain_qa)
    print(f"Copia QA para artifacts: {brain_qa}")

    if args.publish:
        publish_staged(staged_files)
    else:
        print("Modo STAGING concluido (public/assets/ intacto).")


if __name__ == "__main__":
    main()
