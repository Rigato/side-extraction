#!/usr/bin/env python3
"""Gerador Vetorial/Procedural HD 3x do Lote P3 (Base 2D, NPCs, Talentos e Arena).

Gera 24 novos PNGs HD 3x (pixelDensity: 3) no estilo "Noir Industrial Recortado":
  - Base 2D Tiles & Fundo (4): tile_base_floor, tile_base_wall, tile_base_platform, bg_base_bunker
  - 6 Estações Temáticas (6): prop_base_elevator, prop_base_weapon_rack, prop_base_med_cabinet,
      prop_base_ammo_crate, prop_base_workbench, prop_base_pet_station
  - 4 NPCs Físicos da Base (4): npc_trader_idle, npc_mechanic_idle, npc_medic_idle, npc_pet_handler_idle
  - 3 Retratos Hero UI (3): ui_portrait_mechanic, ui_portrait_medic, ui_portrait_pet_handler
  - 5 Ícones UI (5): icon_skill_combat, icon_skill_logistics, icon_skill_survival,
      icon_quick_stack, icon_arena_pass
  - Arena / Ondas (2): prop_arena_gate, bg_arena_pit

Todos marcados com a tag "ai-upgrade-pending" para futura substituição opcional
via Nano Banana após reset da cota semanal.

Uso:
  python3 scripts/assets/generate_p3_vector_assets.py           # STAGING + QA (não toca em public/assets)
  python3 scripts/assets/generate_p3_vector_assets.py --publish # publica em public/assets + asset_catalog.json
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
BATCH_DIR = REPO_ROOT / "art-raw" / "chibi" / "p3-vector"
STAGED_DIR = BATCH_DIR / "staged"
QA_DIR = BATCH_DIR / "qa"
PUB_ASSETS = REPO_ROOT / "public" / "assets"
CATALOG_PATH = PUB_ASSETS / "asset_catalog.json"

# ---------------------------------------------------------------------------
# Paleta Noir Industrial — Base Acolhedora (âmbar quente) + Arena (carmesim)
# ---------------------------------------------------------------------------
INK = (14, 18, 17, 255)
INK_SOFT = (26, 31, 29, 255)

BASE_DARK = (34, 38, 35, 255)
BASE_MID = (52, 58, 53, 255)
BASE_LIGHT = (76, 84, 76, 255)
BASE_WARM = (94, 84, 66, 255)
WOOD_DARK = (74, 52, 36, 255)
WOOD_MID = (106, 76, 50, 255)
WOOD_HI = (138, 102, 68, 255)

STEEL_DARK = (38, 45, 45, 255)
STEEL_MID = (62, 72, 71, 255)
STEEL_LIGHT = (94, 106, 102, 255)
STEEL_HI = (128, 140, 136, 255)

OLIVE_DARK = (46, 54, 42, 255)
OLIVE_MID = (72, 84, 65, 255)
OLIVE_LIGHT = (102, 114, 92, 255)

RUST_DARK = (92, 44, 28, 255)
RUST_MID = (138, 66, 38, 255)
RUST_HI = (176, 92, 52, 255)

MED_DARK = (122, 128, 122, 255)
MED_WHITE = (178, 184, 174, 255)
MED_HI = (212, 218, 208, 255)

AMBER_DARK = (158, 86, 22, 255)
AMBER_MID = (245, 158, 11, 255)
AMBER_HOT = (254, 240, 138, 255)

CYAN_DARK = (20, 104, 100, 255)
CYAN_MID = (45, 212, 191, 255)
CYAN_HOT = (192, 254, 246, 255)

RED_DARK = (132, 26, 26, 255)
RED_MID = (224, 56, 52, 255)
RED_HOT = (255, 168, 158, 255)

# ---------------------------------------------------------------------------
# Specs dos 24 Assets do P3
# ---------------------------------------------------------------------------
BASE_ARCH_SPECS: list[SpriteSpec] = [
    SpriteSpec("tile_base_floor", "world/tiles", "world/tiles/base_floor.png", 48, 48, "center", 0, {"x": 0, "y": 0}, {}, {"shape": "rect", "color": "#3d443e", "label": "BASE FLR"}, ["world", "tile", "base", "ai-upgrade-pending"]),
    SpriteSpec("tile_base_wall", "world/tiles", "world/tiles/base_wall.png", 48, 48, "center", 0, {"x": 0, "y": 0}, {}, {"shape": "rect", "color": "#2f3530", "label": "BASE WALL"}, ["world", "tile", "base", "ai-upgrade-pending"]),
    SpriteSpec("tile_base_platform", "world/tiles", "world/tiles/base_platform.png", 48, 48, "center", 0, {"x": 0, "y": 0}, {}, {"shape": "rect", "color": "#6a4c32", "label": "BASE PLAT"}, ["world", "tile", "platform", "base", "ai-upgrade-pending"]),
    SpriteSpec("bg_base_bunker", "world/props", "world/props/bg_base_bunker.png", 216, 96, "bottom", 0, {"x": 108, "y": 96}, {}, {"shape": "rect", "color": "#262b27", "label": "BG BASE"}, ["world", "background", "parallax", "base", "ai-upgrade-pending"]),
]

STATION_SPECS: list[SpriteSpec] = [
    SpriteSpec("prop_base_elevator", "world/props", "world/props/base_elevator.png", 56, 68, "bottom", 0, {"x": 28, "y": 68}, {}, {"shape": "rect", "color": "#4b5554", "label": "ELEVATOR"}, ["world", "prop", "base", "interactive", "emissive", "ai-upgrade-pending"]),
    SpriteSpec("prop_base_weapon_rack", "world/props", "world/props/base_weapon_rack.png", 44, 48, "bottom", 0, {"x": 22, "y": 48}, {}, {"shape": "rect", "color": "#485249", "label": "RACK"}, ["world", "prop", "base", "interactive", "ai-upgrade-pending"]),
    SpriteSpec("prop_base_med_cabinet", "world/props", "world/props/base_med_cabinet.png", 36, 48, "bottom", 0, {"x": 18, "y": 48}, {}, {"shape": "rect", "color": "#b2b8ae", "label": "MED CAB"}, ["world", "prop", "base", "interactive", "ai-upgrade-pending"]),
    SpriteSpec("prop_base_ammo_crate", "world/props", "world/props/base_ammo_crate.png", 40, 32, "bottom", 0, {"x": 20, "y": 32}, {}, {"shape": "rect", "color": "#4a5640", "label": "AMMO"}, ["world", "prop", "base", "interactive", "ai-upgrade-pending"]),
    SpriteSpec("prop_base_workbench", "world/props", "world/props/base_workbench.png", 52, 40, "bottom", 0, {"x": 26, "y": 40}, {}, {"shape": "rect", "color": "#6a4c32", "label": "BENCH"}, ["world", "prop", "base", "interactive", "emissive", "ai-upgrade-pending"]),
    SpriteSpec("prop_base_pet_station", "world/props", "world/props/base_pet_station.png", 40, 42, "bottom", 0, {"x": 20, "y": 42}, {}, {"shape": "rect", "color": "#2dd4bf", "label": "PET DOCK"}, ["world", "prop", "base", "interactive", "emissive", "ai-upgrade-pending"]),
]

NPC_WORLD_SPECS: list[SpriteSpec] = [
    SpriteSpec("npc_trader_idle", "characters", "characters/npcs/trader_idle.png", 36, 44, "bottom", 0, {"x": 18, "y": 44}, {"eye": {"x": 24, "y": 14.5}}, {"shape": "capsule", "color": "#8b6f47", "label": "TRADER"}, ["npc", "base", "trader", "ai-upgrade-pending"]),
    SpriteSpec("npc_mechanic_idle", "characters", "characters/npcs/mechanic_idle.png", 36, 44, "bottom", 0, {"x": 18, "y": 44}, {"eye": {"x": 24, "y": 14.5}}, {"shape": "capsule", "color": "#8a4628", "label": "MECH"}, ["npc", "base", "mechanic", "ai-upgrade-pending"]),
    SpriteSpec("npc_medic_idle", "characters", "characters/npcs/medic_idle.png", 36, 44, "bottom", 0, {"x": 18, "y": 44}, {"eye": {"x": 24, "y": 14.5}}, {"shape": "capsule", "color": "#b2b8ae", "label": "MEDIC"}, ["npc", "base", "medic", "ai-upgrade-pending"]),
    SpriteSpec("npc_pet_handler_idle", "characters", "characters/npcs/pet_handler_idle.png", 36, 44, "bottom", 0, {"x": 18, "y": 44}, {"eye": {"x": 24, "y": 14.5}}, {"shape": "capsule", "color": "#3d5e5c", "label": "DRONE OP"}, ["npc", "base", "pet-handler", "ai-upgrade-pending"]),
]

PORTRAIT_SPECS: list[SpriteSpec] = [
    SpriteSpec("ui_portrait_mechanic", "ui/icons", "ui/icons/portrait_mechanic.png", 96, 112, "bottom", 0, {"x": 48, "y": 112}, {}, {"shape": "capsule", "color": "#8a4628", "label": "MECHANIC"}, ["ui", "portrait", "npc", "ai-upgrade-pending"]),
    SpriteSpec("ui_portrait_medic", "ui/icons", "ui/icons/portrait_medic.png", 96, 112, "bottom", 0, {"x": 48, "y": 112}, {}, {"shape": "capsule", "color": "#b2b8ae", "label": "MEDIC"}, ["ui", "portrait", "npc", "ai-upgrade-pending"]),
    SpriteSpec("ui_portrait_pet_handler", "ui/icons", "ui/icons/portrait_pet_handler.png", 96, 112, "bottom", 0, {"x": 48, "y": 112}, {}, {"shape": "capsule", "color": "#3d5e5c", "label": "HANDLER"}, ["ui", "portrait", "npc", "ai-upgrade-pending"]),
]

ICON_SPECS: list[SpriteSpec] = [
    SpriteSpec("icon_skill_combat", "ui/icons", "ui/icons/icon_skill_combat.png", 32, 32, "center", 0, {"x": 16, "y": 16}, {}, {"shape": "circle", "color": "#e03834", "label": "COMBAT"}, ["ui", "icon", "skill", "ai-upgrade-pending"]),
    SpriteSpec("icon_skill_logistics", "ui/icons", "ui/icons/icon_skill_logistics.png", 32, 32, "center", 0, {"x": 16, "y": 16}, {}, {"shape": "rect", "color": "#2dd4bf", "label": "LOGIST"}, ["ui", "icon", "skill", "ai-upgrade-pending"]),
    SpriteSpec("icon_skill_survival", "ui/icons", "ui/icons/icon_skill_survival.png", 32, 32, "center", 0, {"x": 16, "y": 16}, {}, {"shape": "circle", "color": "#f59e0b", "label": "SURVIVE"}, ["ui", "icon", "skill", "ai-upgrade-pending"]),
    SpriteSpec("icon_quick_stack", "ui/icons", "ui/icons/icon_quick_stack.png", 32, 32, "center", 0, {"x": 16, "y": 16}, {}, {"shape": "rect", "color": "#2dd4bf", "label": "Q-STACK"}, ["ui", "icon", "base", "ai-upgrade-pending"]),
    SpriteSpec("icon_arena_pass", "ui/icons", "ui/icons/icon_arena_pass.png", 32, 32, "center", 0, {"x": 16, "y": 16}, {}, {"shape": "rect", "color": "#f59e0b", "label": "ARENA"}, ["ui", "icon", "arena", "consumable", "ai-upgrade-pending"]),
]

ARENA_SPECS: list[SpriteSpec] = [
    SpriteSpec("prop_arena_gate", "world/props", "world/props/arena_gate.png", 56, 64, "bottom", 0, {"x": 28, "y": 64}, {}, {"shape": "rect", "color": "#842020", "label": "ARENA"}, ["world", "prop", "arena", "interactive", "emissive", "ai-upgrade-pending"]),
    SpriteSpec("bg_arena_pit", "world/props", "world/props/bg_arena_pit.png", 216, 96, "bottom", 0, {"x": 108, "y": 96}, {}, {"shape": "rect", "color": "#221a1a", "label": "BG ARENA"}, ["world", "background", "parallax", "arena", "ai-upgrade-pending"]),
]

ALL_SPECS: list[SpriteSpec] = BASE_ARCH_SPECS + STATION_SPECS + NPC_WORLD_SPECS + PORTRAIT_SPECS + ICON_SPECS + ARENA_SPECS
OPAQUE_ALLOWED = {"tile_base_floor", "tile_base_wall", "bg_base_bunker", "bg_arena_pit"}

S = PIXEL_DENSITY * 2  # 6 px internos por 1 px lógico


def make_canvas(spec: SpriteSpec, bg=(0, 0, 0, 0)) -> tuple[Image.Image, ImageDraw.ImageDraw]:
    im = Image.new("RGBA", (spec.logical_w * S, spec.logical_h * S), bg)
    return im, ImageDraw.Draw(im)


def p(val: float) -> int:
    return int(round(val * S))


def rrect(d: ImageDraw.ImageDraw, x0: float, y0: float, x1: float, y1: float, radius: float = 1.0, **kw) -> None:
    d.rounded_rectangle([p(x0), p(y0), p(x1), p(y1)], radius=max(1, p(radius)), **kw)


def poly(d: ImageDraw.ImageDraw, pts: list[tuple[float, float]], fill, outline=INK, width_px: int = 5) -> None:
    spts = [(p(x), p(y)) for x, y in pts]
    d.polygon(spts, fill=fill)
    if outline is not None and width_px > 0:
        d.line(spts + [spts[0]], fill=outline, width=width_px, joint="curve")


def rivet(d: ImageDraw.ImageDraw, x: float, y: float, r_log: float = 0.65) -> None:
    cx, cy, r = p(x), p(y), max(2, int(round(r_log * S)))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=INK)
    r2 = max(1, int(round(r * 0.5)))
    d.ellipse([cx - r2, cy - r2, cx + r2, cy + r2], fill=STEEL_HI)


def finish(im: Image.Image, spec: SpriteSpec, seed: int, weather: int = 6, bleed: bool = True) -> Image.Image:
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
            if lum < 22 or lum > 215:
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
# 1. BASE 2D — TILES & BUNKER PARALLAX (4)
# ---------------------------------------------------------------------------
def draw_tile_base_floor(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec, bg=BASE_DARK)
    # Tampo reforçado limpo com friso âmbar acolhedor no topo
    d.rectangle([0, 0, p(48), p(10)], fill=BASE_LIGHT)
    d.rectangle([0, p(6.5), p(48), p(9.2)], fill=AMBER_DARK)
    d.line([(0, p(10)), (p(48), p(10))], fill=INK, width=6)
    d.rectangle([0, p(10.5), p(48), p(48)], fill=BASE_MID)
    # Placas organizadas de bunker
    for x in (0, 24):
        d.rectangle([p(x + 1), p(12), p(x + 23), p(46)], outline=BASE_DARK, width=4)
    for rx, ry in [(4, 15), (20, 15), (28, 15), (44, 15), (4, 43), (44, 43)]:
        rivet(d, rx, ry, 0.7)
    return finish(im, spec, seed=901, bleed=False)


def draw_tile_base_wall(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec, bg=BASE_DARK)
    # Painéis quentes acolhedores + conduítes de energia organizados
    d.rectangle([p(1), p(1), p(47), p(23)], fill=BASE_MID, outline=INK_SOFT, width=4)
    d.rectangle([p(1), p(25), p(47), p(47)], fill=(45, 50, 46, 255), outline=INK_SOFT, width=4)
    d.rectangle([p(3), p(3), p(45), p(7)], fill=BASE_LIGHT)
    # Conduíte cobre/âmbar horizontal limpo
    d.rectangle([0, p(22), p(48), p(26)], fill=WOOD_MID, outline=INK, width=3)
    d.line([(0, p(23.5)), (p(48), p(23.5))], fill=WOOD_HI, width=2)
    return finish(im, spec, seed=902, bleed=False)


def draw_tile_base_platform(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    # Mezanino madeira-aço quente (one-way)
    d.rectangle([0, p(1), p(48), p(10)], fill=WOOD_MID, outline=INK, width=6)
    d.rectangle([0, p(1.5), p(48), p(4.2)], fill=WOOD_HI)
    d.rectangle([0, p(7.5), p(48), p(10.5)], fill=STEEL_MID, outline=INK, width=4)
    for px0 in (12, 24, 36):
        d.line([(p(px0), p(1)), (p(px0), p(7.5))], fill=WOOD_DARK, width=3)
    d.line([(p(6), p(10.5)), (p(14), p(18))], fill=INK, width=5)
    d.line([(p(42), p(10.5)), (p(34), p(18))], fill=INK, width=5)
    return finish(im, spec, seed=903)


def draw_bg_base_bunker(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec, bg=(26, 30, 27, 255))
    # Pilares quentes do bunker
    for px0 in (0, 68, 142, 210):
        d.rectangle([p(px0), 0, p(px0 + 6), p(96)], fill=(42, 46, 42, 255), outline=INK, width=4)
    # Esquerda: estante organizada com caixas iluminadas em âmbar suave
    rrect(d, 10, 22, 62, 92, radius=1.5, fill=(36, 40, 36, 255), outline=INK, width=4)
    for sy in (36, 54, 72):
        d.line([(p(12), p(sy)), (p(60), p(sy))], fill=WOOD_MID, width=5)
        d.rectangle([p(16), p(sy - 10), p(32), p(sy - 1)], fill=OLIVE_DARK, outline=INK, width=3)
        d.rectangle([p(36), p(sy - 12), p(54), p(sy - 1)], fill=WOOD_DARK, outline=INK, width=3)
    # Centro: mapa tático dos 4 setores subterrâneos na parede com pinos brilhantes!
    rrect(d, 78, 18, 138, 66, radius=2.0, fill=(22, 32, 31, 255), outline=INK, width=5)
    d.line([(p(88), p(30)), (p(106), p(44)), (p(126), p(34))], fill=CYAN_DARK, width=4)
    d.line([(p(106), p(44)), (p(116), p(56))], fill=AMBER_DARK, width=4)
    for mx, my, col in [(88, 30, AMBER_MID), (106, 44, CYAN_MID), (126, 34, CYAN_MID), (116, 56, RED_MID)]:
        d.ellipse([p(mx - 2.2), p(my - 2.2), p(mx + 2.2), p(my + 2.2)], fill=col)
    # Luminária morna sobre o mapa
    d.rectangle([p(94), p(8), p(122), p(13)], fill=STEEL_MID, outline=INK, width=4)
    d.rectangle([p(97), p(11.5), p(119), p(14)], fill=AMBER_HOT)
    # Direita: gerador limpo + dutos quentes
    rrect(d, 154, 42, 204, 92, radius=2.5, fill=(44, 50, 48, 255), outline=INK, width=4)
    rrect(d, 162, 50, 186, 66, radius=1.2, fill=AMBER_DARK, outline=INK, width=3)
    d.rectangle([p(166), p(54), p(182), p(62)], fill=AMBER_MID)
    for dy in (72, 78, 84):
        d.line([(p(162), p(dy)), (p(196), p(dy))], fill=INK_SOFT, width=4)
    return finish(im, spec, seed=904, weather=4, bleed=False)


# ---------------------------------------------------------------------------
# 2. 6 ESTAÇÕES TEMÁTICAS DA BASE 2D
# ---------------------------------------------------------------------------
def draw_prop_base_elevator(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 6
    # Moldura externa de aço do elevador de incursão (56x68, base y=67.5)
    rrect(d, 4, 8, 52, 67.2, radius=2.0, fill=STEEL_MID, outline=INK, width=ol)
    # Placa superior com luz ciano-âmbar "SAÍDA RAID"
    rrect(d, 12, 2, 44, 11, radius=1.5, fill=STEEL_DARK, outline=INK, width=ol)
    rrect(d, 16, 4.5, 40, 8.5, radius=0.8, fill=CYAN_MID)
    rrect(d, 20, 5.5, 36, 7.5, radius=0.5, fill=CYAN_HOT)
    # Interior do poço + grade pantográfica de ferro entreaberta
    d.rectangle([p(10), p(14), p(46), p(66)], fill=(18, 24, 24, 255), outline=INK, width=5)
    for gx in range(14, 46, 8):
        d.line([(p(gx), p(14)), (p(gx), p(66))], fill=STEEL_LIGHT, width=4)
    for gy in (24, 40, 56):
        d.line([(p(10), p(gy)), (p(46), p(gy + 8))], fill=STEEL_DARK, width=4)
        d.line([(p(46), p(gy)), (p(10), p(gy + 8))], fill=STEEL_DARK, width=4)
    # Faixa hazard no rodapé + painel lateral de chamada
    d.rectangle([p(6), p(61), p(50), p(66.5)], fill=AMBER_MID, outline=INK, width=4)
    for hx in range(8, 50, 8):
        d.line([(p(hx), p(61)), (p(hx - 3), p(66.5))], fill=INK, width=5)
    rrect(d, 45, 32, 53, 46, radius=1.0, fill=STEEL_DARK, outline=INK, width=4)
    d.ellipse([p(47.2), p(35), p(50.8), p(38.6)], fill=CYAN_MID)
    d.ellipse([p(47.2), p(40.5), p(50.8), p(44.1)], fill=AMBER_MID)
    return finish(im, spec, seed=911)


def draw_prop_base_weapon_rack(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 6
    # Armário/rack de armas (44x48, base y=47.5)
    rrect(d, 3, 4, 41, 47.2, radius=1.8, fill=OLIVE_DARK, outline=INK, width=ol)
    # Fundo pegboard perfurado
    d.rectangle([p(6), p(7), p(38), p(35)], fill=STEEL_DARK, outline=INK, width=4)
    # 2 rifles + 1 SMG silhuetados pendurados horizontalmente
    for ry, w_len in [(12, 26), (21, 28), (29, 20)]:
        rrect(d, 8, ry, 8 + w_len, ry + 3.2, radius=0.6, fill=STEEL_LIGHT, outline=INK, width=4)
        rrect(d, 13, ry + 2.5, 17, ry + 5.5, radius=0.4, fill=STEEL_MID, outline=INK, width=3)
    # Gaveta inferior de munição/mods
    rrect(d, 6, 36.5, 38, 45.5, radius=1.0, fill=OLIVE_MID, outline=INK, width=4)
    rrect(d, 17, 39.5, 27, 42.2, radius=0.5, fill=AMBER_MID, outline=INK, width=3)
    return finish(im, spec, seed=912)


def draw_prop_base_med_cabinet(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 6
    # Armário médico off-white encardido (36x48, base y=47.5)
    rrect(d, 4, 4, 32, 47.2, radius=1.8, fill=MED_WHITE, outline=INK, width=ol)
    # Vitrine superior com frascos médicos
    rrect(d, 7, 7, 29, 25, radius=1.2, fill=(32, 48, 48, 255), outline=INK, width=4)
    d.line([(p(7), p(16)), (p(29), p(16))], fill=MED_DARK, width=4)
    for fx, col in [(10, CYAN_MID), (15, MED_HI), (21, RED_MID), (25, CYAN_MID)]:
        rrect(d, fx, 10, fx + 3.2, 15.5, radius=0.5, fill=col, outline=INK, width=3)
    for fx, col in [(11, AMBER_MID), (17, CYAN_MID), (23, MED_WHITE)]:
        rrect(d, fx, 18.5, fx + 3.5, 24.5, radius=0.5, fill=col, outline=INK, width=3)
    # Porta inferior com cruz vermelha médica icônica
    rrect(d, 7, 27, 29, 45, radius=1.0, fill=MED_HI, outline=INK, width=4)
    d.rectangle([p(16), p(30.5), p(20), p(41.5)], fill=RED_MID)
    d.rectangle([p(12.5), p(34), p(23.5), p(38)], fill=RED_MID)
    return finish(im, spec, seed=913)


def draw_prop_base_ammo_crate(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 6
    # Baú pesado de munição/explosivos (40x32, base y=31.5)
    rrect(d, 3, 8, 37, 31.2, radius=2.0, fill=OLIVE_MID, outline=INK, width=ol)
    # Tampa superior reforçada
    rrect(d, 2, 5, 38, 13, radius=1.5, fill=OLIVE_LIGHT, outline=INK, width=ol)
    # Faixa horizontal âmbar + 2 fechos de latão
    d.rectangle([p(4), p(19), p(36), p(24)], fill=AMBER_MID, outline=INK, width=4)
    rrect(d, 10, 11, 14, 17, radius=0.6, fill=STEEL_HI, outline=INK, width=4)
    rrect(d, 26, 11, 30, 17, radius=0.6, fill=STEEL_HI, outline=INK, width=4)
    # Cantoneiras de aço
    for cx, cy in [(3, 25), (32, 25)]:
        rrect(d, cx, cy, cx + 5, cy + 6, radius=0.8, fill=STEEL_DARK, outline=INK, width=4)
    return finish(im, spec, seed=914)


def draw_prop_base_workbench(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 6
    # Pernas pesadas de aço + prateleira inferior (52x40, base y=39.5)
    d.rectangle([p(5), p(21), p(10), p(39.2)], fill=STEEL_DARK, outline=INK, width=ol)
    d.rectangle([p(42), p(21), p(47), p(39.2)], fill=STEEL_DARK, outline=INK, width=ol)
    d.rectangle([p(9), p(32), p(43), p(35.5)], fill=STEEL_MID, outline=INK, width=4)
    # Caixa de ferramentas embaixo
    rrect(d, 14, 25.5, 28, 32, radius=1.0, fill=RUST_MID, outline=INK, width=4)
    # Tampo grosso de madeira-aço
    rrect(d, 2, 17, 50, 22.5, radius=1.2, fill=WOOD_MID, outline=INK, width=ol)
    d.rectangle([p(3), p(17.5), p(49), p(19.5)], fill=WOOD_HI)
    # Morsa de metal na esquerda
    rrect(d, 5, 11.5, 13, 17, radius=0.8, fill=STEEL_LIGHT, outline=INK, width=4)
    # Luminária articulada de bancada com luz âmbar quente na direita!
    d.line([(p(44), p(17)), (p(47), p(7)), (p(36), p(5))], fill=INK, width=7)
    d.line([(p(44), p(17)), (p(47), p(7)), (p(36), p(5))], fill=STEEL_HI, width=3)
    poly(d, [(32, 4), (39, 4), (41, 9.5), (30, 9.5)], STEEL_MID, width_px=5)
    d.ellipse([p(32.5), p(7.5), p(38.5), p(11.0)], fill=AMBER_HOT)
    # Peça/ferramenta sobre a bancada
    rrect(d, 19, 14, 33, 17, radius=0.6, fill=STEEL_MID, outline=INK, width=4)
    return finish(im, spec, seed=915)


def draw_prop_base_pet_station(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 6
    # Base de carregamento do Mini-Drone Mula-01 (40x42, base y=41.5)
    rrect(d, 4, 32, 36, 41.2, radius=2.0, fill=STEEL_MID, outline=INK, width=ol)
    # Pad luminoso ciano de pouso
    rrect(d, 8, 30, 32, 34, radius=1.0, fill=CYAN_DARK, outline=INK, width=4)
    rrect(d, 11, 31, 29, 33, radius=0.5, fill=CYAN_HOT)
    # Torre de diagnóstico + braço articulado à esquerda
    rrect(d, 5, 10, 15, 32, radius=1.5, fill=STEEL_DARK, outline=INK, width=ol)
    rrect(d, 7, 13, 13, 21, radius=0.8, fill=CYAN_MID, outline=INK, width=3)
    # Braço robótico arqueado sobre o pad
    d.line([(p(12), p(10)), (p(18), p(4)), (p(26), p(9)), (p(25), p(16))], fill=INK, width=8)
    d.line([(p(12), p(10)), (p(18), p(4)), (p(26), p(9)), (p(25), p(16))], fill=STEEL_HI, width=3)
    d.ellipse([p(22.5), p(14.5), p(27.5), p(19.5)], fill=AMBER_MID, outline=INK, width=4)
    return finish(im, spec, seed=916)


# ---------------------------------------------------------------------------
# 3. 4 NPCs FÍSICOS (36x44) + 3 RETRATOS HERO UI (96x112)
# ---------------------------------------------------------------------------
def draw_chibi_npc_generic(
    spec: SpriteSpec,
    role: str,
    seed: int,
) -> Image.Image:
    """Desenha NPC Chibi 1.6H (funciona tanto em 36x44 mundo quanto em 96x112 retrato!)."""
    im, d = make_canvas(spec)
    # Escala normalizada sobre a grade 36x44 (para retratos 96x112 mapeamos proporcionalmente!)
    sx = spec.logical_w / 36.0
    sy = spec.logical_h / 44.0
    sc = min(sx, sy) * 0.92
    ox = (spec.logical_w - 36.0 * sc) / 2.0
    oy = spec.logical_h - 44.0 * sc - (1.5 if spec.logical_w > 50 else 0.0)
    ol = max(5, int(round(6 * sc)))

    def X(v: float) -> float:
        return ox + v * sc

    def Y(v: float) -> float:
        return oy + v * sc

    def rr(x0, y0, x1, y1, rad, fill, outline=INK, w=ol):
        rrect(d, X(x0), Y(y0), X(x1), Y(y1), radius=rad * sc, fill=fill, outline=outline, width=w)

    def el(x0, y0, x1, y1, fill, outline=INK, w=ol):
        d.ellipse([p(X(x0)), p(Y(y0)), p(X(x1)), p(Y(y1))], fill=fill, outline=outline, width=w)

    # Paleta e detalhes específicos por papel
    if role == "trader":
        coat, coat_hi, hat, lens, lens_hi = WOOD_MID, WOOD_HI, STEEL_DARK, AMBER_MID, AMBER_HOT
    elif role == "mechanic":
        coat, coat_hi, hat, lens, lens_hi = RUST_MID, RUST_HI, STEEL_MID, AMBER_MID, AMBER_HOT
    elif role == "medic":
        coat, coat_hi, hat, lens, lens_hi = MED_WHITE, MED_HI, STEEL_MID, CYAN_MID, CYAN_HOT
    else:  # pet_handler
        coat, coat_hi, hat, lens, lens_hi = OLIVE_MID, OLIVE_LIGHT, STEEL_DARK, CYAN_MID, CYAN_HOT

    # Botas plantadas no chão (y=38..43.5)
    rr(10.0, 38.0, 17.5, 43.4, 1.4, STEEL_DARK)
    rr(19.0, 38.0, 26.8, 43.4, 1.4, STEEL_DARK)

    # Acessório traseiro (rádio/mochila)
    if role in ("trader", "pet_handler"):
        rr(4.5, 24.5, 10.5, 36.5, 1.4, STEEL_MID)
        d.line([(p(X(6.5)), p(Y(24.5))), (p(X(4.0)), p(Y(15.0)))], fill=INK, width=max(5, ol))

    # Tronco / Avental / Jaleco (y=23..39.5)
    rr(8.5, 23.5, 27.5, 39.5, 3.0, coat)
    rr(10.0, 24.8, 26.0, 28.5, 1.2, coat_hi, outline=None, w=0)
    # Cinto + fivela
    rr(8.5, 33.0, 27.5, 36.0, 0.8, STEEL_DARK)
    rr(18.5, 32.5, 22.5, 36.5, 0.6, AMBER_MID if role != "medic" else RED_MID)

    # Insígnia / detalhe de peito por NPC
    if role == "medic":
        d.rectangle([p(X(19.0)), p(Y(26.5)), p(X(21.4)), p(Y(31.8))], fill=RED_MID)
        d.rectangle([p(X(17.4)), p(Y(28.0)), p(X(23.0)), p(Y(30.3))], fill=RED_MID)
    elif role == "mechanic":
        # Chave inglesa segurada na frente
        d.line([(p(X(22.0)), p(Y(35.0))), (p(X(30.5)), p(Y(26.0)))], fill=INK, width=max(7, ol + 3))
        d.line([(p(X(22.0)), p(Y(35.0))), (p(X(30.5)), p(Y(26.0)))], fill=STEEL_HI, width=max(3, ol - 2))
        el(28.2, 23.6, 32.8, 28.2, STEEL_HI, w=max(4, ol - 1))
    elif role == "pet_handler":
        # Tablet luminoso ciano segurado na frente
        rr(21.5, 27.5, 30.5, 34.5, 1.0, STEEL_DARK)
        rr(22.8, 28.8, 29.2, 33.2, 0.5, CYAN_MID, outline=None, w=0)
    else:  # trader
        # Maleta metálica de tranca
        rr(21.0, 29.0, 29.5, 36.5, 1.0, STEEL_LIGHT)

    # Cabeça Chibi 1.6H enorme (y=2.5..24.5)
    el(6.0, 3.0, 30.0, 24.5, hat)
    # Faixa/dobra da touca ou viseira de solda levantada
    if role == "mechanic":
        # Máscara de solda levantada na testa
        rr(9.0, 2.0, 27.5, 10.5, 2.0, STEEL_DARK)
        rr(14.0, 4.2, 24.5, 8.2, 0.8, AMBER_DARK)
    elif role == "trader":
        rr(5.8, 7.5, 30.2, 12.2, 1.8, STEEL_MID)
    elif role == "medic":
        # Touca/capacete médico com faixa branca
        rr(7.0, 4.5, 29.0, 11.5, 2.2, MED_WHITE)
        d.rectangle([p(X(19.5)), p(Y(6.2)), p(X(21.5)), p(Y(10.0))], fill=RED_MID)
        d.rectangle([p(X(18.5)), p(Y(7.3)), p(X(22.5)), p(Y(8.9))], fill=RED_MID)
    else:  # pet_handler
        # Fone headset lateral com microfone
        el(11.0, 11.0, 17.5, 18.0, STEEL_LIGHT)
        el(12.6, 12.6, 15.9, 16.4, CYAN_MID, outline=None, w=0)

    # Respirador/lenço na metade inferior do rosto
    rr(10.0, 16.5, 29.5, 24.2, 2.5, STEEL_DARK if role != "trader" else WOOD_DARK)
    # Óculos / lentes emissivas (olhando para a direita)
    el(16.0, 11.2, 23.2, 18.2, STEEL_HI)
    el(17.2, 12.4, 22.0, 17.0, lens, outline=INK, w=max(3, ol - 2))
    el(18.2, 13.2, 20.2, 15.0, lens_hi, outline=None, w=0)

    el(22.8, 11.2, 29.8, 18.2, STEEL_HI)
    el(24.0, 12.4, 28.6, 17.0, lens, outline=INK, w=max(3, ol - 2))
    el(25.0, 13.2, 27.0, 15.0, lens_hi, outline=None, w=0)

    return finish(im, spec, seed=seed)


# ---------------------------------------------------------------------------
# 4. 5 ÍCONES UI (32x32 -> 96x96)
# ---------------------------------------------------------------------------
def draw_skill_badge(d: ImageDraw.ImageDraw, rim_col, fill_col) -> None:
    pts = [(16 + math.cos(i * math.tau / 6 - math.pi / 6) * 13.5, 16 + math.sin(i * math.tau / 6 - math.pi / 6) * 13.5) for i in range(6)]
    poly(d, pts, fill_col, outline=INK, width_px=7)
    pts2 = [(16 + math.cos(i * math.tau / 6 - math.pi / 6) * 11.2, 16 + math.sin(i * math.tau / 6 - math.pi / 6) * 11.2) for i in range(6)]
    poly(d, pts2, STEEL_DARK, outline=rim_col, width_px=5)


def draw_icon_skill_combat(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    draw_skill_badge(d, RED_MID, RED_DARK)
    # Mira tática + projétil central
    d.ellipse([p(9), p(9), p(23), p(23)], outline=RED_MID, width=6)
    for a, b in [((16, 6), (16, 11)), ((16, 21), (16, 26)), ((6, 16), (11, 16)), ((21, 16), (26, 16))]:
        d.line([(p(a[0]), p(a[1])), (p(b[0]), p(b[1]))], fill=AMBER_MID, width=6)
    d.ellipse([p(13.5), p(13.5), p(18.5), p(18.5)], fill=AMBER_HOT, outline=INK, width=4)
    return finish(im, spec, seed=941)


def draw_icon_skill_logistics(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    draw_skill_badge(d, CYAN_MID, CYAN_DARK)
    # Caixa de carga + barras de organização ciano
    rrect(d, 9, 10, 23, 23, radius=1.5, fill=OLIVE_MID, outline=INK, width=5)
    rrect(d, 11, 12, 21, 16, radius=0.8, fill=CYAN_MID, outline=INK, width=3)
    d.line([(p(16), p(10)), (p(16), p(23))], fill=INK, width=4)
    rrect(d, 12, 7.5, 20, 11, radius=1.0, fill=STEEL_HI, outline=INK, width=4)
    return finish(im, spec, seed=942)


def draw_icon_skill_survival(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    draw_skill_badge(d, AMBER_MID, OLIVE_DARK)
    # Escudo de sobrevivência com pulso vital âmbar
    poly(d, [(16, 7), (23, 10), (22, 19), (16, 25), (10, 19), (9, 10)], OLIVE_MID, outline=INK, width_px=5)
    d.line([(p(10.5), p(16)), (p(13.5), p(16)), (p(15), p(12)), (p(17.5), p(20)), (p(19), p(16)), (p(21.5), p(16))], fill=AMBER_HOT, width=5)
    return finish(im, spec, seed=943)


def draw_icon_quick_stack(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    # Caixa/stash embaixo + 3 setas ciano convergindo pra dentro dela
    rrect(d, 5, 16, 27, 29, radius=2.0, fill=STEEL_MID, outline=INK, width=6)
    rrect(d, 8, 19, 24, 26, radius=1.0, fill=STEEL_DARK, outline=INK, width=4)
    # Seta central ciano grande para baixo
    poly(d, [(13.5, 4), (18.5, 4), (18.5, 12), (22.5, 12), (16, 20), (9.5, 12), (13.5, 12)], CYAN_MID, outline=INK, width_px=5)
    # Setas laterais menores apontando pro centro
    d.line([(p(6), p(7)), (p(11), p(12))], fill=CYAN_HOT, width=5)
    d.line([(p(26), p(7)), (p(21), p(12))], fill=CYAN_HOT, width=5)
    return finish(im, spec, seed=944)


def draw_icon_arena_pass(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    # Ticket metálico preto-dourado com entalhes laterais + caveira/alerta de arena
    rrect(d, 3, 7, 29, 25, radius=2.2, fill=AMBER_MID, outline=INK, width=6)
    rrect(d, 5.2, 9.2, 26.8, 22.8, radius=1.2, fill=STEEL_DARK, outline=INK, width=4)
    # Entalhes laterais de ingresso
    d.ellipse([p(1.2), p(13.5), p(5.6), p(18.5)], fill=(0, 0, 0, 0), outline=INK, width=5)
    d.ellipse([p(26.4), p(13.5), p(30.8), p(18.5)], fill=(0, 0, 0, 0), outline=INK, width=5)
    d.ellipse([p(1.6), p(14.0), p(4.8), p(18.0)], fill=(0, 0, 0, 0))
    d.ellipse([p(27.2), p(14.0), p(30.4), p(18.0)], fill=(0, 0, 0, 0))
    # Emblema caveira industrial vermelha-âmbar no centro
    d.ellipse([p(11.5), p(10.8), p(20.5), p(18.8)], fill=AMBER_HOT, outline=INK, width=4)
    rrect(d, 13.5, 17.5, 18.5, 21.0, radius=0.5, fill=AMBER_HOT, outline=INK, width=4)
    d.ellipse([p(13.0), p(13.2), p(15.2), p(15.4)], fill=RED_MID)
    d.ellipse([p(16.8), p(13.2), p(19.0), p(15.4)], fill=RED_MID)
    return finish(im, spec, seed=945)


# ---------------------------------------------------------------------------
# 5. ARENA DE SOBREVIVÊNCIA / ONDAS (2)
# ---------------------------------------------------------------------------
def draw_prop_arena_gate(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 6
    # Portão blindado pesado da Arena com luz vermelha de ondas (56x64, base y=63.5)
    rrect(d, 4, 8, 52, 63.2, radius=2.0, fill=STEEL_DARK, outline=INK, width=ol)
    # Cabeçalho hazard amarelo/preto + 2 giroflex vermelhos no topo
    d.rectangle([p(6), p(10), p(50), p(17)], fill=AMBER_MID, outline=INK, width=4)
    for hx in range(8, 50, 8):
        d.line([(p(hx), p(10)), (p(hx - 4), p(17))], fill=INK, width=5)
    d.ellipse([p(10), p(2), p(18), p(9)], fill=RED_MID, outline=INK, width=5)
    d.ellipse([p(12), p(3.5), p(15.5), p(6.5)], fill=RED_HOT)
    d.ellipse([p(38), p(2), p(46), p(9)], fill=RED_MID, outline=INK, width=5)
    d.ellipse([p(40), p(3.5), p(43.5), p(6.5)], fill=RED_HOT)
    # Grade de ferro pesada sobre abertura escura vermelha
    d.rectangle([p(10), p(19), p(46), p(62)], fill=(38, 16, 16, 255), outline=INK, width=5)
    for bx in range(14, 46, 6):
        d.rectangle([p(bx), p(19), p(bx + 2.2), p(62)], fill=STEEL_MID, outline=INK, width=3)
    d.rectangle([p(10), p(36), p(46), p(42)], fill=RUST_DARK, outline=INK, width=4)
    return finish(im, spec, seed=951)


def draw_bg_arena_pit(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec, bg=(24, 18, 18, 255))
    # Fosso subterrâneo da arena com holofotes industriais e jaulas suspensas
    for px0 in (0, 52, 106, 160, 210):
        d.rectangle([p(px0), 0, p(px0 + 6), p(96)], fill=(44, 34, 34, 255), outline=INK, width=4)
    # Arquibancadas/grades escuras atrás
    d.rectangle([0, p(22), p(216), p(54)], fill=(32, 24, 24, 255), outline=INK, width=4)
    for gx in range(8, 216, 12):
        d.line([(p(gx), p(22)), (p(gx), p(54))], fill=(52, 42, 42, 255), width=3)
    # Holofotes no topo (2 cones quentes sutis)
    for lx in (38, 178):
        rrect(d, lx - 8, 6, lx + 8, 14, radius=1.2, fill=STEEL_MID, outline=INK, width=4)
        d.rectangle([p(lx - 5), p(11), p(lx + 5), p(14)], fill=AMBER_HOT)
    # Muro de concreto marcado no rodapé
    d.rectangle([0, p(60), p(216), p(96)], fill=(40, 34, 34, 255), outline=INK, width=4)
    d.rectangle([0, p(62), p(216), p(67)], fill=(96, 36, 30, 255))
    return finish(im, spec, seed=952, weather=5, bleed=False)


DRAWERS = {
    "tile_base_floor": draw_tile_base_floor,
    "tile_base_wall": draw_tile_base_wall,
    "tile_base_platform": draw_tile_base_platform,
    "bg_base_bunker": draw_bg_base_bunker,
    "prop_base_elevator": draw_prop_base_elevator,
    "prop_base_weapon_rack": draw_prop_base_weapon_rack,
    "prop_base_med_cabinet": draw_prop_base_med_cabinet,
    "prop_base_ammo_crate": draw_prop_base_ammo_crate,
    "prop_base_workbench": draw_prop_base_workbench,
    "prop_base_pet_station": draw_prop_base_pet_station,
    "npc_trader_idle": lambda s: draw_chibi_npc_generic(s, "trader", 921),
    "npc_mechanic_idle": lambda s: draw_chibi_npc_generic(s, "mechanic", 922),
    "npc_medic_idle": lambda s: draw_chibi_npc_generic(s, "medic", 923),
    "npc_pet_handler_idle": lambda s: draw_chibi_npc_generic(s, "pet_handler", 924),
    "ui_portrait_mechanic": lambda s: draw_chibi_npc_generic(s, "mechanic", 931),
    "ui_portrait_medic": lambda s: draw_chibi_npc_generic(s, "medic", 932),
    "ui_portrait_pet_handler": lambda s: draw_chibi_npc_generic(s, "pet_handler", 933),
    "icon_skill_combat": draw_icon_skill_combat,
    "icon_skill_logistics": draw_icon_skill_logistics,
    "icon_skill_survival": draw_icon_skill_survival,
    "icon_quick_stack": draw_icon_quick_stack,
    "icon_arena_pass": draw_icon_arena_pass,
    "prop_arena_gate": draw_prop_arena_gate,
    "bg_arena_pit": draw_bg_arena_pit,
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
        if spec.key not in OPAQUE_ALLOWED:
            lo, _ = im.getchannel("A").getextrema()
            if lo > 0:
                errors.append(f"{spec.key}: sem transparência alpha")
    if errors:
        raise RuntimeError("FALHA QA:\n- " + "\n- ".join(errors))
    print(f"[QA PASS] Todos os {len(ALL_SPECS)} PNGs HD 3x do P3 aprovados (staging).")


def build_qa_sheet(images: dict[str, Image.Image]) -> Path:
    """Prancha QA com mini-cena montada da Base 2D + Arena + todos os 24 sprites."""
    QA_DIR.mkdir(parents=True, exist_ok=True)
    W, H = 1220, 1080
    canvas = Image.new("RGBA", (W, H), (11, 15, 14, 255))
    draw = ImageDraw.Draw(canvas)
    draw.text(
        (20, 14),
        "QA LOTE P3 (STAGING HD 3x | BASE 2D JOGAVEL + 6 ESTACOES + 4 NPCS + RETRATOS + TALENTOS + ARENA)",
        fill=(210, 232, 220, 255),
    )

    # Mini-cena montada da Base 2D (esquerda, 760x230) + Mini-cena Arena (direita, 400x230)
    bw, bh = 760, 230
    base_room = Image.new("RGBA", (bw, bh), (20, 24, 22, 255))
    tw = images["tile_base_wall"].resize((72, 72), Image.Resampling.LANCZOS)
    tf = images["tile_base_floor"].resize((72, 72), Image.Resampling.LANCZOS)
    tp = images["tile_base_platform"].resize((72, 72), Image.Resampling.LANCZOS)
    for y in range(0, bh, 72):
        for x in range(0, bw, 72):
            base_room.paste(tw, (x, y))
    bg_b = images["bg_base_bunker"].resize((324, 144), Image.Resampling.LANCZOS)
    bg_b.putalpha(bg_b.getchannel("A").point(lambda a: int(a * 0.78)))
    base_room.alpha_composite(bg_b, (40, bh - 48 - 144))
    base_room.alpha_composite(bg_b, (396, bh - 48 - 144))
    floor_y = bh - 48
    for x in range(0, bw, 72):
        base_room.paste(tf, (x, floor_y))
    base_room.alpha_composite(tp, (290, floor_y - 84))
    base_room.alpha_composite(tp, (362, floor_y - 84))

    for pk, px_c in [
        ("prop_base_elevator", 60),
        ("npc_trader_idle", 145),
        ("prop_base_ammo_crate", 215),
        ("prop_base_workbench", 315),
        ("npc_mechanic_idle", 390),
        ("prop_base_weapon_rack", 465),
        ("prop_base_med_cabinet", 540),
        ("npc_medic_idle", 605),
        ("prop_base_pet_station", 670),
        ("npc_pet_handler_idle", 725),
    ]:
        pim = images[pk]
        ps = pim.resize((pim.width // 2, pim.height // 2), Image.Resampling.LANCZOS)
        base_room.alpha_composite(ps, (px_c - ps.width // 2, floor_y - ps.height))

    canvas.paste(base_room, (20, 46))
    draw.rectangle([20, 46, 20 + bw, 46 + bh], outline=(110, 128, 96, 255), width=2)
    draw.text((24, 46 + bh + 6), "BASE 2D MONTADA — ALA 1 (ELEVADOR/TRADER) · ALA 2 (OFICINA) · ALA 3 (MEDICO/PET)", fill=(224, 214, 178, 255))

    # Mini-cena Arena (direita)
    aw, ah = 400, 230
    arena_room = Image.new("RGBA", (aw, ah), (22, 16, 16, 255))
    bg_a = images["bg_arena_pit"].resize((360, 160), Image.Resampling.LANCZOS)
    arena_room.alpha_composite(bg_a, (20, ah - 48 - 160))
    for x in range(0, aw, 72):
        arena_room.paste(tf, (x, floor_y))
    gate = images["prop_arena_gate"]
    gs = gate.resize((gate.width // 2, gate.height // 2), Image.Resampling.LANCZOS)
    arena_room.alpha_composite(gs, (aw // 2 - gs.width // 2, floor_y - gs.height))
    canvas.paste(arena_room, (800, 46))
    draw.rectangle([800, 46, 800 + aw, 46 + ah], outline=(150, 72, 68, 255), width=2)
    draw.text((804, 46 + ah + 6), "ARENA DE SOBREVIVENCIA (WP3.3)", fill=(238, 166, 158, 255))

    # Grade inferior: todos os 24 sprites (8 cols x 3 rows)
    cols = 8
    cell_w, cell_h = 148, 240
    base_y = 316
    for idx, spec in enumerate(ALL_SPECS):
        r, c = divmod(idx, cols)
        x0 = 20 + c * cell_w
        y0 = base_y + r * cell_h
        bw_c, bh_c = cell_w - 8, cell_h - 36
        bg = draw_checkerboard(bw_c, bh_c, tile=8)
        bdraw = ImageDraw.Draw(bg)
        bdraw.rectangle([bw_c // 2, 0, bw_c, bh_c], fill=(17, 23, 21, 255))
        canvas.paste(bg, (x0, y0))
        draw.rectangle([x0, y0, x0 + bw_c, y0 + bh_c], outline=(58, 76, 68, 255))

        im = images[spec.key]
        scale = min((bw_c - 12) / im.width, (bh_c - 12) / im.height, 1.0)
        pw = max(1, int(round(im.width * scale)))
        ph = max(1, int(round(im.height * scale)))
        prev = im.resize((pw, ph), Image.Resampling.LANCZOS)
        canvas.paste(prev, (x0 + (bw_c - pw) // 2, y0 + (bh_c - ph) // 2), prev)

        draw.text((x0 + 2, y0 + bh_c + 3), spec.key[:22], fill=(208, 228, 218, 255))
        draw.text((x0 + 2, y0 + bh_c + 15), f"{spec.logical_w}x{spec.logical_h} -> {im.width}x{im.height}", fill=(128, 156, 144, 255))

    out_qa = QA_DIR / "contact_sheet_p3_vector.png"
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

    print(f"[PUBLISH OK] {len(ALL_SPECS)} assets do P3 publicados. Total no catálogo: {len(assets)}.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Gera Lote P3 vetorial HD 3x.")
    parser.add_argument("--publish", action="store_true", help="Publica em public/assets e asset_catalog.json.")
    args = parser.parse_args()

    images = generate_all()
    verify_qa(images)
    build_qa_sheet(images)
    if args.publish:
        publish_to_public()


if __name__ == "__main__":
    main()
