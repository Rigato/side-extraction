#!/usr/bin/env python3
"""Fatia folhas brutas (#FF00FF) de Side Extraction em PNGs finais padronizados
e emite as âncoras reais medidas por peça (bbox opaco, preenchimento e juntas).
"""

from __future__ import annotations

from collections import deque
import json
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


def trim_alpha(rgba: Image.Image, threshold: int = 16) -> Image.Image:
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


def refine_head_collar(head_26: Image.Image) -> Image.Image:
    """Etapa 1.2: suaviza o colarinho esquerdo de head.png para transição contínua no pescoço."""
    im = head_26.copy().convert("RGBA")
    px = im.load()
    # Remove a ponta saliente do lenço à esquerda (x < 10 nas linhas inferiores y >= 19)
    # e alarga levemente a base do pescoço (y=22..25) para encaixar em torso.neck (x=9..15).
    for y in range(18, 26):
        for x in range(0, 11):
            # Mantém apenas se estiver dentro do contorno afunilado em direção a x=11..12
            cutoff = 5 + int((y - 18) * 1.1)
            if x < cutoff:
                px[x, y] = (0, 0, 0, 0)

    # Preenche suavemente a base do pescoço entre x=11..17 nas linhas 23..25 usando cor da linha 22
    for y in range(23, 26):
        left_target = 11 + (y - 23) // 2
        right_target = 17
        for x in range(left_target, right_target + 1):
            r, g, b, a = px[x, y]
            if a < 180:
                sr, sg, sb, sa = px[min(max(x, 12), 16), 22]
                if sa > 128:
                    # Escurece levemente apenas na borda externa, mantendo o miolo contínuo
                    shade = 0.9 if (x == left_target or x == right_target) else 1.0
                    px[x, y] = (
                        int(sr * shade),
                        int(sg * shade),
                        int(sb * shade),
                        240,
                    )
    return im


def prepare_v3_head(raw_head: Image.Image, target_w: int = 26, target_h: int = 28) -> Image.Image:
    """v3 (1.1): ajusta cabeça com pescoço/trapézio largo (>=60% largura) que encaixa dentro dos
    ombros do tronco sem aba pendente à esquerda e sem prateleira horizontal reta sobre o colete.
    """
    # Mantém cabeça + pescoço/gola + topo do trapézio (remove a base reta larga dos ombros nos últimos 8%)
    cropped = raw_head.crop((0, 0, raw_head.width, int(round(raw_head.height * 0.92))))
    im = place_in_canvas(cropped, target_w, target_h, target_w - 2, target_h, "center", "bottom")
    px = im.load()

    # Garante que a base (y >= 20) fique contida dentro da largura do tronco (~x=4..20, 17 px = 65% de 26)
    # e arredonda/suaviza a borda inferior (y=24..27) para evitar corte horizontal reto sobre o peito.
    for y in range(20, target_h):
        t = (y - 20) / max(1, target_h - 1 - 20)  # 0.0 -> 1.0
        # Limites suaves esquerdo e direito dentro do ombro do tronco
        min_x = 3.0 + t * 2.5   # 3.0 -> 5.5
        max_x = 22.0 - t * 2.0  # 22.0 -> 20.0
        bottom_alpha_scale = 1.0 if y < target_h - 3 else (0.78 if y == target_h - 3 else (0.50 if y == target_h - 2 else 0.22))
        for x in range(target_w):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            if x < min_x - 1.0 or x > max_x + 1.0:
                px[x, y] = (0, 0, 0, 0)
            elif x < min_x or x > max_x:
                edge_fade = 0.45 * bottom_alpha_scale
                px[x, y] = (r, g, b, int(round(a * edge_fade)))
            elif bottom_alpha_scale < 1.0:
                px[x, y] = (r, g, b, int(round(a * bottom_alpha_scale)))
    return im


def refine_torso_hip(torso_30x28: Image.Image) -> Image.Image:
    """Etapa 1.2 (v3): preenche a linha do quadril/cintura na base do tronco (y=24..27)
    para eliminar recortes escuros laterais e sobrepor o topo das coxas sem vãos.
    """
    im = torso_30x28.copy().convert("RGBA")
    px = im.load()
    # A linha do cinto sólido fica em y=24..25 (x=5..24). Estende a base do cinto/quadril
    # para y=26..27 com largura cheia (x=6..24), mantendo o contorno escuro inferior.
    for x in range(6, 25):
        sr, sg, sb, sa = px[x, 24]
        if sa < 128:
            sr, sg, sb, sa = px[min(max(x, 7), 23), 23]
        if sa < 128:
            continue
        is_edge = x == 6 or x == 24
        # y=25: cinto sólido
        if px[x, 25][3] < 200:
            px[x, 25] = (int(sr * (0.75 if is_edge else 0.92)), int(sg * (0.75 if is_edge else 0.92)), int(sb * (0.75 if is_edge else 0.92)), 255)
        # y=26: quadril/saia do colete cobrindo o topo das coxas
        if px[x, 26][3] < 220:
            factor = 0.65 if is_edge else 0.84
            px[x, 26] = (int(sr * factor), int(sg * factor), int(sb * factor), 255)
        # y=27: borda inferior limpa (sem serrilhado nem degrau de 6 px)
        if px[x, 27][3] < 220:
            factor = 0.55 if is_edge else 0.70
            px[x, 27] = (int(sr * factor), int(sg * factor), int(sb * factor), 245)
    return im


def refine_knee_joint(leg_u: Image.Image, leg_l: Image.Image) -> tuple[Image.Image, Image.Image]:
    """Etapa 1.1: alinha as larguras na junta do joelho (~1 px) removendo a costura escura."""
    u = leg_u.copy().convert("RGBA")
    l = leg_l.copy().convert("RGBA")
    upx = u.load()
    lpx = l.load()

    # Coleta cor média do tecido da coxa (y=11) e da canela (y=2) para continuidade da junta
    thigh_mid = upx[4, 11]
    shin_mid = lpx[3, 2]

    # Suaviza a última linha da coxa (y=13) em x=2..6 para não gerar borda escura horizontal
    for x in range(2, 7):
        r, g, b, a = upx[x, 13]
        if a > 0 and (r + g + b) < 160:
            upx[x, 13] = (thigh_mid[0], thigh_mid[1], thigh_mid[2], max(a, 235))
        elif a == 0 and 2 <= x <= 5:
            upx[x, 13] = (thigh_mid[0], thigh_mid[1], thigh_mid[2], 210)

    # Alinha o topo da canela (y=0..1) em x=1..5 (centrado em knee x=3.5) sem costura escura
    for y in (0, 1):
        for x in range(1, 6):
            r, g, b, a = lpx[x, y]
            if x == 1 or x == 5:
                # Borda vertical sutil (sem linha escura horizontal no topo)
                lpx[x, y] = (
                    int(shin_mid[0] * 0.72),
                    int(shin_mid[1] * 0.72),
                    int(shin_mid[2] * 0.72),
                    220 if y == 1 else 185,
                )
            else:
                lpx[x, y] = (shin_mid[0], shin_mid[1], shin_mid[2], 245 if y == 1 else 225)

    return u, l


def make_seamless_tile(
    tile_rgba: Image.Image,
    size: int = 48,
    trim_border: int = 4,
    blend_px: int = 6,
) -> Image.Image:
    """Redimensiona e aplica cross-fade bidirecional nas bordas para emenda seamless 2x2."""
    w, h = tile_rgba.size
    inner = tile_rgba.crop((trim_border, trim_border, w - trim_border, h - trim_border))
    base = inner.resize((size, size), Image.Resampling.LANCZOS).convert("RGBA")
    src = base.load()
    out = base.copy()
    dst = out.load()

    for y in range(size):
        for i in range(blend_px):
            t = 0.5 * (i + 0.5) / blend_px
            x_left = i
            x_right = size - 1 - i
            r1, g1, b1, _ = src[x_left, y]
            r2, g2, b2, _ = src[x_right, y]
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
    for x in range(size):
        for i in range(blend_px):
            t = 0.5 * (i + 0.5) / blend_px
            y_top = i
            y_bot = size - 1 - i
            r1, g1, b1, _ = src2[x, y_top]
            r2, g2, b2, _ = src2[x, y_bot]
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
    crop_x0 = int(round(w * 0.12))
    crop_x1 = int(round(w * 0.78))
    mid = beam_rgba.crop((crop_x0, 0, crop_x1, h))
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


def measure_anchors(im: Image.Image, alpha_threshold: int = 24) -> dict[str, object]:
    """Mede bbox opaco, preenchimento e pontos de junta sugeridos para calibração do catálogo."""
    w, h = im.size
    px = im.load()
    xs_all: list[int] = []
    ys_all: list[int] = []
    top_xs: list[int] = []
    bot_xs: list[int] = []
    left_ys: list[int] = []
    right_ys: list[int] = []

    minx, miny, maxx, maxy = w, h, -1, -1
    for y in range(h):
        for x in range(w):
            if px[x, y][3] >= alpha_threshold:
                xs_all.append(x)
                ys_all.append(y)
                minx = min(minx, x)
                miny = min(miny, y)
                maxx = max(maxx, x)
                maxy = max(maxy, y)

    if maxx < 0:
        return {"size": [w, h], "opaque_bbox": None, "fill_ratio": 0.0}

    for y in range(h):
        for x in range(w):
            if px[x, y][3] >= alpha_threshold:
                if y <= miny + 1:
                    top_xs.append(x)
                if y >= maxy - 1:
                    bot_xs.append(x)
                if x <= minx + 1:
                    left_ys.append(y)
                if x >= maxx - 1:
                    right_ys.append(y)

    bw = maxx - minx + 1
    bh = maxy - miny + 1
    fill_x = bw / w
    fill_y = bh / h

    def mid(vals: list[int]) -> float:
        return round((min(vals) + max(vals)) / 2.0, 1)

    return {
        "size": [w, h],
        "opaque_bbox": [minx, miny, maxx + 1, maxy + 1],
        "fill_ratio": [round(fill_x, 2), round(fill_y, 2)],
        "suggestions": {
            "center": {"x": round((minx + maxx + 1) / 2.0, 1), "y": round((miny + maxy + 1) / 2.0, 1)},
            "top_mid": {"x": mid(top_xs), "y": miny},
            "bottom_mid": {"x": mid(bot_xs), "y": maxy + 1},
            "left_mid": {"x": minx, "y": mid(left_ys)},
            "right_mid": {"x": maxx + 1, "y": mid(right_ys)},
        },
    }


def save_png(im: Image.Image, path: Path, report: dict[str, object] | None = None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path, format="PNG", optimize=True)
    anchors = measure_anchors(im)
    if report is not None:
        report[str(path)] = anchors
    print(f"Saved {path} ({im.size[0]}x{im.size[1]}) bbox={anchors['opaque_bbox']} fill={anchors['fill_ratio']}")


def process_operator_sheet(report: dict[str, object]) -> None:
    raw = Image.open("art-raw/characters/operator_sheet_raw.jpg")
    keyed = remove_chroma_magenta(raw)
    boxes = detect_bboxes(keyed)
    if len(boxes) != 7:
        raise RuntimeError(f"Esperadas 7 partes do operador, encontradas {len(boxes)}: {boxes}")

    parts = [trim_alpha(keyed.crop(b)) for b in boxes]
    _, torso, backpack, arm_u, arm_l, leg_u, leg_l = parts

    # v3 (1.1): usa a cabeça reintegrada (pescoço/trapézio largo) de heads_v3_raw.jpg quando existir.
    heads_v3_path = Path("art-raw/characters/heads_v3_raw.jpg")
    if heads_v3_path.exists():
        h_raw = Image.open(heads_v3_path)
        h_keyed = remove_chroma_magenta(h_raw)
        h_boxes = detect_bboxes(h_keyed, min_pixels=2000)
        head_28 = prepare_v3_head(trim_alpha(h_keyed.crop(h_boxes[0])), 26, 28)
    else:
        head_28 = refine_head_collar(place_in_canvas(parts[0], 26, 26, 24, 26, "center", "bottom"))

    leg_u_14 = place_in_canvas(leg_u, 10, 14, 8, 14, "center", "center")
    leg_l_14 = place_in_canvas(leg_l, 10, 14, 9, 14, "right", "bottom")
    leg_u_fixed, leg_l_fixed = refine_knee_joint(leg_u_14, leg_l_14)

    out_dir = Path("public/assets/characters/operator")
    save_png(head_28, out_dir / "head.png", report)
    save_png(refine_torso_hip(place_in_canvas(torso, 30, 28, 26, 28, "center", "bottom")), out_dir / "torso.png", report)
    save_png(place_in_canvas(backpack, 20, 24, 20, 23, "right", "bottom"), out_dir / "backpack.png", report)
    save_png(place_in_canvas(arm_u, 12, 8, 12, 7, "center", "center"), out_dir / "arm_upper.png", report)
    save_png(place_in_canvas(arm_l, 10, 8, 10, 6, "center", "center"), out_dir / "arm_lower.png", report)
    save_png(leg_u_fixed, out_dir / "leg_upper.png", report)
    save_png(leg_l_fixed, out_dir / "leg_lower.png", report)


def process_tiles_sheet(report: dict[str, object]) -> None:
    raw = Image.open("art-raw/world/tiles_sheet_raw.jpg")
    keyed = remove_chroma_magenta(raw)
    boxes = detect_bboxes(keyed)
    if len(boxes) != 3:
        raise RuntimeError(f"Esperados 3 tiles, encontrados {len(boxes)}: {boxes}")

    _, wall_raw, platform_raw = [trim_alpha(keyed.crop(b)) for b in boxes]
    out_dir = Path("public/assets/world/tiles")

    # Etapa 1.3: piso novo sem padrão repetitivo de ferrugem
    floor_v2_path = Path("art-raw/world/floor_tile_v2_raw.jpg")
    floor_src = Image.open(floor_v2_path).convert("RGBA") if floor_v2_path.exists() else trim_alpha(keyed.crop(boxes[0]))
    save_png(make_seamless_tile(floor_src, 48, trim_border=0, blend_px=6), out_dir / "industrial_floor.png", report)
    save_png(make_seamless_tile(wall_raw, 48, trim_border=5, blend_px=4), out_dir / "industrial_wall.png", report)
    save_png(make_platform_tile(platform_raw, 48, 12), out_dir / "metal_platform.png", report)


def process_weapons_and_crate_sheet(report: dict[str, object]) -> None:
    raw = Image.open("art-raw/weapons/pistol_shotgun_crate_raw.jpg")
    keyed = remove_chroma_magenta(raw)
    boxes = detect_bboxes(keyed)
    if len(boxes) != 3:
        raise RuntimeError(f"Esperados 3 itens (pistol, shotgun, crate), encontrados {len(boxes)}: {boxes}")

    pistol_raw, shotgun_raw, crate_raw = [trim_alpha(keyed.crop(b)) for b in boxes]
    save_png(place_in_canvas(pistol_raw, 30, 21, 30, 21), Path("public/assets/weapons/pistol.png"), report)
    save_png(place_in_canvas(shotgun_raw, 64, 14, 64, 14), Path("public/assets/weapons/shotgun.png"), report)
    save_png(place_in_canvas(crate_raw, 48, 48, 48, 38, "center", "bottom"), Path("public/assets/world/props/crate.png"), report)


if __name__ == "__main__":
    anchor_report: dict[str, object] = {}
    process_operator_sheet(anchor_report)
    process_tiles_sheet(anchor_report)
    process_weapons_and_crate_sheet(anchor_report)
    print(json.dumps(anchor_report, indent=2))
