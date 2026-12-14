#!/usr/bin/env python3
"""Pipeline HD 3x do Lote P0 (Lote Chibi 3 + Ambiente Inflamável + Parallax + Trader).

Processa os 5 sheets brutos em `./art-raw/chibi/p0-lote3/raw/`:
  1. sheet_p0_1_loot.jpg      (3x2) -> 6 World Loot pickups (upgrade 1x -> HD 3x)
  2. sheet_p0_2_fx.jpg        (3x2) -> 6 Tactical FX & Hardware (upgrade 1x -> HD 3x)
  3. sheet_p0_3_fire_exp.jpg  (3x3) -> 4 Explosions (1x -> 3x) + 5 novos Hazards/Fogo (HD 3x)
  4. sheet_p0_4_parallax.jpg  (1x3) -> 3 painéis de profundidade industrial parallax (HD 3x)
  5. sheet_p0_5_trader.jpg    (1x1) -> 1 retrato hero UI do Comerciante (HD 3x)

Total: 25 PNGs HD 3x (16 upgrades de 1x->3x + 9 novos assets P0).

Uso:
  python3 scripts/assets/process_p0_lote3.py           # staging + QA contact sheets
  python3 scripts/assets/process_p0_lote3.py --publish # publica em public/assets e asset_catalog.json
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent))
from process_chibi_v1 import (  # noqa: E402
    PIXEL_DENSITY,
    SpriteSpec,
    bleed_transparent_rgb,
    draw_checkerboard,
    remove_chroma_magenta_clean,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
BATCH_DIR = REPO_ROOT / "art-raw" / "chibi" / "p0-lote3"
RAW_DIR = BATCH_DIR / "raw"
STAGED_DIR = BATCH_DIR / "staged"
QA_DIR = BATCH_DIR / "qa"
PUB_ASSETS = REPO_ROOT / "public" / "assets"
CATALOG_PATH = PUB_ASSETS / "asset_catalog.json"

# ---------------------------------------------------------------------------
# 1. Specs — World Loot (6 upgrades 1x -> 3x)
# ---------------------------------------------------------------------------
LOOT_SPECS: list[SpriteSpec] = [
    SpriteSpec(
        key="loot_scrap_pile",
        category="world/props",
        rel_path="world/props/loot_scrap_pile.png",
        logical_w=24,
        logical_h=16,
        align="bottom",
        pad_hd=2,
        pivot={"x": 12, "y": 16},
        sockets={},
        fallback={"shape": "rect", "color": "#6a6e6a", "label": "SCRAP"},
        tags=["loot", "world"],
    ),
    SpriteSpec(
        key="loot_ammo_box_9mm",
        category="world/props",
        rel_path="world/props/loot_ammo_box_9mm.png",
        logical_w=20,
        logical_h=14,
        align="bottom",
        pad_hd=2,
        pivot={"x": 10, "y": 14},
        sockets={},
        fallback={"shape": "rect", "color": "#6e734c", "label": "9MM"},
        tags=["loot", "world", "ammo"],
    ),
    SpriteSpec(
        key="loot_ammo_box_12g",
        category="world/props",
        rel_path="world/props/loot_ammo_box_12g.png",
        logical_w=20,
        logical_h=14,
        align="bottom",
        pad_hd=2,
        pivot={"x": 10, "y": 14},
        sockets={},
        fallback={"shape": "rect", "color": "#7a4438", "label": "12G"},
        tags=["loot", "world", "ammo"],
    ),
    SpriteSpec(
        key="loot_medkit_world",
        category="world/props",
        rel_path="world/props/loot_medkit_world.png",
        logical_w=16,
        logical_h=14,
        align="bottom",
        pad_hd=2,
        pivot={"x": 8, "y": 14},
        sockets={},
        fallback={"shape": "rect", "color": "#c9ccc4", "label": "MED"},
        tags=["loot", "world", "consumable"],
    ),
    SpriteSpec(
        key="loot_grenade_box",
        category="world/props",
        rel_path="world/props/loot_grenade_box.png",
        logical_w=20,
        logical_h=14,
        align="bottom",
        pad_hd=2,
        pivot={"x": 10, "y": 14},
        sockets={},
        fallback={"shape": "rect", "color": "#556044", "label": "GREN"},
        tags=["loot", "world", "explosive"],
    ),
    SpriteSpec(
        key="loot_keycard_world",
        category="world/props",
        rel_path="world/props/loot_keycard_world.png",
        logical_w=14,
        logical_h=10,
        align="bottom",
        pad_hd=2,
        pivot={"x": 7, "y": 10},
        sockets={},
        fallback={"shape": "rect", "color": "#2dd4bf", "label": "KEY"},
        tags=["loot", "world", "keycard"],
    ),
]

# ---------------------------------------------------------------------------
# 2. Specs — Tactical FX & Hardware (6 upgrades 1x -> 3x)
# ---------------------------------------------------------------------------
FX_SPECS: list[SpriteSpec] = [
    SpriteSpec(
        key="fx_grenade",
        category="world/props",
        rel_path="world/props/fx_grenade.png",
        logical_w=12,
        logical_h=16,
        align="center",
        pad_hd=2,
        pivot={"x": 6, "y": 8},
        sockets={},
        fallback={"shape": "circle", "color": "#5d684a", "label": "GRENADE"},
        tags=["fx", "projectile"],
    ),
    SpriteSpec(
        key="fx_extraction_beacon",
        category="world/props",
        rel_path="world/props/fx_extraction_beacon.png",
        logical_w=24,
        logical_h=48,
        align="bottom",
        pad_hd=3,
        pivot={"x": 12, "y": 48},
        sockets={},
        fallback={"shape": "rect", "color": "#38bdf8", "label": "EXTRACT"},
        tags=["fx", "extraction", "emissive"],
    ),
    SpriteSpec(
        key="fx_grapple_hook",
        category="world/props",
        rel_path="world/props/fx_grapple_hook.png",
        logical_w=10,
        logical_h=10,
        align="center-right",
        pad_hd=1,
        pivot={"x": 10, "y": 5},
        sockets={},
        fallback={"shape": "circle", "color": "#4fd1c5", "label": "HOOK"},
        tags=["fx", "grapple"],
    ),
    SpriteSpec(
        key="fx_muzzle_flash",
        category="world/props",
        rel_path="world/props/fx_muzzle_flash.png",
        logical_w=16,
        logical_h=12,
        align="center-left",
        pad_hd=1,
        pivot={"x": 0, "y": 6},
        sockets={},
        fallback={"shape": "circle", "color": "#f59e0b", "label": "MUZZLE"},
        tags=["fx", "emissive"],
    ),
    SpriteSpec(
        key="fx_dust_puff",
        category="world/props",
        rel_path="world/props/fx_dust_puff.png",
        logical_w=24,
        logical_h=16,
        align="bottom",
        pad_hd=2,
        pivot={"x": 12, "y": 16},
        sockets={},
        fallback={"shape": "circle", "color": "#9a9586", "label": "DUST"},
        tags=["fx", "particles"],
    ),
    SpriteSpec(
        key="fx_smoke",
        category="world/props",
        rel_path="world/props/fx_smoke.png",
        logical_w=24,
        logical_h=32,
        align="bottom",
        pad_hd=2,
        pivot={"x": 12, "y": 32},
        sockets={},
        fallback={"shape": "circle", "color": "#55585a", "label": "SMOKE"},
        tags=["fx", "particles"],
    ),
]

# ---------------------------------------------------------------------------
# 3. Specs — Explosions (4 upgrades) + Reactive Barrel, Oil, Fire (5 NEW)
# ---------------------------------------------------------------------------
EXP_SPECS: list[SpriteSpec] = [
    SpriteSpec(
        key="fx_explosion_flash",
        category="world/props",
        rel_path="world/props/fx_explosion_flash.png",
        logical_w=48,
        logical_h=48,
        align="center",
        pad_hd=4,
        pivot={"x": 24, "y": 24},
        sockets={},
        fallback={"shape": "circle", "color": "#fef08a", "label": "FLASH"},
        tags=["fx", "explosion", "emissive"],
    ),
    SpriteSpec(
        key="fx_explosion_1",
        category="world/props",
        rel_path="world/props/fx_explosion_1.png",
        logical_w=48,
        logical_h=48,
        align="center",
        pad_hd=4,
        pivot={"x": 24, "y": 24},
        sockets={},
        fallback={"shape": "circle", "color": "#f59e0b", "label": "EXP 1"},
        tags=["fx", "explosion", "emissive"],
    ),
    SpriteSpec(
        key="fx_explosion_2",
        category="world/props",
        rel_path="world/props/fx_explosion_2.png",
        logical_w=48,
        logical_h=48,
        align="center",
        pad_hd=4,
        pivot={"x": 24, "y": 24},
        sockets={},
        fallback={"shape": "circle", "color": "#ea580c", "label": "EXP 2"},
        tags=["fx", "explosion", "emissive"],
    ),
    SpriteSpec(
        key="fx_explosion_3",
        category="world/props",
        rel_path="world/props/fx_explosion_3.png",
        logical_w=48,
        logical_h=48,
        align="center",
        pad_hd=4,
        pivot={"x": 24, "y": 24},
        sockets={},
        fallback={"shape": "circle", "color": "#4b5563", "label": "EXP 3"},
        tags=["fx", "explosion"],
    ),
]

HAZARD_PROP_SPECS: list[SpriteSpec] = [
    SpriteSpec(
        key="prop_barrel_explosive",
        category="world/props",
        rel_path="world/props/barrel_explosive.png",
        logical_w=36,
        logical_h=48,
        align="bottom",
        pad_hd=3,
        pivot={"x": 18, "y": 48},
        sockets={},
        fallback={"shape": "rect", "color": "#b83b2a", "label": "FUEL BARREL"},
        tags=["world", "prop", "reactive", "flammable", "explosive"],
    ),
    SpriteSpec(
        key="prop_oil_pool",
        category="world/props",
        rel_path="world/props/oil_pool.png",
        logical_w=64,
        logical_h=12,
        align="bottom",
        pad_hd=2,
        pivot={"x": 32, "y": 12},
        sockets={},
        fallback={"shape": "rect", "color": "#1a1f24", "label": "OIL"},
        tags=["world", "prop", "reactive", "flammable"],
    ),
]

FIRE_SPECS: list[SpriteSpec] = [
    SpriteSpec(
        key="fx_fire_1",
        category="world/props",
        rel_path="world/props/fx_fire_1.png",
        logical_w=32,
        logical_h=36,
        align="bottom",
        pad_hd=3,
        pivot={"x": 16, "y": 36},
        sockets={},
        fallback={"shape": "circle", "color": "#f59e0b", "label": "FIRE 1"},
        tags=["fx", "emissive", "fire"],
    ),
    SpriteSpec(
        key="fx_fire_2",
        category="world/props",
        rel_path="world/props/fx_fire_2.png",
        logical_w=32,
        logical_h=36,
        align="bottom",
        pad_hd=3,
        pivot={"x": 16, "y": 36},
        sockets={},
        fallback={"shape": "circle", "color": "#f59e0b", "label": "FIRE 2"},
        tags=["fx", "emissive", "fire"],
    ),
    SpriteSpec(
        key="fx_fire_3",
        category="world/props",
        rel_path="world/props/fx_fire_3.png",
        logical_w=32,
        logical_h=36,
        align="bottom",
        pad_hd=3,
        pivot={"x": 16, "y": 36},
        sockets={},
        fallback={"shape": "circle", "color": "#f59e0b", "label": "FIRE 3"},
        tags=["fx", "emissive", "fire"],
    ),
]

# ---------------------------------------------------------------------------
# 4. Specs — Industrial Parallax Background Panels (3 NEW)
# ---------------------------------------------------------------------------
PARALLAX_SPECS: list[SpriteSpec] = [
    SpriteSpec(
        key="bg_industrial_pipes",
        category="world/props",
        rel_path="world/props/bg_industrial_pipes.png",
        logical_w=216,
        logical_h=96,
        align="bottom",
        pad_hd=0,
        pivot={"x": 108, "y": 96},
        sockets={},
        fallback={"shape": "rect", "color": "#18201e", "label": "BG PIPES"},
        tags=["world", "background", "parallax"],
    ),
    SpriteSpec(
        key="bg_industrial_machinery",
        category="world/props",
        rel_path="world/props/bg_industrial_machinery.png",
        logical_w=216,
        logical_h=96,
        align="bottom",
        pad_hd=0,
        pivot={"x": 108, "y": 96},
        sockets={},
        fallback={"shape": "rect", "color": "#1a2220", "label": "BG MACH"},
        tags=["world", "background", "parallax"],
    ),
    SpriteSpec(
        key="bg_industrial_arches",
        category="world/props",
        rel_path="world/props/bg_industrial_arches.png",
        logical_w=216,
        logical_h=96,
        align="bottom",
        pad_hd=0,
        pivot={"x": 108, "y": 96},
        sockets={},
        fallback={"shape": "rect", "color": "#19201f", "label": "BG ARCH"},
        tags=["world", "background", "parallax"],
    ),
]

# ---------------------------------------------------------------------------
# 5. Specs — Trader Hero Portrait (1 NEW)
# ---------------------------------------------------------------------------
TRADER_SPEC = SpriteSpec(
    key="ui_portrait_trader",
    category="ui/icons",
    rel_path="ui/icons/portrait_trader.png",
    logical_w=96,
    logical_h=112,
    align="bottom",
    pad_hd=8,
    pivot={"x": 48, "y": 112},
    sockets={},
    fallback={"shape": "capsule", "color": "#8b6f47", "label": "TRADER"},
    tags=["ui", "portrait", "trader"],
)

ALL_SPECS: list[SpriteSpec] = (
    LOOT_SPECS + FX_SPECS + EXP_SPECS + HAZARD_PROP_SPECS + FIRE_SPECS + PARALLAX_SPECS + [TRADER_SPEC]
)
OPAQUE_ALLOWED_KEYS = {"bg_industrial_arches"}


def split_grid(im: Image.Image, cols: int, rows: int) -> list[Image.Image]:
    """Divide uma prancha regular cols x rows da esquerda->direita, cima->baixo."""
    w, h = im.size
    cells: list[Image.Image] = []
    for r in range(rows):
        y0 = int(round(r * h / rows))
        y1 = int(round((r + 1) * h / rows))
        for c in range(cols):
            x0 = int(round(c * w / cols))
            x1 = int(round((c + 1) * w / cols))
            cells.append(im.crop((x0, y0, x1, y1)))
    return cells


def strip_thin_bottom_whiskers(im: Image.Image, max_col_height: int = 8) -> Image.Image:
    """Remove os tracinhos horizontais finos que se estendem além da base dos props."""
    rgba = im.copy()
    w, h = rgba.size
    px = rgba.load()
    alpha = rgba.getchannel("A")
    bbox = alpha.point(lambda v: 255 if v >= 20 else 0).getbbox()
    if bbox is None:
        return rgba
    x0, y0, x1, y1 = bbox
    bottom_band_top = max(y0, y1 - max_col_height - 2)
    for x in range(x0, x1):
        opaque_ys = [y for y in range(y0, y1) if px[x, y][3] >= 20]
        if opaque_ys and len(opaque_ys) <= max_col_height and min(opaque_ys) >= bottom_band_top:
            for y in opaque_ys:
                px[x, y] = (0, 0, 0, 0)
    return rgba


def trim_alpha(im: Image.Image, threshold: int = 20) -> Image.Image:
    alpha = im.getchannel("A")
    bbox = alpha.point(lambda v: 255 if v >= threshold else 0).getbbox()
    if bbox is None:
        raise ValueError("Sprite vazio após chroma key")
    return im.crop(bbox)


def place_in_canvas(trimmed: Image.Image, spec: SpriteSpec, scale_override: float | None = None) -> Image.Image:
    tw, th = spec.hd_w, spec.hd_h
    pad = spec.pad_hd
    avail_w = max(1, tw - pad * 2)
    avail_h = max(1, th - pad * 2)
    if spec.align == "center-left":
        avail_w = max(1, tw - pad)
    elif spec.align == "center-right":
        avail_w = max(1, tw - pad)

    scale = scale_override if scale_override is not None else min(avail_w / trimmed.width, avail_h / trimmed.height)
    nw = max(1, min(tw, int(round(trimmed.width * scale))))
    nh = max(1, min(th, int(round(trimmed.height * scale))))
    resized = trimmed.resize((nw, nh), Image.Resampling.LANCZOS)

    canvas = Image.new("RGBA", (tw, th), (0, 0, 0, 0))
    if spec.align == "bottom":
        ox = (tw - nw) // 2
        oy = th - pad - nh
    elif spec.align == "center":
        ox = (tw - nw) // 2
        oy = (th - nh) // 2
    elif spec.align == "center-left":
        ox = 0
        oy = (th - nh) // 2
    elif spec.align == "center-right":
        ox = tw - nw
        oy = (th - nh) // 2
    else:
        ox = (tw - nw) // 2
        oy = (th - nh) // 2

    canvas.paste(resized, (ox, oy), resized)
    return bleed_transparent_rgb(canvas)


def fit_parallax_panel(trimmed: Image.Image, spec: SpriteSpec) -> Image.Image:
    """Ajusta painel parallax para 648x288 (2.25:1) sem distorção (crop horizontal leve nas bordas)."""
    tw, th = spec.hd_w, spec.hd_h
    target_ar = tw / th
    src_ar = trimmed.width / trimmed.height
    if src_ar > target_ar:
        new_w = int(round(trimmed.height * target_ar))
        dx = (trimmed.width - new_w) // 2
        cropped = trimmed.crop((dx, 0, dx + new_w, trimmed.height))
    else:
        new_h = int(round(trimmed.width / target_ar))
        dy = trimmed.height - new_h
        cropped = trimmed.crop((0, dy, trimmed.width, trimmed.height))
    resized = cropped.resize((tw, th), Image.Resampling.LANCZOS)
    return bleed_transparent_rgb(resized)


def save_staged(spec: SpriteSpec, im: Image.Image) -> None:
    out_path = STAGED_DIR / spec.rel_path
    out_path.parent.mkdir(parents=True, exist_ok=True)
    im.save(out_path, format="PNG", optimize=True)
    print(f"  [OK] {spec.key:26s} -> {spec.rel_path:40s} HD {im.width}x{im.height} (log {spec.logical_w}x{spec.logical_h})")


def process_all() -> dict[str, Image.Image]:
    results: dict[str, Image.Image] = {}

    # 1. Sheet P0-1: World Loot (3x2)
    print("\n--- Sheet P0-1: World Loot (6) ---")
    s1 = Image.open(RAW_DIR / "sheet_p0_1_loot.jpg")
    for cell, spec in zip(split_grid(s1, 3, 2), LOOT_SPECS):
        cleaned = remove_chroma_magenta_clean(cell, hard_excess=66.0, low_excess=18.0, edge_radius=4)
        cleaned = strip_thin_bottom_whiskers(cleaned, max_col_height=8)
        trimmed = trim_alpha(cleaned)
        final = place_in_canvas(trimmed, spec)
        save_staged(spec, final)
        results[spec.key] = final

    # 2. Sheet P0-2: Tactical FX (3x2)
    print("\n--- Sheet P0-2: Tactical FX (6) ---")
    s2 = Image.open(RAW_DIR / "sheet_p0_2_fx.jpg")
    for cell, spec in zip(split_grid(s2, 3, 2), FX_SPECS):
        cleaned = remove_chroma_magenta_clean(cell, hard_excess=68.0, low_excess=18.0, edge_radius=4)
        trimmed = trim_alpha(cleaned)
        if spec.key == "fx_grapple_hook":
            # Remove o pequeno toco de corda na extremidade esquerda antes do colar metálico
            cut_x = int(round(trimmed.width * 0.065))
            trimmed = trim_alpha(trimmed.crop((cut_x, 0, trimmed.width, trimmed.height)))
        final = place_in_canvas(trimmed, spec)
        save_staged(spec, final)
        results[spec.key] = final

    # 3. Sheet P0-3: Explosions + Barrel/Oil + Fire (3x3)
    print("\n--- Sheet P0-3: Explosions, Hazards & Fire (9) ---")
    s3 = Image.open(RAW_DIR / "sheet_p0_3_fire_exp.jpg")
    s3_cells = split_grid(s3, 3, 3)

    # 4 explosões (cells 0..3)
    for cell, spec in zip(s3_cells[0:4], EXP_SPECS):
        cleaned = remove_chroma_magenta_clean(cell, hard_excess=68.0, low_excess=18.0, edge_radius=4)
        trimmed = trim_alpha(cleaned)
        final = place_in_canvas(trimmed, spec)
        save_staged(spec, final)
        results[spec.key] = final

    # Barril explosivo e Poça de óleo (cells 4..5)
    for cell, spec in zip(s3_cells[4:6], HAZARD_PROP_SPECS):
        cleaned = remove_chroma_magenta_clean(cell, hard_excess=66.0, low_excess=18.0, edge_radius=4)
        trimmed = trim_alpha(cleaned)
        final = place_in_canvas(trimmed, spec)
        save_staged(spec, final)
        results[spec.key] = final

    # 3 frames de fogo com escala uniforme compartilhada (cells 6..8)
    fire_trimmed: list[Image.Image] = []
    for cell in s3_cells[6:9]:
        cleaned = remove_chroma_magenta_clean(cell, hard_excess=68.0, low_excess=18.0, edge_radius=4)
        fire_trimmed.append(trim_alpha(cleaned))
    max_fw = max(im.width for im in fire_trimmed)
    max_fh = max(im.height for im in fire_trimmed)
    fire_scale = min(
        (FIRE_SPECS[0].hd_w - FIRE_SPECS[0].pad_hd * 2) / max_fw,
        (FIRE_SPECS[0].hd_h - FIRE_SPECS[0].pad_hd * 2) / max_fh,
    )
    for trimmed, spec in zip(fire_trimmed, FIRE_SPECS):
        final = place_in_canvas(trimmed, spec, scale_override=fire_scale)
        save_staged(spec, final)
        results[spec.key] = final

    # 4. Sheet P0-4: Parallax Background Panels (1x3)
    print("\n--- Sheet P0-4: Industrial Parallax Panels (3) ---")
    s4 = Image.open(RAW_DIR / "sheet_p0_4_parallax.jpg")
    for cell, spec in zip(split_grid(s4, 1, 3), PARALLAX_SPECS):
        cleaned = remove_chroma_magenta_clean(cell, hard_excess=64.0, low_excess=16.0, edge_radius=4)
        trimmed = trim_alpha(cleaned)
        final = fit_parallax_panel(trimmed, spec)
        save_staged(spec, final)
        results[spec.key] = final

    # 5. Sheet P0-5: Trader Portrait (1x1)
    print("\n--- Sheet P0-5: Trader Portrait (1) ---")
    s5 = Image.open(RAW_DIR / "sheet_p0_5_trader.jpg")
    cleaned_t = remove_chroma_magenta_clean(s5, hard_excess=66.0, low_excess=18.0, edge_radius=4)
    trimmed_t = trim_alpha(cleaned_t)
    final_t = place_in_canvas(trimmed_t, TRADER_SPEC)
    save_staged(TRADER_SPEC, final_t)
    results[TRADER_SPEC.key] = final_t

    return results


def verify_qa(images: dict[str, Image.Image]) -> None:
    errors: list[str] = []
    for spec in ALL_SPECS:
        im = images[spec.key]
        if im.mode != "RGBA":
            errors.append(f"{spec.key}: modo {im.mode} != RGBA")
        if im.size != (spec.hd_w, spec.hd_h):
            errors.append(f"{spec.key}: tamanho {im.size} != ({spec.hd_w}, {spec.hd_h})")
        px = im.load()
        transparent = 0
        opaque = 0
        magenta_leaks = 0
        for y in range(im.height):
            for x in range(im.width):
                r, g, b, a = px[x, y]
                if a == 0:
                    transparent += 1
                elif a > 30:
                    opaque += 1
                    if min(r, b) - g > 60:
                        magenta_leaks += 1
        if transparent == 0 and spec.key not in OPAQUE_ALLOWED_KEYS:
            errors.append(f"{spec.key}: 100% opaco (sem alpha real)")
        if opaque == 0:
            errors.append(f"{spec.key}: 100% transparente (vazio)")
        if magenta_leaks > 0:
            errors.append(f"{spec.key}: {magenta_leaks} pixels com resíduo magenta")
    if errors:
        raise RuntimeError("FALHA NO GATE RASTER QA:\n- " + "\n- ".join(errors))
    print(f"\n[QA PASS] Todos os {len(ALL_SPECS)} PNGs HD 3x aprovados (dimensões exatas, alpha real, 0 resíduo magenta).")


def build_qa_sheet(images: dict[str, Image.Image]) -> Path:
    """Gera folha de contato visual em checkerboard + fundo escuro industrial."""
    QA_DIR.mkdir(parents=True, exist_ok=True)
    # Parte 1: 21 sprites (Loot + FX + Exp + Barrel/Oil + Fire) + Trader
    small_specs = LOOT_SPECS + FX_SPECS + EXP_SPECS + HAZARD_PROP_SPECS + FIRE_SPECS + [TRADER_SPEC]
    cols = 6
    rows = (len(small_specs) + cols - 1) // cols
    cell_w, cell_h = 200, 196
    parallax_h = 340
    margin = 20
    header_h = 46

    total_w = margin * 2 + cols * cell_w
    total_h = header_h + rows * cell_h + parallax_h + margin * 2
    canvas = Image.new("RGBA", (total_w, total_h), (11, 15, 14, 255))
    draw = ImageDraw.Draw(canvas)
    draw.text(
        (margin, 14),
        f"QA LOTE P0 (CHIBI 3 + HAZARDS + PARALLAX + TRADER) — {len(ALL_SPECS)} PNGs HD 3x | 0 MAGENTA",
        fill=(210, 232, 220, 255),
    )

    for idx, spec in enumerate(small_specs):
        r, c = divmod(idx, cols)
        x0 = margin + c * cell_w
        y0 = header_h + r * cell_h
        bw, bh = cell_w - 10, cell_h - 32
        bg = draw_checkerboard(bw, bh, tile=10)
        bdraw = ImageDraw.Draw(bg)
        bdraw.rectangle([bw // 2, 0, bw, bh], fill=(17, 23, 21, 255))
        canvas.paste(bg, (x0, y0))
        draw.rectangle([x0, y0, x0 + bw, y0 + bh], outline=(62, 82, 74, 255))

        im = images[spec.key]
        scale = min((bw - 16) / im.width, (bh - 16) / im.height, 2.0)
        pw = max(1, int(round(im.width * scale)))
        ph = max(1, int(round(im.height * scale)))
        prev = im.resize((pw, ph), Image.Resampling.LANCZOS)
        ox = x0 + (bw - pw) // 2
        oy = y0 + (bh - ph) // 2
        canvas.paste(prev, (ox, oy), prev)

        draw.text((x0 + 2, y0 + bh + 3), spec.key[:26], fill=(210, 228, 218, 255))
        draw.text(
            (x0 + 2, y0 + bh + 16),
            f"{spec.logical_w}x{spec.logical_h} -> {im.width}x{im.height}",
            fill=(132, 160, 148, 255),
        )

    # Parte 2: 3 painéis parallax lado a lado embaixo
    py0 = header_h + rows * cell_h + 16
    draw.text((margin, py0), "PAINEIS PARALLAX INDUSTRIAIS (216x96 -> HD 648x288 | 3x)", fill=(168, 204, 188, 255))
    panel_slot_w = (total_w - margin * 2 - 20) // 3
    for idx, spec in enumerate(PARALLAX_SPECS):
        px0 = margin + idx * (panel_slot_w + 10)
        py = py0 + 24
        ph = int(round(panel_slot_w / 2.25))
        bg = draw_checkerboard(panel_slot_w, ph, tile=10)
        bdraw = ImageDraw.Draw(bg)
        bdraw.rectangle([panel_slot_w // 2, 0, panel_slot_w, ph], fill=(14, 19, 18, 255))
        canvas.paste(bg, (px0, py))
        draw.rectangle([px0, py, px0 + panel_slot_w, py + ph], outline=(62, 82, 74, 255))
        im = images[spec.key]
        prev = im.resize((panel_slot_w, ph), Image.Resampling.LANCZOS)
        canvas.paste(prev, (px0, py), prev)
        draw.text((px0 + 2, py + ph + 4), f"{spec.key} (648x288)", fill=(200, 224, 212, 255))

    out_qa = QA_DIR / "contact_sheet_p0_lote3.png"
    canvas.save(out_qa, format="PNG", optimize=True)
    print(f"[QA SHEET] Salvo em: {out_qa}")
    return out_qa


def publish_to_public() -> None:
    print("\n--- Publicando 25 PNGs HD 3x em ./public/assets/ ---")
    for spec in ALL_SPECS:
        src = STAGED_DIR / spec.rel_path
        dst = PUB_ASSETS / spec.rel_path
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)

    with open(CATALOG_PATH, "r", encoding="utf-8") as f:
        catalog = json.load(f)

    assets = catalog["assets"]
    upgraded = 0
    added = 0
    for spec in ALL_SPECS:
        entry = {
            "key": spec.key,
            "category": spec.category,
            "path": f"assets/{spec.rel_path}",
            "width": spec.logical_w,
            "height": spec.logical_h,
            "pixelDensity": PIXEL_DENSITY,
            "pivot": spec.pivot,
            "sockets": spec.sockets,
            "fallback": spec.fallback,
            "tags": spec.tags,
            "available": True,
        }
        if spec.key in assets:
            upgraded += 1
        else:
            added += 1
        assets[spec.key] = entry

    with open(CATALOG_PATH, "w", encoding="utf-8") as f:
        json.dump(catalog, f, indent=2, ensure_ascii=False)
        f.write("\n")

    print(
        f"[PUBLISH OK] {upgraded} upgrades (1x->3x) + {added} novos assets publicados. "
        f"Total no catálogo: {len(assets)}."
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Processa Lote P0 (Chibi 3 + Hazards + Parallax + Trader).")
    parser.add_argument("--publish", action="store_true", help="Publica em public/assets e atualiza asset_catalog.json.")
    args = parser.parse_args()

    images = process_all()
    verify_qa(images)
    build_qa_sheet(images)
    if args.publish:
        publish_to_public()


if __name__ == "__main__":
    main()
