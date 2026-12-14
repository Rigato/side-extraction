#!/usr/bin/env python3
"""Gerador Vetorial/Procedural HD 3x da Onda P2-A (Arsenal, Coronhas, Tiers e Capacete).

Gera 19 novos PNGs HD 3x (pixelDensity: 3) no estilo "Noir Industrial Recortado"
com supersampling 4x -> downscale LANCZOS, contornos escuros uniformes,
sombreamento fosco/desgastado e emissivos funcionais (ciano/âmbar/vermelho):

  Armas (4):
    - weapon_carbine           (44x18 -> 132x54)
    - weapon_rifle             (48x20 -> 144x60)
    - weapon_sniper            (56x18 -> 168x54)
    - weapon_grenade_launcher  (44x22 -> 132x66)
  Mods de coronha + Explosivo (3):
    - mod_stock_light          (14x10 -> 42x30)
    - mod_stock_heavy          (16x12 -> 48x36)
    - fx_breach_charge         (16x18 -> 48x54)
  Ícones UI (12, todos 32x32 -> 96x96):
    - icon_ammo_556, icon_ammo_762, icon_ammo_40mm, icon_breach_charge
    - icon_armor_light, icon_armor_heavy
    - icon_belt_t2, icon_belt_t3
    - icon_backpack_small, icon_backpack_large
    - icon_helmet_tactical, icon_gas_mask

Todos marcados com a tag "ai-upgrade-pending" para futura troca plug-and-play
via Nano Banana após o reset da cota semanal.

Uso:
  python3 scripts/assets/generate_p2a_vector_assets.py           # staging + QA sheets
  python3 scripts/assets/generate_p2a_vector_assets.py --publish # publica em public/assets + catálogo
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
BATCH_DIR = REPO_ROOT / "art-raw" / "chibi" / "p2a-vector"
STAGED_DIR = BATCH_DIR / "staged"
QA_DIR = BATCH_DIR / "qa"
PUB_ASSETS = REPO_ROOT / "public" / "assets"
CATALOG_PATH = PUB_ASSETS / "asset_catalog.json"

# Paleta Noir Industrial 70/25/5
INK = (16, 20, 19, 255)
INK_SOFT = (28, 34, 32, 255)
GUN_DARK = (36, 42, 42, 255)
GUN_MID = (58, 66, 65, 255)
GUN_LIGHT = (88, 98, 95, 255)
GUN_HI = (122, 134, 128, 255)
OLIVE_DARK = (46, 54, 42, 255)
OLIVE_MID = (72, 84, 65, 255)
OLIVE_LIGHT = (102, 115, 92, 255)
TAN_DARK = (86, 74, 54, 255)
TAN_MID = (124, 108, 78, 255)
TAN_LIGHT = (156, 138, 102, 255)
BRASS_DARK = (128, 96, 36, 255)
BRASS_MID = (186, 144, 56, 255)
BRASS_HI = (232, 198, 104, 255)
RUST_DARK = (92, 42, 30, 255)
RUST_MID = (138, 62, 40, 255)
RUST_HI = (176, 86, 56, 255)
CYAN_DARK = (20, 104, 100, 255)
CYAN_MID = (45, 212, 191, 255)
CYAN_HOT = (182, 252, 242, 255)
AMBER_DARK = (168, 76, 16, 255)
AMBER_MID = (245, 158, 11, 255)
AMBER_HOT = (254, 240, 138, 255)
RED_DARK = (134, 30, 30, 255)
RED_MID = (220, 56, 48, 255)
RED_HOT = (255, 156, 142, 255)

# ---------------------------------------------------------------------------
# Specs das 4 Armas + 2 Coronhas + 1 Breach Charge + 12 Ícones UI
# ---------------------------------------------------------------------------
WEAPON_SPECS: list[SpriteSpec] = [
    SpriteSpec(
        key="weapon_carbine",
        category="weapons",
        rel_path="weapons/carbine.png",
        logical_w=44,
        logical_h=18,
        align="center",
        pad_hd=0,
        pivot={"x": 13.0, "y": 12.5},
        sockets={
            "grip": {"x": 13.0, "y": 12.5},
            "foregrip": {"x": 30.0, "y": 9.5},
            "stock": {"x": 5.5, "y": 7.5},
            "muzzle": {"x": 43.0, "y": 6.5},
            "optic": {"x": 19.5, "y": 4.0},
            "underbarrel": {"x": 30.0, "y": 10.0},
            "magazine": {"x": 21.5, "y": 13.0},
        },
        fallback={"shape": "weapon", "color": "#5c6858", "label": "CARBINE"},
        tags=["weapon", "carbine", "556", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="weapon_rifle",
        category="weapons",
        rel_path="weapons/rifle.png",
        logical_w=48,
        logical_h=20,
        align="center",
        pad_hd=0,
        pivot={"x": 13.5, "y": 13.5},
        sockets={
            "grip": {"x": 13.5, "y": 13.5},
            "foregrip": {"x": 32.5, "y": 10.5},
            "stock": {"x": 5.5, "y": 8.0},
            "muzzle": {"x": 47.0, "y": 7.0},
            "optic": {"x": 21.0, "y": 4.0},
            "underbarrel": {"x": 32.5, "y": 11.0},
            "magazine": {"x": 24.0, "y": 14.0},
        },
        fallback={"shape": "weapon", "color": "#4e5654", "label": "RIFLE"},
        tags=["weapon", "rifle", "556", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="weapon_sniper",
        category="weapons",
        rel_path="weapons/sniper.png",
        logical_w=56,
        logical_h=18,
        align="center",
        pad_hd=0,
        pivot={"x": 14.5, "y": 12.5},
        sockets={
            "grip": {"x": 14.5, "y": 12.5},
            "foregrip": {"x": 35.0, "y": 9.5},
            "stock": {"x": 5.5, "y": 7.5},
            "muzzle": {"x": 55.0, "y": 6.0},
            "optic": {"x": 23.0, "y": 3.5},
            "underbarrel": {"x": 35.0, "y": 10.0},
            "magazine": {"x": 24.5, "y": 13.0},
        },
        fallback={"shape": "weapon", "color": "#465248", "label": "SNIPER"},
        tags=["weapon", "sniper", "762", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="weapon_grenade_launcher",
        category="weapons",
        rel_path="weapons/grenade_launcher.png",
        logical_w=44,
        logical_h=22,
        align="center",
        pad_hd=0,
        pivot={"x": 11.5, "y": 16.0},
        sockets={
            "grip": {"x": 11.5, "y": 16.0},
            "foregrip": {"x": 32.5, "y": 13.5},
            "stock": {"x": 4.5, "y": 9.5},
            "muzzle": {"x": 43.0, "y": 8.0},
            "optic": {"x": 21.0, "y": 4.0},
            "underbarrel": {"x": 32.5, "y": 14.0},
            "magazine": {"x": 22.0, "y": 17.5},
        },
        fallback={"shape": "weapon", "color": "#6b5a42", "label": "40MM GL"},
        tags=["weapon", "heavy", "40mm", "ai-upgrade-pending"],
    ),
]

MOD_AND_PROP_SPECS: list[SpriteSpec] = [
    SpriteSpec(
        key="mod_stock_light",
        category="weapons",
        rel_path="weapons/mods/stock_light.png",
        logical_w=14,
        logical_h=10,
        align="center",
        pad_hd=0,
        pivot={"x": 13.5, "y": 4.5},
        sockets={"stock": {"x": 13.5, "y": 4.5}},
        fallback={"shape": "rect", "color": "#636b68", "label": "L-STOCK"},
        tags=["mod", "stock", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="mod_stock_heavy",
        category="weapons",
        rel_path="weapons/mods/stock_heavy.png",
        logical_w=16,
        logical_h=12,
        align="center",
        pad_hd=0,
        pivot={"x": 15.5, "y": 5.0},
        sockets={"stock": {"x": 15.5, "y": 5.0}},
        fallback={"shape": "rect", "color": "#4f5b48", "label": "H-STOCK"},
        tags=["mod", "stock", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="fx_breach_charge",
        category="world/props",
        rel_path="world/props/fx_breach_charge.png",
        logical_w=16,
        logical_h=18,
        align="center",
        pad_hd=0,
        pivot={"x": 8, "y": 9},
        sockets={},
        fallback={"shape": "rect", "color": "#d97706", "label": "C4"},
        tags=["fx", "explosive", "breach", "ai-upgrade-pending"],
    ),
]


def icon_spec(key: str, color: str, label: str, extra_tags: list[str]) -> SpriteSpec:
    return SpriteSpec(
        key=key,
        category="ui/icons",
        rel_path=f"ui/icons/{key}.png",
        logical_w=32,
        logical_h=32,
        align="center",
        pad_hd=0,
        pivot={"x": 16, "y": 16},
        sockets={},
        fallback={"shape": "rect", "color": color, "label": label},
        tags=["ui", "icon", *extra_tags, "ai-upgrade-pending"],
    )


UI_ICON_SPECS: list[SpriteSpec] = [
    icon_spec("icon_ammo_556", "#8c9a5e", "5.56", ["ammo"]),
    icon_spec("icon_ammo_762", "#9e5c42", "7.62", ["ammo"]),
    icon_spec("icon_ammo_40mm", "#d99b26", "40MM", ["ammo", "explosive"]),
    icon_spec("icon_breach_charge", "#d97706", "C4", ["explosive"]),
    icon_spec("icon_armor_light", "#6b7862", "ARM-L", ["equipment", "armor"]),
    icon_spec("icon_armor_heavy", "#3f4946", "ARM-H", ["equipment", "armor"]),
    icon_spec("icon_belt_t2", "#596a5c", "BELT2", ["equipment", "belt"]),
    icon_spec("icon_belt_t3", "#6d5f47", "BELT3", ["equipment", "belt"]),
    icon_spec("icon_backpack_small", "#5a6650", "PACK1", ["equipment", "backpack"]),
    icon_spec("icon_backpack_large", "#665944", "PACK3", ["equipment", "backpack"]),
    icon_spec("icon_helmet_tactical", "#56634e", "HELM", ["equipment", "helmet"]),
    icon_spec("icon_gas_mask", "#4c5954", "MASK", ["equipment", "helmet"]),
]

ALL_SPECS: list[SpriteSpec] = WEAPON_SPECS + MOD_AND_PROP_SPECS + UI_ICON_SPECS


# ---------------------------------------------------------------------------
# Helpers de desenho (supersampling 4x sobre HD 3x => 12 px por 1 px lógico!)
# ---------------------------------------------------------------------------
S_PER_LOG = PIXEL_DENSITY * 4  # 12 px internos por 1 px lógico


def make_canvas(spec: SpriteSpec) -> tuple[Image.Image, ImageDraw.ImageDraw]:
    im = Image.new("RGBA", (spec.logical_w * S_PER_LOG, spec.logical_h * S_PER_LOG), (0, 0, 0, 0))
    return im, ImageDraw.Draw(im)


def p(val: float) -> int:
    return int(round(val * S_PER_LOG))


def rect(d: ImageDraw.ImageDraw, x0: float, y0: float, x1: float, y1: float, **kw) -> None:
    d.rounded_rectangle([p(x0), p(y0), p(x1), p(y1)], **kw)


def poly(d: ImageDraw.ImageDraw, pts: list[tuple[float, float]], fill, outline=INK, width_px: int = 8) -> None:
    spts = [(p(x), p(y)) for x, y in pts]
    d.polygon(spts, fill=fill)
    if outline is not None and width_px > 0:
        d.line(spts + [spts[0]], fill=outline, width=width_px, joint="curve")


def rivet(d: ImageDraw.ImageDraw, x: float, y: float, r_log: float = 0.55) -> None:
    cx, cy, r = p(x), p(y), max(2, int(round(r_log * S_PER_LOG)))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=INK)
    r2 = max(1, int(round(r * 0.55)))
    d.ellipse([cx - r2, cy - r2, cx + r2, cy + r2], fill=GUN_HI)


def finish_sprite(im: Image.Image, spec: SpriteSpec, seed: int, weather: int = 7) -> Image.Image:
    rng = random.Random(seed)
    out = im.copy()
    px = out.load()
    w, h = out.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 180:
                continue
            lum = (r + g + b) / 3.0
            if lum < 28 or lum > 205:
                continue
            delta = rng.randint(-weather, weather)
            px[x, y] = (
                max(0, min(255, r + delta)),
                max(0, min(255, g + delta)),
                max(0, min(255, b + delta)),
                a,
            )
    resized = out.resize((spec.hd_w, spec.hd_h), Image.Resampling.LANCZOS)
    return bleed_transparent_rgb(resized)


# ---------------------------------------------------------------------------
# 1. ARMAS (todas apontando para a DIREITA, alinhadas aos sockets exatos!)
# ---------------------------------------------------------------------------
def draw_weapon_carbine(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 8
    # Cano longo fino + quebra-chamas (x=35..43, y=5.5..7.5)
    rect(d, 35.0, 5.7, 42.8, 7.3, radius=3, fill=GUN_DARK, outline=INK, width=ol)
    rect(d, 40.5, 5.3, 43.2, 7.7, radius=3, fill=GUN_MID, outline=INK, width=ol)
    # Empunhadura traseira (grip em 13, 12.5)
    poly(d, [(11.5, 10.0), (15.0, 10.0), (13.6, 16.5), (10.2, 16.2)], GUN_DARK, width_px=ol)
    # Guarda-mato + gatilho
    d.line([(p(14.8), p(10.0)), (p(15.5), p(12.4)), (p(19.0), p(12.4)), (p(19.0), p(10.0))], fill=INK, width=7)
    # Carregador 5.56 reto-inclinado (socket em 21.5, 13.0)
    poly(d, [(19.5, 10.0), (23.6, 10.0), (24.4, 16.8), (20.2, 16.5)], OLIVE_DARK, width_px=ol)
    d.line([(p(21.4), p(11.0)), (p(22.0), p(15.6))], fill=OLIVE_LIGHT, width=5)
    # Bloco traseiro do receptor + adaptador de coronha (socket em 5.5, 7.5)
    rect(d, 5.5, 5.5, 9.5, 9.6, radius=4, fill=GUN_DARK, outline=INK, width=ol)
    # Corpo principal (receiver oliva-escuro tático)
    rect(d, 8.5, 4.4, 26.0, 10.6, radius=6, fill=OLIVE_MID, outline=INK, width=ol)
    rect(d, 9.4, 5.0, 25.0, 6.4, radius=3, fill=OLIVE_LIGHT)
    # Trilho superior Picatinny (optic em 19.5, 4.0)
    rect(d, 10.5, 3.6, 33.0, 4.8, radius=3, fill=GUN_MID, outline=INK, width=6)
    for rx in range(12, 32, 2):
        d.line([(p(rx), p(3.7)), (p(rx), p(4.7))], fill=INK, width=4)
    # Handguard perfurado (foregrip/underbarrel em 30.0, 9.5)
    rect(d, 25.5, 4.8, 36.2, 9.8, radius=5, fill=GUN_MID, outline=INK, width=ol)
    rect(d, 26.2, 5.4, 35.4, 6.5, radius=2, fill=GUN_LIGHT)
    for hx in (27.4, 29.8, 32.2, 34.4):
        rect(d, hx, 6.8, hx + 1.3, 8.2, radius=3, fill=INK)
    # Janela de ejeção + seletor
    rect(d, 17.5, 6.2, 22.8, 8.0, radius=3, fill=GUN_DARK, outline=INK, width=5)
    rivet(d, 12.0, 8.2, 0.45)
    rivet(d, 15.0, 8.2, 0.45)
    # Massa de mira frontal
    poly(d, [(35.0, 4.8), (36.8, 4.8), (36.2, 2.8), (35.4, 2.8)], GUN_LIGHT, width_px=6)
    return finish_sprite(im, spec, seed=401)


def draw_weapon_rifle(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 8
    # Cano + tubo de gás + compensador frontal (muzzle em 47.0, 7.0)
    rect(d, 37.0, 6.0, 46.8, 8.0, radius=3, fill=GUN_DARK, outline=INK, width=ol)
    rect(d, 43.2, 5.5, 47.2, 8.4, radius=3, fill=GUN_MID, outline=INK, width=ol)
    d.line([(p(44.5), p(5.7)), (p(44.5), p(8.2))], fill=INK, width=5)
    # Empunhadura (grip em 13.5, 13.5)
    poly(d, [(12.0, 10.6), (15.8, 10.6), (14.2, 18.2), (10.5, 17.6)], GUN_DARK, width_px=ol)
    d.line([(p(12.2), p(12.5)), (p(14.5), p(12.5))], fill=GUN_LIGHT, width=4)
    d.line([(p(11.8), p(14.5)), (p(14.1), p(14.5))], fill=GUN_LIGHT, width=4)
    # Guarda-mato
    d.line([(p(15.5), p(10.8)), (p(16.2), p(13.6)), (p(20.0), p(13.6)), (p(20.0), p(10.8))], fill=INK, width=7)
    # Carregador banana curvo característico de Assault Rifle (magazine em 24.0, 14.0)
    poly(
        d,
        [(21.2, 10.6), (25.4, 10.6), (26.6, 15.0), (28.2, 18.6), (24.0, 19.0), (22.2, 15.2)],
        RUST_DARK,
        width_px=ol,
    )
    d.line([(p(23.5), p(11.8)), (p(25.6), p(17.8))], fill=RUST_HI, width=5)
    # Adaptador traseiro de coronha (stock em 5.5, 8.0)
    rect(d, 5.5, 5.8, 9.8, 10.4, radius=4, fill=GUN_DARK, outline=INK, width=ol)
    # Receptor robusto aço chumbo
    rect(d, 8.6, 4.6, 27.5, 11.4, radius=6, fill=GUN_MID, outline=INK, width=ol)
    rect(d, 9.6, 5.2, 26.5, 6.8, radius=3, fill=GUN_LIGHT)
    # Trilho óptico superior (optic em 21.0, 4.0)
    rect(d, 11.0, 3.6, 36.0, 4.9, radius=3, fill=GUN_DARK, outline=INK, width=6)
    # Handguard tático canelado oliva-escuro (foregrip/underbarrel em 32.5, 10.5)
    rect(d, 26.8, 5.0, 38.8, 10.8, radius=6, fill=OLIVE_MID, outline=INK, width=ol)
    rect(d, 27.6, 5.6, 38.0, 6.9, radius=3, fill=OLIVE_LIGHT)
    for gx in (28.5, 30.5, 32.5, 34.5, 36.5):
        d.line([(p(gx), p(7.0)), (p(gx), p(10.0))], fill=INK, width=6)
    # Janela de ejeção + alavanca de manejo
    rect(d, 18.0, 6.5, 24.0, 8.4, radius=3, fill=GUN_DARK, outline=INK, width=5)
    rect(d, 23.2, 6.8, 25.0, 8.1, radius=3, fill=GUN_HI, outline=INK, width=4)
    # Bloco de gás frontal + mira
    poly(d, [(38.5, 6.0), (41.2, 6.0), (40.5, 3.0), (39.2, 3.0)], GUN_LIGHT, width_px=6)
    rivet(d, 11.8, 8.8, 0.5)
    rivet(d, 15.4, 8.8, 0.5)
    return finish_sprite(im, spec, seed=402)


def draw_weapon_sniper(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 8
    # Cano longo pesado flutuante + freio de boca retangular (muzzle em 55.0, 6.0)
    rect(d, 38.0, 5.1, 51.0, 6.9, radius=3, fill=GUN_MID, outline=INK, width=ol)
    d.line([(p(39.0), p(5.7)), (p(50.0), p(5.7))], fill=GUN_HI, width=4)
    # Freio de boca angular anti-material
    rect(d, 50.6, 4.3, 55.2, 7.7, radius=4, fill=GUN_DARK, outline=INK, width=ol)
    for bx in (52.0, 53.6):
        d.line([(p(bx), p(4.7)), (p(bx), p(7.3))], fill=GUN_HI, width=5)
    # Empunhadura vertical de precisão (grip em 14.5, 12.5)
    poly(d, [(13.0, 10.0), (16.4, 10.0), (15.4, 16.5), (12.0, 16.2)], GUN_DARK, width_px=ol)
    d.line([(p(16.0), p(10.2)), (p(16.6), p(12.6)), (p(20.2), p(12.6)), (p(20.2), p(10.2))], fill=INK, width=6)
    # Carregador reto 7.62 (magazine em 24.5, 13.0)
    rect(d, 21.8, 10.0, 27.2, 15.6, radius=4, fill=GUN_DARK, outline=INK, width=ol)
    rect(d, 22.8, 11.0, 26.2, 14.4, radius=2, fill=GUN_MID)
    # Adaptador de coronha (stock em 5.5, 7.5)
    rect(d, 5.5, 5.4, 10.0, 9.6, radius=4, fill=GUN_DARK, outline=INK, width=ol)
    # Chassi longo de precisão (oliva-chumbo)
    rect(d, 9.0, 4.2, 39.2, 10.2, radius=6, fill=OLIVE_DARK, outline=INK, width=ol)
    rect(d, 10.0, 4.8, 38.2, 6.2, radius=3, fill=OLIVE_MID)
    # Trilho longo superior (optic em 23.0, 3.5)
    rect(d, 13.5, 3.2, 34.5, 4.4, radius=3, fill=GUN_LIGHT, outline=INK, width=5)
    # Ferrolho (bolt-action handle com esfera metálica!)
    d.line([(p(18.5), p(7.2)), (p(16.2), p(9.5))], fill=INK, width=10)
    d.line([(p(18.5), p(7.2)), (p(16.2), p(9.5))], fill=GUN_HI, width=4)
    d.ellipse([p(15.2), p(8.5), p(17.2), p(10.5)], fill=GUN_HI, outline=INK, width=5)
    # Janelas de resfriamento do guarda-mão longo
    for sx in (28.5, 31.2, 33.9, 36.4):
        rect(d, sx, 6.6, sx + 1.8, 8.2, radius=3, fill=INK)
    # Bipé dobrado discreto sob o handguard
    rect(d, 34.0, 9.6, 39.5, 11.0, radius=4, fill=GUN_DARK, outline=INK, width=5)
    return finish_sprite(im, spec, seed=403)


def draw_weapon_grenade_launcher(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 8
    # Empunhadura traseira (grip em 11.5, 16.0)
    poly(d, [(10.2, 12.2), (14.0, 12.2), (12.4, 20.2), (8.8, 19.6)], GUN_DARK, width_px=ol)
    # Empunhadura frontal vertical integrada (foregrip em 32.5, 13.5)
    poly(d, [(30.8, 11.4), (34.4, 11.4), (33.8, 17.8), (30.4, 17.5)], GUN_DARK, width_px=ol)
    # Adaptador traseiro de coronha (stock em 4.5, 9.5)
    rect(d, 4.5, 7.0, 9.2, 12.0, radius=4, fill=GUN_DARK, outline=INK, width=ol)
    # Cano largo 40mm (muzzle em 43.0, 8.0)
    rect(d, 27.5, 5.2, 43.0, 11.2, radius=5, fill=GUN_MID, outline=INK, width=ol)
    rect(d, 28.5, 5.8, 42.0, 7.2, radius=2, fill=GUN_LIGHT)
    # Boca reforçada do cano + faixa âmbar de explosivo
    rect(d, 39.5, 4.7, 43.2, 11.7, radius=4, fill=GUN_DARK, outline=INK, width=ol)
    rect(d, 36.2, 5.4, 38.4, 11.0, radius=2, fill=AMBER_MID, outline=INK, width=5)
    # Armação superior ligando traseira ao cano + trilho óptico (optic em 21.0, 4.0)
    rect(d, 8.4, 4.6, 29.0, 8.2, radius=5, fill=GUN_DARK, outline=INK, width=ol)
    rect(d, 13.0, 3.6, 27.5, 4.8, radius=3, fill=GUN_LIGHT, outline=INK, width=5)
    # Grande tambor rotativo de 6 tiros 40mm (centro em x=21.5, y=12.0)
    rect(d, 15.2, 6.8, 28.4, 17.6, radius=10, fill=OLIVE_MID, outline=INK, width=ol)
    rect(d, 16.2, 7.6, 27.4, 9.4, radius=4, fill=OLIVE_LIGHT)
    # Ranhuras horizontais dos cilindros do tambor
    for cy in (10.2, 13.0, 15.6):
        d.line([(p(16.0), p(cy)), (p(27.6), p(cy))], fill=INK, width=7)
    # Faixa de alerta âmbar no tambor
    rect(d, 24.6, 7.2, 26.8, 17.2, radius=2, fill=AMBER_MID, outline=INK, width=5)
    # Bloco traseiro do gatilho
    rect(d, 8.4, 8.2, 15.4, 13.4, radius=4, fill=GUN_MID, outline=INK, width=ol)
    rivet(d, 11.0, 10.6, 0.5)
    return finish_sprite(im, spec, seed=404)


# ---------------------------------------------------------------------------
# 2. MODS DE CORONHA (encaixe no lado DIREITO) + BREACH CHARGE
# ---------------------------------------------------------------------------
def draw_mod_stock_light(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 8
    # Soleira fina esquerda
    rect(d, 0.8, 1.4, 3.4, 8.6, radius=5, fill=GUN_DARK, outline=INK, width=ol)
    # Barra superior e diagonal esqueletizada
    d.line([(p(3.0), p(2.4)), (p(12.2), p(3.8))], fill=INK, width=18)
    d.line([(p(3.0), p(2.4)), (p(12.2), p(3.8))], fill=GUN_LIGHT, width=7)
    d.line([(p(3.0), p(7.6)), (p(12.2), p(5.6))], fill=INK, width=16)
    d.line([(p(3.0), p(7.6)), (p(12.2), p(5.6))], fill=GUN_MID, width=6)
    # Colar de acoplamento no socket (x=13.5, y=4.5)
    rect(d, 10.6, 2.6, 13.8, 6.6, radius=4, fill=GUN_MID, outline=INK, width=ol)
    rivet(d, 12.2, 4.6, 0.45)
    return finish_sprite(im, spec, seed=405)


def draw_mod_stock_heavy(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 8
    # Corpo maciço de precisão com apoio de bochecha elevado
    poly(
        d,
        [(1.2, 1.8), (13.2, 3.0), (15.6, 3.0), (15.6, 7.4), (12.0, 7.6), (4.2, 10.8), (1.2, 10.6)],
        OLIVE_MID,
        width_px=ol,
    )
    # Apoio de bochecha superior destacado
    rect(d, 3.4, 1.4, 10.6, 4.0, radius=6, fill=GUN_MID, outline=INK, width=7)
    rect(d, 4.2, 1.9, 9.8, 2.7, radius=3, fill=GUN_HI)
    # Soleira grossa de borracha amortecedora (esquerda)
    rect(d, 0.6, 1.6, 3.0, 10.8, radius=5, fill=GUN_DARK, outline=INK, width=ol)
    # Roda de ajuste tático + recorte interno
    rect(d, 4.8, 6.2, 9.2, 8.6, radius=5, fill=INK)
    d.ellipse([p(9.6), p(5.8), p(12.0), p(8.2)], fill=AMBER_MID, outline=INK, width=6)
    # Colar de acoplamento direito (x=15.5, y=5.0)
    rect(d, 13.0, 2.8, 15.8, 7.4, radius=4, fill=GUN_DARK, outline=INK, width=ol)
    return finish_sprite(im, spec, seed=406)


def draw_fx_breach_charge(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 8
    # Fio/detonador superior curvado
    d.arc([p(4.0), p(0.8), p(12.0), p(6.0)], start=180, end=360, fill=INK, width=10)
    d.arc([p(4.0), p(0.8), p(12.0), p(6.0)], start=180, end=360, fill=AMBER_MID, width=4)
    # Bloco duplo de C4 industrial
    rect(d, 2.0, 3.0, 14.0, 16.5, radius=10, fill=TAN_MID, outline=INK, width=ol)
    rect(d, 2.8, 3.8, 13.2, 6.0, radius=4, fill=TAN_LIGHT)
    # Cintas pretas + faixa de alerta âmbar
    rect(d, 2.0, 6.2, 14.0, 8.2, radius=2, fill=GUN_DARK, outline=INK, width=6)
    rect(d, 2.0, 12.2, 14.0, 14.2, radius=2, fill=GUN_DARK, outline=INK, width=6)
    rect(d, 2.4, 8.6, 13.6, 11.8, radius=3, fill=AMBER_MID, outline=INK, width=6)
    # Módulo detonador central com LED vermelho armado
    rect(d, 5.4, 5.2, 10.6, 12.6, radius=6, fill=GUN_MID, outline=INK, width=7)
    d.ellipse([p(6.8), p(6.8), p(9.2), p(9.2)], fill=RED_MID, outline=INK, width=5)
    d.ellipse([p(7.4), p(7.4), p(8.4), p(8.4)], fill=RED_HOT)
    rect(d, 6.6, 10.2, 9.4, 11.4, radius=2, fill=CYAN_MID)
    return finish_sprite(im, spec, seed=407)


# ---------------------------------------------------------------------------
# 3. 12 ÍCONES UI HD 3x (32x32 lógico -> 96x96 HD 3x)
# ---------------------------------------------------------------------------
def draw_cartridge(
    d: ImageDraw.ImageDraw,
    cx: float,
    y_top: float,
    y_bot: float,
    w: float,
    casing_col,
    tip_col,
    band_col=None,
) -> None:
    ol = 10
    shoulder_y = y_top + (y_bot - y_top) * 0.34
    # Projétil pontudo (ogiva)
    poly(
        d,
        [(cx, y_top), (cx + w * 0.38, shoulder_y), (cx - w * 0.38, shoulder_y)],
        tip_col,
        width_px=ol,
    )
    # Estojo
    rect(d, cx - w * 0.5, shoulder_y, cx + w * 0.5, y_bot, radius=6, fill=casing_col, outline=INK, width=ol)
    # Brilho vertical do estojo
    d.line([(p(cx - w * 0.2), p(shoulder_y + 1.2)), (p(cx - w * 0.2), p(y_bot - 1.4))], fill=BRASS_HI, width=6)
    if band_col is not None:
        rect(d, cx - w * 0.5, shoulder_y + 2.2, cx + w * 0.5, shoulder_y + 4.4, radius=2, fill=band_col, outline=INK, width=6)
    # Culote base
    rect(d, cx - w * 0.54, y_bot - 1.8, cx + w * 0.54, y_bot, radius=3, fill=GUN_DARK, outline=INK, width=7)


def draw_icon_ammo_556(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    # Pente / 3 cartuchos 5.56mm inclinados levemente + base stripper clip
    for cx, y_off in [(9.5, 1.5), (16.0, 0.0), (22.5, 1.5)]:
        draw_cartridge(d, cx, 4.0 + y_off, 27.0 + y_off * 0.4, 5.2, BRASS_MID, RUST_MID, OLIVE_MID)
    # Clipe de aço embaixo segurando os 3
    rect(d, 5.5, 22.8, 26.5, 28.0, radius=8, fill=OLIVE_DARK, outline=INK, width=10)
    rect(d, 7.0, 24.4, 25.0, 26.2, radius=3, fill=OLIVE_LIGHT)
    return finish_sprite(im, spec, seed=501)


def draw_icon_ammo_762(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    # 2 cartuchos pesados longos 7.62 sniper com ponta cobre-vermelho perfurante
    draw_cartridge(d, 11.5, 3.0, 28.5, 6.8, BRASS_DARK, RED_MID, GUN_DARK)
    draw_cartridge(d, 20.5, 3.0, 28.5, 6.8, BRASS_MID, RED_MID, GUN_DARK)
    # Faixa de munição de precisão
    rect(d, 6.5, 23.0, 25.5, 27.6, radius=6, fill=RUST_DARK, outline=INK, width=10)
    rect(d, 8.2, 24.6, 23.8, 26.0, radius=3, fill=AMBER_MID)
    return finish_sprite(im, spec, seed=502)


def draw_icon_ammo_40mm(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 12
    # 2 granadas 40mm grossas com ogiva arredondada âmbar-ouro
    for cx, y0 in [(11.5, 5.0), (21.0, 7.0)]:
        # Ogiva redonda explosiva
        d.ellipse([p(cx - 4.6), p(y0), p(cx + 4.6), p(y0 + 11.0)], fill=AMBER_MID, outline=INK, width=ol)
        d.ellipse([p(cx - 2.6), p(y0 + 1.8), p(cx + 0.6), p(y0 + 5.6)], fill=AMBER_HOT)
        # Corpo/estojo robusto verde-aço
        rect(d, cx - 4.8, y0 + 6.5, cx + 4.8, y0 + 19.5, radius=8, fill=OLIVE_DARK, outline=INK, width=ol)
        rect(d, cx - 4.8, y0 + 8.5, cx + 4.8, y0 + 11.0, radius=2, fill=AMBER_DARK, outline=INK, width=7)
        # Base metálica canelada
        rect(d, cx - 5.2, y0 + 16.5, cx + 5.2, y0 + 20.2, radius=5, fill=BRASS_MID, outline=INK, width=ol)
    return finish_sprite(im, spec, seed=503)


def draw_icon_breach_charge(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 12
    # Cabo de detonador no topo
    d.arc([p(8.5), p(2.2), p(23.5), p(11.0)], start=180, end=360, fill=INK, width=14)
    d.arc([p(8.5), p(2.2), p(23.5), p(11.0)], start=180, end=360, fill=AMBER_MID, width=6)
    # Pacote C4
    rect(d, 5.5, 6.0, 26.5, 28.5, radius=16, fill=TAN_MID, outline=INK, width=ol)
    rect(d, 7.0, 7.5, 25.0, 11.0, radius=6, fill=TAN_LIGHT)
    # Alças/cintas
    rect(d, 5.5, 11.0, 26.5, 14.5, radius=3, fill=GUN_DARK, outline=INK, width=9)
    rect(d, 5.5, 21.5, 26.5, 25.0, radius=3, fill=GUN_DARK, outline=INK, width=9)
    # Faixa hazard âmbar
    rect(d, 6.2, 15.0, 25.8, 21.0, radius=3, fill=AMBER_MID, outline=INK, width=8)
    # Caixa detonadora com LED vermelho + display ciano
    rect(d, 10.8, 9.2, 21.2, 22.8, radius=10, fill=GUN_MID, outline=INK, width=10)
    d.ellipse([p(13.2), p(11.6), p(18.8), p(17.2)], fill=RED_MID, outline=INK, width=8)
    d.ellipse([p(14.6), p(12.8), p(16.6), p(14.8)], fill=RED_HOT)
    rect(d, 13.0, 18.4, 19.0, 20.6, radius=4, fill=CYAN_MID, outline=INK, width=5)
    return finish_sprite(im, spec, seed=504)


def draw_icon_armor_light(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 12
    # Colete leve / chest rig enxuto (silhueta mais esguia e alças visíveis)
    # Alças dos ombros
    rect(d, 8.2, 4.0, 12.6, 13.0, radius=8, fill=OLIVE_DARK, outline=INK, width=ol)
    rect(d, 19.4, 4.0, 23.8, 13.0, radius=8, fill=OLIVE_DARK, outline=INK, width=ol)
    # Painel frontal compacto (kevlar cinza-oliva)
    poly(
        d,
        [(8.0, 10.2), (12.8, 10.2), (14.0, 12.2), (18.0, 12.2), (19.2, 10.2), (24.0, 10.2), (25.5, 26.5), (6.5, 26.5)],
        OLIVE_MID,
        width_px=ol,
    )
    rect(d, 9.5, 13.0, 22.5, 18.5, radius=8, fill=OLIVE_LIGHT, outline=INK, width=8)
    # 3 bolsos leves embaixo + fivelas ciano sutis
    for px0 in (8.2, 13.6, 19.0):
        rect(d, px0, 19.6, px0 + 4.8, 25.4, radius=6, fill=GUN_MID, outline=INK, width=8)
    rect(d, 9.0, 7.5, 11.8, 9.5, radius=4, fill=CYAN_MID, outline=INK, width=5)
    rect(d, 20.2, 7.5, 23.0, 9.5, radius=4, fill=CYAN_MID, outline=INK, width=5)
    return finish_sprite(im, spec, seed=505)


def draw_icon_armor_heavy(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 12
    # Armadura Pesada Juggernaut: ombreiras largas + gola blindada + placas cerâmicas
    # Ombreiras blindadas laterais
    rect(d, 2.5, 6.2, 9.5, 17.5, radius=12, fill=GUN_DARK, outline=INK, width=ol)
    rect(d, 22.5, 6.2, 29.5, 17.5, radius=12, fill=GUN_DARK, outline=INK, width=ol)
    # Gola balística alta
    rect(d, 10.0, 3.2, 22.0, 9.8, radius=10, fill=GUN_MID, outline=INK, width=ol)
    # Tronco blindado largo
    poly(
        d,
        [(6.0, 7.2), (26.0, 7.2), (27.2, 27.8), (21.5, 29.2), (10.5, 29.2), (4.8, 27.8)],
        GUN_MID,
        width_px=ol,
    )
    # Placa cerâmica peitoral angulada com destaque metálico
    poly(
        d,
        [(9.0, 9.8), (23.0, 9.8), (24.0, 18.5), (16.0, 20.8), (8.0, 18.5)],
        GUN_LIGHT,
        width_px=10,
    )
    # Faixa de alerta âmbar de blindagem pesada
    rect(d, 10.0, 13.0, 22.0, 15.6, radius=4, fill=AMBER_MID, outline=INK, width=7)
    # Protetor abdominal inferior
    rect(d, 9.5, 21.6, 22.5, 27.6, radius=8, fill=GUN_DARK, outline=INK, width=9)
    rivet(d, 8.2, 10.6, 0.6)
    rivet(d, 23.8, 10.6, 0.6)
    rivet(d, 11.2, 24.6, 0.6)
    rivet(d, 20.8, 24.6, 0.6)
    return finish_sprite(im, spec, seed=506)


def draw_icon_belt(spec: SpriteSpec, tier: int) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 12
    # Faixa principal horizontal do cinto
    band_col = OLIVE_MID if tier == 2 else TAN_DARK
    pouch_col = GUN_MID if tier == 2 else OLIVE_DARK
    accent_col = CYAN_MID if tier == 2 else AMBER_MID
    rect(d, 2.5, 11.5, 29.5, 20.5, radius=10, fill=band_col, outline=INK, width=ol)
    # Bolsos táticos distribuídos (T2: 4 compactos; T3: 4 robustos + bolster inferior)
    pouch_xs = [4.0, 9.6, 17.6, 23.2] if tier == 2 else [3.4, 9.2, 17.8, 23.6]
    for px0 in pouch_xs:
        h_extra = 2.0 if tier == 3 else 0.0
        rect(d, px0, 9.0 - h_extra * 0.3, px0 + 4.8, 22.8 + h_extra, radius=7, fill=pouch_col, outline=INK, width=10)
        rect(d, px0 + 0.7, 10.6, px0 + 4.1, 13.2, radius=3, fill=GUN_LIGHT)
    # Fivela tática central
    rect(d, 13.0, 10.4, 19.0, 21.6, radius=8, fill=GUN_DARK, outline=INK, width=11)
    rect(d, 14.5, 12.6, 17.5, 19.4, radius=4, fill=accent_col, outline=INK, width=6)
    if tier == 3:
        # Cinto T3 tem suspensório / reforço superior
        d.line([(p(8.5), p(9.0)), (p(11.5), p(4.8)), (p(20.5), p(4.8)), (p(23.5), p(9.0))], fill=INK, width=14)
        d.line([(p(8.5), p(9.0)), (p(11.5), p(4.8)), (p(20.5), p(4.8)), (p(23.5), p(9.0))], fill=TAN_MID, width=5)
    return finish_sprite(im, spec, seed=506 + tier)


def draw_icon_backpack_small(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 12
    # Alça superior
    d.arc([p(12.2), p(3.2), p(19.8), p(9.2)], start=180, end=360, fill=INK, width=14)
    # Corpo compacto estreito (daypack T1)
    rect(d, 7.6, 6.8, 24.4, 27.6, radius=24, fill=OLIVE_MID, outline=INK, width=ol)
    rect(d, 9.2, 8.2, 22.8, 13.8, radius=14, fill=OLIVE_LIGHT, outline=INK, width=9)
    # Bolso frontal único + fivela
    rect(d, 9.8, 16.5, 22.2, 25.4, radius=10, fill=OLIVE_DARK, outline=INK, width=9)
    rect(d, 14.5, 13.0, 17.5, 17.2, radius=4, fill=GUN_HI, outline=INK, width=7)
    return finish_sprite(im, spec, seed=509)


def draw_icon_backpack_large(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 12
    # Rolo de equipamento no topo (mochila pesada T3 de expedição!)
    rect(d, 6.2, 2.8, 25.8, 8.6, radius=14, fill=TAN_MID, outline=INK, width=ol)
    rect(d, 9.5, 2.8, 12.2, 8.8, radius=3, fill=GUN_DARK, outline=INK, width=7)
    rect(d, 19.8, 2.8, 22.5, 8.8, radius=3, fill=GUN_DARK, outline=INK, width=7)
    # Bolsos laterais volumosos
    rect(d, 2.8, 13.0, 7.6, 26.8, radius=10, fill=OLIVE_DARK, outline=INK, width=10)
    rect(d, 24.4, 13.0, 29.2, 26.8, radius=10, fill=OLIVE_DARK, outline=INK, width=10)
    # Corpo principal largo e alto
    rect(d, 6.2, 7.8, 25.8, 29.2, radius=16, fill=OLIVE_MID, outline=INK, width=ol)
    # Aba superior reforçada com fechos âmbar
    rect(d, 6.8, 8.2, 25.2, 15.0, radius=12, fill=OLIVE_LIGHT, outline=INK, width=10)
    rect(d, 9.4, 13.4, 12.6, 18.0, radius=4, fill=AMBER_MID, outline=INK, width=7)
    rect(d, 19.4, 13.4, 22.6, 18.0, radius=4, fill=AMBER_MID, outline=INK, width=7)
    # Bolso inferior grande + tiras MOLLE
    rect(d, 8.6, 19.2, 23.4, 27.6, radius=10, fill=GUN_MID, outline=INK, width=9)
    d.line([(p(10.0), p(22.4)), (p(22.0), p(22.4))], fill=INK, width=7)
    d.line([(p(10.0), p(25.0)), (p(22.0), p(25.0))], fill=INK, width=7)
    return finish_sprite(im, spec, seed=510)


def draw_icon_helmet_tactical(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 12
    # Cúpula do capacete tático FAST/balístico (perfil lateral-3/4 apontando para direita)
    d.chord([p(4.0), p(4.5), p(28.0), p(29.0)], start=180, end=360, fill=OLIVE_MID, outline=INK, width=ol)
    poly(
        d,
        [(4.2, 16.5), (27.8, 16.5), (26.5, 22.2), (18.5, 22.2), (14.5, 26.0), (5.6, 25.2)],
        OLIVE_MID,
        width_px=ol,
    )
    # Highlight suave no topo do capacete
    d.arc([p(7.0), p(7.0), p(24.5), p(22.0)], start=200, end=325, fill=OLIVE_LIGHT, width=14)
    # Trilho lateral ARC + tira do queixo
    rect(d, 10.5, 16.2, 20.5, 19.8, radius=6, fill=GUN_DARK, outline=INK, width=8)
    d.line([(p(12.0), p(23.5)), (p(18.5), p(28.0)), (p(23.0), p(22.0))], fill=INK, width=12)
    d.line([(p(12.0), p(23.5)), (p(18.5), p(28.0)), (p(23.0), p(22.0))], fill=GUN_MID, width=5)
    # Suporte NVG frontal + lente tática ciano
    rect(d, 23.0, 9.8, 28.8, 15.8, radius=8, fill=GUN_MID, outline=INK, width=10)
    d.ellipse([p(24.4), p(11.2), p(27.8), p(14.6)], fill=CYAN_MID, outline=INK, width=6)
    d.ellipse([p(25.2), p(11.8), p(26.4), p(13.0)], fill=CYAN_HOT)
    return finish_sprite(im, spec, seed=511)


def draw_icon_gas_mask(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 12
    # Filtros laterais cilíndricos (esquerda e direita)
    rect(d, 2.8, 17.5, 9.2, 25.5, radius=10, fill=OLIVE_DARK, outline=INK, width=ol)
    rect(d, 22.8, 17.5, 29.2, 25.5, radius=10, fill=OLIVE_DARK, outline=INK, width=ol)
    rect(d, 3.6, 20.4, 8.4, 22.6, radius=3, fill=AMBER_MID, outline=INK, width=5)
    rect(d, 23.6, 20.4, 28.4, 22.6, radius=3, fill=AMBER_MID, outline=INK, width=5)
    # Corpo principal da máscara de borracha escura
    poly(
        d,
        [(7.8, 7.0), (16.0, 4.4), (24.2, 7.0), (26.2, 18.2), (21.0, 27.6), (11.0, 27.6), (5.8, 18.2)],
        GUN_DARK,
        width_px=ol,
    )
    # Duas lentes redondas com aro de aço e vidro âmbar/verde-frio
    for lx in (11.2, 20.8):
        d.ellipse([p(lx - 4.3), p(9.2), p(lx + 4.3), p(17.8)], fill=GUN_LIGHT, outline=INK, width=10)
        d.ellipse([p(lx - 3.0), p(10.5), p(lx + 3.0), p(16.5)], fill=CYAN_DARK, outline=INK, width=7)
        d.ellipse([p(lx - 2.3), p(11.2), p(lx + 2.3), p(15.8)], fill=CYAN_MID)
        d.ellipse([p(lx - 1.6), p(11.7), p(lx - 0.1), p(13.2)], fill=CYAN_HOT)
    # Válvula central (focinho do respirador)
    d.ellipse([p(12.2), p(18.4), p(19.8), p(26.0)], fill=GUN_MID, outline=INK, width=10)
    for vy in (20.8, 22.4, 24.0):
        d.line([(p(13.8), p(vy)), (p(18.2), p(vy))], fill=INK, width=6)
    return finish_sprite(im, spec, seed=512)


DRAWERS = {
    "weapon_carbine": draw_weapon_carbine,
    "weapon_rifle": draw_weapon_rifle,
    "weapon_sniper": draw_weapon_sniper,
    "weapon_grenade_launcher": draw_weapon_grenade_launcher,
    "mod_stock_light": draw_mod_stock_light,
    "mod_stock_heavy": draw_mod_stock_heavy,
    "fx_breach_charge": draw_fx_breach_charge,
    "icon_ammo_556": draw_icon_ammo_556,
    "icon_ammo_762": draw_icon_ammo_762,
    "icon_ammo_40mm": draw_icon_ammo_40mm,
    "icon_breach_charge": draw_icon_breach_charge,
    "icon_armor_light": draw_icon_armor_light,
    "icon_armor_heavy": draw_icon_armor_heavy,
    "icon_belt_t2": lambda s: draw_icon_belt(s, 2),
    "icon_belt_t3": lambda s: draw_icon_belt(s, 3),
    "icon_backpack_small": draw_icon_backpack_small,
    "icon_backpack_large": draw_icon_backpack_large,
    "icon_helmet_tactical": draw_icon_helmet_tactical,
    "icon_gas_mask": draw_icon_gas_mask,
}


def generate_all() -> dict[str, Image.Image]:
    images: dict[str, Image.Image] = {}
    for spec in ALL_SPECS:
        im = DRAWERS[spec.key](spec)
        out_path = STAGED_DIR / spec.rel_path
        out_path.parent.mkdir(parents=True, exist_ok=True)
        im.save(out_path, format="PNG", optimize=True)
        images[spec.key] = im
        print(f"  [OK] {spec.key:26s} -> {spec.rel_path:36s} HD {im.width}x{im.height}")
    return images


def verify_qa(images: dict[str, Image.Image]) -> None:
    errors: list[str] = []
    for spec in ALL_SPECS:
        im = images[spec.key]
        if im.mode != "RGBA":
            errors.append(f"{spec.key}: modo {im.mode} != RGBA")
        if im.size != (spec.hd_w, spec.hd_h):
            errors.append(f"{spec.key}: tamanho {im.size} != ({spec.hd_w}, {spec.hd_h})")
        alpha = im.getchannel("A")
        if alpha.getbbox() is None:
            errors.append(f"{spec.key}: sprite vazio")
    if errors:
        raise RuntimeError("FALHA QA:\n- " + "\n- ".join(errors))
    print(f"[QA PASS] Todos os {len(ALL_SPECS)} PNGs HD 3x da Onda P2-A aprovados.")


def build_qa_sheet(images: dict[str, Image.Image]) -> Path:
    QA_DIR.mkdir(parents=True, exist_ok=True)
    # Parte superior: 4 armas com marcadores de sockets + preview acoplando mod_stock_heavy!
    # Parte inferior: 3 mods/prop + 12 ícones UI (grade 5x3)
    W = 1140
    H = 980
    canvas = Image.new("RGBA", (W, H), (11, 15, 14, 255))
    draw = ImageDraw.Draw(canvas)
    draw.text(
        (20, 14),
        "QA ONDA P2-A (VETORIAL HD 3x PROVISORIO | 4 ARMAS + SOCKETS + 2 CORONHAS + C4 + 12 ICONES UI)",
        fill=(210, 232, 220, 255),
    )

    SOCKET_COLORS = {
        "grip": (45, 212, 191, 255),
        "foregrip": (96, 165, 250, 255),
        "stock": (245, 158, 11, 255),
        "muzzle": (248, 113, 113, 255),
        "optic": (167, 139, 250, 255),
        "magazine": (74, 222, 128, 255),
    }

    # 4 armas com preview de coronha encaixada + pontos de socket
    stock_im = images["mod_stock_heavy"]
    stock_spec = MOD_AND_PROP_SPECS[1]
    for idx, spec in enumerate(WEAPON_SPECS):
        r, c = divmod(idx, 2)
        x0 = 20 + c * 555
        y0 = 46 + r * 165
        bw, bh = 540, 132
        bg = draw_checkerboard(bw, bh, tile=10)
        bdraw = ImageDraw.Draw(bg)
        bdraw.rectangle([bw // 2, 0, bw, bh], fill=(17, 23, 21, 255))
        canvas.paste(bg, (x0, y0))
        draw.rectangle([x0, y0, x0 + bw, y0 + bh], outline=(62, 82, 74, 255))

        im = images[spec.key]
        scale = 1.6  # preview limpo
        pw, ph = int(round(im.width * scale)), int(round(im.height * scale))
        prev = im.resize((pw, ph), Image.Resampling.BICUBIC)
        ox = x0 + (bw - pw) // 2 + 24
        oy = y0 + (bh - ph) // 2

        # Desenha preview do mod_stock_heavy acoplado no socket 'stock'
        sp = spec.sockets["stock"]
        ms = stock_spec.sockets["stock"]
        sw, sh = int(round(stock_im.width * scale)), int(round(stock_im.height * scale))
        sprev = stock_im.resize((sw, sh), Image.Resampling.BICUBIC)
        sx = int(round(ox + sp["x"] * PIXEL_DENSITY * scale - ms["x"] * PIXEL_DENSITY * scale))
        sy = int(round(oy + sp["y"] * PIXEL_DENSITY * scale - ms["y"] * PIXEL_DENSITY * scale))
        canvas.paste(sprev, (sx, sy), sprev)
        canvas.paste(prev, (ox, oy), prev)

        # Desenha marcadores de socket sobre a arma
        for sname, pt in spec.sockets.items():
            if sname not in SOCKET_COLORS:
                continue
            px_s = int(round(ox + pt["x"] * PIXEL_DENSITY * scale))
            py_s = int(round(oy + pt["y"] * PIXEL_DENSITY * scale))
            col = SOCKET_COLORS[sname]
            draw.ellipse([px_s - 4, py_s - 4, px_s + 4, py_s + 4], fill=col, outline=(10, 12, 12, 255))

        draw.text(
            (x0 + 4, y0 + bh + 4),
            f"{spec.key} ({spec.logical_w}x{spec.logical_h} -> {im.width}x{im.height}) + preview stock acoplado",
            fill=(206, 228, 218, 255),
        )

    # Legenda sockets
    draw.text(
        (20, 382),
        "SOCKETS: ciano=grip | azul=foregrip | ambar=stock | vermelho=muzzle | roxo=optic | verde=magazine",
        fill=(140, 174, 158, 255),
    )

    # Grade 5x3 para os outros 15 sprites (2 stocks + C4 + 12 ícones UI)
    rest = MOD_AND_PROP_SPECS + UI_ICON_SPECS
    cols = 5
    cell_w, cell_h = 220, 186
    base_y = 408
    for idx, spec in enumerate(rest):
        r, c = divmod(idx, cols)
        x0 = 20 + c * cell_w
        y0 = base_y + r * cell_h
        bw, bh = cell_w - 12, cell_h - 36
        bg = draw_checkerboard(bw, bh, tile=10)
        bdraw = ImageDraw.Draw(bg)
        bdraw.rectangle([bw // 2, 0, bw, bh], fill=(17, 23, 21, 255))
        canvas.paste(bg, (x0, y0))
        draw.rectangle([x0, y0, x0 + bw, y0 + bh], outline=(62, 82, 74, 255))

        im = images[spec.key]
        scale = min((bw - 24) / im.width, (bh - 24) / im.height, 2.0)
        pw = max(1, int(round(im.width * scale)))
        ph = max(1, int(round(im.height * scale)))
        prev = im.resize((pw, ph), Image.Resampling.BICUBIC)
        ox = x0 + (bw - pw) // 2
        oy = y0 + (bh - ph) // 2
        canvas.paste(prev, (ox, oy), prev)

        draw.text((x0 + 2, y0 + bh + 4), spec.key[:26], fill=(210, 228, 218, 255))
        draw.text(
            (x0 + 2, y0 + bh + 18),
            f"{spec.logical_w}x{spec.logical_h} -> {im.width}x{im.height}",
            fill=(132, 160, 148, 255),
        )

    out_qa = QA_DIR / "contact_sheet_p2a_vector.png"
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

    print(f"[PUBLISH OK] {len(ALL_SPECS)} assets da Onda P2-A publicados. Total no catálogo: {len(assets)}.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Gera Lote P2-A vetorial HD 3x.")
    parser.add_argument("--publish", action="store_true", help="Publica em public/assets e asset_catalog.json.")
    args = parser.parse_args()

    images = generate_all()
    verify_qa(images)
    build_qa_sheet(images)
    if args.publish:
        publish_to_public()


if __name__ == "__main__":
    main()
