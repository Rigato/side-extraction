#!/usr/bin/env python3
"""Pipeline de processamento HD 3x do Lote Chibi 2 (8 Tiles + 14 Props).

Processa automaticamente todos os sheets presentes em `./art-raw/chibi/lote-2/raw/`:
- `sheet_tiles_raw.jpg`              -> 6 tiles base + 2 endcaps de plataforma (8 PNGs HD 3x)
- `sheet_props_hero_raw.jpg`         -> 5 hero props (crate, barrel, barricade_fragile, vault_door, locker)
- `sheet_props_tech_raw.jpg`         -> 5 props técnicos (terminal, keycard_reader, valve, sign, rubble)
- `sheet_props_ceiling_pipes_raw.jpg`-> 4 props arquitetônicos (pipes, light_fixture, vent_duct, cables)

Gera folhas de QA (contact sheet + teste de repetição 3x3 de tiles + sala montada com
Operador Chibi 1.6H) e publica com `--publish`.

Uso:
  python3 scripts/assets/process_chibi_v2.py --publish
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
    extract_components,
    fit_sprite,
    remove_chroma_magenta_clean,
    sort_boxes_rows,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
LOTE_DIR = REPO_ROOT / "art-raw" / "chibi" / "lote-2"
RAW_DIR = LOTE_DIR / "raw"
STAGED_DIR = LOTE_DIR / "staged"
QA_DIR = LOTE_DIR / "qa"
PUB_ASSETS = REPO_ROOT / "public" / "assets"

SOLID_TILE_KEYS = {
    "tile_industrial_floor",
    "tile_industrial_floor_b",
    "tile_grate_floor",
    "tile_industrial_wall",
    "tile_industrial_wall_b",
}

TILES_SHEET_SPECS = [
    SpriteSpec(
        key="tile_industrial_floor",
        category="world/tiles",
        rel_path="world/tiles/industrial_floor.png",
        logical_w=48,
        logical_h=48,
        align="center",
        pad_hd=0,
        pivot={"x": 0, "y": 0},
        sockets={},
        fallback={"shape": "rect", "color": "#343b34", "label": "FLOOR"},
        tags=["world", "tile"],
    ),
    SpriteSpec(
        key="tile_industrial_floor_b",
        category="world/tiles",
        rel_path="world/tiles/industrial_floor_b.png",
        logical_w=48,
        logical_h=48,
        align="center",
        pad_hd=0,
        pivot={"x": 0, "y": 0},
        sockets={},
        fallback={"shape": "rect", "color": "#343b34", "label": "FLOOR B"},
        tags=["world", "tile", "variant"],
    ),
    SpriteSpec(
        key="tile_grate_floor",
        category="world/tiles",
        rel_path="world/tiles/grate_floor.png",
        logical_w=48,
        logical_h=48,
        align="center",
        pad_hd=0,
        pivot={"x": 0, "y": 0},
        sockets={},
        fallback={"shape": "rect", "color": "#46504a", "label": "GRATE B"},
        tags=["world", "tile"],
    ),
    SpriteSpec(
        key="tile_industrial_wall",
        category="world/tiles",
        rel_path="world/tiles/industrial_wall.png",
        logical_w=48,
        logical_h=48,
        align="center",
        pad_hd=0,
        pivot={"x": 0, "y": 0},
        sockets={},
        fallback={"shape": "rect", "color": "#2a312a", "label": "WALL"},
        tags=["world", "tile"],
    ),
    SpriteSpec(
        key="tile_industrial_wall_b",
        category="world/tiles",
        rel_path="world/tiles/industrial_wall_b.png",
        logical_w=48,
        logical_h=48,
        align="center",
        pad_hd=0,
        pivot={"x": 0, "y": 0},
        sockets={},
        fallback={"shape": "rect", "color": "#2a312a", "label": "WALL B"},
        tags=["world", "tile", "variant"],
    ),
    SpriteSpec(
        key="tile_metal_platform",
        category="world/tiles",
        rel_path="world/tiles/metal_platform.png",
        logical_w=48,
        logical_h=48,
        align="top",
        pad_hd=0,
        pivot={"x": 0, "y": 0},
        sockets={},
        fallback={"shape": "rect", "color": "#46504a", "label": "GRATE"},
        tags=["world", "tile"],
    ),
]

ENDCAP_SPECS = [
    SpriteSpec(
        key="tile_platform_endcap_l",
        category="world/tiles",
        rel_path="world/tiles/platform_endcap_l.png",
        logical_w=6,
        logical_h=12,
        align="center",
        pad_hd=0,
        pivot={"x": 6, "y": 0},
        sockets={},
        fallback={"shape": "rect", "color": "#46504a", "label": "CAP L"},
        tags=["world", "tile", "platform"],
    ),
    SpriteSpec(
        key="tile_platform_endcap_r",
        category="world/tiles",
        rel_path="world/tiles/platform_endcap_r.png",
        logical_w=6,
        logical_h=12,
        align="center",
        pad_hd=0,
        pivot={"x": 0, "y": 0},
        sockets={},
        fallback={"shape": "rect", "color": "#46504a", "label": "CAP R"},
        tags=["world", "tile", "platform"],
    ),
]

TECH_PROPS_SPECS = [
    SpriteSpec(
        key="prop_terminal",
        category="world/props",
        rel_path="world/props/terminal.png",
        logical_w=36,
        logical_h=40,
        align="bottom",
        pad_hd=3,
        pivot={"x": 18, "y": 40},
        sockets={},
        fallback={"shape": "rect", "color": "#3d4642", "label": "TERM"},
        tags=["world", "prop"],
    ),
    SpriteSpec(
        key="prop_keycard_reader",
        category="world/props",
        rel_path="world/props/keycard_reader.png",
        logical_w=12,
        logical_h=16,
        align="bottom",
        pad_hd=2,
        pivot={"x": 6, "y": 16},
        sockets={},
        fallback={"shape": "rect", "color": "#49565a", "label": "READER"},
        tags=["world", "prop", "vault", "emissive"],
    ),
    SpriteSpec(
        key="prop_valve",
        category="world/props",
        rel_path="world/props/valve.png",
        logical_w=16,
        logical_h=24,
        align="bottom",
        pad_hd=2,
        pivot={"x": 8, "y": 24},
        sockets={},
        fallback={"shape": "rect", "color": "#6f4534", "label": "VALVE"},
        tags=["world", "prop"],
    ),
    SpriteSpec(
        key="prop_sign_industrial",
        category="world/props",
        rel_path="world/props/sign_industrial.png",
        logical_w=24,
        logical_h=16,
        align="center",
        pad_hd=2,
        pivot={"x": 12, "y": 8},
        sockets={},
        fallback={"shape": "rect", "color": "#7b6538", "label": "SIGN"},
        tags=["world", "prop", "emissive"],
    ),
    SpriteSpec(
        key="prop_rubble",
        category="world/props",
        rel_path="world/props/rubble.png",
        logical_w=48,
        logical_h=24,
        align="bottom",
        pad_hd=2,
        pivot={"x": 24, "y": 24},
        sockets={},
        fallback={"shape": "rect", "color": "#4f5450", "label": "RUBBLE"},
        tags=["world", "prop"],
    ),
]

CEILING_PIPES_SPECS = [
    SpriteSpec(
        key="prop_pipes",
        category="world/props",
        rel_path="world/props/pipes.png",
        logical_w=48,
        logical_h=24,
        align="center",
        pad_hd=2,
        pivot={"x": 24, "y": 24},
        sockets={},
        fallback={"shape": "rect", "color": "#4f433a", "label": "PIPES"},
        tags=["world", "prop"],
    ),
    SpriteSpec(
        key="prop_light_fixture",
        category="world/props",
        rel_path="world/props/light_fixture.png",
        logical_w=48,
        logical_h=12,
        align="top",
        pad_hd=2,
        pivot={"x": 24, "y": 0},
        sockets={},
        fallback={"shape": "rect", "color": "#8eb4a6", "label": "LIGHT"},
        tags=["world", "prop", "emissive"],
    ),
    SpriteSpec(
        key="prop_vent_duct",
        category="world/props",
        rel_path="world/props/vent_duct.png",
        logical_w=48,
        logical_h=24,
        align="top",
        pad_hd=2,
        pivot={"x": 24, "y": 0},
        sockets={},
        fallback={"shape": "rect", "color": "#49524e", "label": "VENT"},
        tags=["world", "prop"],
    ),
    SpriteSpec(
        key="prop_cables",
        category="world/props",
        rel_path="world/props/cables.png",
        logical_w=48,
        logical_h=24,
        align="top",
        pad_hd=2,
        pivot={"x": 24, "y": 0},
        sockets={},
        fallback={"shape": "rect", "color": "#2f3532", "label": "CABLES"},
        tags=["world", "prop", "ceiling"],
    ),
]

HERO_PROPS_SPECS = [
    SpriteSpec(
        key="prop_crate",
        category="world/props",
        rel_path="world/props/crate.png",
        logical_w=48,
        logical_h=48,
        align="bottom",
        pad_hd=2,
        pivot={"x": 24, "y": 48},
        sockets={},
        fallback={"shape": "rect", "color": "#6b583c", "label": "CRATE"},
        tags=["world", "prop"],
    ),
    SpriteSpec(
        key="prop_barrel",
        category="world/props",
        rel_path="world/props/barrel.png",
        logical_w=36,
        logical_h=48,
        align="bottom",
        pad_hd=2,
        pivot={"x": 18, "y": 48},
        sockets={},
        fallback={"shape": "rect", "color": "#7b4e2b", "label": "BARREL"},
        tags=["world", "prop", "reactive"],
    ),
    SpriteSpec(
        key="prop_barricade_fragile",
        category="world/props",
        rel_path="world/props/barricade_fragile.png",
        logical_w=48,
        logical_h=48,
        align="bottom",
        pad_hd=0,
        pivot={"x": 24, "y": 48},
        sockets={},
        fallback={"shape": "rect", "color": "#b08437", "label": "FRAGILE"},
        tags=["world", "prop", "destructible", "emissive"],
    ),
    SpriteSpec(
        key="prop_vault_door",
        category="world/props",
        rel_path="world/props/vault_door.png",
        logical_w=48,
        logical_h=96,
        align="bottom",
        pad_hd=0,
        pivot={"x": 24, "y": 96},
        sockets={"reader": {"x": 46, "y": 48}},
        fallback={"shape": "rect", "color": "#4a524d", "label": "VAULT"},
        tags=["world", "prop", "vault", "emissive"],
    ),
    SpriteSpec(
        key="prop_locker",
        category="world/props",
        rel_path="world/props/locker.png",
        logical_w=48,
        logical_h=64,
        align="bottom",
        pad_hd=2,
        pivot={"x": 24, "y": 64},
        sockets={},
        fallback={"shape": "rect", "color": "#444c47", "label": "LOCKER"},
        tags=["world", "prop"],
    ),
]


def fit_solid_tile(crop: Image.Image, tw: int, th: int) -> Image.Image:
    """Recorta um bloco quadrado sólido (100% full-bleed sem borda magenta) em tw x th."""
    alpha = crop.getchannel("A")
    mask = alpha.point(lambda v: 255 if v >= 200 else 0)
    bbox = mask.getbbox()
    if bbox is None:
        raise ValueError("Tile sólido vazio após chroma key.")
    # Recua 3 px internamente para eliminar qualquer anti-aliasing da borda magenta
    x0, y0, x1, y1 = bbox
    inset = 3
    if (x1 - x0) > inset * 4 and (y1 - y0) > inset * 4:
        x0 += inset
        y0 += inset
        x1 -= inset
        y1 -= inset
    trimmed = crop.crop((x0, y0, x1, y1))
    # Garante 100% opaco (RGB -> RGBA alpha=255) para tiles sólidos de piso/parede
    solid = Image.new("RGBA", trimmed.size, (32, 38, 35, 255))
    solid.paste(trimmed, (0, 0), trimmed)
    return solid.resize((tw, th), Image.Resampling.LANCZOS)


def fit_platform_tile(crop: Image.Image, tw: int = 144, th: int = 144, strip_h: int = 36) -> Image.Image:
    """Encaixa a viga horizontal da plataforma nos `strip_h` px superiores de um tile 144x144 (resto alpha=0)."""
    alpha = crop.getchannel("A")
    mask = alpha.point(lambda v: 255 if v >= 40 else 0)
    bbox = mask.getbbox()
    if bbox is None:
        raise ValueError("Plataforma vazia após chroma key.")
    x0, y0, x1, y1 = bbox
    # Leve recuo horizontal (2px) para repetir sem costura lateral
    if (x1 - x0) > 16:
        x0 += 2
        x1 -= 2
    trimmed = crop.crop((x0, y0, x1, y1))
    # Estica exatamente para preencher 144 x 36 (laje fina de 12 px lógicos * 3x HD)
    beam = trimmed.resize((tw, strip_h), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (tw, th), (0, 0, 0, 0))
    canvas.paste(beam, (0, 0), beam)
    return bleed_transparent_rgb(canvas)


def craft_platform_endcaps(platform_hd: Image.Image) -> tuple[Image.Image, Image.Image]:
    """Cria endcaps 18x36 (6x12 lógicos HD 3x) com suporte rebitado combinando exatamente com a plataforma."""
    w, h = 18, 36
    # Amostra a paleta real da borda da plataforma para costura invisível
    strip = platform_hd.crop((0, 0, platform_hd.width, h))

    def make_cap(side: str) -> Image.Image:
        cap = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        # Base recortada da própria viga (extremidade esquerda ou direita)
        sample = strip.crop((0, 0, w, h)) if side == "left" else strip.crop((strip.width - w, 0, strip.width, h))
        cap.paste(sample, (0, 0), sample)
        draw = ImageDraw.Draw(cap)
        outline = (18, 22, 20, 255)
        steel_dark = (46, 54, 50, 255)
        steel_mid = (72, 82, 76, 255)
        steel_hi = (104, 116, 108, 255)
        bolt = (30, 36, 33, 255)

        if side == "left":
            # Chapa de fechamento vertical na borda esquerda (x=2..10)
            draw.rectangle([2, 1, 11, h - 2], fill=steel_mid, outline=outline, width=2)
            draw.rectangle([4, 3, 9, 9], fill=steel_hi)
            draw.rectangle([4, h - 9, 9, h - 4], fill=steel_dark)
            draw.ellipse([5, 6, 8, 9], fill=bolt)
            draw.ellipse([5, h - 10, 8, h - 7], fill=bolt)
            # Limpa colunas 0..1 fora do contorno
            for yy in range(h):
                cap.putpixel((0, yy), (0, 0, 0, 0))
                cap.putpixel((1, yy), (0, 0, 0, 0))
        else:
            # Chapa de fechamento vertical na borda direita (x=6..15)
            draw.rectangle([6, 1, w - 3, h - 2], fill=steel_mid, outline=outline, width=2)
            draw.rectangle([8, 3, w - 5, 9], fill=steel_hi)
            draw.rectangle([8, h - 9, w - 5, h - 4], fill=steel_dark)
            draw.ellipse([9, 6, 12, 9], fill=bolt)
            draw.ellipse([9, h - 10, 12, h - 7], fill=bolt)
            for yy in range(h):
                cap.putpixel((w - 1, yy), (0, 0, 0, 0))
                cap.putpixel((w - 2, yy), (0, 0, 0, 0))
        return bleed_transparent_rgb(cap)

    return make_cap("left"), make_cap("right")


def process_tiles_sheet(sheet_path: Path) -> tuple[list[SpriteSpec], dict[str, Image.Image]]:
    print(f"Processando {sheet_path.name} (6 tiles + 2 endcaps)...")
    raw = Image.open(sheet_path)
    keyed = remove_chroma_magenta_clean(raw)
    boxes = extract_components(keyed)
    ordered = sort_boxes_rows(boxes, [3, 3])

    specs: list[SpriteSpec] = []
    results: dict[str, Image.Image] = {}
    for spec, box in zip(TILES_SHEET_SPECS, ordered):
        crop = keyed.crop(box)
        if spec.key == "tile_metal_platform":
            final_img = fit_platform_tile(crop, spec.hd_w, spec.hd_h, strip_h=12 * PIXEL_DENSITY)
        else:
            final_img = fit_solid_tile(crop, spec.hd_w, spec.hd_h)
        out_path = STAGED_DIR / spec.rel_path
        out_path.parent.mkdir(parents=True, exist_ok=True)
        final_img.save(out_path, format="PNG", optimize=True)
        results[spec.key] = final_img
        specs.append(spec)
        print(f"  [OK] {spec.key:26s} -> {spec.rel_path:36s} HD {final_img.width}x{final_img.height}")

    # Deriva endcap_l e endcap_r com a mesma altura/paleta da plataforma
    cap_l, cap_r = craft_platform_endcaps(results["tile_metal_platform"])
    for spec, img in zip(ENDCAP_SPECS, (cap_l, cap_r)):
        out_path = STAGED_DIR / spec.rel_path
        out_path.parent.mkdir(parents=True, exist_ok=True)
        img.save(out_path, format="PNG", optimize=True)
        results[spec.key] = img
        specs.append(spec)
        print(f"  [OK] {spec.key:26s} -> {spec.rel_path:36s} HD {img.width}x{img.height}")

    return specs, results


def process_prop_sheet(
    sheet_path: Path,
    specs: list[SpriteSpec],
    row_counts: list[int],
) -> dict[str, Image.Image]:
    print(f"Processando {sheet_path.name} ({len(specs)} props)...")
    raw = Image.open(sheet_path)
    keyed = remove_chroma_magenta_clean(raw)
    boxes = extract_components(keyed)
    ordered = sort_boxes_rows(boxes, row_counts)

    results: dict[str, Image.Image] = {}
    for spec, box in zip(specs, ordered):
        crop = keyed.crop(box)
        if spec.key == "prop_vault_door":
            # Enche a altura de 2 tiles (144x288) mantendo proporção centrada na base
            final_img = fit_sprite(crop, spec)
        else:
            final_img = fit_sprite(crop, spec)
        out_path = STAGED_DIR / spec.rel_path
        out_path.parent.mkdir(parents=True, exist_ok=True)
        final_img.save(out_path, format="PNG", optimize=True)
        results[spec.key] = final_img
        print(
            f"  [OK] {spec.key:26s} -> {spec.rel_path:36s} "
            f"HD {final_img.width}x{final_img.height} (lógico {spec.logical_w}x{spec.logical_h})"
        )
    return results


def verify_raster_qa_v2(specs: list[SpriteSpec], images: dict[str, Image.Image]) -> None:
    errors: list[str] = []
    for spec in specs:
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
        if spec.key not in SOLID_TILE_KEYS and transparent == 0:
            errors.append(f"{spec.key}: sem transparência alpha")
        if opaque == 0:
            errors.append(f"{spec.key}: vazio")
        if magenta_leaks > 0:
            errors.append(f"{spec.key}: {magenta_leaks} pixels magenta")

    # Validação específica da plataforma fina: parte inferior (y >= 38) deve ser 100% transparente
    if "tile_metal_platform" in images:
        plat = images["tile_metal_platform"]
        pa = plat.getchannel("A")
        lower_max = pa.crop((0, 38, plat.width, plat.height)).getextrema()[1]
        if lower_max > 0:
            errors.append(f"tile_metal_platform: alpha={lower_max} abaixo da laje de 36px")

    if errors:
        raise RuntimeError("FALHA NO GATE RASTER QA v2:\n- " + "\n- ".join(errors))
    print(f"[QA PASS] Todos os {len(specs)} PNGs HD 3x do Lote 2 aprovados (dimensões, alpha/opacidade, 0 magenta).")


def build_contact_sheet_v2b(specs: list[SpriteSpec], images: dict[str, Image.Image]) -> Path:
    cols = 5
    cell_w, cell_h = 230, 210
    rows = (len(specs) + cols - 1) // cols
    sheet = Image.new("RGBA", (cols * cell_w, rows * cell_h + 44), (16, 20, 18, 255))
    draw = ImageDraw.Draw(sheet)
    draw.text(
        (16, 14),
        f"LOTE CHIBI 2B — 8 TILES + 5 HERO PROPS HD 3x ({len(specs)} PNGs | PIXELDENSITY=3)",
        fill=(210, 224, 212, 255),
    )

    for idx, spec in enumerate(specs):
        r, c = divmod(idx, cols)
        x0 = c * cell_w + 10
        y0 = r * cell_h + 48
        box_w, box_h = cell_w - 20, cell_h - 46

        bg = draw_checkerboard(box_w, box_h, tile=8)
        bdraw = ImageDraw.Draw(bg)
        bdraw.rectangle([box_w // 2, 0, box_w, box_h], fill=(20, 25, 23, 255))
        sheet.paste(bg, (x0, y0))
        draw.rectangle([x0, y0, x0 + box_w, y0 + box_h], outline=(62, 76, 68, 255), width=1)

        im = images[spec.key]
        scale = min((box_w - 16) / im.width, (box_h - 16) / im.height, 2.5)
        disp = im.resize(
            (max(1, int(round(im.width * scale))), max(1, int(round(im.height * scale)))),
            Image.Resampling.LANCZOS,
        )
        px = x0 + (box_w - disp.width) // 2
        py = y0 + (box_h - disp.height) // 2
        sheet.paste(disp, (px, py), disp)

        draw.text((x0 + 2, y0 + box_h + 4), spec.key, fill=(215, 226, 218, 255))
        draw.text(
            (x0 + 2, y0 + box_h + 18),
            f"log {spec.logical_w}x{spec.logical_h} | HD {spec.hd_w}x{spec.hd_h}",
            fill=(136, 156, 142, 255),
        )

    QA_DIR.mkdir(parents=True, exist_ok=True)
    out = QA_DIR / "contact_sheet_lote2b.png"
    sheet.save(out, format="PNG")
    return out


def build_tiles_repeat_and_room_qa(images: dict[str, Image.Image]) -> Path:
    """Testa repetição 3x3 de tiles + plataforma com endcaps + sala montada com Chibi Operator."""
    w, h = 1152, 720
    canvas = Image.new("RGBA", (w, h), (14, 18, 17, 255))
    draw = ImageDraw.Draw(canvas)
    draw.text(
        (20, 12),
        "QA REPETICAO 3x3 (TILES HD 3x) + COMPOSICAO DE SALA COM OPERADOR CHIBI 1.6H",
        fill=(210, 230, 218, 255),
    )

    # Linha superior: 4 blocos de repetição (escala 0.5 do HD = 72px por tile -> 3x3 = 216x216)
    ts = 72
    def paste_grid(x0: int, y0: int, label: str, keys_3x3: list[list[str]]) -> None:
        for ry in range(3):
            for rx in range(3):
                t = images[keys_3x3[ry][rx]].resize((ts, ts), Image.Resampling.LANCZOS)
                canvas.paste(t, (x0 + rx * ts, y0 + ry * ts), t)
        draw.rectangle([x0, y0, x0 + 3 * ts, y0 + 3 * ts], outline=(70, 92, 82, 255))
        draw.text((x0, y0 + 3 * ts + 6), label, fill=(184, 210, 196, 255))

    paste_grid(
        20,
        42,
        "FLOOR A + B (3x3)",
        [
            ["tile_industrial_floor", "tile_industrial_floor_b", "tile_industrial_floor"],
            ["tile_industrial_floor", "tile_industrial_floor", "tile_industrial_floor_b"],
            ["tile_industrial_floor_b", "tile_industrial_floor", "tile_industrial_floor"],
        ],
    )
    paste_grid(
        276,
        42,
        "WALL A + B (3x3)",
        [
            ["tile_industrial_wall", "tile_industrial_wall", "tile_industrial_wall"],
            ["tile_industrial_wall", "tile_industrial_wall_b", "tile_industrial_wall"],
            ["tile_industrial_wall", "tile_industrial_wall", "tile_industrial_wall"],
        ],
    )
    paste_grid(
        532,
        42,
        "GRATE FLOOR (3x3)",
        [["tile_grate_floor"] * 3 for _ in range(3)],
    )

    # Plataforma com endcaps à direita
    px0, py0 = 796, 42
    draw.rectangle([px0, py0, px0 + 320, py0 + 216], fill=(22, 28, 25, 255), outline=(70, 92, 82, 255))
    plat = images["tile_metal_platform"].resize((96, 96), Image.Resampling.LANCZOS)
    cap_l = images["tile_platform_endcap_l"].resize((12, 24), Image.Resampling.LANCZOS)
    cap_r = images["tile_platform_endcap_r"].resize((12, 24), Image.Resampling.LANCZOS)
    canvas.paste(cap_l, (px0 + 16 - 12, py0 + 96), cap_l)
    for k in range(3):
        canvas.paste(plat, (px0 + 16 + k * 96, py0 + 96), plat)
    canvas.paste(cap_r, (px0 + 16 + 3 * 96, py0 + 96), cap_r)
    draw.text((px0, py0 + 222), "METAL PLATFORM + ENDCAPS L/R (2x)", fill=(184, 210, 196, 255))

    # Linha inferior: mini-sala 2x lógico (96px por tile, 11 tiles x 4 tiles = 1056x384)
    rx0, ry0 = 48, 306
    t2 = 96  # 48px lógico * 2x
    room_w, room_h = 11 * t2, 4 * t2
    # Fundo de paredes escurecidas (simulando fundo de sala)
    wall_a = images["tile_industrial_wall"].resize((t2, t2), Image.Resampling.LANCZOS)
    wall_b = images["tile_industrial_wall_b"].resize((t2, t2), Image.Resampling.LANCZOS)
    floor_a = images["tile_industrial_floor"].resize((t2, t2), Image.Resampling.LANCZOS)
    floor_b = images["tile_industrial_floor_b"].resize((t2, t2), Image.Resampling.LANCZOS)

    # Escurece levemente as paredes de fundo para leitura
    def dim(im: Image.Image, f: float) -> Image.Image:
        out = im.copy()
        p = out.load()
        for yy in range(out.height):
            for xx in range(out.width):
                r, g, b, a = p[xx, yy]
                p[xx, yy] = (int(r * f), int(g * f), int(b * f), a)
        return out

    bg_wall_a = dim(wall_a, 0.58)
    bg_wall_b = dim(wall_b, 0.58)
    for gy in range(4):
        for gx in range(11):
            tx, ty = rx0 + gx * t2, ry0 + gy * t2
            if gy == 3:
                canvas.paste(floor_b if gx in (2, 7) else floor_a, (tx, ty), floor_a)
            elif gy == 0 or gx in (0, 10):
                canvas.paste(wall_a, (tx, ty), wall_a)
            else:
                canvas.paste(bg_wall_b if (gx == 4 and gy == 2) else bg_wall_a, (tx, ty), bg_wall_a)

    # Plataforma one-way no meio (tiles 4..6, linha 2 topo)
    plat2 = images["tile_metal_platform"].resize((t2, t2), Image.Resampling.LANCZOS)
    cl2 = images["tile_platform_endcap_l"].resize((12, 24), Image.Resampling.LANCZOS)
    cr2 = images["tile_platform_endcap_r"].resize((12, 24), Image.Resampling.LANCZOS)
    canvas.paste(cl2, (rx0 + 4 * t2 - 12, ry0 + 2 * t2), cl2)
    for gx in (4, 5, 6):
        canvas.paste(plat2, (rx0 + gx * t2, ry0 + 2 * t2), plat2)
    canvas.paste(cr2, (rx0 + 7 * t2, ry0 + 2 * t2), cr2)

    # Props no piso (linha de chão = ry0 + 3 * t2)
    floor_y = ry0 + 3 * t2
    def place_prop(key: str, lw: int, lh: int, cx: int, bottom_y: int) -> None:
        src = images.get(key)
        if src is None:
            p = PUB_ASSETS / "world" / "props" / f"{key.removeprefix('prop_')}.png"
            if p.exists():
                src = Image.open(p).convert("RGBA")
        if src is None:
            return
        im = src.resize((lw * 2, lh * 2), Image.Resampling.LANCZOS)
        canvas.paste(im, (cx - im.width // 2, bottom_y - im.height), im)

    place_prop("prop_crate", 48, 48, rx0 + int(1.8 * t2), floor_y)
    place_prop("prop_barrel", 36, 48, rx0 + int(2.7 * t2), floor_y)
    place_prop("prop_locker", 48, 64, rx0 + int(4.5 * t2), floor_y)
    place_prop("prop_barricade_fragile", 48, 48, rx0 + int(6.5 * t2), floor_y)
    place_prop("prop_vault_door", 48, 96, rx0 + int(8.2 * t2), floor_y)
    place_prop("prop_keycard_reader", 12, 16, rx0 + int(8.9 * t2), floor_y - 84)
    place_prop("prop_terminal", 36, 40, rx0 + int(9.4 * t2), floor_y)

    # Teto: luminárias + cabos
    for key, lw, lh, cx in (
        ("prop_light_fixture", 48, 12, rx0 + int(2.5 * t2)),
        ("prop_cables", 48, 24, rx0 + int(5.5 * t2)),
        ("prop_light_fixture", 48, 12, rx0 + int(8.2 * t2)),
    ):
        p = PUB_ASSETS / "world" / "props" / f"{key.removeprefix('prop_')}.png"
        if p.exists():
            im = Image.open(p).convert("RGBA").resize((lw * 2, lh * 2), Image.Resampling.LANCZOS)
            canvas.paste(im, (cx - im.width // 2, ry0 + t2), im)

    # Operador Chibi 1.6H (escala 2x lógico = 104px de altura total) em pé na frente do locker
    op_body = PUB_ASSETS / "characters/operator/body.png"
    op_foot = PUB_ASSETS / "characters/operator/foot.png"
    op_pack = PUB_ASSETS / "characters/operator/backpack.png"
    smg_p = PUB_ASSETS / "weapons/smg.png"
    if op_body.exists() and op_foot.exists() and op_pack.exists():
        op_x = rx0 + int(3.55 * t2)
        foot_im = Image.open(op_foot).convert("RGBA").resize((28, 20), Image.Resampling.LANCZOS)
        pack_im = Image.open(op_pack).convert("RGBA").resize((40, 48), Image.Resampling.LANCZOS)
        body_im = Image.open(op_body).convert("RGBA").resize((72, 88), Image.Resampling.LANCZOS)
        canvas.paste(foot_im, (op_x - 24, floor_y - 20), foot_im)
        canvas.paste(pack_im, (op_x - 52, floor_y - 16 - 50), pack_im)
        canvas.paste(body_im, (op_x - 36, floor_y - 16 - 88), body_im)
        canvas.paste(foot_im, (op_x - 4, floor_y - 20), foot_im)
        if smg_p.exists():
            smg_im = Image.open(smg_p).convert("RGBA").resize((76, 40), Image.Resampling.LANCZOS)
            canvas.paste(smg_im, (op_x + 2, floor_y - 62), smg_im)

    draw.rectangle([rx0, ry0, rx0 + room_w, ry0 + room_h], outline=(79, 209, 197, 255), width=2)
    draw.text((rx0, ry0 + room_h + 6), "SALA HARMONIZADA HD 3x (2x zoom lógico): crate | barrel | Chibi 1.6H | locker | platform | barricade | vault door + reader | terminal", fill=(160, 218, 198, 255))

    QA_DIR.mkdir(parents=True, exist_ok=True)
    out = QA_DIR / "tiles_repeat_and_room_qa.png"
    canvas.save(out, format="PNG")
    return out


def publish_patch(patch: dict[str, dict[str, object]]) -> None:
    for key, entry in patch.items():
        rel = str(entry["path"]).removeprefix("assets/")
        src = STAGED_DIR / rel
        dst = PUB_ASSETS / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)

    cat_path = PUB_ASSETS / "asset_catalog.json"
    catalog = json.loads(cat_path.read_text(encoding="utf-8"))
    for key, entry in patch.items():
        catalog["assets"][key] = entry
    cat_path.write_text(json.dumps(catalog, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"[PUBLISH] {len(patch)} PNGs HD 3x publicados em {PUB_ASSETS} e mesclados no catálogo.")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--publish", action="store_true", help="Copia PNGs para public/assets e atualiza catálogo.")
    args = parser.parse_args()

    processed_specs: list[SpriteSpec] = []
    images: dict[str, Image.Image] = {}

    # 1. Tiles (Lote 2B)
    tiles_path = RAW_DIR / "sheet_tiles_raw.jpg"
    tile_specs_out: list[SpriteSpec] = []
    if tiles_path.exists():
        tspecs, timgs = process_tiles_sheet(tiles_path)
        tile_specs_out.extend(tspecs)
        processed_specs.extend(tspecs)
        images.update(timgs)

    # 2. Props (Hero = Lote 2B, Tech + Ceiling = Lote 2A)
    hero_specs_out: list[SpriteSpec] = []
    batches = [
        ("sheet_props_hero_raw.jpg", HERO_PROPS_SPECS, [3, 2], True),
        ("sheet_props_tech_raw.jpg", TECH_PROPS_SPECS, [3, 2], False),
        ("sheet_props_ceiling_pipes_raw.jpg", CEILING_PIPES_SPECS, [2, 2], False),
    ]
    for filename, specs, row_counts, is_2b in batches:
        path = RAW_DIR / filename
        if path.exists():
            images.update(process_prop_sheet(path, specs, row_counts))
            processed_specs.extend(specs)
            if is_2b:
                hero_specs_out.extend(specs)
        else:
            print(f"[SKIP] {filename} ainda não gerado.")

    if not processed_specs:
        raise RuntimeError("Nenhum sheet encontrado em art-raw/chibi/lote-2/raw/.")

    verify_raster_qa_v2(processed_specs, images)

    lote2b_specs = tile_specs_out + hero_specs_out
    if lote2b_specs:
        cs = build_contact_sheet_v2b(lote2b_specs, images)
        print(f"Contact sheet Lote 2B: {cs}")
    if tile_specs_out:
        rq = build_tiles_repeat_and_room_qa(images)
        print(f"Repeat & Room QA:      {rq}")

    patch: dict[str, dict[str, object]] = {}
    for spec in processed_specs:
        patch[spec.key] = {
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
    patch_path = STAGED_DIR / "catalog_patch_chibi_v2.json"
    patch_path.write_text(json.dumps(patch, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    if args.publish:
        publish_patch(patch)


if __name__ == "__main__":
    main()
