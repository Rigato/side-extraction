#!/usr/bin/env python3
"""Fatia folhas brutas (#FF00FF) de Side Extraction em PNGs finais padronizados."""

from __future__ import annotations

from collections import deque
from pathlib import Path
from PIL import Image

from process_asset import remove_chroma_magenta


def detect_bboxes(
    rgba: Image.Image,
    min_pixels: int = 500,
    alpha_threshold: int = 24,
) -> list[tuple[int, int, int, int]]:
    """Encontra caixas delimitadoras de componentes opacos ordenadas por linha/coluna."""
    w, h = rgba.size
    alpha = rgba.getchannel("A").tobytes()
    visited = bytearray(w * h)
    boxes: list[tuple[int, int, int, int, int]] = []

    for y in range(h):
        row = y * w
        for x in range(w):
            idx = row + x
            if alpha[idx] >= alpha_threshold and not visited[idx]:
                q = deque([(x, y)])
                visited[idx] = 1
                minx = maxx = x
                miny = maxy = y
                count = 0
                while q:
                    cx, cy = q.popleft()
                    count += 1
                    if cx < minx:
                        minx = cx
                    if cx > maxx:
                        maxx = cx
                    if cy < miny:
                        miny = cy
                    if cy > maxy:
                        maxy = cy
                    for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                        if 0 <= nx < w and 0 <= ny < h:
                            nidx = ny * w + nx
                            if alpha[nidx] >= alpha_threshold and not visited[nidx]:
                                visited[nidx] = 1
                                q.append((nx, ny))
                if count >= min_pixels:
                    boxes.append((minx, miny, maxx + 1, maxy + 1, count))

    boxes.sort(key=lambda b: (b[1] // 220, b[0]))
    return [b[:4] for b in boxes]


def trim_alpha(rgba: Image.Image, threshold: int = 12) -> Image.Image:
    mask = rgba.getchannel("A").point(lambda v: 255 if v >= threshold else 0)
    bbox = mask.getbbox()
    if bbox is None:
        raise ValueError("Região vazia após remoção de chroma key.")
    return rgba.crop(bbox)


def place_in_canvas(
    part: Image.Image,
    target_w: int,
    target_h: int,
    draw_w: int,
    draw_h: int,
    align_x: str = "center",
    align_y: str = "center",
) -> Image.Image:
    resized = part.resize((draw_w, draw_h), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
    if align_x == "left":
        ox = 0
    elif align_x == "right":
        ox = target_w - draw_w
    else:
        ox = (target_w - draw_w) // 2

    if align_y == "top":
        oy = 0
    elif align_y == "bottom":
        oy = target_h - draw_h
    else:
        oy = (target_h - draw_h) // 2

    canvas.paste(resized, (ox, oy), resized)
    return canvas


def make_seamless_tile(tile_rgba: Image.Image, size: int = 48, trim_border: int = 5, blend_px: int = 4) -> Image.Image:
    """Remove borda externa do bloco bruto, redimensiona e suaviza emendas 2x2."""
    w, h = tile_rgba.size
    inner = tile_rgba.crop((trim_border, trim_border, w - trim_border, h - trim_border))
    base = inner.resize((size, size), Image.Resampling.LANCZOS).convert("RGBA")
    src = base.load()
    out = base.copy()
    dst = out.load()

    # Cross-fade horizontal seam across [0..blend_px) and [size-blend_px..size)
    for y in range(size):
        for i in range(blend_px):
            t = 0.5 * (i + 0.5) / blend_px  # 0 at edge -> 0.5 inward
            x_left = i
            x_right = size - 1 - i
            r1, g1, b1, a1 = src[x_left, y]
            r2, g2, b2, a2 = src[x_right, y]
            w_self = 0.5 + t
            w_other = 0.5 - t
            dst[x_left, y] = (
                int(round(r1 * w_self + r2 * w_other)),
                int(round(g1 * w_self + g2 * w_other)),
                int(round(b1 * w_self + b2 * w_other)),
                255,
            )
            dst[x_right, y] = (
                int(round(r2 * w_self + r1 * w_other)),
                int(round(g2 * w_self + g1 * w_other)),
                int(round(b2 * w_self + b1 * w_other)),
                255,
            )

    src2 = out.copy().load()
    # Cross-fade vertical seam
    for x in range(size):
        for i in range(blend_px):
            t = 0.5 * (i + 0.5) / blend_px
            y_top = i
            y_bot = size - 1 - i
            r1, g1, b1, a1 = src2[x, y_top]
            r2, g2, b2, a2 = src2[x, y_bot]
            w_self = 0.5 + t
            w_other = 0.5 - t
            dst[x, y_top] = (
                int(round(r1 * w_self + r2 * w_other)),
                int(round(g1 * w_self + g2 * w_other)),
                int(round(b1 * w_self + b2 * w_other)),
                255,
            )
            dst[x, y_bot] = (
                int(round(r2 * w_self + r1 * w_other)),
                int(round(g2 * w_self + g1 * w_other)),
                int(round(b2 * w_self + b1 * w_other)),
                255,
            )

    return out


def make_platform_tile(beam_rgba: Image.Image, tile_size: int = 48, strip_h: int = 12) -> Image.Image:
    """Fatia o período central da treliça metálica e alinha nos 12 px superiores (resto transparente)."""
    w, h = beam_rgba.size
    # Recorta trecho horizontal interno evitando bordas esquerda/direita da barra isolada
    crop_x0 = int(round(w * 0.12))
    crop_x1 = int(round(w * 0.78))
    mid = beam_rgba.crop((crop_x0, 0, crop_x1, h))
    # Redimensiona para 48 x strip_h e suaviza apenas emenda horizontal (esquerda-direita)
    strip = mid.resize((tile_size, strip_h), Image.Resampling.LANCZOS).convert("RGBA")
    src = strip.load()
    dst_img = strip.copy()
    dst = dst_img.load()
    blend_px = 3
    for y in range(strip_h):
        for i in range(blend_px):
            t = 0.5 * (i + 0.5) / blend_px
            x_l = i
            x_r = tile_size - 1 - i
            r1, g1, b1, a1 = src[x_l, y]
            r2, g2, b2, a2 = src[x_r, y]
            w_s = 0.5 + t
            w_o = 0.5 - t
            dst[x_l, y] = (
                int(round(r1 * w_s + r2 * w_o)),
                int(round(g1 * w_s + g2 * w_o)),
                int(round(b1 * w_s + b2 * w_o)),
                int(round(a1 * w_s + a2 * w_o)),
            )
            dst[x_r, y] = (
                int(round(r2 * w_s + r1 * w_o)),
                int(round(g2 * w_s + g1 * w_o)),
                int(round(b2 * w_s + b1 * w_o)),
                int(round(a2 * w_s + a1 * w_o)),
            )

    canvas = Image.new("RGBA", (tile_size, tile_size), (0, 0, 0, 0))
    canvas.paste(dst_img, (0, 0), dst_img)
    return canvas


def save_png(im: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path, format="PNG", optimize=True)
    print(f"Saved {path} ({im.size[0]}x{im.size[1]} {im.mode})")


def process_operator_sheet() -> None:
    raw = Image.open("art-raw/characters/operator_sheet_raw.jpg")
    keyed = remove_chroma_magenta(raw)
    boxes = detect_bboxes(keyed)
    if len(boxes) != 7:
        raise RuntimeError(f"Esperadas 7 partes do operador, encontradas {len(boxes)}: {boxes}")

    parts = [trim_alpha(keyed.crop(b)) for b in boxes]
    head, torso, backpack, arm_u, arm_l, leg_u, leg_l = parts

    out_dir = Path("public/assets/characters/operator")
    # Dimensões exatas do catálogo + encaixe fiel nos sockets
    save_png(place_in_canvas(head, 26, 26, 24, 26, "center", "bottom"), out_dir / "head.png")
    save_png(place_in_canvas(torso, 30, 28, 26, 28, "center", "bottom"), out_dir / "torso.png")
    save_png(place_in_canvas(backpack, 20, 24, 20, 23, "right", "bottom"), out_dir / "backpack.png")
    save_png(place_in_canvas(arm_u, 12, 8, 12, 7, "center", "center"), out_dir / "arm_upper.png")
    save_png(place_in_canvas(arm_l, 10, 8, 10, 6, "center", "center"), out_dir / "arm_lower.png")
    save_png(place_in_canvas(leg_u, 10, 14, 8, 14, "center", "center"), out_dir / "leg_upper.png")
    save_png(place_in_canvas(leg_l, 10, 14, 9, 14, "right", "bottom"), out_dir / "leg_lower.png")


def process_tiles_sheet() -> None:
    raw = Image.open("art-raw/world/tiles_sheet_raw.jpg")
    keyed = remove_chroma_magenta(raw)
    boxes = detect_bboxes(keyed)
    if len(boxes) != 3:
        raise RuntimeError(f"Esperados 3 tiles, encontrados {len(boxes)}: {boxes}")

    floor_raw, wall_raw, platform_raw = [trim_alpha(keyed.crop(b)) for b in boxes]
    out_dir = Path("public/assets/world/tiles")
    save_png(make_seamless_tile(floor_raw, 48), out_dir / "industrial_floor.png")
    save_png(make_seamless_tile(wall_raw, 48), out_dir / "industrial_wall.png")
    save_png(make_platform_tile(platform_raw, 48, 12), out_dir / "metal_platform.png")


def process_weapons_and_crate_sheet() -> None:
    raw = Image.open("art-raw/weapons/pistol_shotgun_crate_raw.jpg")
    keyed = remove_chroma_magenta(raw)
    boxes = detect_bboxes(keyed)
    if len(boxes) != 3:
        raise RuntimeError(f"Esperados 3 itens (pistol, shotgun, crate), encontrados {len(boxes)}: {boxes}")

    pistol_raw, shotgun_raw, crate_raw = [trim_alpha(keyed.crop(b)) for b in boxes]

    # Pistola: ~30x18 (proporcional 1.41 -> 28x20 ou 30x21; usamos 30x21 para não esmagar o cabo)
    save_png(place_in_canvas(pistol_raw, 30, 21, 30, 21), Path("public/assets/weapons/pistol.png"))
    # Shotgun: ~64x22 (proporcional ~5:1 -> 64x14 para manter espessura legível do cano/coronha)
    save_png(place_in_canvas(shotgun_raw, 64, 14, 64, 14), Path("public/assets/weapons/shotgun.png"))
    # Crate: 48x48 alinhado na base (y=48)
    save_png(place_in_canvas(crate_raw, 48, 48, 48, 38, "center", "bottom"), Path("public/assets/world/props/crate.png"))


if __name__ == "__main__":
    process_operator_sheet()
    process_tiles_sheet()
    process_weapons_and_crate_sheet()
