#!/usr/bin/env python3
"""Pipeline de processamento HD 3x do Lote Chibi 1 (Side Extraction v0.2).

Recorta os 4 sheets brutos #FF00FF em ./art-raw/chibi/lote-1/raw/, remove o
chroma key sem halo de magenta (protegendo visores emissivos vermelhos/âmbar),
normaliza todos os 21 sprites em resolução HD 3x (`pixelDensity: 3`), grava os
PNGs em ./art-raw/chibi/lote-1/staged/ (sem tocar em ./public/assets/ durante o
trabalho paralelo com o OpenCode) e gera folhas de QA + pré-montagem dos rigs.

Uso:
  python3 scripts/assets/process_chibi_v1.py
"""

from __future__ import annotations

import json
from collections import deque
from dataclasses import dataclass
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

PIXEL_DENSITY = 3
REPO_ROOT = Path(__file__).resolve().parents[2]
LOTE_DIR = REPO_ROOT / "art-raw" / "chibi" / "lote-1"
RAW_DIR = LOTE_DIR / "raw"
STAGED_DIR = LOTE_DIR / "staged"
QA_DIR = LOTE_DIR / "qa"


@dataclass(frozen=True)
class SpriteSpec:
    key: str
    category: str
    rel_path: str
    logical_w: int
    logical_h: int
    align: str  # "bottom" | "center" | "center-right" | "left" | "top"
    pad_hd: int
    pivot: dict[str, float]
    sockets: dict[str, dict[str, float]]
    fallback: dict[str, str]
    tags: list[str]

    @property
    def hd_w(self) -> int:
        return self.logical_w * PIXEL_DENSITY

    @property
    def hd_h(self) -> int:
        return self.logical_h * PIXEL_DENSITY


# Contrato canônico v0.2 (Chibi 1.6H + HD 3x) — ./docs/plano-migracao-chibi-rig.md
BODY_PIVOT = {"x": 18.0, "y": 44.0}
BODY_SOCKETS = {
    "back": {"x": 7.5, "y": 31.0},
    "weapon_anchor": {"x": 25.0, "y": 34.0},
    "eye": {"x": 24.0, "y": 14.5},
    "feet_origin": {"x": 18.0, "y": 44.0},
}
BACKPACK_PIVOT = {"x": 16.0, "y": 12.0}
BACKPACK_SOCKETS = {"back": {"x": 16.0, "y": 12.0}}
BACKPACK_CORP_SOCKETS = {"back": {"x": 14.5, "y": 12.0}}
FOOT_PIVOT = {"x": 7.0, "y": 10.0}
FOOT_SOCKETS = {"sole": {"x": 7.0, "y": 10.0}, "ankle": {"x": 7.0, "y": 2.0}}
HAND_PIVOT = {"x": 5.0, "y": 5.0}
HAND_SOCKETS = {"grip": {"x": 5.0, "y": 5.0}}

OPERATOR_SPECS = [
    SpriteSpec(
        key="char_operator_body",
        category="characters",
        rel_path="characters/operator/body.png",
        logical_w=36,
        logical_h=44,
        align="bottom",
        pad_hd=3,
        pivot=BODY_PIVOT,
        sockets=BODY_SOCKETS,
        fallback={"shape": "capsule", "color": "#7b856b", "label": "OP BODY"},
        tags=["player", "rig:body"],
    ),
    SpriteSpec(
        key="char_operator_body_b",
        category="characters",
        rel_path="characters/operator/body_b.png",
        logical_w=36,
        logical_h=44,
        align="bottom",
        pad_hd=3,
        pivot=BODY_PIVOT,
        sockets=BODY_SOCKETS,
        fallback={"shape": "capsule", "color": "#6f7862", "label": "OP BODY B"},
        tags=["player", "rig:body", "variant"],
    ),
    SpriteSpec(
        key="char_operator_backpack",
        category="characters",
        rel_path="characters/operator/backpack.png",
        logical_w=20,
        logical_h=24,
        align="center-right",
        pad_hd=3,
        pivot=BACKPACK_PIVOT,
        sockets=BACKPACK_SOCKETS,
        fallback={"shape": "rect", "color": "#555d49", "label": "PACK"},
        tags=["player", "rig:backpack"],
    ),
    SpriteSpec(
        key="char_operator_foot",
        category="characters",
        rel_path="characters/operator/foot.png",
        logical_w=14,
        logical_h=10,
        align="bottom",
        pad_hd=2,
        pivot=FOOT_PIVOT,
        sockets=FOOT_SOCKETS,
        fallback={"shape": "capsule", "color": "#3f4638", "label": "FOOT"},
        tags=["player", "rig:foot"],
    ),
    SpriteSpec(
        key="char_operator_hand",
        category="characters",
        rel_path="characters/operator/hand.png",
        logical_w=10,
        logical_h=10,
        align="center",
        pad_hd=5,
        pivot=HAND_PIVOT,
        sockets=HAND_SOCKETS,
        fallback={"shape": "circle", "color": "#4c5444", "label": "HAND"},
        tags=["player", "rig:hand"],
    ),
]

SCAVENGER_SPECS = [
    SpriteSpec(
        key="char_scavenger_body",
        category="characters",
        rel_path="characters/scavenger/body.png",
        logical_w=36,
        logical_h=44,
        align="bottom",
        pad_hd=3,
        pivot=BODY_PIVOT,
        sockets=BODY_SOCKETS,
        fallback={"shape": "capsule", "color": "#8c6844", "label": "SCAV BODY"},
        tags=["enemy", "faction:scavenger", "rig:body"],
    ),
    SpriteSpec(
        key="char_scavenger_backpack_scrap",
        category="characters",
        rel_path="characters/scavenger/backpack_scrap.png",
        logical_w=20,
        logical_h=24,
        align="center-right",
        pad_hd=3,
        pivot=BACKPACK_PIVOT,
        sockets=BACKPACK_SOCKETS,
        fallback={"shape": "rect", "color": "#5d503a", "label": "SCAV PACK"},
        tags=["enemy", "faction:scavenger", "rig:backpack"],
    ),
    SpriteSpec(
        key="char_scavenger_foot",
        category="characters",
        rel_path="characters/scavenger/foot.png",
        logical_w=14,
        logical_h=10,
        align="bottom",
        pad_hd=2,
        pivot=FOOT_PIVOT,
        sockets=FOOT_SOCKETS,
        fallback={"shape": "capsule", "color": "#4b3a29", "label": "SCAV FOOT"},
        tags=["enemy", "faction:scavenger", "rig:foot"],
    ),
    SpriteSpec(
        key="char_scavenger_hand",
        category="characters",
        rel_path="characters/scavenger/hand.png",
        logical_w=10,
        logical_h=10,
        align="center",
        pad_hd=5,
        pivot=HAND_PIVOT,
        sockets=HAND_SOCKETS,
        fallback={"shape": "circle", "color": "#5f4933", "label": "SCAV HAND"},
        tags=["enemy", "faction:scavenger", "rig:hand"],
    ),
]

CORPORATE_SPECS = [
    SpriteSpec(
        key="char_corporate_body",
        category="characters",
        rel_path="characters/corporate/body.png",
        logical_w=36,
        logical_h=44,
        align="bottom",
        pad_hd=3,
        pivot=BODY_PIVOT,
        sockets=BODY_SOCKETS,
        fallback={"shape": "capsule", "color": "#3f4c59", "label": "CORP BODY"},
        tags=["enemy", "faction:corporate", "rig:body"],
    ),
    SpriteSpec(
        key="char_corporate_backpack_radio",
        category="characters",
        rel_path="characters/corporate/backpack_radio.png",
        logical_w=20,
        logical_h=24,
        align="center-right",
        pad_hd=3,
        pivot={"x": 14.5, "y": 12.0},
        sockets=BACKPACK_CORP_SOCKETS,
        fallback={"shape": "rect", "color": "#34404b", "label": "CORP RADIO"},
        tags=["enemy", "faction:corporate", "rig:backpack", "emissive"],
    ),
    SpriteSpec(
        key="char_corporate_foot",
        category="characters",
        rel_path="characters/corporate/foot.png",
        logical_w=14,
        logical_h=10,
        align="bottom",
        pad_hd=2,
        pivot=FOOT_PIVOT,
        sockets=FOOT_SOCKETS,
        fallback={"shape": "capsule", "color": "#262f38", "label": "CORP FOOT"},
        tags=["enemy", "faction:corporate", "rig:foot"],
    ),
    SpriteSpec(
        key="char_corporate_hand",
        category="characters",
        rel_path="characters/corporate/hand.png",
        logical_w=10,
        logical_h=10,
        align="center",
        pad_hd=5,
        pivot=HAND_PIVOT,
        sockets=HAND_SOCKETS,
        fallback={"shape": "circle", "color": "#313c47", "label": "CORP HAND"},
        tags=["enemy", "faction:corporate", "rig:hand"],
    ),
]

WEAPONS_MODS_SPECS = [
    # Top row (3 firearms)
    SpriteSpec(
        key="weapon_pistol",
        category="weapons",
        rel_path="weapons/pistol.png",
        logical_w=22,
        logical_h=16,
        align="center",
        pad_hd=2,
        pivot={"x": 5.0, "y": 11.0},
        sockets={
            "grip": {"x": 5.0, "y": 11.0},
            "muzzle": {"x": 21.0, "y": 3.0},
            "optic": {"x": 11.5, "y": 1.6},
            "magazine": {"x": 4.0, "y": 14.8},
        },
        fallback={"shape": "weapon", "color": "#787d70", "label": "PISTOL"},
        tags=["weapon", "weapon:pistol"],
    ),
    SpriteSpec(
        key="weapon_smg",
        category="weapons",
        rel_path="weapons/smg.png",
        logical_w=38,
        logical_h=20,
        align="center",
        pad_hd=2,
        pivot={"x": 11.5, "y": 13.0},
        sockets={
            "grip": {"x": 11.5, "y": 13.0},
            "foregrip": {"x": 28.5, "y": 9.0},
            "stock": {"x": 1.5, "y": 8.0},
            "muzzle": {"x": 37.0, "y": 6.2},
            "optic": {"x": 20.5, "y": 3.8},
            "underbarrel": {"x": 28.5, "y": 9.8},
            "magazine": {"x": 20.5, "y": 14.0},
        },
        fallback={"shape": "weapon", "color": "#787d70", "label": "SMG"},
        tags=["weapon", "weapon:smg"],
    ),
    SpriteSpec(
        key="weapon_shotgun",
        category="weapons",
        rel_path="weapons/shotgun.png",
        logical_w=44,
        logical_h=16,
        align="center",
        pad_hd=2,
        pivot={"x": 12.5, "y": 11.5},
        sockets={
            "grip": {"x": 12.5, "y": 11.5},
            "foregrip": {"x": 34.0, "y": 8.0},
            "stock": {"x": 1.5, "y": 10.0},
            "muzzle": {"x": 43.0, "y": 4.5},
            "optic": {"x": 22.0, "y": 3.5},
            "underbarrel": {"x": 34.0, "y": 9.0},
        },
        fallback={"shape": "weapon", "color": "#787d70", "label": "SHOTGUN"},
        tags=["weapon", "weapon:shotgun"],
    ),
    # Bottom row (5 mods)
    SpriteSpec(
        key="mod_silencer",
        category="weapons",
        rel_path="weapons/mods/silencer.png",
        logical_w=14,
        logical_h=8,
        align="left",
        pad_hd=2,
        pivot={"x": 0.5, "y": 4.0},
        sockets={"muzzle": {"x": 0.5, "y": 4.0}, "tip": {"x": 13.5, "y": 4.0}},
        fallback={"shape": "rect", "color": "#505552", "label": "SILENCER"},
        tags=["mod", "slot:muzzle"],
    ),
    SpriteSpec(
        key="mod_compensator",
        category="weapons",
        rel_path="weapons/mods/compensator.png",
        logical_w=10,
        logical_h=8,
        align="left",
        pad_hd=2,
        pivot={"x": 0.5, "y": 4.0},
        sockets={"muzzle": {"x": 0.5, "y": 4.0}, "tip": {"x": 9.5, "y": 4.0}},
        fallback={"shape": "rect", "color": "#5c625e", "label": "COMP"},
        tags=["mod", "slot:muzzle"],
    ),
    SpriteSpec(
        key="mod_optic_basic",
        category="weapons",
        rel_path="weapons/mods/optic_basic.png",
        logical_w=12,
        logical_h=8,
        align="bottom",
        pad_hd=2,
        pivot={"x": 6.0, "y": 7.5},
        sockets={"optic": {"x": 6.0, "y": 7.5}},
        fallback={"shape": "rect", "color": "#4f5651", "label": "OPTIC"},
        tags=["mod", "slot:optic"],
    ),
    SpriteSpec(
        key="mod_grip_tactical",
        category="weapons",
        rel_path="weapons/mods/grip_tactical.png",
        logical_w=8,
        logical_h=10,
        align="top",
        pad_hd=2,
        pivot={"x": 4.0, "y": 0.5},
        sockets={"underbarrel": {"x": 4.0, "y": 0.5}},
        fallback={"shape": "rect", "color": "#5c6354", "label": "GRIP"},
        tags=["mod", "slot:underbarrel"],
    ),
    SpriteSpec(
        key="mod_mag_extended",
        category="weapons",
        rel_path="weapons/mods/mag_extended.png",
        logical_w=8,
        logical_h=14,
        align="top",
        pad_hd=2,
        pivot={"x": 3.0, "y": 0.5},
        sockets={"magazine": {"x": 3.0, "y": 0.5}},
        fallback={"shape": "rect", "color": "#535855", "label": "EXT MAG"},
        tags=["mod", "slot:magazine"],
    ),
]


def remove_chroma_magenta_clean(
    image: Image.Image,
    hard_excess: float = 78.0,
    low_excess: float = 20.0,
    edge_radius: int = 3,
) -> Image.Image:
    """Remove #FF00FF com unmixing + despill apenas na zona de borda.

    Protege cores internas (visor vermelho do Corporate, lente âmbar do Scavenger)
    pois red puro tem B baixo -> min(R, B) baixo -> excess <= 0.
    """
    rgba = image.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()

    # Passo 1: marca pixels claramente magenta (fundo externo + recortes fechados como guarda-mato)
    is_bg = bytearray(w * h)
    for y in range(h):
        row = y * w
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                is_bg[row + x] = 1
                continue
            excess = min(r, b) - g
            if excess >= hard_excess:
                is_bg[row + x] = 1
                px[x, y] = (0, 0, 0, 0)

    # Passo 2: dilata a máscara de fundo em `edge_radius` px para limitar o unmixing à borda
    near_bg = bytearray(is_bg)
    frontier: deque[tuple[int, int, int]] = deque()
    for y in range(h):
        row = y * w
        for x in range(w):
            if not is_bg[row + x]:
                # Checa se tem vizinho bg
                if (
                    (x > 0 and is_bg[row + x - 1])
                    or (x + 1 < w and is_bg[row + x + 1])
                    or (y > 0 and is_bg[row - w + x])
                    or (y + 1 < h and is_bg[row + w + x])
                ):
                    near_bg[row + x] = 2
                    frontier.append((x, y, 1))

    while frontier:
        cx, cy, dist = frontier.popleft()
        if dist >= edge_radius:
            continue
        nd = dist + 1
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                idx = ny * w + nx
                if near_bg[idx] == 0:
                    near_bg[idx] = 2
                    frontier.append((nx, ny, nd))

    # Passo 3: unmixing linear + despill na faixa de borda
    span = hard_excess - low_excess
    for y in range(h):
        row = y * w
        for x in range(w):
            if near_bg[row + x] != 2:
                continue
            r, g, b, a = px[x, y]
            excess = float(min(r, b) - g)
            if excess <= low_excess:
                # Leve despill em pixels de contorno preto contaminados por JPEG
                if r > g + 8 and b > g + 8 and g < 80:
                    cap = min(255, g + 6)
                    px[x, y] = (min(r, cap), g, min(b, cap), a)
                continue

            bg_mix = (excess - low_excess) / span
            fg_alpha = max(0.0, min(1.0, 1.0 - bg_mix))
            new_a = int(round(a * fg_alpha))
            if new_a <= 14 or fg_alpha <= 0.08:
                px[x, y] = (0, 0, 0, 0)
                continue

            cr = int(round(max(0.0, min(255.0, (r - bg_mix * 255.0) / fg_alpha))))
            cg = int(round(max(0.0, min(255.0, g / fg_alpha))))
            cb = int(round(max(0.0, min(255.0, (b - bg_mix * 255.0) / fg_alpha))))
            cap = min(255, cg + 8)
            cr = min(cr, cap)
            cb = min(cb, cap)
            px[x, y] = (cr, cg, cb, new_a)

    return rgba


def bleed_transparent_rgb(rgba: Image.Image) -> Image.Image:
    """Propaga cor de borda para pixels alpha=0 adjacentes (evita halo em WebGL)."""
    out = rgba.copy()
    w, h = out.size
    src = rgba.load()
    dst = out.load()
    for y in range(h):
        for x in range(w):
            if src[x, y][3] != 0:
                continue
            rs = gs = bs = cnt = 0
            for dy in (-1, 0, 1):
                ny = y + dy
                if ny < 0 or ny >= h:
                    continue
                for dx in (-1, 0, 1):
                    nx = x + dx
                    if nx < 0 or nx >= w:
                        continue
                    pr, pg, pb, pa = src[nx, ny]
                    if pa > 64:
                        rs += pr
                        gs += pg
                        bs += pb
                        cnt += 1
            if cnt > 0:
                dst[x, y] = (rs // cnt, gs // cnt, bs // cnt, 0)
    return out


def extract_components(
    rgba: Image.Image,
    min_area_fraction: float = 0.0015,
) -> list[tuple[int, int, int, int]]:
    """Encontra bounding boxes de sprites isolados via BFS em máscara reduzida 4x."""
    w, h = rgba.size
    scale = 4
    sw = max(1, w // scale)
    sh = max(1, h // scale)
    small_a = rgba.getchannel("A").resize((sw, sh), Image.Resampling.BILINEAR)
    spx = small_a.load()

    visited = bytearray(sw * sh)
    min_pixels = max(12, int(sw * sh * min_area_fraction))
    boxes: list[tuple[int, int, int, int]] = []

    for y in range(sh):
        for x in range(sw):
            idx = y * sw + x
            if visited[idx] or spx[x, y] < 24:
                continue
            q = deque([(x, y)])
            visited[idx] = 1
            x0 = x1 = x
            y0 = y1 = y
            area = 0
            while q:
                cx, cy = q.popleft()
                area += 1
                if cx < x0:
                    x0 = cx
                if cx > x1:
                    x1 = cx
                if cy < y0:
                    y0 = cy
                if cy > y1:
                    y1 = cy
                for dx in (-1, 0, 1):
                    nx = cx + dx
                    if nx < 0 or nx >= sw:
                        continue
                    for dy in (-1, 0, 1):
                        ny = cy + dy
                        if ny < 0 or ny >= sh:
                            continue
                        nidx = ny * sw + nx
                        if not visited[nidx] and spx[nx, ny] >= 24:
                            visited[nidx] = 1
                            q.append((nx, ny))
            if area >= min_pixels:
                pad = scale * 2
                bx0 = max(0, x0 * scale - pad)
                by0 = max(0, y0 * scale - pad)
                bx1 = min(w, (x1 + 1) * scale + pad)
                by1 = min(h, (y1 + 1) * scale + pad)
                boxes.append((bx0, by0, bx1, by1))

    return boxes


def sort_boxes_rows(
    boxes: list[tuple[int, int, int, int]],
    row_counts: list[int],
) -> list[tuple[int, int, int, int]]:
    """Ordena boxes em linhas (por centro Y) e dentro de cada linha da esquerda para a direita."""
    total_expected = sum(row_counts)
    if len(boxes) != total_expected:
        raise RuntimeError(
            f"Esperado {total_expected} componentes, encontrado {len(boxes)}: {boxes}"
        )
    by_y = sorted(boxes, key=lambda b: (b[1] + b[3]) / 2.0)
    ordered: list[tuple[int, int, int, int]] = []
    idx = 0
    for count in row_counts:
        row = by_y[idx : idx + count]
        row.sort(key=lambda b: (b[0] + b[2]) / 2.0)
        ordered.extend(row)
        idx += count
    return ordered


def fit_sprite(crop: Image.Image, spec: SpriteSpec) -> Image.Image:
    """Recorta bbox útil (alpha >= 20) e encaixa no canvas HD 3x com alinhamento canônico."""
    alpha = crop.getchannel("A")
    mask = alpha.point(lambda v: 255 if v >= 20 else 0)
    bbox = mask.getbbox()
    if bbox is None:
        raise ValueError(f"Sprite vazio após chroma key: {spec.key}")
    trimmed = crop.crop(bbox)

    tw, th = spec.hd_w, spec.hd_h
    pad = spec.pad_hd

    if spec.align == "bottom":
        # Sola/base cravada exatamente na borda inferior (sem folga embaixo)
        inner_w = max(1, tw - pad * 2)
        inner_h = max(1, th - pad)
    elif spec.align == "top":
        inner_w = max(1, tw - pad * 2)
        inner_h = max(1, th - pad)
    elif spec.align == "left":
        inner_w = max(1, tw - pad)
        inner_h = max(1, th - pad * 2)
    elif spec.align == "center-right":
        inner_w = max(1, tw - pad)
        inner_h = max(1, th - pad * 2)
    else:
        inner_w = max(1, tw - pad * 2)
        inner_h = max(1, th - pad * 2)

    scale = min(inner_w / trimmed.width, inner_h / trimmed.height)
    nw = max(1, int(round(trimmed.width * scale)))
    nh = max(1, int(round(trimmed.height * scale)))
    resized = trimmed.resize((nw, nh), Image.Resampling.LANCZOS)

    canvas = Image.new("RGBA", (tw, th), (0, 0, 0, 0))
    if spec.align == "bottom":
        ox = (tw - nw) // 2
        oy = th - nh
    elif spec.align == "top":
        ox = (tw - nw) // 2
        oy = 0
    elif spec.align == "left":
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


def process_sheet(
    sheet_path: Path,
    specs: list[SpriteSpec],
    row_counts: list[int],
) -> dict[str, Image.Image]:
    print(f"Processando {sheet_path.name} ({len(specs)} peças)...")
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
            f"  [OK] {spec.key:32s} -> {spec.rel_path:40s} "
            f"HD {final_img.width}x{final_img.height} (lógico {spec.logical_w}x{spec.logical_h})"
        )
    return results


def draw_checkerboard(w: int, h: int, tile: int = 8) -> Image.Image:
    img = Image.new("RGBA", (w, h), (30, 34, 32, 255))
    draw = ImageDraw.Draw(img)
    for y in range(0, h, tile):
        for x in range(0, w, tile):
            c = (44, 50, 47, 255) if ((x // tile + y // tile) % 2 == 0) else (28, 32, 30, 255)
            draw.rectangle([x, y, x + tile - 1, y + tile - 1], fill=c)
    return img


def build_contact_sheet(
    all_specs: list[SpriteSpec],
    images: dict[str, Image.Image],
) -> Path:
    cols = 5
    cell_w, cell_h = 220, 200
    rows = (len(all_specs) + cols - 1) // cols
    sheet = Image.new("RGBA", (cols * cell_w, rows * cell_h + 44), (16, 20, 18, 255))
    draw = ImageDraw.Draw(sheet)
    draw.text(
        (16, 14),
        f"LOTE CHIBI 1 — CONTACT SHEET HD 3x ({len(all_specs)} PNGs | ALPHA REAL | PIXELDENSITY=3)",
        fill=(210, 224, 212, 255),
    )

    for idx, spec in enumerate(all_specs):
        r, c = divmod(idx, cols)
        x0 = c * cell_w + 10
        y0 = r * cell_h + 48
        box_w, box_h = cell_w - 20, cell_h - 46

        # Metade checkerboard, metade fundo industrial escuro
        bg = draw_checkerboard(box_w, box_h, tile=8)
        bdraw = ImageDraw.Draw(bg)
        bdraw.rectangle([box_w // 2, 0, box_w, box_h], fill=(20, 25, 23, 255))
        sheet.paste(bg, (x0, y0))
        draw.rectangle([x0, y0, x0 + box_w, y0 + box_h], outline=(62, 76, 68, 255), width=1)

        im = images[spec.key]
        scale = min((box_w - 16) / im.width, (box_h - 16) / im.height, 2.0)
        disp = im.resize(
            (max(1, int(round(im.width * scale))), max(1, int(round(im.height * scale)))),
            Image.Resampling.NEAREST if scale > 1.2 else Image.Resampling.LANCZOS,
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

    out = QA_DIR / "contact_sheet_lote1.png"
    QA_DIR.mkdir(parents=True, exist_ok=True)
    sheet.save(out, format="PNG")
    return out


def tint_image(img: Image.Image, factor: float) -> Image.Image:
    out = img.copy()
    px = out.load()
    w, h = out.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a:
                px[x, y] = (int(r * factor), int(g * factor), int(b * factor), a)
    return out


def paste_hd(
    canvas: Image.Image,
    sprite_hd: Image.Image,
    pivot_log: dict[str, float],
    target_log_x: float,
    target_log_y: float,
    zoom_hd: float = 1.0,
) -> None:
    """Cola um sprite HD 3x alinhando seu pivot lógico ao ponto (target_log_x, target_log_y) no canvas HD."""
    if zoom_hd != 1.0:
        im = sprite_hd.resize(
            (
                max(1, int(round(sprite_hd.width * zoom_hd))),
                max(1, int(round(sprite_hd.height * zoom_hd))),
            ),
            Image.Resampling.LANCZOS,
        )
    else:
        im = sprite_hd
    scale = PIXEL_DENSITY * zoom_hd
    ox = int(round(target_log_x * scale - pivot_log["x"] * scale))
    oy = int(round(target_log_y * scale - pivot_log["y"] * scale))
    canvas.paste(im, (ox, oy), im)


def build_rig_assembly_preview(
    spec_map: dict[str, SpriteSpec],
    images: dict[str, Image.Image],
) -> Path:
    """Pré-monta os 4 rigs exatamente na geometria v0.2 (y=0 pés, bodyBaseY=-8, orbitRadius)."""
    configs = [
        (
            "OPERATOR A + SMG",
            "char_operator_body",
            "char_operator_backpack",
            "char_operator_foot",
            "char_operator_hand",
            "weapon_smg",
            4.0,
        ),
        (
            "OPERATOR B + PISTOL",
            "char_operator_body_b",
            "char_operator_backpack",
            "char_operator_foot",
            "char_operator_hand",
            "weapon_pistol",
            7.0,
        ),
        (
            "SCAVENGER + SHOTGUN",
            "char_scavenger_body",
            "char_scavenger_backpack_scrap",
            "char_scavenger_foot",
            "char_scavenger_hand",
            "weapon_shotgun",
            4.0,
        ),
        (
            "CORPORATE + SMG",
            "char_corporate_body",
            "char_corporate_backpack_radio",
            "char_corporate_foot",
            "char_corporate_hand",
            "weapon_smg",
            4.0,
        ),
    ]

    # Canvas 1280x620: linha superior = 3x HD limpo (sem marcadores), linha inferior = 3x com marcadores + 1x nativo
    w, h = 1280, 640
    canvas = Image.new("RGBA", (w, h), (18, 23, 21, 255))
    draw = ImageDraw.Draw(canvas)
    draw.text(
        (24, 14),
        "QA PRE-MONTAGEM CHIBI 1.6H (52 px lógicos | HD 3x | y=0 pés | bodyBaseY=-8 | ordem: footBack -> backpack -> body -> footFront -> weapon+hands)",
        fill=(215, 228, 216, 255),
    )

    # Desenha grade sutil 48px (1 tile em 3x = 144px)
    col_w = w // 4
    for row_idx, show_markers in enumerate((False, True)):
        baseline_y_hd = 270 if row_idx == 0 else 560
        draw.line([(20, baseline_y_hd), (w - 20, baseline_y_hd)], fill=(70, 96, 84, 255), width=2)
        # Linha de 1 tile (48px lógicos = 144px HD acima da base) e altura canônica (52px = 156px HD)
        draw.line(
            [(20, baseline_y_hd - 48 * 3), (w - 20, baseline_y_hd - 48 * 3)],
            fill=(45, 58, 52, 255),
            width=1,
        )
        draw.line(
            [(20, baseline_y_hd - 52 * 3), (w - 20, baseline_y_hd - 52 * 3)],
            fill=(110, 88, 44, 255),
            width=1,
        )

        for i, (label, body_k, pack_k, foot_k, hand_k, weap_k, orbit_r) in enumerate(configs):
            cx_log = (i * col_w + col_w // 2) / PIXEL_DENSITY
            base_y_log = baseline_y_hd / PIXEL_DENSITY

            body_s = spec_map[body_k]
            pack_s = spec_map[pack_k]
            foot_s = spec_map[foot_k]
            hand_s = spec_map[hand_k]
            weap_s = spec_map[weap_k]

            body_base_y = base_y_log - 8.0

            # 1. foot_back (x = -5, y = 0)
            paste_hd(canvas, tint_image(images[foot_k], 0.78), foot_s.pivot, cx_log - 5.0, base_y_log)

            # 2. backpack (ancorado em body.sockets.back — ATRÁS do body)
            back_rel_x = body_s.sockets["back"]["x"] - body_s.pivot["x"]
            back_rel_y = body_s.sockets["back"]["y"] - body_s.pivot["y"]
            paste_hd(
                canvas,
                images[pack_k],
                pack_s.sockets["back"],
                cx_log + back_rel_x,
                body_base_y + back_rel_y,
            )

            # 3. body (cabeça + tronco unificados)
            paste_hd(canvas, images[body_k], body_s.pivot, cx_log, body_base_y)

            # 4. foot_front (x = +5, y = 0)
            paste_hd(canvas, images[foot_k], foot_s.pivot, cx_log + 5.0, base_y_log)

            # 5. weapon + hands (ancorado em body.sockets.weapon_anchor + orbit_r)
            wa_rel_x = body_s.sockets["weapon_anchor"]["x"] - body_s.pivot["x"]
            wa_rel_y = body_s.sockets["weapon_anchor"]["y"] - body_s.pivot["y"]
            grip_x = cx_log + wa_rel_x + orbit_r
            grip_y = body_base_y + wa_rel_y

            # hand_rear atrás da arma (ou sobre o grip)
            paste_hd(canvas, images[weap_k], weap_s.sockets["grip"], grip_x, grip_y)
            paste_hd(canvas, images[hand_k], hand_s.pivot, grip_x, grip_y)
            if "foregrip" in weap_s.sockets:
                fg = weap_s.sockets["foregrip"]
                gr = weap_s.sockets["grip"]
                paste_hd(
                    canvas,
                    images[hand_k],
                    hand_s.pivot,
                    grip_x + (fg["x"] - gr["x"]),
                    grip_y + (fg["y"] - gr["y"]),
                )

            if not show_markers:
                draw.text(
                    (i * col_w + 48, baseline_y_hd + 12),
                    f"{label} (limpo 3x)",
                    fill=(206, 220, 210, 255),
                )
            else:
                # Caixa do collider 24x50
                cl_x0 = int(round((cx_log - 12) * 3))
                cl_y0 = int(round((base_y_log - 50) * 3))
                cl_x1 = int(round((cx_log + 12) * 3))
                cl_y1 = int(round(base_y_log * 3))
                draw.rectangle([cl_x0, cl_y0, cl_x1, cl_y1], outline=(79, 209, 197, 200), width=1)

                # Marcadores chave (eye, weapon_anchor, muzzle, back)
                eye_x = (cx_log + body_s.sockets["eye"]["x"] - body_s.pivot["x"]) * 3
                eye_y = (body_base_y + body_s.sockets["eye"]["y"] - body_s.pivot["y"]) * 3
                mz = weap_s.sockets["muzzle"]
                gr = weap_s.sockets["grip"]
                mz_x = (grip_x + mz["x"] - gr["x"]) * 3
                mz_y = (grip_y + mz["y"] - gr["y"]) * 3

                for mx, my, col in (
                    (eye_x, eye_y, (79, 209, 197, 255)),
                    (grip_x * 3, grip_y * 3, (242, 193, 78, 255)),
                    (mz_x, mz_y, (245, 110, 90, 255)),
                ):
                    draw.ellipse([mx - 4, my - 4, mx + 4, my + 4], fill=col)

                draw.text(
                    (i * col_w + 48, baseline_y_hd + 12),
                    f"{label} + collider 24x50 & sockets",
                    fill=(145, 196, 178, 255),
                )

    out = QA_DIR / "rig_assembly_preview.png"
    canvas.save(out, format="PNG")
    return out


def build_weapon_mods_preview(
    spec_map: dict[str, SpriteSpec],
    images: dict[str, Image.Image],
) -> Path:
    """Renderiza as 3 armas com mods acoplados nos sockets + marcadores para calibração visual."""
    w, h = 1100, 360
    canvas = Image.new("RGBA", (w, h), (18, 23, 21, 255))
    draw = ImageDraw.Draw(canvas)
    draw.text(
        (20, 14),
        "QA ARMAS + MODS + LUVAS (6x zoom lógico | ciano=sockets | âmbar=grip/foregrip | vermelho=muzzle)",
        fill=(215, 228, 216, 255),
    )

    tests = [
        ("PISTOL + SILENCER + OPTIC", "weapon_pistol", [("muzzle", "mod_silencer"), ("optic", "mod_optic_basic")]),
        (
            "SMG + SILENCER + OPTIC + GRIP + EXT MAG",
            "weapon_smg",
            [
                ("muzzle", "mod_silencer"),
                ("optic", "mod_optic_basic"),
                ("underbarrel", "mod_grip_tactical"),
                ("magazine", "mod_mag_extended"),
            ],
        ),
        (
            "SHOTGUN + COMPENSATOR + OPTIC + GRIP",
            "weapon_shotgun",
            [
                ("muzzle", "mod_compensator"),
                ("optic", "mod_optic_basic"),
                ("underbarrel", "mod_grip_tactical"),
            ],
        ),
    ]

    zoom_hd = 2.0  # 3x HD * 2 = 6x lógico
    scale = PIXEL_DENSITY * zoom_hd
    col_w = w // 3

    for i, (title, weap_k, mods) in enumerate(tests):
        ws = spec_map[weap_k]
        cx_log = (i * col_w + col_w * 0.42) / scale
        cy_log = 200 / scale

        # Monta mods atrás/na frente conforme slot
        for slot, mod_k in mods:
            if slot == "magazine":
                ms = spec_map[mod_k]
                sock = ws.sockets[slot]
                gr = ws.sockets["grip"]
                paste_hd(
                    canvas,
                    images[mod_k],
                    ms.pivot,
                    cx_log + sock["x"] - gr["x"],
                    cy_log + sock["y"] - gr["y"],
                    zoom_hd=zoom_hd,
                )

        paste_hd(canvas, images[weap_k], ws.sockets["grip"], cx_log, cy_log, zoom_hd=zoom_hd)

        for slot, mod_k in mods:
            if slot != "magazine":
                ms = spec_map[mod_k]
                sock = ws.sockets[slot]
                gr = ws.sockets["grip"]
                paste_hd(
                    canvas,
                    images[mod_k],
                    ms.pivot,
                    cx_log + sock["x"] - gr["x"],
                    cy_log + sock["y"] - gr["y"],
                    zoom_hd=zoom_hd,
                )

        # Luvas do operador sobre grip e foregrip
        hs = spec_map["char_operator_hand"]
        paste_hd(canvas, images["char_operator_hand"], hs.pivot, cx_log, cy_log, zoom_hd=zoom_hd)
        if "foregrip" in ws.sockets:
            fg = ws.sockets["foregrip"]
            gr = ws.sockets["grip"]
            paste_hd(
                canvas,
                images["char_operator_hand"],
                hs.pivot,
                cx_log + fg["x"] - gr["x"],
                cy_log + fg["y"] - gr["y"],
                zoom_hd=zoom_hd,
            )

        # Marcadores dos sockets da arma
        gr = ws.sockets["grip"]
        for sname, spt in ws.sockets.items():
            sx = (cx_log + spt["x"] - gr["x"]) * scale
            sy = (cy_log + spt["y"] - gr["y"]) * scale
            col = (
                (245, 110, 90, 255)
                if sname == "muzzle"
                else (242, 193, 78, 255)
                if sname in ("grip", "foregrip")
                else (79, 209, 197, 255)
            )
            draw.ellipse([sx - 3, sy - 3, sx + 3, sy + 3], fill=col)

        draw.text((i * col_w + 20, 322), title, fill=(190, 212, 198, 255))

    out = QA_DIR / "weapon_mods_preview.png"
    canvas.save(out, format="PNG")
    return out


def export_catalog_patch(all_specs: list[SpriteSpec]) -> Path:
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
            "sockets": spec.sockets,
            "fallback": spec.fallback,
            "tags": spec.tags,
            "available": True,
        }
    out = STAGED_DIR / "catalog_patch_chibi_v1.json"
    out.write_text(json.dumps(patch, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return out


def verify_raster_qa(all_specs: list[SpriteSpec], images: dict[str, Image.Image]) -> None:
    """Gate técnico: valida dimensões HD 3x exatas, alpha real e ausência de resíduo magenta."""
    errors: list[str] = []
    for spec in all_specs:
        im = images[spec.key]
        if im.mode != "RGBA":
            errors.append(f"{spec.key}: modo {im.mode} != RGBA")
        if im.size != (spec.hd_w, spec.hd_h):
            errors.append(f"{spec.key}: tamanho {im.size} != ({spec.hd_w}, {spec.hd_h})")
        px = im.load()
        total = im.width * im.height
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
        if transparent == 0:
            errors.append(f"{spec.key}: 100% opaco (sem alpha real)")
        if opaque == 0:
            errors.append(f"{spec.key}: 100% transparente (vazio)")
        if magenta_leaks > 0:
            errors.append(f"{spec.key}: {magenta_leaks} pixels com resíduo magenta")
    if errors:
        raise RuntimeError("FALHA NO GATE RASTER QA:\n- " + "\n- ".join(errors))
    print(f"[QA PASS] Todos os {len(all_specs)} PNGs HD 3x aprovados (dimensões, alpha real, 0 resíduo magenta).")


def main() -> None:
    all_specs = OPERATOR_SPECS + SCAVENGER_SPECS + CORPORATE_SPECS + WEAPONS_MODS_SPECS
    images: dict[str, Image.Image] = {}
    images.update(process_sheet(RAW_DIR / "sheet_operator_raw.jpg", OPERATOR_SPECS, [2, 3]))
    images.update(process_sheet(RAW_DIR / "sheet_scavenger_raw.jpg", SCAVENGER_SPECS, [2, 2]))
    images.update(process_sheet(RAW_DIR / "sheet_corporate_raw.jpg", CORPORATE_SPECS, [2, 2]))
    images.update(process_sheet(RAW_DIR / "sheet_weapons_mods_raw.jpg", WEAPONS_MODS_SPECS, [3, 5]))
    verify_raster_qa(all_specs, images)

    spec_map = {s.key: s for s in all_specs}
    cs = build_contact_sheet(all_specs, images)
    rig_qa = build_rig_assembly_preview(spec_map, images)
    weap_qa = build_weapon_mods_preview(spec_map, images)
    patch = export_catalog_patch(all_specs)

    print("\n=== LOTE CHIBI 1 PROCESSADO (STAGING) ===")
    print(f"Total PNGs HD 3x: {len(images)}")
    print(f"Contact sheet:    {cs}")
    print(f"Rig QA preview:   {rig_qa}")
    print(f"Weapon QA:        {weap_qa}")
    print(f"Catalog patch:    {patch}")


if __name__ == "__main__":
    main()
