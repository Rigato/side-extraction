#!/usr/bin/env python3
"""Processa e fatia os lotes da Etapa 2 (L2A-L2E) + recolors de facção (cota zero)."""

from __future__ import annotations

import json
from pathlib import Path
from PIL import Image

from process_asset import remove_chroma_magenta
from slice_batch import (
    detect_bboxes,
    measure_anchors,
    place_in_canvas,
    prepare_v3_head,
    refine_torso_hip,
    save_png,
    trim_alpha,
)


def recolor_part(src_path: Path, dst_path: Path, mode: str, report: dict[str, object]) -> None:
    """Recolore peças do operador para Sucateiro (oliva/ferrugem) ou Corporativo (cinza-azulado frio)."""
    im = Image.open(src_path).convert("RGBA")
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            lum = 0.299 * r + 0.587 * g + 0.114 * b
            # Preserva traços escuros de contorno
            if lum < 40:
                continue
            if mode == "scavenger":
                # Oliva/ferrugem surrado (mais quente, leve queda de brilho)
                nr = int(max(0, min(255, r * 1.08 + 8)))
                ng = int(max(0, min(255, g * 0.94)))
                nb = int(max(0, min(255, b * 0.78)))
            elif mode == "corporate":
                # Cinza-azulado frio (dessaturado e mais escuro/metálico)
                base = lum * 0.88
                nr = int(max(0, min(255, base * 0.88)))
                ng = int(max(0, min(255, base * 0.95)))
                nb = int(max(0, min(255, base * 1.12 + 6)))
            else:
                nr, ng, nb = r, g, b
            px[x, y] = (nr, ng, nb, a)
    save_png(im, dst_path, report)


def taper_head_neck(head_26: Image.Image) -> Image.Image:
    """Suaviza eventuais pontas inferiores esquerda do capuz/gola na base do pescoço (26x26)."""
    im = head_26.copy().convert("RGBA")
    px = im.load()
    for y in range(20, 26):
        cutoff = 6 + int((y - 20) * 1.0)
        for x in range(0, min(11, cutoff)):
            px[x, y] = (0, 0, 0, 0)
    return im


def process_l2a_factions(report: dict[str, object]) -> None:
    op_dir = Path("public/assets/characters/operator")
    shared_parts = ["backpack.png", "arm_upper.png", "arm_lower.png", "leg_upper.png", "leg_lower.png"]

    heads_v3_path = Path("art-raw/characters/heads_v3_raw.jpg")
    v3_heads: list[Image.Image] | None = None
    if heads_v3_path.exists():
        h_raw = Image.open(heads_v3_path)
        h_keyed = remove_chroma_magenta(h_raw)
        h_boxes = detect_bboxes(h_keyed, min_pixels=2000)
        if len(h_boxes) == 3:
            v3_heads = [trim_alpha(h_keyed.crop(b)) for b in h_boxes]

    # Sucateiro (head + torso)
    scav_raw = Image.open("art-raw/characters/scavenger_head_torso_raw.jpg")
    scav_keyed = remove_chroma_magenta(scav_raw)
    scav_boxes = detect_bboxes(scav_keyed, min_pixels=2000)
    if len(scav_boxes) != 2:
        raise RuntimeError(f"Esperadas 2 peças Sucateiro, encontradas {len(scav_boxes)}: {scav_boxes}")
    scav_head = v3_heads[1] if v3_heads is not None else trim_alpha(scav_keyed.crop(scav_boxes[0]))
    scav_torso = trim_alpha(scav_keyed.crop(scav_boxes[1]))
    scav_dir = Path("public/assets/characters/scavenger")
    save_png(prepare_v3_head(scav_head, 26, 28), scav_dir / "head.png", report)
    save_png(refine_torso_hip(place_in_canvas(scav_torso, 30, 28, 26, 28, "center", "bottom")), scav_dir / "torso.png", report)
    for part in shared_parts:
        recolor_part(op_dir / part, scav_dir / part, "scavenger", report)

    # Corporativo (head + torso)
    corp_raw = Image.open("art-raw/characters/corporate_head_torso_raw.jpg")
    corp_keyed = remove_chroma_magenta(corp_raw)
    corp_boxes = detect_bboxes(corp_keyed, min_pixels=2000)
    if len(corp_boxes) != 2:
        raise RuntimeError(f"Esperadas 2 peças Corporativo, encontradas {len(corp_boxes)}: {corp_boxes}")
    corp_head = v3_heads[2] if v3_heads is not None else trim_alpha(corp_keyed.crop(corp_boxes[0]))
    corp_torso = trim_alpha(corp_keyed.crop(corp_boxes[1]))
    corp_dir = Path("public/assets/characters/corporate")
    save_png(prepare_v3_head(corp_head, 26, 28), corp_dir / "head.png", report)
    save_png(refine_torso_hip(place_in_canvas(corp_torso, 30, 28, 26, 28, "center", "bottom")), corp_dir / "torso.png", report)
    for part in shared_parts:
        recolor_part(op_dir / part, corp_dir / part, "corporate", report)


def sort_two_rows(boxes: list[tuple[int, int, int, int]], img_h: int) -> list[tuple[int, int, int, int]]:
    """Ordena caixas em 2 linhas (metade superior/inferior) e esquerda->direita."""
    return sorted(boxes, key=lambda b: (0 if (b[1] + b[3]) / 2.0 < img_h / 2.0 else 1, b[0]))


def process_l2b_mods(report: dict[str, object]) -> None:
    raw = Image.open("art-raw/weapons/mods_sheet_raw.jpg")
    keyed = remove_chroma_magenta(raw)
    boxes = sort_two_rows(detect_bboxes(keyed, min_pixels=1500), keyed.height)
    if len(boxes) != 5:
        raise RuntimeError(f"Esperados 5 mods, encontrados {len(boxes)}: {boxes}")

    silencer, comp, optic, grip, mag = [trim_alpha(keyed.crop(b)) for b in boxes]
    # Remove a barra de trilho Picatinny do topo do grip tático (~22% superiores)
    grip_clean = trim_alpha(grip.crop((0, int(grip.height * 0.22), grip.width, grip.height)))

    out = Path("public/assets/weapons/mods")
    save_png(place_in_canvas(silencer, 14, 8, 14, 5, "left", "center"), out / "silencer.png", report)
    save_png(place_in_canvas(comp, 10, 8, 10, 6, "left", "center"), out / "compensator.png", report)
    save_png(place_in_canvas(optic, 12, 8, 12, 8, "center", "bottom"), out / "optic_basic.png", report)
    save_png(place_in_canvas(grip_clean, 8, 8, 7, 8, "center", "top"), out / "grip_tactical.png", report)
    save_png(place_in_canvas(mag, 8, 14, 7, 14, "center", "top"), out / "mag_extended.png", report)


def process_l2c_props(report: dict[str, object]) -> None:
    raw = Image.open("art-raw/props/world_props_raw.jpg")
    keyed = remove_chroma_magenta(raw)
    boxes = sort_two_rows(detect_bboxes(keyed, min_pixels=2500), keyed.height)
    if len(boxes) != 4:
        raise RuntimeError(f"Esperados 4 props, encontrados {len(boxes)}: {boxes}")

    barrel, pipes, light, vent = [trim_alpha(keyed.crop(b)) for b in boxes]
    out = Path("public/assets/world/props")
    save_png(place_in_canvas(barrel, 36, 48, 32, 48, "center", "bottom"), out / "barrel.png", report)
    save_png(place_in_canvas(pipes, 48, 24, 48, 24, "center", "center"), out / "pipes.png", report)
    save_png(place_in_canvas(light, 48, 12, 48, 12, "center", "top"), out / "light_fixture.png", report)
    save_png(place_in_canvas(vent, 48, 24, 48, 24, "center", "top"), out / "vent_duct.png", report)


def process_l2d_fx(report: dict[str, object]) -> None:
    raw = Image.open("art-raw/fx/fx_items_raw.jpg")
    keyed = remove_chroma_magenta(raw)
    boxes = sorted(detect_bboxes(keyed, min_pixels=2500), key=lambda b: b[0])
    if len(boxes) != 3:
        raise RuntimeError(f"Esperados 3 FX, encontrados {len(boxes)}: {boxes}")

    grenade, beacon, flash = [trim_alpha(keyed.crop(b)) for b in boxes]
    out = Path("public/assets/world/props")
    save_png(place_in_canvas(grenade, 12, 16, 11, 16, "center", "center"), out / "fx_grenade.png", report)
    save_png(place_in_canvas(beacon, 24, 48, 22, 48, "center", "bottom"), out / "fx_extraction_beacon.png", report)
    save_png(place_in_canvas(flash, 48, 48, 48, 48, "center", "center"), out / "fx_explosion_flash.png", report)


def process_l2e_icons(report: dict[str, object]) -> None:
    raw = Image.open("art-raw/ui/icons_sheet_raw.jpg")
    keyed = remove_chroma_magenta(raw)
    boxes = sort_two_rows(detect_bboxes(keyed, min_pixels=2000), keyed.height)
    if len(boxes) != 8:
        raise RuntimeError(f"Esperados 8 ícones, encontrados {len(boxes)}: {boxes}")

    names = [
        "icon_medkit",
        "icon_grenade",
        "icon_keycard",
        "icon_ammo_9mm",
        "icon_ammo_12g",
        "icon_scrap",
        "icon_electronics",
        "icon_body_armor",
    ]
    out = Path("public/assets/ui/icons")
    for name, box in zip(names, boxes):
        icon_im = trim_alpha(keyed.crop(box))
        scale = min(30 / icon_im.width, 30 / icon_im.height)
        dw = max(1, int(round(icon_im.width * scale)))
        dh = max(1, int(round(icon_im.height * scale)))
        save_png(place_in_canvas(icon_im, 32, 32, dw, dh, "center", "center"), out / f"{name}.png", report)


if __name__ == "__main__":
    report: dict[str, object] = {}
    process_l2a_factions(report)
    process_l2b_mods(report)
    process_l2c_props(report)
    process_l2d_fx(report)
    process_l2e_icons(report)
    print(json.dumps(report, indent=2))
