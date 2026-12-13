#!/usr/bin/env python3
"""Pipeline HD 3x dos 2 retratos hero do Operador Chibi 1.6H (UI Loadout).

Recorta o sheet `#FF00FF` em `./art-raw/chibi/ui-icons/raw/sheet_ui_portraits_raw.jpg`
(esquerda: com mochila, direita: sem mochila), remove chroma-key sem halo,
normaliza ambos para o mesmo canvas HD 3x (`288x336`, lógico `96x112`,
`pixelDensity: 3`, alinhados pela base/botas em y=height), gera folha de QA e
publica em `./public/assets/ui/icons/` + `./public/assets/asset_catalog.json`.

Uso:
  python3 scripts/assets/process_ui_portraits.py --publish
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
    verify_raster_qa,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
ICONS_DIR = REPO_ROOT / "art-raw" / "chibi" / "ui-icons"
RAW_PATH = ICONS_DIR / "raw" / "sheet_ui_portraits_raw.jpg"
STAGED_DIR = ICONS_DIR / "staged"
QA_DIR = ICONS_DIR / "qa"
PUB_ASSETS = REPO_ROOT / "public" / "assets"

PORTRAIT_SPECS = [
    SpriteSpec(
        key="ui_portrait_operator",
        category="ui/icons",
        rel_path="ui/icons/portrait_operator.png",
        logical_w=96,
        logical_h=112,
        align="bottom",
        pad_hd=8,
        pivot={"x": 48, "y": 112},
        sockets={},
        fallback={"shape": "capsule", "color": "#7b856b", "label": "OPERATOR"},
        tags=["ui", "portrait", "player"],
    ),
    SpriteSpec(
        key="ui_portrait_operator_light",
        category="ui/icons",
        rel_path="ui/icons/portrait_operator_light.png",
        logical_w=96,
        logical_h=112,
        align="bottom",
        pad_hd=8,
        pivot={"x": 48, "y": 112},
        sockets={},
        fallback={"shape": "capsule", "color": "#6f7862", "label": "OP LIGHT"},
        tags=["ui", "portrait", "player"],
    ),
]


def fit_shared_height(
    crops: list[Image.Image],
    specs: list[SpriteSpec],
) -> dict[str, Image.Image]:
    """Usa a mesma escala vertical para ambos os retratos (zero pulo ao equipar/desequipar mochila)."""
    trimmed_list: list[Image.Image] = []
    for crop, spec in zip(crops, specs):
        alpha = crop.getchannel("A")
        bbox = alpha.point(lambda v: 255 if v >= 20 else 0).getbbox()
        if bbox is None:
            raise ValueError(f"Retrato vazio após chroma key: {spec.key}")
        trimmed_list.append(crop.crop(bbox))

    # Escala única guiada pelo maior sprite para que altura da cabeça/botas bata 100%
    max_w = max(im.width for im in trimmed_list)
    max_h = max(im.height for im in trimmed_list)
    tw, th = specs[0].hd_w, specs[0].hd_h
    pad = specs[0].pad_hd
    scale = min((tw - pad * 2) / max_w, (th - pad * 2) / max_h)

    results: dict[str, Image.Image] = {}
    for trimmed, spec in zip(trimmed_list, specs):
        nw = max(1, int(round(trimmed.width * scale)))
        nh = max(1, int(round(trimmed.height * scale)))
        resized = trimmed.resize((nw, nh), Image.Resampling.LANCZOS)
        canvas = Image.new("RGBA", (tw, th), (0, 0, 0, 0))
        ox = (tw - nw) // 2
        oy = th - pad - nh
        canvas.paste(resized, (ox, oy), resized)
        final_img = bleed_transparent_rgb(canvas)
        out_path = STAGED_DIR / spec.rel_path
        out_path.parent.mkdir(parents=True, exist_ok=True)
        final_img.save(out_path, format="PNG", optimize=True)
        results[spec.key] = final_img
        print(f"  [OK] {spec.key:28s} -> {spec.rel_path:38s} HD {final_img.width}x{final_img.height}")
    return results


def build_portrait_qa(images: dict[str, Image.Image]) -> Path:
    w, h = 760, 420
    canvas = Image.new("RGBA", (w, h), (12, 16, 15, 255))
    draw = ImageDraw.Draw(canvas)
    draw.text(
        (16, 12),
        "QA RETRATOS HERO UI — OPERADOR CHIBI 1.6H (COM MOCHILA vs SEM MOCHILA | HD 288x336)",
        fill=(210, 230, 218, 255),
    )

    for idx, (spec, label) in enumerate(
        zip(PORTRAIT_SPECS, ("COM MOCHILA (ui_portrait_operator)", "SEM MOCHILA (ui_portrait_operator_light)"))
    ):
        x0 = 24 + idx * 364
        y0 = 42
        bw, bh = 340, 340
        bg = draw_checkerboard(bw, bh, tile=12)
        bdraw = ImageDraw.Draw(bg)
        bdraw.rectangle([bw // 2, 0, bw, bh], fill=(16, 22, 19, 255))
        canvas.paste(bg, (x0, y0))
        draw.rectangle([x0, y0, x0 + bw, y0 + bh], outline=(72, 94, 84, 255))
        # Linha de base do chão
        draw.line([(x0 + 20, y0 + bh - 12), (x0 + bw - 20, y0 + bh - 12)], fill=(96, 122, 108, 255))

        im = images[spec.key]
        px = x0 + (bw - im.width) // 2
        py = y0 + bh - 4 - im.height
        canvas.paste(im, (px, py), im)
        draw.text((x0 + 4, y0 + bh + 8), label, fill=(205, 224, 212, 255))

    QA_DIR.mkdir(parents=True, exist_ok=True)
    out = QA_DIR / "qa_ui_portraits.png"
    canvas.save(out, format="PNG")
    return out


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--publish", action="store_true")
    args = parser.parse_args()

    raw = Image.open(RAW_PATH)
    keyed = remove_chroma_magenta_clean(raw, hard_excess=66.0, low_excess=18.0, edge_radius=4)
    w, h = keyed.size
    left = keyed.crop((0, 0, w // 2, h))
    right = keyed.crop((w // 2, 0, w, h))

    images = fit_shared_height([left, right], PORTRAIT_SPECS)
    verify_raster_qa(PORTRAIT_SPECS, images)
    qa_path = build_portrait_qa(images)
    print(f"QA Portraits: {qa_path}")

    if args.publish:
        cat_path = PUB_ASSETS / "asset_catalog.json"
        catalog = json.loads(cat_path.read_text(encoding="utf-8"))
        for spec in PORTRAIT_SPECS:
            src = STAGED_DIR / spec.rel_path
            dst = PUB_ASSETS / spec.rel_path
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
            catalog["assets"][spec.key] = {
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
        cat_path.write_text(json.dumps(catalog, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"[PUBLISH] 2 retratos hero HD 3x publicados ({len(catalog['assets'])} entradas totais).")


if __name__ == "__main__":
    main()
