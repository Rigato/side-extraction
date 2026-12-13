#!/usr/bin/env python3
"""Pipeline HD 3x dos 11 ícones de inventário/UI (Side Extraction).

Recorta os 2 sheets brutos `#FF00FF` em `./art-raw/chibi/ui-icons/raw/` usando
recorte por célula de grade (preservando ícones compostos como Sucata com
parafusos/porcas soltos), aplica chroma-key sem halo, normaliza para HD 3x
(`96x96`, lógico `32x32`, `pixelDensity: 3`), gera folha de QA e publica com
`--publish`.

Uso:
  python3 scripts/assets/process_ui_icons.py --publish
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
    draw_checkerboard,
    fit_sprite,
    remove_chroma_magenta_clean,
    verify_raster_qa,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
ICONS_DIR = REPO_ROOT / "art-raw" / "chibi" / "ui-icons"
RAW_DIR = ICONS_DIR / "raw"
STAGED_DIR = ICONS_DIR / "staged"
QA_DIR = ICONS_DIR / "qa"
PUB_ASSETS = REPO_ROOT / "public" / "assets"

ICON_PIVOT = {"x": 16, "y": 16}

SHEET_1_CELLS: list[tuple[SpriteSpec, tuple[float, float, float, float]]] = [
    (
        SpriteSpec(
            key="icon_medkit",
            category="ui/icons",
            rel_path="ui/icons/icon_medkit.png",
            logical_w=32,
            logical_h=32,
            align="center",
            pad_hd=5,
            pivot=ICON_PIVOT,
            sockets={},
            fallback={"shape": "rect", "color": "#647a57", "label": "MEDKIT"},
            tags=["ui", "icon"],
        ),
        (0.0, 0.0, 0.333, 0.5),
    ),
    (
        SpriteSpec(
            key="icon_grenade",
            category="ui/icons",
            rel_path="ui/icons/icon_grenade.png",
            logical_w=32,
            logical_h=32,
            align="center",
            pad_hd=5,
            pivot=ICON_PIVOT,
            sockets={},
            fallback={"shape": "circle", "color": "#6c734e", "label": "GRENADE"},
            tags=["ui", "icon"],
        ),
        (0.333, 0.0, 0.666, 0.5),
    ),
    (
        SpriteSpec(
            key="icon_keycard",
            category="ui/icons",
            rel_path="ui/icons/icon_keycard.png",
            logical_w=32,
            logical_h=32,
            align="center",
            pad_hd=5,
            pivot=ICON_PIVOT,
            sockets={},
            fallback={"shape": "rect", "color": "#556069", "label": "KEYCARD"},
            tags=["ui", "icon", "emissive"],
        ),
        (0.666, 0.0, 1.0, 0.5),
    ),
    (
        SpriteSpec(
            key="icon_ammo_9mm",
            category="ui/icons",
            rel_path="ui/icons/icon_ammo_9mm.png",
            logical_w=32,
            logical_h=32,
            align="center",
            pad_hd=5,
            pivot=ICON_PIVOT,
            sockets={},
            fallback={"shape": "rect", "color": "#697156", "label": "9MM"},
            tags=["ui", "icon"],
        ),
        (0.0, 0.5, 0.333, 1.0),
    ),
    (
        SpriteSpec(
            key="icon_ammo_12g",
            category="ui/icons",
            rel_path="ui/icons/icon_ammo_12g.png",
            logical_w=32,
            logical_h=32,
            align="center",
            pad_hd=5,
            pivot=ICON_PIVOT,
            sockets={},
            fallback={"shape": "rect", "color": "#8f4733", "label": "12G"},
            tags=["ui", "icon"],
        ),
        (0.333, 0.5, 0.666, 1.0),
    ),
    (
        SpriteSpec(
            key="icon_scrap",
            category="ui/icons",
            rel_path="ui/icons/icon_scrap.png",
            logical_w=32,
            logical_h=32,
            align="center",
            pad_hd=5,
            pivot=ICON_PIVOT,
            sockets={},
            fallback={"shape": "rect", "color": "#6e7377", "label": "SCRAP"},
            tags=["ui", "icon"],
        ),
        (0.666, 0.5, 1.0, 1.0),
    ),
]

SHEET_2_CELLS: list[tuple[SpriteSpec, tuple[float, float, float, float]]] = [
    (
        SpriteSpec(
            key="icon_electronics",
            category="ui/icons",
            rel_path="ui/icons/icon_electronics.png",
            logical_w=32,
            logical_h=32,
            align="center",
            pad_hd=5,
            pivot=ICON_PIVOT,
            sockets={},
            fallback={"shape": "rect", "color": "#446e54", "label": "ELEC"},
            tags=["ui", "icon", "emissive"],
        ),
        (0.0, 0.0, 0.333, 0.5),
    ),
    (
        SpriteSpec(
            key="icon_body_armor",
            category="ui/icons",
            rel_path="ui/icons/icon_body_armor.png",
            logical_w=32,
            logical_h=32,
            align="center",
            pad_hd=5,
            pivot=ICON_PIVOT,
            sockets={},
            fallback={"shape": "rect", "color": "#666e59", "label": "ARMOR"},
            tags=["ui", "icon"],
        ),
        (0.333, 0.0, 0.666, 0.5),
    ),
    (
        SpriteSpec(
            key="icon_tactical_belt",
            category="ui/icons",
            rel_path="ui/icons/icon_tactical_belt.png",
            logical_w=32,
            logical_h=32,
            align="center",
            pad_hd=5,
            pivot=ICON_PIVOT,
            sockets={},
            fallback={"shape": "rect", "color": "#5d654d", "label": "BELT"},
            tags=["ui", "icon"],
        ),
        (0.666, 0.0, 1.0, 0.5),
    ),
    (
        SpriteSpec(
            key="icon_backpack",
            category="ui/icons",
            rel_path="ui/icons/icon_backpack.png",
            logical_w=32,
            logical_h=32,
            align="center",
            pad_hd=5,
            pivot=ICON_PIVOT,
            sockets={},
            fallback={"shape": "rect", "color": "#555d49", "label": "PACK"},
            tags=["ui", "icon"],
        ),
        (0.0, 0.5, 0.5, 1.0),
    ),
    (
        SpriteSpec(
            key="icon_medsupplies",
            category="ui/icons",
            rel_path="ui/icons/icon_medsupplies.png",
            logical_w=32,
            logical_h=32,
            align="center",
            pad_hd=5,
            pivot=ICON_PIVOT,
            sockets={},
            fallback={"shape": "rect", "color": "#879b8a", "label": "MEDSUP"},
            tags=["ui", "icon"],
        ),
        (0.5, 0.5, 1.0, 1.0),
    ),
]


def slice_cells(
    sheet_path: Path,
    cell_specs: list[tuple[SpriteSpec, tuple[float, float, float, float]]],
) -> dict[str, Image.Image]:
    print(f"Processando {sheet_path.name} ({len(cell_specs)} ícones HD 3x)...")
    raw = Image.open(sheet_path)
    keyed = remove_chroma_magenta_clean(raw, hard_excess=66.0, low_excess=18.0, edge_radius=4)
    w, h = keyed.size

    results: dict[str, Image.Image] = {}
    for spec, (rx0, ry0, rx1, ry1) in cell_specs:
        crop = keyed.crop((int(rx0 * w), int(ry0 * h), int(rx1 * w), int(ry1 * h)))
        final_img = fit_sprite(crop, spec)
        out_path = STAGED_DIR / spec.rel_path
        out_path.parent.mkdir(parents=True, exist_ok=True)
        final_img.save(out_path, format="PNG", optimize=True)
        results[spec.key] = final_img
        print(f"  [OK] {spec.key:22s} -> {spec.rel_path:34s} HD {final_img.width}x{final_img.height}")
    return results


def build_contact_sheet(specs: list[SpriteSpec], images: dict[str, Image.Image]) -> Path:
    cols = 4
    cell_w, cell_h = 200, 180
    rows = (len(specs) + cols - 1) // cols
    sheet = Image.new("RGBA", (cols * cell_w, rows * cell_h + 44), (14, 18, 17, 255))
    draw = ImageDraw.Draw(sheet)
    draw.text(
        (16, 14),
        f"UI INVENTORY ICONS HD 3x ({len(specs)} PNGs | 96x96 | LOGICO 32x32 | PIXELDENSITY=3)",
        fill=(210, 228, 216, 255),
    )

    for idx, spec in enumerate(specs):
        r, c = divmod(idx, cols)
        x0 = c * cell_w + 10
        y0 = r * cell_h + 48
        box_w, box_h = cell_w - 20, cell_h - 42

        bg = draw_checkerboard(box_w, box_h, tile=8)
        bdraw = ImageDraw.Draw(bg)
        bdraw.rectangle([box_w // 2, 0, box_w, box_h], fill=(20, 26, 23, 255))
        sheet.paste(bg, (x0, y0))
        draw.rectangle([x0, y0, x0 + box_w, y0 + box_h], outline=(62, 76, 68, 255), width=1)

        im = images[spec.key]
        px = x0 + (box_w - im.width) // 2
        py = y0 + (box_h - im.height) // 2
        sheet.paste(im, (px, py), im)

        draw.text((x0 + 2, y0 + box_h + 4), spec.key, fill=(215, 226, 218, 255))
        draw.text((x0 + 2, y0 + box_h + 18), "log 32x32 | HD 96x96", fill=(136, 156, 142, 255))

    QA_DIR.mkdir(parents=True, exist_ok=True)
    out = QA_DIR / "contact_sheet_ui_icons.png"
    sheet.save(out, format="PNG")
    return out


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--publish", action="store_true")
    args = parser.parse_args()

    all_cells = SHEET_1_CELLS + SHEET_2_CELLS
    all_specs = [spec for spec, _ in all_cells]

    images: dict[str, Image.Image] = {}
    images.update(slice_cells(RAW_DIR / "sheet_ui_icons_1_raw.jpg", SHEET_1_CELLS))
    images.update(slice_cells(RAW_DIR / "sheet_ui_icons_2_raw.jpg", SHEET_2_CELLS))

    verify_raster_qa(all_specs, images)
    cs = build_contact_sheet(all_specs, images)
    print(f"Contact sheet UI Icons: {cs}")

    patch: dict[str, dict[str, object]] = {}
    for spec in all_specs:
        patch[spec.key] = {
            "key": spec.key,
            "category": spec.category,
            "path": f"assets/{spec.rel_path}",
            "width": spec.logical_w,
            "height": spec.logical_h,
            "pixelDensity": PIXEL_DENSITY,
            "pivot": spec.pivot,
            "sockets": {},
            "fallback": spec.fallback,
            "tags": spec.tags,
            "available": True,
        }

    if args.publish:
        for spec in all_specs:
            src = STAGED_DIR / spec.rel_path
            dst = PUB_ASSETS / spec.rel_path
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)

        cat_path = PUB_ASSETS / "asset_catalog.json"
        catalog = json.loads(cat_path.read_text(encoding="utf-8"))
        for key, entry in patch.items():
            catalog["assets"][key] = entry
        cat_path.write_text(json.dumps(catalog, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"[PUBLISH] {len(all_specs)} ícones HD 3x publicados e mesclados no catálogo ({len(catalog['assets'])} entradas totais).")


if __name__ == "__main__":
    main()
