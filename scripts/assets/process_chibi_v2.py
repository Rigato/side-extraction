#!/usr/bin/env python3
"""Pipeline de processamento HD 3x do Lote Chibi 2 (Tiles + Props Estruturais).

Reutiliza o motor de chroma-key sem halo e gate raster do `process_chibi_v1.py`.
Processa automaticamente todos os sheets presentes em `./art-raw/chibi/lote-2/raw/`,
exporta os PNGs HD 3x em `./art-raw/chibi/lote-2/staged/`, gera a folha de QA e
o patch de catálogo `catalog_patch_chibi_v2.json`.

Uso:
  python3 scripts/assets/process_chibi_v2.py [--publish]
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
    verify_raster_qa,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
LOTE_DIR = REPO_ROOT / "art-raw" / "chibi" / "lote-2"
RAW_DIR = LOTE_DIR / "raw"
STAGED_DIR = LOTE_DIR / "staged"
QA_DIR = LOTE_DIR / "qa"
PUB_ASSETS = REPO_ROOT / "public" / "assets"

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
        pad_hd=3,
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
        pad_hd=3,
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
        pad_hd=2,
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
        pad_hd=2,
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
        pad_hd=3,
        pivot={"x": 24, "y": 64},
        sockets={},
        fallback={"shape": "rect", "color": "#444c47", "label": "LOCKER"},
        tags=["world", "prop"],
    ),
]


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
        final_img = fit_sprite(crop, spec)
        out_path = STAGED_DIR / spec.rel_path
        out_path.parent.mkdir(parents=True, exist_ok=True)
        final_img.save(out_path, format="PNG", optimize=True)
        results[spec.key] = final_img
        print(
            f"  [OK] {spec.key:26s} -> {spec.rel_path:34s} "
            f"HD {final_img.width}x{final_img.height} (lógico {spec.logical_w}x{spec.logical_h})"
        )
    return results


def build_contact_sheet_v2(
    specs: list[SpriteSpec],
    images: dict[str, Image.Image],
) -> Path:
    cols = 3
    cell_w, cell_h = 260, 210
    rows = (len(specs) + cols - 1) // cols
    sheet = Image.new("RGBA", (cols * cell_w, rows * cell_h + 44), (16, 20, 18, 255))
    draw = ImageDraw.Draw(sheet)
    draw.text(
        (16, 14),
        f"LOTE CHIBI 2 — PROPS HD 3x ({len(specs)} PNGs | ALPHA REAL | PIXELDENSITY=3)",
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
        scale = min((box_w - 16) / im.width, (box_h - 16) / im.height, 2.0)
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
    out = QA_DIR / "contact_sheet_lote2.png"
    sheet.save(out, format="PNG")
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

    batches = [
        ("sheet_props_tech_raw.jpg", TECH_PROPS_SPECS, [3, 2]),
        ("sheet_props_ceiling_pipes_raw.jpg", CEILING_PIPES_SPECS, [2, 2]),
        ("sheet_props_hero_raw.jpg", HERO_PROPS_SPECS, [3, 2]),
    ]
    for filename, specs, row_counts in batches:
        path = RAW_DIR / filename
        if path.exists():
            images.update(process_prop_sheet(path, specs, row_counts))
            processed_specs.extend(specs)
        else:
            print(f"[SKIP] {filename} ainda não gerado.")

    if not processed_specs:
        raise RuntimeError("Nenhum sheet encontrado em art-raw/chibi/lote-2/raw/.")

    verify_raster_qa(processed_specs, images)
    cs = build_contact_sheet_v2(processed_specs, images)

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

    print(f"Contact sheet Lote 2: {cs}")
    print(f"Catalog patch Lote 2: {patch_path}")


if __name__ == "__main__":
    main()
