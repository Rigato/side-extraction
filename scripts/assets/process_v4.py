#!/usr/bin/env python3
"""Processa e fatia todas as famílias (F1-F5) do Plano v4 de Side Extraction."""

from __future__ import annotations

import json
from pathlib import Path
from PIL import Image, ImageOps

from process_asset import remove_chroma_magenta
from slice_batch import (
    detect_bboxes,
    make_seamless_tile,
    place_in_canvas,
    prepare_v3_head,
    save_png,
    trim_alpha,
)


def sort_two_rows(boxes: list[tuple[int, int, int, int]], img_h: int) -> list[tuple[int, int, int, int]]:
    return sorted(boxes, key=lambda b: (0 if (b[1] + b[3]) / 2.0 < img_h / 2.0 else 1, b[0]))


def fit_aspect(
    part: Image.Image,
    target_w: int,
    target_h: int,
    align_x: str = "center",
    align_y: str = "center",
    pad: int = 0,
) -> Image.Image:
    inner_w = max(1, target_w - pad * 2)
    inner_h = max(1, target_h - pad * 2)
    scale = min(inner_w / part.width, inner_h / part.height)
    dw = max(1, int(round(part.width * scale)))
    dh = max(1, int(round(part.height * scale)))
    return place_in_canvas(part, target_w, target_h, dw, dh, align_x, align_y)


def process_f1(report: dict[str, object]) -> None:
    raw = Image.open("art-raw/characters/f1_equip_accessories_raw.jpg")
    keyed = remove_chroma_magenta(raw)
    boxes = sort_two_rows(detect_bboxes(keyed, min_pixels=1800), keyed.height)
    if len(boxes) != 5:
        raise RuntimeError(f"F1 esperava 5 peças, encontrou {len(boxes)}: {boxes}")

    scav_pack, corp_pack, op_head_b, scav_pauldron, corp_armband = [trim_alpha(keyed.crop(b)) for b in boxes]

    save_png(
        fit_aspect(scav_pack, 20, 24, "right", "bottom"),
        Path("public/assets/characters/scavenger/backpack_scrap.png"),
        report,
    )
    save_png(
        fit_aspect(corp_pack, 20, 24, "left", "bottom"),
        Path("public/assets/characters/corporate/backpack_radio.png"),
        report,
    )
    save_png(
        prepare_v3_head(op_head_b, 26, 28),
        Path("public/assets/characters/operator/head_b.png"),
        report,
    )
    save_png(
        fit_aspect(scav_pauldron, 16, 16, "center", "bottom"),
        Path("public/assets/characters/scavenger/acc_pauldron.png"),
        report,
    )
    save_png(
        fit_aspect(corp_armband, 14, 12, "center", "bottom"),
        Path("public/assets/characters/corporate/acc_armband.png"),
        report,
    )


def process_f2(report: dict[str, object]) -> None:
    # F2A: 5 props
    raw_a = Image.open("art-raw/props/f2a_props_small_raw.jpg")
    keyed_a = remove_chroma_magenta(raw_a)
    boxes_a = sort_two_rows(detect_bboxes(keyed_a, min_pixels=2000), keyed_a.height)
    if len(boxes_a) != 5:
        raise RuntimeError(f"F2A esperava 5 props, encontrou {len(boxes_a)}: {boxes_a}")

    cables, sign, rubble, terminal, valve = [trim_alpha(keyed_a.crop(b)) for b in boxes_a]
    props_dir = Path("public/assets/world/props")

    save_png(fit_aspect(cables, 48, 24, "center", "top"), props_dir / "cables.png", report)
    save_png(fit_aspect(sign, 24, 16, "center", "center"), props_dir / "sign_industrial.png", report)
    save_png(fit_aspect(rubble, 48, 24, "center", "bottom"), props_dir / "rubble.png", report)
    save_png(fit_aspect(terminal, 36, 40, "center", "bottom"), props_dir / "terminal.png", report)
    save_png(fit_aspect(valve, 16, 24, "center", "bottom"), props_dir / "valve.png", report)

    # F2B: 4 estruturas
    raw_b = Image.open("art-raw/props/f2b_structures_raw.jpg")
    keyed_b = remove_chroma_magenta(raw_b)
    boxes_b = sort_two_rows(detect_bboxes(keyed_b, min_pixels=2500), keyed_b.height)
    if len(boxes_b) != 4:
        raise RuntimeError(f"F2B esperava 4 estruturas, encontrou {len(boxes_b)}: {boxes_b}")

    locker, barricade, vault_door, reader = [trim_alpha(keyed_b.crop(b)) for b in boxes_b]
    save_png(fit_aspect(locker, 48, 64, "center", "bottom"), props_dir / "locker.png", report)
    save_png(place_in_canvas(barricade, 48, 48, 48, 48, "center", "bottom"), props_dir / "barricade_fragile.png", report)
    save_png(place_in_canvas(vault_door, 48, 96, 48, 88, "center", "bottom"), props_dir / "vault_door.png", report)
    save_png(fit_aspect(reader, 12, 16, "center", "bottom"), props_dir / "keycard_reader.png", report)


def process_f3(report: dict[str, object]) -> None:
    raw = Image.open("art-raw/loot/f3_loot_world_raw.jpg")
    keyed = remove_chroma_magenta(raw)
    boxes = sort_two_rows(detect_bboxes(keyed, min_pixels=2000), keyed.height)
    if len(boxes) != 6:
        raise RuntimeError(f"F3 esperava 6 loots, encontrou {len(boxes)}: {boxes}")

    scrap, ammo9, ammo12, medkit, grenade_box, keycard = [trim_alpha(keyed.crop(b)) for b in boxes]
    loot_dir = Path("public/assets/world/props")
    save_png(fit_aspect(scrap, 24, 16, "center", "bottom"), loot_dir / "loot_scrap_pile.png", report)
    save_png(fit_aspect(ammo9, 20, 14, "center", "bottom"), loot_dir / "loot_ammo_box_9mm.png", report)
    save_png(fit_aspect(ammo12, 20, 14, "center", "bottom"), loot_dir / "loot_ammo_box_12g.png", report)
    save_png(fit_aspect(medkit, 16, 14, "center", "bottom"), loot_dir / "loot_medkit_world.png", report)
    save_png(fit_aspect(grenade_box, 20, 14, "center", "bottom"), loot_dir / "loot_grenade_box.png", report)
    save_png(fit_aspect(keycard, 14, 10, "center", "bottom"), loot_dir / "loot_keycard_world.png", report)


def process_f4(report: dict[str, object]) -> None:
    raw = Image.open("art-raw/fx/f4_fx_endcap_raw.jpg")
    keyed = remove_chroma_magenta(raw)
    w, h = keyed.size
    cw, ch = w // 4, h // 2

    # Recorta por células 2x4 para preservar faíscas e fragmentos de fumaça/explosão
    cells: list[Image.Image] = []
    for r in range(2):
        for c in range(4):
            pad = 8
            x0 = max(0, c * cw + pad)
            y0 = max(0, r * ch + pad)
            x1 = min(w, (c + 1) * cw - pad)
            y1 = min(h, (r + 1) * ch - pad)
            cells.append(trim_alpha(keyed.crop((x0, y0, x1, y1))))

    muzzle, dust, hook, endcap_raw, exp1, exp2, exp3, smoke = cells

    props_dir = Path("public/assets/world/props")
    tiles_dir = Path("public/assets/world/tiles")

    save_png(place_in_canvas(muzzle, 16, 12, 16, 12, "left", "center"), props_dir / "fx_muzzle_flash.png", report)
    save_png(fit_aspect(dust, 24, 16, "center", "bottom"), props_dir / "fx_dust_puff.png", report)
    save_png(place_in_canvas(hook, 10, 10, 10, 9, "right", "center"), props_dir / "fx_grapple_hook.png", report)
    save_png(fit_aspect(exp1, 48, 48, "center", "center"), props_dir / "fx_explosion_1.png", report)
    save_png(fit_aspect(exp2, 48, 48, "center", "center"), props_dir / "fx_explosion_2.png", report)
    save_png(fit_aspect(exp3, 48, 48, "center", "center"), props_dir / "fx_explosion_3.png", report)
    save_png(fit_aspect(smoke, 24, 32, "center", "bottom"), props_dir / "fx_smoke.png", report)

    # Endcap esquerdo: recorta apenas a ponteira chanfrada (45% esquerda da peça gerada) -> 6x12; espelha para o direito
    cap_crop = trim_alpha(endcap_raw.crop((0, 0, int(round(endcap_raw.width * 0.48)), endcap_raw.height)))
    cap_l = place_in_canvas(cap_crop, 6, 12, 6, 12, "right", "center")
    cap_r = ImageOps.mirror(cap_l)
    save_png(cap_l, tiles_dir / "platform_endcap_l.png", report)
    save_png(cap_r, tiles_dir / "platform_endcap_r.png", report)


def process_f5(report: dict[str, object]) -> None:
    raw = Image.open("art-raw/world/f5_tiles_b_raw.jpg")
    keyed = remove_chroma_magenta(raw)
    boxes = sorted(detect_bboxes(keyed, min_pixels=4000), key=lambda b: b[0])
    if len(boxes) != 3:
        raise RuntimeError(f"F5 esperava 3 tiles, encontrou {len(boxes)}: {boxes}")

    floor_b, wall_b, grate = [trim_alpha(keyed.crop(b)) for b in boxes]
    tiles_dir = Path("public/assets/world/tiles")
    save_png(make_seamless_tile(floor_b, 48, trim_border=6, blend_px=6), tiles_dir / "industrial_floor_b.png", report)
    save_png(make_seamless_tile(wall_b, 48, trim_border=6, blend_px=6), tiles_dir / "industrial_wall_b.png", report)
    # Grade perfurada mantém furos transparentes: apenas recorta borda externa de 4px e redimensiona 48x48
    grate_inner = grate.crop((4, 4, grate.width - 4, grate.height - 4)).resize((48, 48), Image.Resampling.LANCZOS)
    save_png(grate_inner, tiles_dir / "grate_floor.png", report)


if __name__ == "__main__":
    report: dict[str, object] = {}
    process_f1(report)
    process_f2(report)
    process_f3(report)
    process_f4(report)
    process_f5(report)
    print(json.dumps(report, indent=2))
