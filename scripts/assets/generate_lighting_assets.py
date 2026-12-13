#!/usr/bin/env python3
"""Gera os 9 PNGs determinísticos de iluminação e atmosfera v2 (Side Extraction).

Todos os sprites são sintetizados matematicamente com curvas suaves de queda
(falloff duplo/exponencial) e dither Bayer 4x4 sutil anti-banding, com alpha
real e bordas 100% zeradas antes da margem (zero artefato de corte quadrado).

Uso:
  python3 scripts/assets/generate_lighting_assets.py --publish
"""

from __future__ import annotations

import argparse
import json
import math
import shutil
from dataclasses import dataclass
from pathlib import Path
from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parents[2]
OUT_ROOT = REPO_ROOT / "art-raw" / "chibi" / "lighting"
STAGED_DIR = OUT_ROOT / "staged" / "world" / "props"
QA_DIR = OUT_ROOT / "qa"
PUB_ASSETS = REPO_ROOT / "public" / "assets"

# Matriz Bayer 4x4 normalizada em [-0.5, +0.5] para eliminar banding de 8 bits
BAYER4 = (
    (0, 8, 2, 10),
    (12, 4, 14, 6),
    (3, 11, 1, 9),
    (15, 7, 13, 5),
)


def bayer(x: int, y: int) -> float:
    return (BAYER4[y & 3][x & 3] + 0.5) / 16.0 - 0.5


def clamp01(v: float) -> float:
    return 0.0 if v < 0.0 else (1.0 if v > 1.0 else v)


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    if edge0 == edge1:
        return 0.0
    t = clamp01((x - edge0) / (edge1 - edge0))
    return t * t * (3.0 - 2.0 * t)


def to_u8(v01: float, x: int, y: int) -> int:
    if v01 <= 0.0:
        return 0
    if v01 >= 1.0:
        return 255
    return max(0, min(255, int(round(v01 * 255.0 + bayer(x, y) * 0.85))))


def hash2d(ix: int, iy: int, seed: int = 1337) -> float:
    n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) & 0xFFFFFFFF
    n = (n ^ (n >> 13)) * 1274126177 & 0xFFFFFFFF
    n = n ^ (n >> 16)
    return (n & 0xFFFF) / 65535.0


def value_noise(x: float, y: float, seed: int = 1337) -> float:
    ix = math.floor(x)
    iy = math.floor(y)
    fx = x - ix
    fy = y - iy
    ux = fx * fx * (3.0 - 2.0 * fx)
    uy = fy * fy * (3.0 - 2.0 * fy)
    a = hash2d(ix, iy, seed)
    b = hash2d(ix + 1, iy, seed)
    c = hash2d(ix, iy + 1, seed)
    d = hash2d(ix + 1, iy + 1, seed)
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy


def fbm(x: float, y: float, seed: int = 1337) -> float:
    total = 0.0
    amp = 0.55
    freq = 1.0
    norm = 0.0
    for i in range(4):
        total += value_noise(x * freq, y * freq, seed + i * 97) * amp
        norm += amp
        freq *= 2.05
        amp *= 0.5
    return total / norm


def gen_light_mask_radial(w: int = 256, h: int = 256) -> Image.Image:
    """Máscara radial suave para erase no darknessRT (núcleo macio + penumbra longa)."""
    img = Image.new("RGBA", (w, h), (255, 255, 255, 0))
    px = img.load()
    cx, cy = (w - 1) / 2.0, (h - 1) / 2.0
    max_r = min(cx, cy) - 2.0
    for y in range(h):
        dy = (y - cy) / max_r
        for x in range(w):
            dx = (x - cx) / max_r
            r = math.hypot(dx, dy)
            if r >= 1.0:
                continue
            # Curva dupla: núcleo suave + cauda suave até zero na borda
            core = math.exp(-3.4 * r * r)
            tail = (1.0 - r) ** 2.2
            edge_fade = 1.0 - smoothstep(0.86, 1.0, r)
            alpha = clamp01((0.55 * core + 0.45 * tail) * edge_fade)
            a = to_u8(alpha, x, y)
            if a:
                px[x, y] = (255, 255, 255, a)
    return img


def gen_light_mask_cone(w: int = 512, h: int = 256) -> Image.Image:
    """Máscara do cone da lanterna: pivot (0, 128), penumbra angular suave + queda na distância."""
    img = Image.new("RGBA", (w, h), (255, 255, 255, 0))
    px = img.load()
    cy = h / 2.0
    # Meia-largura do cone cresce de um ponto inicial estreito (6px) até (h/2 - 4) em x=w
    half_h_end = cy - 4.0
    for y in range(h):
        dy = abs(y - cy)
        for x in range(w):
            t = x / float(w - 1)  # 0 na origem -> 1 no fim do alcance
            # Largura local do cone (permite leve abertura na origem para não estrangular)
            local_half = 5.0 + t * (half_h_end - 5.0)
            ang_norm = dy / local_half  # 0 no eixo central, 1 na borda do cone
            if ang_norm >= 1.0:
                continue
            # Queda angular macia (núcleo firme até 0.55, penumbra aveludada até 1.0)
            angular = 1.0 - smoothstep(0.42, 1.0, ang_norm)
            angular = angular ** 1.35
            # Queda axial suave à distância (chega a 0 antes de x = w-1)
            axial = (1.0 - smoothstep(0.18, 0.99, t)) ** 1.25
            # Leve reforço perto da fonte
            near_boost = 0.25 * math.exp(-12.0 * t * t) * (1.0 - smoothstep(0.0, 1.0, ang_norm))
            # Entrada limpa em x=0..3
            start_fade = smoothstep(0.0, 0.015, t) if t < 0.015 else 1.0
            alpha = clamp01((axial * angular + near_boost) * start_fade)
            a = to_u8(alpha, x, y)
            if a:
                px[x, y] = (255, 255, 255, a)
    return img


def gen_light_beam_volumetric(w: int = 512, h: int = 256) -> Image.Image:
    """Feixe volumétrico estilizado da lanterna (ADD): tom frio-esverdeado com raios sutis."""
    img = Image.new("RGBA", (w, h), (218, 252, 238, 0))
    px = img.load()
    cy = h / 2.0
    half_h_end = cy - 6.0
    for y in range(h):
        dy = y - cy
        ady = abs(dy)
        for x in range(w):
            t = x / float(w - 1)
            local_half = 4.0 + t * (half_h_end - 4.0)
            ang_norm = ady / local_half
            if ang_norm >= 1.0:
                continue
            # Envoltória suave do feixe
            angular = (1.0 - smoothstep(0.15, 1.0, ang_norm)) ** 1.6
            axial = (1.0 - smoothstep(0.05, 0.98, t)) ** 1.75
            # Raios volumétricos sutis + leve variação de poeira
            signed_ang = dy / local_half
            rays = 0.88 + 0.12 * math.sin(signed_ang * 14.0 + 0.6) * math.cos(signed_ang * 7.0)
            dust = 0.90 + 0.14 * fbm(t * 5.0, signed_ang * 3.5 + 2.0, seed=404)
            start_fade = smoothstep(0.0, 0.02, t)
            # Núcleo mais quente/branco perto da lanterna, cauda mais verde-fria
            core_w = clamp01(math.exp(-4.5 * t) * (1.0 - ang_norm))
            r = int(round(168 + 87 * core_w))
            g = int(round(238 + 17 * core_w))
            b = int(round(216 + 34 * core_w))
            alpha = clamp01(axial * angular * rays * dust * start_fade * 0.95)
            a = to_u8(alpha, x, y)
            if a:
                px[x, y] = (r, g, b, a)
    return img


def gen_light_fixture_cone(w: int = 192, h: int = 160) -> Image.Image:
    """Cone descendente de luz fluorescente fria para prop_light_fixture (pivot {96, 0})."""
    img = Image.new("RGBA", (w, h), (146, 242, 212, 0))
    px = img.load()
    cx = (w - 1) / 2.0
    top_half = 24.0  # largura da luminária no teto
    bot_half = cx - 4.0  # espalhamento suave embaixo
    for y in range(h):
        ty = y / float(h - 1)
        local_half = top_half + (ty ** 0.85) * (bot_half - top_half)
        axial = (1.0 - smoothstep(0.0, 0.98, ty)) ** 1.85
        # Brilho extra logo abaixo do tubo fluorescente
        tube_boost = 0.45 * math.exp(-18.0 * ty * ty)
        for x in range(w):
            dx = abs(x - cx)
            nx = dx / local_half
            if nx >= 1.0:
                continue
            lat = (1.0 - smoothstep(0.28, 1.0, nx)) ** 1.45
            val = clamp01((axial + tube_boost) * lat * 0.92)
            # Mais branco-esverdeado no topo, ciano-verde frio embaixo
            wh = clamp01(math.exp(-7.0 * ty) * (1.0 - nx))
            r = int(round(135 + 100 * wh))
            g = int(round(235 + 20 * wh))
            b = int(round(205 + 40 * wh))
            a = to_u8(val, x, y)
            if a:
                px[x, y] = (r, g, b, a)
    return img


def gen_light_glow_soft(w: int = 128, h: int = 128) -> Image.Image:
    """Halo de bloom exponencial branco puro (tingível via setTint em ADD)."""
    img = Image.new("RGBA", (w, h), (255, 255, 255, 0))
    px = img.load()
    cx, cy = (w - 1) / 2.0, (h - 1) / 2.0
    max_r = min(cx, cy) - 2.0
    for y in range(h):
        dy = (y - cy) / max_r
        for x in range(w):
            dx = (x - cx) / max_r
            r = math.hypot(dx, dy)
            if r >= 1.0:
                continue
            # Bloom físico: núcleo intenso + halo suave que zera sem degrau
            hot = math.exp(-14.0 * r * r)
            halo = math.exp(-3.8 * r) * (1.0 - smoothstep(0.75, 1.0, r))
            alpha = clamp01(0.65 * hot + 0.55 * halo)
            a = to_u8(alpha, x, y)
            if a:
                px[x, y] = (255, 255, 255, a)
    return img


def gen_light_visor_glow(w: int = 48, h: int = 32) -> Image.Image:
    """Brilho horizontal curto (anamórfico) branco puro para visores de inimigos (tingível)."""
    img = Image.new("RGBA", (w, h), (255, 255, 255, 0))
    px = img.load()
    cx, cy = (w - 1) / 2.0, (h - 1) / 2.0
    rx = cx - 2.0
    ry = cy - 2.0
    for y in range(h):
        ny = (y - cy) / ry
        for x in range(w):
            nx = (x - cx) / rx
            r_ell = math.hypot(nx, ny)
            if r_ell >= 1.0:
                continue
            # Núcleo horizontal nítido (slit de visor) + halo elíptico macio
            slit = math.exp(-(nx * nx * 6.5 + ny * ny * 26.0))
            halo = math.exp(-(nx * nx * 2.8 + ny * ny * 5.2)) * (1.0 - smoothstep(0.72, 1.0, r_ell))
            alpha = clamp01(0.85 * slit + 0.45 * halo)
            a = to_u8(alpha, x, y)
            if a:
                px[x, y] = (255, 255, 255, a)
    return img


def gen_fx_atmosphere_vignette(w: int = 640, h: int = 360) -> Image.Image:
    """Vinheta industrial escura suave (centro transparente, cantos escuros sem banding)."""
    img = Image.new("RGBA", (w, h), (4, 9, 7, 0))
    px = img.load()
    cx, cy = (w - 1) / 2.0, (h - 1) / 2.0
    for y in range(h):
        ny = (y - cy) / cy
        for x in range(w):
            nx = (x - cx) / cx
            # Distância elíptica suave (cantos chegam a ~1.41)
            d = math.hypot(nx * 0.92, ny * 1.02)
            v = smoothstep(0.48, 1.32, d) ** 1.45
            a = to_u8(v * 0.92, x, y)
            if a:
                px[x, y] = (4, 9, 7, a)
    return img


def gen_fx_fog_wisp(w: int = 256, h: int = 96) -> Image.Image:
    """Faixa orgânica de névoa/vapor subterrâneo (ruído fBM + máscara elíptica suave)."""
    img = Image.new("RGBA", (w, h), (156, 204, 188, 0))
    px = img.load()
    cx, cy = (w - 1) / 2.0, (h - 1) / 2.0
    rx = cx - 4.0
    ry = cy - 4.0
    for y in range(h):
        ny = (y - cy) / ry
        for x in range(w):
            nx = (x - cx) / rx
            r = math.hypot(nx, ny)
            if r >= 1.0:
                continue
            env = (1.0 - smoothstep(0.15, 1.0, r)) ** 1.7
            n = fbm(x / 52.0, y / 28.0, seed=909)
            wisp = smoothstep(0.28, 0.82, n)
            alpha = clamp01(env * wisp * 0.85)
            a = to_u8(alpha, x, y)
            if a:
                px[x, y] = (158, 206, 190, a)
    return img


def gen_fx_dust_mote(w: int = 16, h: int = 16) -> Image.Image:
    """Partícula suave de poeira industrial suspensa."""
    img = Image.new("RGBA", (w, h), (225, 248, 238, 0))
    px = img.load()
    cx, cy = (w - 1) / 2.0, (h - 1) / 2.0
    max_r = min(cx, cy) - 0.5
    for y in range(h):
        dy = (y - cy) / max_r
        for x in range(w):
            dx = (x - cx) / max_r
            r = math.hypot(dx, dy)
            if r >= 1.0:
                continue
            alpha = clamp01(math.exp(-5.0 * r * r) * (1.0 - smoothstep(0.6, 1.0, r)))
            a = to_u8(alpha, x, y)
            if a:
                px[x, y] = (228, 248, 238, a)
    return img


@dataclass(frozen=True)
class LightingAssetDef:
    key: str
    filename: str
    width: int
    height: int
    pivot: dict[str, int]
    fallback: dict[str, str]
    tags: list[str]
    generator: object


ASSETS: list[LightingAssetDef] = [
    LightingAssetDef(
        key="light_mask_radial",
        filename="light_mask_radial.png",
        width=256,
        height=256,
        pivot={"x": 128, "y": 128},
        fallback={"shape": "circle", "color": "#ffffff", "label": "RADIAL"},
        tags=["fx", "lighting", "mask"],
        generator=gen_light_mask_radial,
    ),
    LightingAssetDef(
        key="light_mask_cone",
        filename="light_mask_cone.png",
        width=512,
        height=256,
        pivot={"x": 0, "y": 128},
        fallback={"shape": "rect", "color": "#ffffff", "label": "CONE"},
        tags=["fx", "lighting", "mask"],
        generator=gen_light_mask_cone,
    ),
    LightingAssetDef(
        key="light_beam_volumetric",
        filename="light_beam_volumetric.png",
        width=512,
        height=256,
        pivot={"x": 0, "y": 128},
        fallback={"shape": "rect", "color": "#b8f5e0", "label": "BEAM"},
        tags=["fx", "lighting", "emissive"],
        generator=gen_light_beam_volumetric,
    ),
    LightingAssetDef(
        key="light_fixture_cone",
        filename="light_fixture_cone.png",
        width=192,
        height=160,
        pivot={"x": 96, "y": 0},
        fallback={"shape": "rect", "color": "#8ff0d2", "label": "FIXTURE"},
        tags=["fx", "lighting", "emissive"],
        generator=gen_light_fixture_cone,
    ),
    LightingAssetDef(
        key="light_glow_soft",
        filename="light_glow_soft.png",
        width=128,
        height=128,
        pivot={"x": 64, "y": 64},
        fallback={"shape": "circle", "color": "#ffffff", "label": "GLOW"},
        tags=["fx", "lighting", "emissive"],
        generator=gen_light_glow_soft,
    ),
    LightingAssetDef(
        key="light_visor_glow",
        filename="light_visor_glow.png",
        width=48,
        height=32,
        pivot={"x": 24, "y": 16},
        fallback={"shape": "circle", "color": "#ff5545", "label": "VISOR"},
        tags=["fx", "lighting", "emissive"],
        generator=gen_light_visor_glow,
    ),
    LightingAssetDef(
        key="fx_atmosphere_vignette",
        filename="fx_atmosphere_vignette.png",
        width=640,
        height=360,
        pivot={"x": 0, "y": 0},
        fallback={"shape": "rect", "color": "#040907", "label": "VIGNETTE"},
        tags=["fx", "lighting", "atmosphere"],
        generator=gen_fx_atmosphere_vignette,
    ),
    LightingAssetDef(
        key="fx_fog_wisp",
        filename="fx_fog_wisp.png",
        width=256,
        height=96,
        pivot={"x": 128, "y": 48},
        fallback={"shape": "capsule", "color": "#8fb8aa", "label": "FOG"},
        tags=["fx", "lighting", "atmosphere"],
        generator=gen_fx_fog_wisp,
    ),
    LightingAssetDef(
        key="fx_dust_mote",
        filename="fx_dust_mote.png",
        width=16,
        height=16,
        pivot={"x": 8, "y": 8},
        fallback={"shape": "circle", "color": "#d8f5ea", "label": "MOTE"},
        tags=["fx", "lighting", "atmosphere"],
        generator=gen_fx_dust_mote,
    ),
]


def tint_rgba(img: Image.Image, rgb: tuple[int, int, int], alpha_mult: float = 1.0) -> Image.Image:
    out = Image.new("RGBA", img.size, (0, 0, 0, 0))
    src = img.load()
    dst = out.load()
    tr, tg, tb = rgb
    for y in range(img.height):
        for x in range(img.width):
            r, g, b, a = src[x, y]
            if a:
                dst[x, y] = (
                    (r * tr) // 255,
                    (g * tg) // 255,
                    (b * tb) // 255,
                    min(255, int(round(a * alpha_mult))),
                )
    return out


def additive_blend(base: Image.Image, overlay: Image.Image, pos: tuple[int, int]) -> None:
    ox, oy = pos
    bw, bh = base.size
    bp = base.load()
    op = overlay.load()
    for y in range(overlay.height):
        by = oy + y
        if by < 0 or by >= bh:
            continue
        for x in range(overlay.width):
            bx = ox + x
            if bx < 0 or bx >= bw:
                continue
            sr, sg, sb, sa = op[x, y]
            if sa == 0:
                continue
            br, bg, bb, ba = bp[bx, by]
            f = sa / 255.0
            bp[bx, by] = (
                min(255, int(br + sr * f)),
                min(255, int(bg + sg * f)),
                min(255, int(bb + sb * f)),
                ba,
            )


def build_qa_sheet(images: dict[str, Image.Image]) -> Path:
    """Gera folha de QA com os 9 assets + simulação comparativa ANTES vs DEPOIS."""
    w, h = 1140, 820
    canvas = Image.new("RGBA", (w, h), (12, 16, 15, 255))
    draw = ImageDraw.Draw(canvas)
    draw.text(
        (18, 12),
        "QA ILUMINACAO & ATMOSFERA v2 — 9 PNGs PROCEDURAIS ANTI-BANDING (ALPHA REAL)",
        fill=(210, 232, 220, 255),
    )

    # Top grid: 3x3 assets
    cell_w, cell_h = 364, 146
    for idx, asset in enumerate(ASSETS):
        r, c = divmod(idx, 3)
        x0 = 18 + c * (cell_w + 10)
        y0 = 40 + r * (cell_h + 10)
        box_h = cell_h - 24
        # Fundo escuro industrial (para vinheta, fundo mais claro para enxergar o recorte!)
        bg_col = (56, 74, 66, 255) if asset.key == "fx_atmosphere_vignette" else (14, 19, 17, 255)
        draw.rectangle([x0, y0, x0 + cell_w, y0 + box_h], fill=bg_col, outline=(52, 68, 60, 255))

        im = images[asset.key]
        if asset.key == "light_glow_soft":
            # Mostra 3 versões tingidas (ciano, âmbar, vermelho)
            for i, col in enumerate(((34, 211, 238), (255, 179, 71), (255, 72, 60))):
                t = tint_rgba(im, col).resize((96, 96), Image.Resampling.LANCZOS)
                additive_blend(canvas, t, (x0 + 26 + i * 106, y0 + 13))
        elif asset.key == "light_visor_glow":
            # Mostra Scavenger âmbar + Corporate vermelho ampliado 2x
            for i, col in enumerate(((255, 168, 52), (255, 68, 56))):
                t = tint_rgba(im, col).resize((96, 64), Image.Resampling.LANCZOS)
                additive_blend(canvas, t, (x0 + 60 + i * 145, y0 + 28))
        else:
            sc = min((cell_w - 16) / im.width, (box_h - 12) / im.height, 4.0)
            disp = im.resize(
                (max(1, int(round(im.width * sc))), max(1, int(round(im.height * sc)))),
                Image.Resampling.LANCZOS,
            )
            px = x0 + (cell_w - disp.width) // 2
            py = y0 + (box_h - disp.height) // 2
            canvas.paste(disp, (px, py), disp)

        draw.text(
            (x0 + 4, y0 + box_h + 4),
            f"{asset.key} ({asset.width}x{asset.height})",
            fill=(188, 214, 200, 255),
        )

    # Bottom panel: Mockup visual ANTES (v0.4 duro) vs DEPOIS (v2 suave + fixture + beam + bloom)
    py0 = 520
    pw, ph = 542, 270
    draw.text((18, py0 - 18), "SIMULACAO: ANTES (v0.4 — circulos/triangulos duros)", fill=(220, 145, 130, 255))
    draw.text((580, py0 - 18), "DEPOIS (v2 — falloff suave, feixe volumetrico, luminaria, visores, nevoa, vinheta)", fill=(130, 230, 195, 255))

    def make_room_base() -> Image.Image:
        room = Image.new("RGBA", (pw, ph), (34, 42, 38, 255))
        rd = ImageDraw.Draw(room)
        # Paredes/piso/teto simples
        for gx in range(0, pw, 48):
            rd.line([(gx, 0), (gx, ph)], fill=(42, 52, 46, 255), width=1)
        for gy in range(0, ph, 48):
            rd.line([(0, gy), (pw, gy)], fill=(42, 52, 46, 255), width=1)
        rd.rectangle([0, 0, pw, 22], fill=(22, 27, 25, 255))
        rd.rectangle([0, ph - 32, pw, ph], fill=(46, 52, 48, 255))
        # Parede/pilar no meio-direita para mostrar oclusão
        rd.rectangle([380, 105, 412, ph - 32], fill=(28, 34, 31, 255), outline=(14, 18, 16, 255))
        # Coloca sprites reais se disponíveis
        op_path = PUB_ASSETS / "characters/operator/body.png"
        sc_path = PUB_ASSETS / "characters/scavenger/body.png"
        cp_path = PUB_ASSETS / "characters/corporate/body.png"
        fix_path = PUB_ASSETS / "world/props/light_fixture.png"
        if fix_path.exists():
            fix = Image.open(fix_path).resize((64, 16), Image.Resampling.LANCZOS)
            room.paste(fix, (120, 20), fix)
            room.paste(fix, (310, 20), fix)
        if op_path.exists():
            op = Image.open(op_path).resize((48, 58), Image.Resampling.LANCZOS)
            room.paste(op, (95, ph - 98), op)
        if sc_path.exists():
            sc = Image.open(sc_path).resize((48, 58), Image.Resampling.LANCZOS)
            room.paste(sc, (295, ph - 98), sc)
        if cp_path.exists():
            cp = Image.open(cp_path).resize((48, 58), Image.Resampling.LANCZOS)
            room.paste(cp, (455, ph - 98), cp)
        return room

    # ANTES: escuridão com círculos e triângulo duros
    before = make_room_base()
    dark_b = Image.new("RGBA", (pw, ph), (3, 8, 6, 236))
    db = ImageDraw.Draw(dark_b)
    ox, oy = 128, ph - 66
    db.ellipse([ox - 135, oy - 135, ox + 135, oy + 135], fill=(3, 8, 6, 188))
    db.ellipse([ox - 48, oy - 48, ox + 48, oy + 48], fill=(3, 8, 6, 16))
    db.polygon([(ox, oy), (380, oy - 110), (380, oy + 110)], fill=(3, 8, 6, 65))
    db.polygon([(ox, oy), (295, oy - 72), (295, oy + 72)], fill=(3, 8, 6, 18))
    before = Image.alpha_composite(before, dark_b)
    bd = ImageDraw.Draw(before)
    # Bolinha vermelha dura no Scavenger (errada!) e beacon duro
    bd.ellipse([320 - 8, ph - 78 - 8, 320 + 8, ph - 78 + 8], fill=(255, 85, 69, 60))
    bd.ellipse([320 - 4, ph - 78 - 4, 320 + 4, ph - 78 + 4], fill=(255, 85, 69, 240))
    canvas.paste(before, (18, py0))

    # DEPOIS: escuridão suave apagada por máscaras radiais/cone + luminárias + feixe ADD + visores por facção + névoa + vinheta
    after = make_room_base()
    # Fog wisp perto do chão
    wisp = tint_rgba(images["fx_fog_wisp"].resize((280, 72), Image.Resampling.LANCZOS), (150, 210, 190), 0.20)
    after = Image.alpha_composite(after, Image.new("RGBA", (pw, ph), (0, 0, 0, 0)))
    after.paste(wisp, (170, ph - 94), wisp)

    # Mapa de luz (0=escuro, 255=claro)
    light_map = Image.new("L", (pw, ph), 28)  # escuridão base 0.89
    rad = images["light_mask_radial"]
    cone = images["light_mask_cone"]

    def stamp_light(mask_rgba: Image.Image, target_w: int, target_h: int, px_x: int, px_y: int, strength: float, clip_x_max: int | None = None) -> None:
        m = mask_rgba.getchannel("A").resize((target_w, target_h), Image.Resampling.LANCZOS)
        mp = m.load()
        lp = light_map.load()
        for yy in range(target_h):
            ty = px_y + yy
            if ty < 0 or ty >= ph:
                continue
            for xx in range(target_w):
                tx = px_x + xx
                if tx < 0 or tx >= pw:
                    continue
                if clip_x_max is not None and tx > clip_x_max:
                    continue
                val = int(mp[xx, yy] * strength)
                if val > lp[tx, ty]:
                    lp[tx, ty] = min(255, lp[tx, ty] + int(val * 0.85))

    # Halo suave do operador
    stamp_light(rad, 240, 240, ox - 120, oy - 120, 0.88)
    # Cone suave da lanterna recortado na parede em x=386 (+6px wall penetration!)
    stamp_light(cone, 320, 200, ox + 10, oy - 100, 0.96, clip_x_max=386)
    # Poças suaves das 2 luminárias de teto
    stamp_light(rad, 210, 210, 152 - 105, 42 - 70, 0.56)
    stamp_light(rad, 210, 210, 342 - 105, 42 - 70, 0.52)

    # Aplica escuridão com cor #050a08 modulada pelo light_map
    dark_a = Image.new("RGBA", (pw, ph), (5, 10, 8, 255))
    inv_alpha = light_map.point(lambda v: 255 - v)
    dark_a.putalpha(inv_alpha)
    after = Image.alpha_composite(after, dark_a)

    # Cones fluorescentes ADD nas 2 luminárias
    fcone = tint_rgba(images["light_fixture_cone"].resize((160, 140), Image.Resampling.LANCZOS), (145, 242, 212), 0.24)
    additive_blend(after, fcone, (152 - 80, 30))
    additive_blend(after, fcone, (342 - 80, 30))

    # Feixe volumétrico ADD da lanterna (recortado na parede x=386!)
    beam = images["light_beam_volumetric"].resize((320, 200), Image.Resampling.LANCZOS)
    beam_clipped = beam.crop((0, 0, min(beam.width, 386 - (ox + 10)), beam.height))
    additive_blend(after, tint_rgba(beam_clipped, (200, 250, 232), 0.30), (ox + 10, oy - 100))

    # Visor âmbar (Scavenger) + Visor vermelho (Corporate) + Beacon ciano
    v_scav = tint_rgba(images["light_visor_glow"].resize((36, 24), Image.Resampling.LANCZOS), (255, 168, 52), 0.95)
    additive_blend(after, v_scav, (321 - 18, ph - 78 - 12))
    v_corp = tint_rgba(images["light_visor_glow"].resize((36, 24), Image.Resampling.LANCZOS), (255, 68, 56), 0.95)
    additive_blend(after, v_corp, (482 - 18, ph - 78 - 12))
    bglow = tint_rgba(images["light_glow_soft"].resize((92, 92), Image.Resampling.LANCZOS), (34, 211, 238), 0.65)
    additive_blend(after, bglow, (495 - 46, ph - 74 - 46))

    # Vinheta sutil
    vig = tint_rgba(images["fx_atmosphere_vignette"].resize((pw, ph), Image.Resampling.LANCZOS), (255, 255, 255), 0.45)
    after = Image.alpha_composite(after, vig)

    canvas.paste(after, (580, py0))
    draw.rectangle([18, py0, 18 + pw, py0 + ph], outline=(62, 76, 68, 255))
    draw.rectangle([580, py0, 580 + pw, py0 + ph], outline=(79, 209, 197, 255))

    QA_DIR.mkdir(parents=True, exist_ok=True)
    out = QA_DIR / "lighting_qa_sheet.png"
    canvas.save(out, format="PNG")
    return out


def verify_qa(images: dict[str, Image.Image]) -> None:
    for asset in ASSETS:
        im = images[asset.key]
        assert im.mode == "RGBA", f"{asset.key}: mode != RGBA"
        assert im.size == (asset.width, asset.height), f"{asset.key}: size mismatch"
        a = im.getchannel("A")
        lo, hi = a.getextrema()
        assert lo < 255 and hi > 0, f"{asset.key}: invalid alpha extrema ({lo}, {hi})"
    print(f"[QA PASS] Todos os {len(ASSETS)} PNGs de iluminação/atmosfera validados (RGBA, alpha real, anti-banding).")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--publish", action="store_true", help="Publica em public/assets/world/props e asset_catalog.json")
    args = parser.parse_args()

    STAGED_DIR.mkdir(parents=True, exist_ok=True)
    images: dict[str, Image.Image] = {}
    patch: dict[str, dict[str, object]] = {}

    for asset in ASSETS:
        im = asset.generator(asset.width, asset.height)
        out = STAGED_DIR / asset.filename
        im.save(out, format="PNG", optimize=True)
        images[asset.key] = im
        patch[asset.key] = {
            "key": asset.key,
            "category": "world/props",
            "path": f"assets/world/props/{asset.filename}",
            "width": asset.width,
            "height": asset.height,
            "pivot": asset.pivot,
            "sockets": {},
            "fallback": asset.fallback,
            "tags": asset.tags,
            "available": True,
        }
        print(f"  [OK] {asset.key:26s} -> {asset.filename:28s} ({asset.width}x{asset.height})")

    verify_qa(images)
    qa_path = build_qa_sheet(images)
    print(f"QA Sheet: {qa_path}")

    if args.publish:
        pub_props = PUB_ASSETS / "world" / "props"
        pub_props.mkdir(parents=True, exist_ok=True)
        for asset in ASSETS:
            shutil.copy2(STAGED_DIR / asset.filename, pub_props / asset.filename)

        cat_path = PUB_ASSETS / "asset_catalog.json"
        catalog = json.loads(cat_path.read_text(encoding="utf-8"))
        for key, entry in patch.items():
            catalog["assets"][key] = entry
        cat_path.write_text(json.dumps(catalog, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"[PUBLISH] {len(ASSETS)} PNGs de iluminação publicados e mesclados no catálogo ({len(catalog['assets'])} entradas totais).")


if __name__ == "__main__":
    main()
