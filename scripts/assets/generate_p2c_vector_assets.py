#!/usr/bin/env python3
"""Gerador Vetorial/Procedural HD 3x da Onda P2-C (3 Novos Biomas + Hazards).

Gera 24 novos PNGs HD 3x (pixelDensity: 3) no estilo "Noir Industrial Recortado"
para os 3 novos biomas do WP2.3:

  1. Shopping Soterrado (`mall`, 8 assets):
     - Tiles (48x48 -> 144x144): tile_mall_floor, tile_mall_wall, tile_mall_platform
     - Parallax (216x96 -> 648x288): bg_mall_storefront
     - Props & Hazard: prop_mall_kiosk (52x44), prop_mall_neon_sign (48x22),
       prop_mall_mannequin (22x46), fx_mall_glass_shatter (32x16)

  2. Metrô / Túneis Alagados (`metro`, 8 assets):
     - Tiles (48x48 -> 144x144): tile_metro_floor, tile_metro_wall, tile_metro_platform
     - Parallax (216x96 -> 648x288): bg_metro_tunnel
     - Props & Hazard: prop_metro_turnstile (32x36), prop_metro_car_wreck (96x54),
       prop_water_electrified_1/2 (64x14)

  3. Laboratórios de Contenção (`labs`, 8 assets):
     - Tiles (48x48 -> 144x144): tile_labs_floor, tile_labs_wall, tile_labs_platform
     - Parallax (216x96 -> 648x288): bg_labs_containment
     - Props & Hazard: prop_labs_cryo_pod (36x60), prop_labs_console (44x42),
       fx_gas_cloud_1/2 (64x48)

Todos marcados com a tag "ai-upgrade-pending" para troca plug-and-play via
Nano Banana após o reset da cota semanal.

Uso:
  python3 scripts/assets/generate_p2c_vector_assets.py           # STAGING + QA (não toca em public/assets)
  python3 scripts/assets/generate_p2c_vector_assets.py --publish # publica em public/assets + asset_catalog.json
"""

from __future__ import annotations

import argparse
import json
import math
import random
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
)

REPO_ROOT = Path(__file__).resolve().parents[2]
BATCH_DIR = REPO_ROOT / "art-raw" / "chibi" / "p2c-vector"
STAGED_DIR = BATCH_DIR / "staged"
QA_DIR = BATCH_DIR / "qa"
PUB_ASSETS = REPO_ROOT / "public" / "assets"
CATALOG_PATH = PUB_ASSETS / "asset_catalog.json"

# ---------------------------------------------------------------------------
# Paletas Noir Industrial por Bioma (70% escuro fosco / 25% frio / 5% emissivo)
# ---------------------------------------------------------------------------
INK = (14, 18, 17, 255)
INK_SOFT = (24, 29, 28, 255)

# Shopping Soterrado (terrazzo encardido, concreto quente-frio, metal escuro, neon âmbar/ciano)
MALL_BASE = (54, 51, 46, 255)
MALL_MID = (72, 68, 61, 255)
MALL_HI = (94, 89, 80, 255)
MALL_DARK = (34, 33, 30, 255)
MALL_BG = (26, 26, 25, 255)
MALL_GLASS = (66, 92, 96, 195)
MALL_NEON_A = (245, 158, 11, 255)
MALL_NEON_B = (45, 212, 191, 255)
MALL_NEON_HOT = (254, 240, 138, 255)

# Metrô Alagado (azulejo verde-ardósia sujo, concreto molhado, ferrugem, faixa amarela, arcos ciano)
METRO_DARK = (24, 34, 34, 255)
METRO_TILE = (38, 52, 51, 255)
METRO_TILE_HI = (54, 72, 70, 255)
METRO_CONC = (46, 52, 52, 255)
METRO_CONC_HI = (68, 76, 75, 255)
METRO_YELLOW = (168, 136, 42, 255)
METRO_RUST = (108, 54, 34, 255)
METRO_RUST_HI = (148, 78, 46, 255)
WATER_DARK = (16, 46, 58, 225)
WATER_MID = (26, 86, 104, 235)
CYAN_MID = (45, 212, 191, 255)
CYAN_HOT = (198, 254, 250, 255)
RED_MID = (224, 58, 52, 255)

# Laboratórios de Contenção (painéis cinza-branco encardidos, aço inox, ciano estéril, gás verde-ácido)
LAB_DARK = (36, 44, 45, 255)
LAB_PANEL = (66, 76, 76, 255)
LAB_PANEL_HI = (94, 106, 105, 255)
LAB_FLOOR = (52, 60, 61, 255)
LAB_FLOOR_HI = (74, 84, 85, 255)
LAB_CYAN_DIM = (26, 98, 96, 255)
GAS_DARK = (46, 88, 24, 150)
GAS_MID = (102, 168, 36, 185)
GAS_BRIGHT = (168, 232, 64, 205)
GAS_HOT = (226, 255, 146, 225)

# ---------------------------------------------------------------------------
# Specs dos 24 Assets P2-C
# ---------------------------------------------------------------------------
MALL_SPECS: list[SpriteSpec] = [
    SpriteSpec("tile_mall_floor", "world/tiles", "world/tiles/mall_floor.png", 48, 48, "center", 0, {"x": 0, "y": 0}, {}, {"shape": "rect", "color": "#48443d", "label": "MALL FLR"}, ["world", "tile", "biome:mall", "ai-upgrade-pending"]),
    SpriteSpec("tile_mall_wall", "world/tiles", "world/tiles/mall_wall.png", 48, 48, "center", 0, {"x": 0, "y": 0}, {}, {"shape": "rect", "color": "#2c2b28", "label": "MALL WALL"}, ["world", "tile", "biome:mall", "ai-upgrade-pending"]),
    SpriteSpec("tile_mall_platform", "world/tiles", "world/tiles/mall_platform.png", 48, 48, "center", 0, {"x": 0, "y": 0}, {}, {"shape": "rect", "color": "#58554d", "label": "MALL PLAT"}, ["world", "tile", "platform", "biome:mall", "ai-upgrade-pending"]),
    SpriteSpec("bg_mall_storefront", "world/props", "world/props/bg_mall_storefront.png", 216, 96, "bottom", 0, {"x": 108, "y": 96}, {}, {"shape": "rect", "color": "#1f1e1d", "label": "BG MALL"}, ["world", "background", "parallax", "biome:mall", "ai-upgrade-pending"]),
    SpriteSpec("prop_mall_kiosk", "world/props", "world/props/mall_kiosk.png", 52, 44, "bottom", 0, {"x": 26, "y": 44}, {}, {"shape": "rect", "color": "#4b4740", "label": "KIOSK"}, ["world", "prop", "biome:mall", "ai-upgrade-pending"]),
    SpriteSpec("prop_mall_neon_sign", "world/props", "world/props/mall_neon_sign.png", 48, 22, "center", 0, {"x": 24, "y": 11}, {}, {"shape": "rect", "color": "#f59e0b", "label": "NEON"}, ["world", "prop", "emissive", "biome:mall", "ai-upgrade-pending"]),
    SpriteSpec("prop_mall_mannequin", "world/props", "world/props/mall_mannequin.png", 22, 46, "bottom", 0, {"x": 11, "y": 46}, {}, {"shape": "capsule", "color": "#7b766c", "label": "MANNEQ"}, ["world", "prop", "biome:mall", "ai-upgrade-pending"]),
    SpriteSpec("fx_mall_glass_shatter", "world/props", "world/props/fx_mall_glass_shatter.png", 32, 16, "bottom", 0, {"x": 16, "y": 16}, {}, {"shape": "rect", "color": "#647e82", "label": "GLASS"}, ["fx", "hazard", "biome:mall", "ai-upgrade-pending"]),
]

METRO_SPECS: list[SpriteSpec] = [
    SpriteSpec("tile_metro_floor", "world/tiles", "world/tiles/metro_floor.png", 48, 48, "center", 0, {"x": 0, "y": 0}, {}, {"shape": "rect", "color": "#343c3c", "label": "METRO FLR"}, ["world", "tile", "biome:metro", "ai-upgrade-pending"]),
    SpriteSpec("tile_metro_wall", "world/tiles", "world/tiles/metro_wall.png", 48, 48, "center", 0, {"x": 0, "y": 0}, {}, {"shape": "rect", "color": "#263433", "label": "METRO WALL"}, ["world", "tile", "biome:metro", "ai-upgrade-pending"]),
    SpriteSpec("tile_metro_platform", "world/tiles", "world/tiles/metro_platform.png", 48, 48, "center", 0, {"x": 0, "y": 0}, {}, {"shape": "rect", "color": "#583c2b", "label": "METRO PLAT"}, ["world", "tile", "platform", "biome:metro", "ai-upgrade-pending"]),
    SpriteSpec("bg_metro_tunnel", "world/props", "world/props/bg_metro_tunnel.png", 216, 96, "bottom", 0, {"x": 108, "y": 96}, {}, {"shape": "rect", "color": "#182222", "label": "BG METRO"}, ["world", "background", "parallax", "biome:metro", "ai-upgrade-pending"]),
    SpriteSpec("prop_metro_turnstile", "world/props", "world/props/metro_turnstile.png", 32, 36, "bottom", 0, {"x": 16, "y": 36}, {}, {"shape": "rect", "color": "#4f5958", "label": "GATE"}, ["world", "prop", "biome:metro", "ai-upgrade-pending"]),
    SpriteSpec("prop_metro_car_wreck", "world/props", "world/props/metro_car_wreck.png", 96, 54, "bottom", 0, {"x": 48, "y": 54}, {}, {"shape": "rect", "color": "#3c4c4b", "label": "TRAIN"}, ["world", "prop", "biome:metro", "ai-upgrade-pending"]),
    SpriteSpec("prop_water_electrified_1", "world/props", "world/props/water_electrified_1.png", 64, 14, "bottom", 0, {"x": 32, "y": 14}, {}, {"shape": "rect", "color": "#2dd4bf", "label": "ELEC H2O"}, ["world", "prop", "hazard", "electric", "emissive", "biome:metro", "ai-upgrade-pending"]),
    SpriteSpec("prop_water_electrified_2", "world/props", "world/props/water_electrified_2.png", 64, 14, "bottom", 0, {"x": 32, "y": 14}, {}, {"shape": "rect", "color": "#38bdf8", "label": "ELEC H2O"}, ["world", "prop", "hazard", "electric", "emissive", "biome:metro", "ai-upgrade-pending"]),
]

LABS_SPECS: list[SpriteSpec] = [
    SpriteSpec("tile_labs_floor", "world/tiles", "world/tiles/labs_floor.png", 48, 48, "center", 0, {"x": 0, "y": 0}, {}, {"shape": "rect", "color": "#3c4647", "label": "LABS FLR"}, ["world", "tile", "biome:labs", "ai-upgrade-pending"]),
    SpriteSpec("tile_labs_wall", "world/tiles", "world/tiles/labs_wall.png", 48, 48, "center", 0, {"x": 0, "y": 0}, {}, {"shape": "rect", "color": "#485454", "label": "LABS WALL"}, ["world", "tile", "biome:labs", "ai-upgrade-pending"]),
    SpriteSpec("tile_labs_platform", "world/tiles", "world/tiles/labs_platform.png", 48, 48, "center", 0, {"x": 0, "y": 0}, {}, {"shape": "rect", "color": "#586666", "label": "LABS PLAT"}, ["world", "tile", "platform", "biome:labs", "ai-upgrade-pending"]),
    SpriteSpec("bg_labs_containment", "world/props", "world/props/bg_labs_containment.png", 216, 96, "bottom", 0, {"x": 108, "y": 96}, {}, {"shape": "rect", "color": "#1a2425", "label": "BG LABS"}, ["world", "background", "parallax", "biome:labs", "ai-upgrade-pending"]),
    SpriteSpec("prop_labs_cryo_pod", "world/props", "world/props/labs_cryo_pod.png", 36, 60, "bottom", 0, {"x": 18, "y": 60}, {}, {"shape": "rect", "color": "#2dd4bf", "label": "CRYO POD"}, ["world", "prop", "emissive", "biome:labs", "ai-upgrade-pending"]),
    SpriteSpec("prop_labs_console", "world/props", "world/props/labs_console.png", 44, 42, "bottom", 0, {"x": 22, "y": 42}, {}, {"shape": "rect", "color": "#455252", "label": "CONSOLE"}, ["world", "prop", "emissive", "biome:labs", "ai-upgrade-pending"]),
    SpriteSpec("fx_gas_cloud_1", "world/props", "world/props/fx_gas_cloud_1.png", 64, 48, "bottom", 0, {"x": 32, "y": 48}, {}, {"shape": "circle", "color": "#84cc16", "label": "TOX GAS"}, ["fx", "hazard", "gas", "emissive", "biome:labs", "ai-upgrade-pending"]),
    SpriteSpec("fx_gas_cloud_2", "world/props", "world/props/fx_gas_cloud_2.png", 64, 48, "bottom", 0, {"x": 32, "y": 48}, {}, {"shape": "circle", "color": "#a3e635", "label": "TOX GAS"}, ["fx", "hazard", "gas", "emissive", "biome:labs", "ai-upgrade-pending"]),
]

ALL_SPECS: list[SpriteSpec] = MALL_SPECS + METRO_SPECS + LABS_SPECS
OPAQUE_ALLOWED_KEYS = {
    "tile_mall_floor", "tile_mall_wall", "bg_mall_storefront",
    "tile_metro_floor", "tile_metro_wall", "bg_metro_tunnel",
    "tile_labs_floor", "tile_labs_wall", "bg_labs_containment",
}


# ---------------------------------------------------------------------------
# Helpers de desenho (supersampling 2x sobre HD 3x => 6 px internos / 1 px lógico)
# ---------------------------------------------------------------------------
SS = 2
S = PIXEL_DENSITY * SS  # 6 px internos por 1 px lógico


def make_canvas(spec: SpriteSpec, bg=(0, 0, 0, 0)) -> tuple[Image.Image, ImageDraw.ImageDraw]:
    im = Image.new("RGBA", (spec.logical_w * S, spec.logical_h * S), bg)
    return im, ImageDraw.Draw(im, "RGBA")


def p(val: float) -> int:
    return int(round(val * S))


def rrect(d: ImageDraw.ImageDraw, x0: float, y0: float, x1: float, y1: float, radius: float = 0.8, **kw) -> None:
    d.rounded_rectangle([p(x0), p(y0), p(x1), p(y1)], radius=max(1, p(radius)), **kw)


def poly(d: ImageDraw.ImageDraw, pts: list[tuple[float, float]], fill, outline=INK, width_px: int = 5) -> None:
    spts = [(p(x), p(y)) for x, y in pts]
    d.polygon(spts, fill=fill)
    if outline is not None and width_px > 0:
        d.line(spts + [spts[0]], fill=outline, width=width_px, joint="curve")


def finish(im: Image.Image, spec: SpriteSpec, seed: int, weather: int = 7, bleed: bool = True) -> Image.Image:
    rng = random.Random(seed)
    out = im.copy()
    px = out.load()
    w, h = out.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 140:
                continue
            lum = (r + g + b) / 3.0
            if lum < 22 or lum > 210:
                continue
            delta = rng.randint(-weather, weather)
            px[x, y] = (
                max(0, min(255, r + delta)),
                max(0, min(255, g + delta)),
                max(0, min(255, b + delta)),
                a,
            )
    resized = out.resize((spec.hd_w, spec.hd_h), Image.Resampling.LANCZOS)
    return bleed_transparent_rgb(resized) if bleed else resized


# ---------------------------------------------------------------------------
# BIOMA 1: SHOPPING SOTERRADO (`mall`)
# ---------------------------------------------------------------------------
def draw_tile_mall_floor(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec, bg=MALL_DARK)
    # Tampo cerâmico superior (ladrilhos terrazzo)
    d.rectangle([0, 0, p(48), p(11)], fill=MALL_HI)
    d.rectangle([0, 0, p(48), p(3.5)], fill=(116, 110, 98, 255))
    d.line([(0, p(11)), (p(48), p(11))], fill=INK, width=6)
    # Divisões de ladrilho no topo + corpo de concreto embaixo
    for x in (0, 16, 32):
        d.line([(p(x), 0), (p(x), p(11))], fill=INK_SOFT, width=4)
    d.rectangle([0, p(11.5), p(48), p(48)], fill=MALL_BASE)
    # Blocos arquitetônicos + rachaduras
    for y in (24, 36):
        d.line([(0, p(y)), (p(48), p(y))], fill=MALL_DARK, width=4)
    d.line([(p(24), p(12)), (p(24), p(24))], fill=MALL_DARK, width=4)
    d.line([(p(12), p(24)), (p(12), p(36))], fill=MALL_DARK, width=4)
    d.line([(p(36), p(24)), (p(36), p(36))], fill=MALL_DARK, width=4)
    # Rachadura diagonal
    d.line([(p(18), p(11)), (p(21), p(19)), (p(17), p(27))], fill=INK, width=4)
    d.line([(p(34), p(30)), (p(40), p(38))], fill=INK, width=3)
    return finish(im, spec, seed=801, bleed=False)


def draw_tile_mall_wall(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec, bg=MALL_DARK)
    # Painéis retangulares de concreto/mármore encardido de shopping
    for row, y in enumerate((0, 16, 32)):
        off = 0 if row % 2 == 0 else 12
        for col in (-1, 0, 1, 2):
            x0 = col * 24 + off
            d.rectangle([p(x0 + 1), p(y + 1), p(x0 + 23), p(y + 15)], fill=MALL_BASE if (row + col) % 2 == 0 else (46, 44, 40, 255), outline=INK_SOFT, width=4)
    # Manchas sutis de infiltração vertical (100% opacas)
    d.rectangle([p(8), 0, p(13), p(26)], fill=(38, 36, 33, 255))
    d.rectangle([p(33), p(16), p(37), p(48)], fill=(38, 36, 33, 255))
    return finish(im, spec, seed=802, bleed=False)


def draw_tile_mall_platform(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    # Passarela one-way de mezanino (viga no topo y=0..11 + trilho de vidro rachado, transparente embaixo!)
    d.rectangle([0, p(1), p(48), p(10)], fill=MALL_MID, outline=INK, width=6)
    d.rectangle([0, p(1.5), p(48), p(4.0)], fill=MALL_HI)
    # Detalhes de vidro estilhaçado + treliça fina sob a plataforma
    for x in (4, 20, 36):
        d.rectangle([p(x), p(4.5), p(x + 10), p(8.5)], fill=MALL_GLASS, outline=INK, width=3)
        d.line([(p(x + 2), p(5)), (p(x + 7), p(8))], fill=CYAN_HOT, width=2)
    # Suportes diagonais discretos
    d.line([(p(8), p(10)), (p(2), p(18))], fill=INK, width=6)
    d.line([(p(40), p(10)), (p(46), p(18))], fill=INK, width=6)
    return finish(im, spec, seed=803)


def draw_bg_mall_storefront(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec, bg=(20, 20, 19, 255))
    # 3 fachadas de lojas soterradas lado a lado com portas de aço meio abaixadas e vitrines quebradas
    for sx in (6, 76, 146):
        # Moldura da loja
        d.rectangle([p(sx), p(8), p(sx + 64), p(96)], fill=(32, 31, 28, 255), outline=INK, width=5)
        # Letreiro apagado acima da vitrine
        d.rectangle([p(sx + 4), p(12), p(sx + 60), p(24)], fill=(44, 42, 38, 255), outline=INK, width=4)
        # Interior escuro da vitrine
        d.rectangle([p(sx + 6), p(28), p(sx + 58), p(92)], fill=(15, 16, 16, 255), outline=INK, width=4)
        # Grade de aço enrolável meio abaixada
        shutter_h = 56 if sx == 6 else (72 if sx == 76 else 44)
        d.rectangle([p(sx + 6), p(28), p(sx + 58), p(shutter_h)], fill=(46, 48, 46, 255), outline=INK, width=4)
        for sy in range(32, shutter_h, 5):
            d.line([(p(sx + 7), p(sy)), (p(sx + 57), p(sy))], fill=INK_SOFT, width=3)
    # Cacos de vidro e escada rolante diagonal apagada no centro
    d.line([(p(82), p(94)), (p(132), p(58))], fill=(58, 56, 50, 255), width=12)
    d.line([(p(82), p(94)), (p(132), p(58))], fill=INK, width=4)
    # Pilares divisórios
    for px0 in (0, 70, 140, 210):
        d.rectangle([p(px0), 0, p(px0 + 6), p(96)], fill=(48, 46, 42, 255), outline=INK, width=4)
    return finish(im, spec, seed=804, weather=5, bleed=False)


def draw_prop_mall_kiosk(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 6
    # Balcão de quiosque saqueado (52x44, base em y=43.5)
    rrect(d, 4, 18, 48, 43.2, radius=1.5, fill=MALL_BASE, outline=INK, width=ol)
    # Vitrine de vidro superior quebrada
    rrect(d, 6, 6, 46, 19, radius=1.2, fill=MALL_GLASS, outline=INK, width=ol)
    # Rachadura no vidro + buraco saqueado
    poly(d, [(20, 6), (34, 6), (31, 14), (24, 12)], (16, 20, 20, 255), outline=INK, width_px=4)
    # Faixa frontal amarela-âmbar desbotada + porta de armário arrombada
    d.rectangle([p(6), p(21), p(46), p(26)], fill=(126, 98, 44, 255), outline=INK, width=4)
    rrect(d, 10, 28, 25, 41, radius=0.8, fill=MALL_DARK, outline=INK, width=4)
    rrect(d, 28, 28, 42, 41, radius=0.8, fill=MALL_MID, outline=INK, width=4)
    # Caixa registradora antiga em cima do balcão
    rrect(d, 9, 11, 19, 18.5, radius=1.0, fill=MALL_DARK, outline=INK, width=4)
    d.rectangle([p(11), p(12.5), p(17), p(15)], fill=CYAN_MID)
    return finish(im, spec, seed=805)


def draw_prop_mall_neon_sign(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 6
    # Correntes de suporte no topo
    d.line([(p(10), 0), (p(10), p(5))], fill=INK, width=5)
    d.line([(p(38), 0), (p(38), p(5))], fill=INK, width=5)
    # Caixa metálica levemente torta do letreiro neon
    rrect(d, 3, 4, 45, 19, radius=2.0, fill=MALL_DARK, outline=INK, width=ol)
    rrect(d, 5, 6, 43, 17, radius=1.2, fill=(24, 26, 28, 255), outline=INK, width=4)
    # Tubos neon estilizados (símbolos gráficos / barras sem texto legível: metade acesa âmbar + metade ciano piscando)
    d.line([(p(8), p(11.5)), (p(16), p(11.5))], fill=MALL_NEON_A, width=10)
    d.line([(p(8), p(11.5)), (p(16), p(11.5))], fill=MALL_NEON_HOT, width=4)
    d.rectangle([p(20), p(8.5), p(28), p(14.5)], outline=MALL_NEON_B, width=7)
    d.line([(p(32), p(8.5)), (p(40), p(14.5))], fill=(62, 68, 70, 255), width=6)  # tubo quebrado apagado
    d.line([(p(32), p(14.5)), (p(39), p(9.0))], fill=MALL_NEON_A, width=6)
    return finish(im, spec, seed=806)


def draw_prop_mall_mannequin(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 5
    # Base redonda + haste metálica + manequim inclinado sem rosto (sinistro no escuro!)
    rrect(d, 4, 42.5, 18, 45.4, radius=1.0, fill=MALL_DARK, outline=INK, width=ol)
    d.line([(p(11), p(29)), (p(11), p(43))], fill=INK, width=8)
    d.line([(p(11), p(29)), (p(11), p(43))], fill=MALL_HI, width=3)
    # Torso branco-encardido inclinado
    poly(d, [(6.5, 14), (16.5, 15.5), (14.5, 31), (7.5, 30)], (146, 142, 132, 255), width_px=ol)
    # Braço único pendurado (outro quebrado)
    poly(d, [(15.5, 16), (18.8, 17.5), (17.5, 30), (14.8, 29)], (126, 122, 114, 255), width_px=ol)
    # Cabeça oval sem rosto levemente torta
    d.ellipse([p(7.5), p(3.5), p(16.0), p(13.5)], fill=(158, 154, 144, 255), outline=INK, width=ol)
    # Rachadura sombria no rosto
    d.line([(p(11.5), p(5)), (p(13.2), p(9.5)), (p(11.0), p(12))], fill=INK, width=3)
    return finish(im, spec, seed=807)


def draw_fx_mall_glass_shatter(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    # Cacos pontiagudos de vidro brilhando no piso (32x16, base em y=15.5)
    shards = [
        [(3, 15.2), (8, 8.5), (13, 15.2)],
        [(10, 15.2), (16, 5.0), (21, 15.2)],
        [(18, 15.2), (24, 9.2), (29, 15.2)],
        [(14, 15.2), (20, 11.0), (24, 15.2)],
    ]
    for idx, sh in enumerate(shards):
        col = (118, 162, 168, 230) if idx % 2 == 0 else (168, 212, 216, 235)
        poly(d, sh, col, outline=INK, width_px=4)
        # brilho branco-ciano na quina
        d.line([(p(sh[1][0]), p(sh[1][1] + 1)), (p((sh[1][0] + sh[2][0]) / 2), p(14))], fill=CYAN_HOT, width=3)
    return finish(im, spec, seed=808)


# ---------------------------------------------------------------------------
# BIOMA 2: METRÔ / TÚNEIS ALAGADOS (`metro`)
# ---------------------------------------------------------------------------
def draw_tile_metro_floor(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec, bg=METRO_DARK)
    # Faixa tátil amarela de estação de metrô no topo (y=0..8)
    d.rectangle([0, 0, p(48), p(8.5)], fill=METRO_YELLOW)
    for bx in range(3, 48, 6):
        d.rectangle([p(bx), p(2), p(bx + 3), p(6)], fill=(208, 174, 62, 255))
    d.line([(0, p(8.5)), (p(48), p(8.5))], fill=INK, width=6)
    # Concreto escuro úmido abaixo
    d.rectangle([0, p(9), p(48), p(48)], fill=METRO_CONC)
    d.rectangle([0, p(9.5), p(48), p(14)], fill=METRO_CONC_HI)
    # Juntas + manchas de água escura escorrendo (100% opacas)
    d.line([(p(24), p(9)), (p(24), p(48))], fill=METRO_DARK, width=5)
    d.rectangle([p(6), p(14), p(14), p(48)], fill=(37, 43, 44, 255))
    d.rectangle([p(34), p(18), p(42), p(48)], fill=(37, 43, 44, 255))
    return finish(im, spec, seed=811, bleed=False)


def draw_tile_metro_wall(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec, bg=METRO_DARK)
    # Parede de azulejos retangulares clássicos de metrô (verde-ardósia escuro sujo)
    for row in range(6):
        y0 = row * 8
        off = 0 if row % 2 == 0 else 8
        for col in range(-1, 4):
            x0 = col * 16 + off
            missing = (row == 2 and col == 1) or (row == 4 and col == 2)
            fill = (20, 26, 26, 255) if missing else (METRO_TILE if (row + col) % 3 != 0 else METRO_TILE_HI)
            d.rectangle([p(x0 + 0.6), p(y0 + 0.6), p(x0 + 15.4), p(y0 + 7.4)], fill=fill, outline=INK_SOFT, width=3)
    # Faixa horizontal de cor de linha de metrô (ferrugem/âmbar sujo opaco)
    d.rectangle([0, p(16), p(48), p(24)], fill=(64, 48, 36, 255))
    return finish(im, spec, seed=812, bleed=False)


def draw_tile_metro_platform(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    # Passarela de aço enferrujado sobre os trilhos (one-way)
    d.rectangle([0, p(1), p(48), p(10)], fill=METRO_RUST, outline=INK, width=6)
    d.rectangle([0, p(1.5), p(48), p(4.0)], fill=METRO_RUST_HI)
    for rx in range(4, 48, 8):
        d.ellipse([p(rx), p(5.2), p(rx + 2.4), p(7.6)], fill=INK)
    # Vigas em X abaixo
    d.line([(p(4), p(10)), (p(14), p(18))], fill=INK, width=5)
    d.line([(p(44), p(10)), (p(34), p(18))], fill=INK, width=5)
    return finish(im, spec, seed=813)


def draw_bg_metro_tunnel(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec, bg=(14, 20, 20, 255))
    # Arcos metálicos do túnel + cabos grossos pendurados + placa de estação vazia
    for ax in (0, 72, 144):
        d.rectangle([p(ax), 0, p(ax + 12), p(96)], fill=(30, 40, 40, 255), outline=INK, width=4)
        d.arc([p(ax + 8), p(6), p(ax + 76), p(68)], start=180, end=360, fill=(38, 50, 50, 255), width=16)
    # Cabos de alta tensão correndo na parede do túnel
    for cy in (26, 34, 72):
        d.line([(0, p(cy)), (p(216), p(cy))], fill=INK, width=8)
        d.line([(0, p(cy)), (p(216), p(cy))], fill=(46, 58, 58, 255), width=3)
    # Placa de estação no centro
    rrect(d, 82, 22, 134, 40, radius=1.5, fill=(24, 44, 46, 255), outline=INK, width=5)
    d.rectangle([p(88), p(29), p(128), p(33)], fill=(66, 86, 86, 255))
    # Trilhos no rodapé
    d.rectangle([0, p(84), p(216), p(96)], fill=(22, 26, 26, 255))
    d.line([(0, p(87)), (p(216), p(87))], fill=(64, 52, 42, 255), width=5)
    return finish(im, spec, seed=814, weather=5, bleed=False)


def draw_prop_metro_turnstile(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 6
    # Catraca industrial de metrô (32x36, base em y=35.5)
    rrect(d, 5, 10, 22, 35.2, radius=2.0, fill=METRO_CONC_HI, outline=INK, width=ol)
    rrect(d, 7, 12, 20, 18, radius=1.0, fill=METRO_DARK, outline=INK, width=4)
    # LED vermelho travado no leitor
    d.ellipse([p(11.5), p(13.2), p(15.5), p(16.8)], fill=RED_MID, outline=INK, width=3)
    # Braços metálicos do tripé saindo à direita
    d.line([(p(20), p(18)), (p(30), p(15))], fill=INK, width=10)
    d.line([(p(20), p(18)), (p(30), p(15))], fill=(142, 152, 150, 255), width=4)
    d.line([(p(20), p(20)), (p(29), p(28))], fill=INK, width=10)
    d.line([(p(20), p(20)), (p(29), p(28))], fill=(122, 132, 130, 255), width=4)
    # Faixa de ferrugem na base
    d.rectangle([p(6), p(29), p(21), p(34)], fill=METRO_RUST, outline=INK, width=4)
    return finish(im, spec, seed=815)


def draw_prop_metro_car_wreck(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 6
    # Carcaça de vagão de metrô destruído (96x54, base em y=53.5)
    # Rodas/truques de aço embaixo
    for wx in (16, 30, 66, 80):
        d.ellipse([p(wx - 5), p(43.5), p(wx + 5), p(53.2)], fill=METRO_DARK, outline=INK, width=ol)
        d.ellipse([p(wx - 2.2), p(46.2), p(wx + 2.2), p(50.5)], fill=METRO_CONC_HI)
    # Carroceria principal do vagão
    rrect(d, 4, 8, 92, 46, radius=4.0, fill=METRO_TILE, outline=INK, width=ol)
    # Teto curvo + faixa oxidada horizontal
    rrect(d, 6, 8.5, 90, 14, radius=2.5, fill=METRO_TILE_HI)
    d.rectangle([p(5), p(31), p(91), p(38)], fill=METRO_YELLOW, outline=INK, width=4)
    d.rectangle([p(5), p(38), p(91), p(45)], fill=METRO_RUST, outline=INK, width=4)
    # Janelas quebradas e porta central entreaberta
    for jx in (10, 26, 58, 74):
        rrect(d, jx, 15, jx + 12, 28, radius=1.4, fill=(14, 20, 22, 255), outline=INK, width=5)
        d.line([(p(jx + 2), p(17)), (p(jx + 9), p(26))], fill=MALL_GLASS, width=3)
    # Porta dupla central escura
    rrect(d, 42, 14, 54, 45, radius=1.0, fill=(18, 24, 24, 255), outline=INK, width=5)
    d.line([(p(48), p(14)), (p(48), p(45))], fill=METRO_CONC_HI, width=4)
    return finish(im, spec, seed=816)


def draw_water_electrified(spec: SpriteSpec, frame: int) -> Image.Image:
    im, d = make_canvas(spec)
    # Poça d'água rasa eletrificada no piso (64x14, base em y=13.5)
    poly(
        d,
        [(2, 13.4), (5, 9.2), (18, 8.0), (34, 8.8), (50, 8.0), (60, 9.5), (62, 13.4)],
        WATER_DARK,
        outline=INK,
        width_px=5,
    )
    poly(
        d,
        [(6, 12.6), (12, 9.6), (32, 9.8), (52, 9.4), (58, 12.6)],
        WATER_MID,
        outline=None,
        width_px=0,
    )
    # Arcos elétricos ciano saltando sobre a lâmina d'água (posições alternadas por frame!)
    arcs = (
        [[(8, 11), (14, 4.5), (20, 8.5), (27, 3.0), (34, 10.5)], [(38, 10.5), (45, 3.8), (51, 8.2), (57, 11)]]
        if frame == 1
        else [[(6, 10.5), (12, 6.2), (19, 2.8), (25, 9.2), (31, 11)], [(34, 9.8), (41, 2.6), (48, 7.8), (54, 4.0), (59, 11)]]
    )
    for arc in arcs:
        spts = [(p(x), p(y)) for x, y in arc]
        d.line(spts, fill=INK, width=11, joint="curve")
        d.line(spts, fill=CYAN_MID, width=6, joint="curve")
        d.line(spts, fill=CYAN_HOT, width=2, joint="curve")
    return finish(im, spec, seed=817 + frame, weather=3)


# ---------------------------------------------------------------------------
# BIOMA 3: LABORATÓRIOS DE CONTENÇÃO (`labs`)
# ---------------------------------------------------------------------------
def draw_tile_labs_floor(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec, bg=LAB_DARK)
    # Piso epóxi técnico limpo-encardido com friso ciano escuro no topo
    d.rectangle([0, 0, p(48), p(9)], fill=LAB_FLOOR_HI)
    d.rectangle([0, p(5.5), p(48), p(8.0)], fill=LAB_CYAN_DIM)
    d.line([(0, p(9)), (p(48), p(9))], fill=INK, width=6)
    d.rectangle([0, p(9.5), p(48), p(48)], fill=LAB_FLOOR)
    # Painéis de piso aparafusados
    for x in (0, 24):
        d.rectangle([p(x + 1), p(11), p(x + 23), p(46)], outline=LAB_DARK, width=4)
    for rx, ry in [(4, 14), (20, 14), (28, 14), (44, 14), (4, 43), (20, 43), (28, 43), (44, 43)]:
        d.ellipse([p(rx - 0.8), p(ry - 0.8), p(rx + 0.8), p(ry + 0.8)], fill=INK)
    return finish(im, spec, seed=821, bleed=False)


def draw_tile_labs_wall(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec, bg=LAB_DARK)
    # Painéis modulares estéreis cinza-frio com frisos horizontais
    d.rectangle([p(1), p(1), p(47), p(23)], fill=LAB_PANEL, outline=INK_SOFT, width=4)
    d.rectangle([p(1), p(25), p(47), p(47)], fill=LAB_PANEL, outline=INK_SOFT, width=4)
    d.rectangle([p(3), p(3), p(45), p(7)], fill=LAB_PANEL_HI)
    d.rectangle([p(3), p(27), p(45), p(31)], fill=LAB_PANEL_HI)
    # Friso ciano de laboratório de contenção
    d.rectangle([0, p(22), p(48), p(26)], fill=LAB_CYAN_DIM, outline=INK, width=3)
    return finish(im, spec, seed=822, bleed=False)


def draw_tile_labs_platform(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    # Grade técnica inox com LED ciano lateral (one-way)
    d.rectangle([0, p(1), p(48), p(9.5)], fill=LAB_PANEL_HI, outline=INK, width=6)
    d.rectangle([0, p(6.5), p(48), p(8.8)], fill=LAB_CYAN_DIM)
    for gx in range(4, 48, 8):
        d.line([(p(gx), p(2)), (p(gx), p(6))], fill=INK, width=4)
    return finish(im, spec, seed=823)


def draw_bg_labs_containment(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec, bg=(18, 24, 25, 255))
    # Janelas de observação blindadas + tanques de contenção escuros ao fundo
    for wx in (12, 82, 152):
        rrect(d, wx, 14, wx + 54, 62, radius=3.0, fill=(24, 38, 40, 255), outline=INK, width=5)
        # Cilindro de contenção escuro atrás do vidro
        rrect(d, wx + 14, 20, wx + 40, 58, radius=3.0, fill=(20, 48, 48, 255), outline=INK_SOFT, width=3)
        d.line([(p(wx + 18), p(24)), (p(wx + 18), p(54))], fill=(38, 88, 88, 255), width=4)
        # Reflexo diagonal no vidro blindado
        d.line([(p(wx + 5), p(22)), (p(wx + 18), p(54))], fill=(56, 78, 80, 120), width=6)
    # Rodapé de dutos estéreis
    d.rectangle([0, p(68), p(216), p(96)], fill=(32, 39, 40, 255), outline=INK, width=4)
    d.rectangle([0, p(74), p(216), p(78)], fill=LAB_CYAN_DIM)
    return finish(im, spec, seed=824, weather=4, bleed=False)


def draw_prop_labs_cryo_pod(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 6
    # Cápsula biológica de contenção (36x60, base em y=59.5)
    # Tampa superior + pedestal inferior
    rrect(d, 4, 2, 32, 12, radius=2.0, fill=LAB_PANEL, outline=INK, width=ol)
    rrect(d, 3, 46, 33, 59.2, radius=2.0, fill=LAB_PANEL, outline=INK, width=ol)
    d.rectangle([p(6), p(50), p(30), p(55)], fill=LAB_CYAN_DIM, outline=INK, width=4)
    # Cilindro de vidro com fluido bioluminescente drenado pela metade + rachadura
    d.rectangle([p(7), p(12), p(29), p(46)], fill=(24, 44, 46, 210), outline=INK, width=ol)
    d.rectangle([p(8.5), p(28), p(27.5), p(45)], fill=(36, 138, 126, 215))
    d.rectangle([p(10), p(14), p(13), p(44)], fill=CYAN_HOT)
    # Bolhas + rachadura no vidro (algo escapou!)
    d.ellipse([p(18), p(34), p(22), p(38)], fill=CYAN_HOT)
    d.ellipse([p(15), p(39), p(17.5), p(41.5)], fill=CYAN_HOT)
    d.line([(p(14), p(16)), (p(22), p(24)), (p(18), p(31))], fill=INK, width=5)
    d.line([(p(22), p(24)), (p(27), p(26))], fill=INK, width=4)
    return finish(im, spec, seed=825)


def draw_prop_labs_console(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 6
    # Terminal científico de contenção (44x42, base em y=41.5)
    rrect(d, 5, 22, 39, 41.2, radius=2.0, fill=LAB_PANEL, outline=INK, width=ol)
    rrect(d, 8, 25, 36, 31, radius=1.0, fill=LAB_DARK, outline=INK, width=4)
    # Monitor duplo superior (esquerdo ciano de telemetria + direito vermelho de alerta de brecha!)
    rrect(d, 3, 5, 22, 22, radius=1.8, fill=LAB_DARK, outline=INK, width=ol)
    rrect(d, 5.5, 7.5, 19.5, 19.5, radius=1.0, fill=LAB_CYAN_DIM)
    d.line([(p(7), p(14)), (p(11), p(10)), (p(14), p(16)), (p(18), p(12))], fill=CYAN_HOT, width=4)
    rrect(d, 23, 7, 41, 22, radius=1.8, fill=LAB_DARK, outline=INK, width=ol)
    rrect(d, 25.5, 9.5, 38.5, 19.5, radius=1.0, fill=(116, 28, 28, 255))
    d.rectangle([p(28), p(13), p(36), p(16)], fill=RED_MID)
    # Teclado + LEDs
    d.rectangle([p(10), p(27), p(26), p(29.5)], fill=LAB_PANEL_HI)
    d.ellipse([p(30), p(26.5), p(33.5), p(29.8)], fill=CYAN_MID)
    return finish(im, spec, seed=826)


def draw_gas_cloud(spec: SpriteSpec, frame: int) -> Image.Image:
    im, d = make_canvas(spec)
    # Nuvem estilizada densa de gás tóxico verde-ácido (64x48, base em y=47)
    puffs = (
        [(18, 36, 13), (32, 34, 15), (46, 36, 12), (24, 24, 12), (38, 22, 13), (30, 14, 9)]
        if frame == 1
        else [(16, 37, 12), (30, 35, 15), (47, 35, 13), (22, 22, 13), (39, 24, 12), (33, 12, 10)]
    )
    # Camada externa escura
    for cx, cy, r in puffs:
        d.ellipse([p(cx - r), p(cy - r), p(cx + r), p(cy + r)], fill=GAS_DARK, outline=(22, 42, 14, 220), width=6)
    # Miolo tóxico vibrante
    for cx, cy, r in puffs:
        r2 = r * 0.72
        d.ellipse([p(cx - r2), p(cy - r2), p(cx + r2), p(cy + r2)], fill=GAS_MID)
    # Bolhas / núcleos luminosos verde-ácido
    for cx, cy, r in puffs[1:5]:
        r3 = r * 0.36
        d.ellipse([p(cx - r3), p(cy - r3 - 1.5), p(cx + r3), p(cy + r3 - 1.5)], fill=GAS_BRIGHT)
    # Partículas de esporo/gás subindo
    dots = [(14, 14), (48, 12), (28, 6)] if frame == 1 else [(18, 10), (45, 16), (36, 5)]
    for dx, dy in dots:
        d.ellipse([p(dx - 2.0), p(dy - 2.0), p(dx + 2.0), p(dy + 2.0)], fill=GAS_HOT, outline=(26, 48, 14, 210), width=4)
    return finish(im, spec, seed=827 + frame, weather=4)


DRAWERS = {
    "tile_mall_floor": draw_tile_mall_floor,
    "tile_mall_wall": draw_tile_mall_wall,
    "tile_mall_platform": draw_tile_mall_platform,
    "bg_mall_storefront": draw_bg_mall_storefront,
    "prop_mall_kiosk": draw_prop_mall_kiosk,
    "prop_mall_neon_sign": draw_prop_mall_neon_sign,
    "prop_mall_mannequin": draw_prop_mall_mannequin,
    "fx_mall_glass_shatter": draw_fx_mall_glass_shatter,
    "tile_metro_floor": draw_tile_metro_floor,
    "tile_metro_wall": draw_tile_metro_wall,
    "tile_metro_platform": draw_tile_metro_platform,
    "bg_metro_tunnel": draw_bg_metro_tunnel,
    "prop_metro_turnstile": draw_prop_metro_turnstile,
    "prop_metro_car_wreck": draw_prop_metro_car_wreck,
    "prop_water_electrified_1": lambda s: draw_water_electrified(s, 1),
    "prop_water_electrified_2": lambda s: draw_water_electrified(s, 2),
    "tile_labs_floor": draw_tile_labs_floor,
    "tile_labs_wall": draw_tile_labs_wall,
    "tile_labs_platform": draw_tile_labs_platform,
    "bg_labs_containment": draw_bg_labs_containment,
    "prop_labs_cryo_pod": draw_prop_labs_cryo_pod,
    "prop_labs_console": draw_prop_labs_console,
    "fx_gas_cloud_1": lambda s: draw_gas_cloud(s, 1),
    "fx_gas_cloud_2": lambda s: draw_gas_cloud(s, 2),
}


def generate_all() -> dict[str, Image.Image]:
    images: dict[str, Image.Image] = {}
    for spec in ALL_SPECS:
        im = DRAWERS[spec.key](spec)
        out_path = STAGED_DIR / spec.rel_path
        out_path.parent.mkdir(parents=True, exist_ok=True)
        im.save(out_path, format="PNG", optimize=True)
        images[spec.key] = im
        print(f"  [OK] {spec.key:26s} -> {spec.rel_path:38s} HD {im.width}x{im.height}")
    return images


def verify_qa(images: dict[str, Image.Image]) -> None:
    errors: list[str] = []
    for spec in ALL_SPECS:
        im = images[spec.key]
        if im.mode != "RGBA":
            errors.append(f"{spec.key}: modo != RGBA")
        if im.size != (spec.hd_w, spec.hd_h):
            errors.append(f"{spec.key}: tamanho {im.size} != ({spec.hd_w}, {spec.hd_h})")
        if im.getchannel("A").getbbox() is None:
            errors.append(f"{spec.key}: vazio")
        if spec.key not in OPAQUE_ALLOWED_KEYS:
            # Garante transparência real em plataformas, props e FX
            lo, _ = im.getchannel("A").getextrema()
            if lo > 0:
                errors.append(f"{spec.key}: sem alpha transparente (min alpha={lo})")
    if errors:
        raise RuntimeError("FALHA QA:\n- " + "\n- ".join(errors))
    print(f"[QA PASS] Todos os {len(ALL_SPECS)} PNGs HD 3x da Onda P2-C aprovados (staging).")


def build_qa_sheet(images: dict[str, Image.Image]) -> Path:
    """Monta prancha de QA com 3 mini-salas montadas (1 por bioma) + todos os 24 assets."""
    QA_DIR.mkdir(parents=True, exist_ok=True)
    W, H = 1220, 1080
    canvas = Image.new("RGBA", (W, H), (11, 15, 14, 255))
    draw = ImageDraw.Draw(canvas)
    draw.text(
        (20, 14),
        "QA ONDA P2-C (STAGING HD 3x | 3 NOVOS BIOMAS: SHOPPING SOTERRADO, METRO ALAGADO E LABORATORIOS)",
        fill=(210, 232, 220, 255),
    )

    # Parte superior: 3 mini-salas montadas lado a lado (escala 1x lógica ampliada 0.9x HD = super legível!)
    biomes_demo = [
        ("SHOPPING SOTERRADO (mall)", "tile_mall_wall", "tile_mall_floor", "tile_mall_platform", "bg_mall_storefront", [("prop_mall_kiosk", 60), ("prop_mall_mannequin", 210), ("fx_mall_glass_shatter", 290)], ("prop_mall_neon_sign", 180, 38)),
        ("METRO ALAGADO (metro)", "tile_metro_wall", "tile_metro_floor", "tile_metro_platform", "bg_metro_tunnel", [("prop_metro_turnstile", 45), ("prop_metro_car_wreck", 180), ("prop_water_electrified_1", 285)], None),
        ("LABORATORIOS (labs)", "tile_labs_wall", "tile_labs_floor", "tile_labs_platform", "bg_labs_containment", [("prop_labs_cryo_pod", 55), ("prop_labs_console", 155), ("fx_gas_cloud_1", 275)], None),
    ]
    room_w, room_h = 380, 230
    for idx, (title, k_wall, k_flr, k_plat, k_bg, floor_props, ceil_prop) in enumerate(biomes_demo):
        rx0 = 20 + idx * (room_w + 20)
        ry0 = 46
        room = Image.new("RGBA", (room_w, room_h), (16, 20, 20, 255))
        t_wall = images[k_wall].resize((72, 72), Image.Resampling.LANCZOS)
        t_flr = images[k_flr].resize((72, 72), Image.Resampling.LANCZOS)
        t_plat = images[k_plat].resize((72, 72), Image.Resampling.LANCZOS)
        # Fundo parede tileada 6x3
        for ty in range(0, room_h, 72):
            for tx in range(0, room_w, 72):
                room.paste(t_wall, (tx, ty))
        # Parallax panel por cima em alpha suave
        bg_im = images[k_bg].resize((324, 144), Image.Resampling.LANCZOS)
        bg_soft = bg_im.copy()
        bg_soft.putalpha(bg_im.getchannel("A").point(lambda a: int(a * 0.72)))
        room.alpha_composite(bg_soft, (28, room_h - 48 - 144))
        # Piso no rodapé
        floor_y = room_h - 48
        for tx in range(0, room_w, 72):
            room.paste(t_flr, (tx, floor_y))
        # Plataforma one-way no meio
        room.alpha_composite(t_plat, (220, floor_y - 78))
        room.alpha_composite(t_plat, (292, floor_y - 78))
        # Props no chão (escala 0.5 do HD 3x => 1.5x lógico)
        for pk, px_c in floor_props:
            pim = images[pk]
            ps = pim.resize((pim.width // 2, pim.height // 2), Image.Resampling.LANCZOS)
            room.alpha_composite(ps, (px_c - ps.width // 2, floor_y - ps.height))
        if ceil_prop:
            ck, cx, cy = ceil_prop
            cim = images[ck]
            cs = cim.resize((cim.width // 2, cim.height // 2), Image.Resampling.LANCZOS)
            room.alpha_composite(cs, (cx - cs.width // 2, cy - cs.height // 2))

        canvas.paste(room, (rx0, ry0))
        draw.rectangle([rx0, ry0, rx0 + room_w, ry0 + room_h], outline=(76, 102, 92, 255), width=2)
        draw.text((rx0 + 4, ry0 + room_h + 6), title, fill=(214, 236, 224, 255))

    # Grade inferior: 3 linhas (1 por bioma) x 8 colunas = todos os 24 sprites!
    rows_groups = [MALL_SPECS, METRO_SPECS, LABS_SPECS]
    row_labels = ["BIOMA 1 — SHOPPING (8)", "BIOMA 2 — METRO ALAGADO (8)", "BIOMA 3 — LABORATORIOS (8)"]
    cell_w, cell_h = 146, 215
    base_y = 312
    for r, (grp, rlabel) in enumerate(zip(rows_groups, row_labels)):
        ry = base_y + r * (cell_h + 36)
        draw.text((20, ry), rlabel, fill=(154, 192, 174, 255))
        for c, spec in enumerate(grp):
            x0 = 20 + c * cell_w
            y0 = ry + 20
            bw, bh = cell_w - 8, cell_h - 34
            bg = draw_checkerboard(bw, bh, tile=8)
            bdraw = ImageDraw.Draw(bg)
            bdraw.rectangle([bw // 2, 0, bw, bh], fill=(17, 23, 21, 255))
            canvas.paste(bg, (x0, y0))
            draw.rectangle([x0, y0, x0 + bw, y0 + bh], outline=(58, 76, 68, 255))

            im = images[spec.key]
            scale = min((bw - 10) / im.width, (bh - 10) / im.height, 1.0)
            pw = max(1, int(round(im.width * scale)))
            ph = max(1, int(round(im.height * scale)))
            prev = im.resize((pw, ph), Image.Resampling.LANCZOS)
            canvas.paste(prev, (x0 + (bw - pw) // 2, y0 + (bh - ph) // 2), prev)

            draw.text((x0 + 2, y0 + bh + 3), spec.key[:22], fill=(208, 228, 218, 255))
            draw.text((x0 + 2, y0 + bh + 15), f"{spec.logical_w}x{spec.logical_h} -> {im.width}x{im.height}", fill=(128, 156, 144, 255))

    out_qa = QA_DIR / "contact_sheet_p2c_vector.png"
    canvas.save(out_qa, format="PNG", optimize=True)
    print(f"[QA SHEET] Salvo em: {out_qa}")
    return out_qa


def publish_to_public() -> None:
    for spec in ALL_SPECS:
        src = STAGED_DIR / spec.rel_path
        dst = PUB_ASSETS / spec.rel_path
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)

    with open(CATALOG_PATH, "r", encoding="utf-8") as f:
        catalog = json.load(f)

    assets = catalog["assets"]
    for spec in ALL_SPECS:
        assets[spec.key] = {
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

    with open(CATALOG_PATH, "w", encoding="utf-8") as f:
        json.dump(catalog, f, indent=2, ensure_ascii=False)
        f.write("\n")

    print(f"[PUBLISH OK] {len(ALL_SPECS)} assets da Onda P2-C publicados. Total no catálogo: {len(assets)}.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Gera Lote P2-C vetorial HD 3x (3 biomas).")
    parser.add_argument("--publish", action="store_true", help="Publica em public/assets e asset_catalog.json.")
    args = parser.parse_args()

    images = generate_all()
    verify_qa(images)
    build_qa_sheet(images)
    if args.publish:
        publish_to_public()


if __name__ == "__main__":
    main()
