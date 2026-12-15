#!/usr/bin/env python3
"""Gerador Vetorial/Procedural HD 3x do Lote P4 (Multitool, Caixas Temáticas e Extração Silenciosa).

Gera 14 novos PNGs HD 3x (pixelDensity: 3) no estilo "Noir Industrial Recortado":
  - UI & Multitool (3, 32x32 -> 96x96):
      icon_multitool, icon_save_slot, icon_brightness
  - 3 Caixas Temáticas de Loot (3, 36x28 -> 108x84):
      prop_crate_military, prop_crate_medical, prop_crate_tech
  - 3 Gatilhos Secretos da Extração Silenciosa (6, off/on):
      prop_silent_lever_off / _on (28x36 -> 84x108)
      prop_hacker_terminal_idle / _done (36x42 -> 108x126)
      prop_override_panel_locked / _open (28x38 -> 84x114)
  - Terminal da Extração Silenciosa (2, 36x56 -> 108x168):
      prop_extraction_silent_locked / _ready

Todos marcados com "ai-upgrade-pending" para futura substituição opcional via
Nano Banana pós-reset.

Uso:
  python3 scripts/assets/generate_p4_vector_assets.py           # STAGING + QA (não toca em public/assets)
  python3 scripts/assets/generate_p4_vector_assets.py --publish # publica em public/assets + asset_catalog.json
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
BATCH_DIR = REPO_ROOT / "art-raw" / "chibi" / "p4-vector"
STAGED_DIR = BATCH_DIR / "staged"
QA_DIR = BATCH_DIR / "qa"
PUB_ASSETS = REPO_ROOT / "public" / "assets"
CATALOG_PATH = PUB_ASSETS / "asset_catalog.json"

# Paleta Noir Industrial 70/25/5
INK = (14, 18, 17, 255)
INK_SOFT = (26, 31, 30, 255)
STEEL_DARK = (36, 43, 43, 255)
STEEL_MID = (60, 70, 69, 255)
STEEL_LIGHT = (92, 104, 100, 255)
STEEL_HI = (128, 140, 136, 255)
OLIVE_DARK = (44, 52, 40, 255)
OLIVE_MID = (70, 82, 62, 255)
OLIVE_LIGHT = (98, 112, 88, 255)
MED_DARK = (120, 126, 120, 255)
MED_WHITE = (178, 184, 174, 255)
MED_HI = (212, 218, 208, 255)
RUST_DARK = (92, 44, 28, 255)
RUST_MID = (142, 68, 38, 255)
AMBER_DARK = (158, 86, 20, 255)
AMBER_MID = (245, 158, 11, 255)
AMBER_HOT = (254, 240, 138, 255)
CYAN_DARK = (20, 104, 100, 255)
CYAN_MID = (45, 212, 191, 255)
CYAN_HOT = (192, 254, 246, 255)
GREEN_DARK = (22, 92, 54, 255)
GREEN_MID = (52, 211, 120, 255)
GREEN_HOT = (182, 255, 206, 255)
RED_DARK = (132, 26, 26, 255)
RED_MID = (228, 56, 52, 255)
RED_HOT = (255, 170, 160, 255)

P4_SPECS: list[SpriteSpec] = [
    SpriteSpec("icon_multitool", "ui/icons", "ui/icons/icon_multitool.png", 32, 32, "center", 0, {"x": 16, "y": 16}, {}, {"shape": "rect", "color": "#d97706", "label": "TOOL"}, ["ui", "icon", "tool", "disassemble", "ai-upgrade-pending"]),
    SpriteSpec("icon_save_slot", "ui/icons", "ui/icons/icon_save_slot.png", 32, 32, "center", 0, {"x": 16, "y": 16}, {}, {"shape": "rect", "color": "#2dd4bf", "label": "SAVE"}, ["ui", "icon", "menu", "save", "ai-upgrade-pending"]),
    SpriteSpec("icon_brightness", "ui/icons", "ui/icons/icon_brightness.png", 32, 32, "center", 0, {"x": 16, "y": 16}, {}, {"shape": "circle", "color": "#f59e0b", "label": "LIGHT"}, ["ui", "icon", "settings", "ai-upgrade-pending"]),

    SpriteSpec("prop_crate_military", "world/props", "world/props/crate_military.png", 36, 28, "bottom", 0, {"x": 18, "y": 28}, {}, {"shape": "rect", "color": "#4e5c44", "label": "MIL BOX"}, ["world", "prop", "container", "loot:military", "ai-upgrade-pending"]),
    SpriteSpec("prop_crate_medical", "world/props", "world/props/crate_medical.png", 36, 28, "bottom", 0, {"x": 18, "y": 28}, {}, {"shape": "rect", "color": "#b4bab0", "label": "MED BOX"}, ["world", "prop", "container", "loot:medical", "ai-upgrade-pending"]),
    SpriteSpec("prop_crate_tech", "world/props", "world/props/crate_tech.png", 36, 28, "bottom", 0, {"x": 18, "y": 28}, {}, {"shape": "rect", "color": "#384445", "label": "TECH BOX"}, ["world", "prop", "container", "loot:tech", "emissive", "ai-upgrade-pending"]),

    SpriteSpec("prop_silent_lever_off", "world/props", "world/props/silent_lever_off.png", 28, 36, "bottom", 0, {"x": 14, "y": 36}, {}, {"shape": "rect", "color": "#6b3830", "label": "LEVER"}, ["world", "prop", "extraction", "silent-trigger", "ai-upgrade-pending"]),
    SpriteSpec("prop_silent_lever_on", "world/props", "world/props/silent_lever_on.png", 28, 36, "bottom", 0, {"x": 14, "y": 36}, {}, {"shape": "rect", "color": "#2dd4bf", "label": "LEVER ON"}, ["world", "prop", "extraction", "silent-trigger", "emissive", "ai-upgrade-pending"]),

    SpriteSpec("prop_hacker_terminal_idle", "world/props", "world/props/hacker_terminal_idle.png", 36, 42, "bottom", 0, {"x": 18, "y": 42}, {}, {"shape": "rect", "color": "#22c55e", "label": "HACKER"}, ["world", "prop", "extraction", "silent-trigger", "emissive", "ai-upgrade-pending"]),
    SpriteSpec("prop_hacker_terminal_done", "world/props", "world/props/hacker_terminal_done.png", 36, 42, "bottom", 0, {"x": 18, "y": 42}, {}, {"shape": "rect", "color": "#2dd4bf", "label": "HACKED"}, ["world", "prop", "extraction", "silent-trigger", "emissive", "ai-upgrade-pending"]),

    SpriteSpec("prop_override_panel_locked", "world/props", "world/props/override_panel_locked.png", 28, 38, "bottom", 0, {"x": 14, "y": 38}, {}, {"shape": "rect", "color": "#d97706", "label": "OVERRIDE"}, ["world", "prop", "extraction", "silent-trigger", "emissive", "ai-upgrade-pending"]),
    SpriteSpec("prop_override_panel_open", "world/props", "world/props/override_panel_open.png", 28, 38, "bottom", 0, {"x": 14, "y": 38}, {}, {"shape": "rect", "color": "#2dd4bf", "label": "BYPASS"}, ["world", "prop", "extraction", "silent-trigger", "emissive", "ai-upgrade-pending"]),

    SpriteSpec("prop_extraction_silent_locked", "world/props", "world/props/extraction_silent_locked.png", 36, 56, "bottom", 0, {"x": 18, "y": 56}, {}, {"shape": "rect", "color": "#52463a", "label": "SILENT LOCK"}, ["world", "prop", "extraction", "silent", "ai-upgrade-pending"]),
    SpriteSpec("prop_extraction_silent_ready", "world/props", "world/props/extraction_silent_ready.png", 36, 56, "bottom", 0, {"x": 18, "y": 56}, {}, {"shape": "rect", "color": "#2dd4bf", "label": "SILENT OK"}, ["world", "prop", "extraction", "silent", "emissive", "ai-upgrade-pending"]),
]

S = PIXEL_DENSITY * 3  # 9 px internos por 1 px lógico


def make_canvas(spec: SpriteSpec) -> tuple[Image.Image, ImageDraw.ImageDraw]:
    im = Image.new("RGBA", (spec.logical_w * S, spec.logical_h * S), (0, 0, 0, 0))
    return im, ImageDraw.Draw(im)


def p(val: float) -> int:
    return int(round(val * S))


def rrect(d: ImageDraw.ImageDraw, x0: float, y0: float, x1: float, y1: float, radius: float = 1.0, **kw) -> None:
    d.rounded_rectangle([p(x0), p(y0), p(x1), p(y1)], radius=max(1, p(radius)), **kw)


def poly(d: ImageDraw.ImageDraw, pts: list[tuple[float, float]], fill, outline=INK, width_px: int = 7) -> None:
    spts = [(p(x), p(y)) for x, y in pts]
    d.polygon(spts, fill=fill)
    if outline is not None and width_px > 0:
        d.line(spts + [spts[0]], fill=outline, width=width_px, joint="curve")


def rivet(d: ImageDraw.ImageDraw, x: float, y: float, r_log: float = 0.65) -> None:
    cx, cy, r = p(x), p(y), max(2, int(round(r_log * S)))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=INK)
    r2 = max(1, int(round(r * 0.55)))
    d.ellipse([cx - r2, cy - r2, cx + r2, cy + r2], fill=STEEL_HI)


def finish(im: Image.Image, spec: SpriteSpec, seed: int, weather: int = 7) -> Image.Image:
    rng = random.Random(seed)
    out = im.copy()
    px = out.load()
    w, h = out.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 160:
                continue
            lum = (r + g + b) / 3.0
            if lum < 24 or lum > 215:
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
# 1. 3 ÍCONES UI (32x32 -> 96x96)
# ---------------------------------------------------------------------------
def draw_icon_multitool(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    # Multitool dobrável tática: alicate aberto em cima + 2 cabos robustos com lâmina/chave lateral
    tool = Image.new("RGBA", im.size, (0, 0, 0, 0))
    td = ImageDraw.Draw(tool)
    ol = 9
    # Lâmina secundária saindo para a direita
    poly(td, [(19, 17), (28, 12), (29, 16), (20, 21)], STEEL_HI, width_px=7)
    # Cabos inferiores robustos (esquerdo e direito) com pegada âmbar-ferrugem
    rrect(td, 8.0, 15.0, 14.2, 29.0, radius=1.6, fill=STEEL_MID, outline=INK, width=ol)
    rrect(td, 9.5, 18.0, 12.7, 26.5, radius=0.8, fill=AMBER_MID, outline=INK, width=5)
    rrect(td, 17.8, 15.0, 24.0, 29.0, radius=1.6, fill=STEEL_MID, outline=INK, width=ol)
    rrect(td, 19.3, 18.0, 22.5, 26.5, radius=0.8, fill=AMBER_MID, outline=INK, width=5)
    # Mordentes do alicate no topo
    poly(td, [(10.5, 16.0), (11.2, 6.0), (15.5, 4.0), (16.5, 13.5)], STEEL_LIGHT, width_px=ol)
    poly(td, [(21.5, 16.0), (20.8, 6.0), (16.5, 4.0), (15.5, 13.5)], STEEL_HI, width_px=ol)
    # Pivô central
    td.ellipse([p(12.2), p(12.2), p(19.8), p(19.8)], fill=STEEL_DARK, outline=INK, width=ol)
    td.ellipse([p(14.5), p(14.5), p(17.5), p(17.5)], fill=AMBER_HOT)
    tool = tool.rotate(-18, resample=Image.Resampling.BICUBIC, expand=False, center=(p(16), p(16)))
    im.alpha_composite(tool)
    return finish(im, spec, seed=1001)


def draw_icon_save_slot(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 9
    # Cartucho de dados industrial blindado (disquete/cassete militar com LED ciano)
    poly(d, [(5, 4), (24, 4), (27, 7), (27, 28), (5, 28)], STEEL_MID, width_px=ol)
    # Trava metálica superior
    rrect(d, 9, 4.5, 22, 13, radius=1.0, fill=STEEL_HI, outline=INK, width=7)
    rrect(d, 16.5, 6.2, 20.2, 11.4, radius=0.6, fill=STEEL_DARK, outline=INK, width=5)
    # Etiqueta tática inferior + LED ciano de integridade
    rrect(d, 8, 16, 24, 26.5, radius=1.2, fill=OLIVE_DARK, outline=INK, width=7)
    d.rectangle([p(10), p(19), p(22), p(21.2)], fill=CYAN_MID)
    d.rectangle([p(10), p(23), p(18), p(24.6)], fill=STEEL_HI)
    d.ellipse([p(20.5), p(22.2), p(23.2), p(24.9)], fill=CYAN_HOT)
    return finish(im, spec, seed=1002)


def draw_icon_brightness(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 9
    # Círculo meio sombra / meio âmbar quente + raios curtos de penumbra
    for i in range(8):
        ang = i * (math.tau / 8)
        x0, y0 = 16 + math.cos(ang) * 10.6, 16 + math.sin(ang) * 10.6
        x1, y1 = 16 + math.cos(ang) * 13.8, 16 + math.sin(ang) * 13.8
        d.line([(p(x0), p(y0)), (p(x1), p(y1))], fill=INK, width=14)
        d.line([(p(x0), p(y0)), (p(x1), p(y1))], fill=AMBER_MID if math.cos(ang) >= -0.1 else STEEL_LIGHT, width=6)
    d.ellipse([p(7.5), p(7.5), p(24.5), p(24.5)], fill=STEEL_DARK, outline=INK, width=ol)
    d.chord([p(8.5), p(8.5), p(23.5), p(23.5)], start=-90, end=90, fill=AMBER_MID)
    d.chord([p(11.0), p(11.0), p(21.0), p(21.0)], start=-90, end=90, fill=AMBER_HOT)
    d.line([(p(16), p(8)), (p(16), p(24))], fill=INK, width=7)
    d.ellipse([p(7.5), p(7.5), p(24.5), p(24.5)], outline=INK, width=ol)
    return finish(im, spec, seed=1003)


# ---------------------------------------------------------------------------
# 2. 3 CAIXAS TEMÁTICAS DE LOOT (36x28 -> 108x84, base em y=27.5)
# ---------------------------------------------------------------------------
def draw_crate_military(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 8
    rrect(d, 3, 7, 33, 27.2, radius=1.8, fill=OLIVE_MID, outline=INK, width=ol)
    rrect(d, 2, 4.5, 34, 11.5, radius=1.4, fill=OLIVE_LIGHT, outline=INK, width=ol)
    # Faixa âmbar de armamento + 2 fechos metálicos
    d.rectangle([p(4), p(17), p(32), p(21)], fill=AMBER_MID, outline=INK, width=5)
    rrect(d, 9, 9.5, 13, 15.5, radius=0.6, fill=STEEL_HI, outline=INK, width=5)
    rrect(d, 23, 9.5, 27, 15.5, radius=0.6, fill=STEEL_HI, outline=INK, width=5)
    # Cantoneiras reforçadas
    rrect(d, 3, 21.5, 8, 27.2, radius=0.8, fill=STEEL_DARK, outline=INK, width=5)
    rrect(d, 28, 21.5, 33, 27.2, radius=0.8, fill=STEEL_DARK, outline=INK, width=5)
    return finish(im, spec, seed=1011)


def draw_crate_medical(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 8
    # Alça superior + baú médico branco-encardido com cruz vermelha
    rrect(d, 12.5, 2.2, 23.5, 7.0, radius=1.2, fill=STEEL_MID, outline=INK, width=7)
    rrect(d, 4, 6.2, 32, 27.2, radius=2.2, fill=MED_WHITE, outline=INK, width=ol)
    rrect(d, 5.5, 7.5, 30.5, 12.2, radius=1.2, fill=MED_HI)
    d.line([(p(4.5), p(12.5)), (p(31.5), p(12.5))], fill=INK, width=6)
    # Cruz vermelha central
    d.rectangle([p(16.2), p(14.5), p(19.8), p(24.5)], fill=RED_MID)
    d.rectangle([p(13.0), p(17.7), p(23.0), p(21.3)], fill=RED_MID)
    # Fechos laterais
    rrect(d, 7.5, 10.5, 10.5, 15.0, radius=0.5, fill=STEEL_DARK, outline=INK, width=5)
    rrect(d, 25.5, 10.5, 28.5, 15.0, radius=0.5, fill=STEEL_DARK, outline=INK, width=5)
    return finish(im, spec, seed=1012)


def draw_crate_tech(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 8
    # Pelican hardcase blindado escuro com nervuras verticais e trava LED ciano
    rrect(d, 3, 6, 33, 27.2, radius=2.4, fill=STEEL_DARK, outline=INK, width=ol)
    rrect(d, 4.5, 7.2, 31.5, 12.5, radius=1.4, fill=STEEL_MID)
    d.line([(p(3.5), p(12.8)), (p(32.5), p(12.8))], fill=INK, width=6)
    # Nervuras verticais de proteção
    for rx in (8.5, 13.0, 23.0, 27.5):
        rrect(d, rx - 1.2, 14.5, rx + 1.2, 25.2, radius=0.6, fill=STEEL_MID, outline=INK, width=4)
    # Módulo de trava biométrica/eletrônica ciano no centro
    rrect(d, 15.0, 10.0, 21.0, 19.5, radius=1.0, fill=STEEL_LIGHT, outline=INK, width=6)
    rrect(d, 16.5, 12.0, 19.5, 16.5, radius=0.5, fill=CYAN_MID)
    d.ellipse([p(17.2), p(12.8), p(18.8), p(14.4)], fill=CYAN_HOT)
    return finish(im, spec, seed=1013)


# ---------------------------------------------------------------------------
# 3. 3 GATILHOS SECRETOS DA EXTRAÇÃO SILENCIOSA (off / on)
# ---------------------------------------------------------------------------
def draw_silent_lever(spec: SpriteSpec, active: bool) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 8
    # Pedestal + caixa disjuntora industrial (28x36, base y=35.5)
    rrect(d, 8, 22, 20, 35.2, radius=1.4, fill=STEEL_DARK, outline=INK, width=ol)
    rrect(d, 5, 31.5, 23, 35.4, radius=1.0, fill=STEEL_MID, outline=INK, width=ol)
    # Caixa de força superior
    rrect(d, 4, 6, 20, 24, radius=1.8, fill=OLIVE_DARK, outline=INK, width=ol)
    rrect(d, 6, 8, 18, 13, radius=1.0, fill=STEEL_MID, outline=INK, width=5)
    # Lâmpada piloto no topo (vermelha apagada/alerta -> ciano brilhante acesa!)
    lamp_col = CYAN_MID if active else RED_MID
    lamp_hi = CYAN_HOT if active else RED_HOT
    d.ellipse([p(9.5), p(1.5), p(14.5), p(6.5)], fill=lamp_col, outline=INK, width=6)
    d.ellipse([p(10.8), p(2.6), p(13.0), p(4.6)], fill=lamp_hi)
    # Medidor na caixa
    rrect(d, 7.5, 15, 16.5, 21, radius=0.8, fill=CYAN_DARK if active else STEEL_DARK, outline=INK, width=5)
    if active:
        d.rectangle([p(9), p(17), p(15), p(19)], fill=CYAN_HOT)
    else:
        d.rectangle([p(9), p(17.5), p(12), p(18.8)], fill=AMBER_MID)
    # Alavanca lateral direita (PARA BAIXO = off, PARA CIMA = on!)
    d.ellipse([p(18.5), p(13.0), p(22.5), p(17.0)], fill=STEEL_HI, outline=INK, width=6)
    tip_y = 6.5 if active else 23.5
    d.line([(p(20.5), p(15.0)), (p(25.2), p(tip_y))], fill=INK, width=12)
    d.line([(p(20.5), p(15.0)), (p(25.2), p(tip_y))], fill=STEEL_HI, width=5)
    d.ellipse([p(23.2), p(tip_y - 2.0), p(27.2), p(tip_y + 2.0)], fill=CYAN_MID if active else RED_MID, outline=INK, width=6)
    return finish(im, spec, seed=1020 + int(active))


def draw_hacker_terminal(spec: SpriteSpec, done: bool) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 8
    # Mesa improvisada clandestina + monitor CRT + antena de transmissão (36x42, base y=41.5)
    d.rectangle([p(5), p(26), p(9), p(41.2)], fill=STEEL_DARK, outline=INK, width=ol)
    d.rectangle([p(27), p(26), p(31), p(41.2)], fill=STEEL_DARK, outline=INK, width=ol)
    rrect(d, 3, 23, 33, 27.5, radius=1.2, fill=STEEL_MID, outline=INK, width=ol)
    # Torre/CPU improvisada embaixo da mesa
    rrect(d, 10, 29, 20, 41.0, radius=1.2, fill=STEEL_DARK, outline=INK, width=6)
    d.ellipse([p(12.5), p(32), p(14.8), p(34.3)], fill=CYAN_MID if done else GREEN_MID)
    # Antena clandestina saindo da direita
    d.line([(p(28), p(23)), (p(32), p(5))], fill=INK, width=9)
    d.line([(p(28), p(23)), (p(32), p(5))], fill=STEEL_HI, width=3)
    d.ellipse([p(29.8), p(3.0), p(34.2), p(7.4)], fill=CYAN_HOT if done else GREEN_MID, outline=INK, width=6)
    # Monitor CRT escuro robusto
    rrect(d, 5, 7, 27, 23.5, radius=2.0, fill=STEEL_DARK, outline=INK, width=ol)
    scr_bg = CYAN_DARK if done else GREEN_DARK
    scr_fg = CYAN_HOT if done else GREEN_HOT
    rrect(d, 7.5, 9.5, 24.5, 20.5, radius=1.0, fill=scr_bg, outline=INK, width=6)
    if done:
        # Checkmark / Uplink confirmado em ciano
        d.line([(p(11), p(15)), (p(14.5), p(18.2)), (p(21.5), p(11.8))], fill=scr_fg, width=9)
    else:
        # Linhas de código clandestino piscando em verde hacker
        d.rectangle([p(9.5), p(11.5), p(18.0), p(13.0)], fill=GREEN_MID)
        d.rectangle([p(9.5), p(14.5), p(22.0), p(16.0)], fill=scr_fg)
        d.rectangle([p(9.5), p(17.5), p(15.5), p(19.0)], fill=GREEN_MID)
    return finish(im, spec, seed=1030 + int(done))


def draw_override_panel(spec: SpriteSpec, opened: bool) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 8
    # Totem de segurança com leitor de cartão/circuito (28x38, base y=37.5)
    rrect(d, 9, 24, 19, 37.2, radius=1.2, fill=STEEL_DARK, outline=INK, width=ol)
    rrect(d, 5, 33.5, 23, 37.4, radius=1.0, fill=STEEL_MID, outline=INK, width=ol)
    # Painel principal
    rrect(d, 4, 5, 24, 26, radius=2.0, fill=STEEL_MID, outline=INK, width=ol)
    # Faixa de status no topo (âmbar/vermelho trancado -> ciano bypass feito)
    rrect(d, 7, 7.5, 21, 11.5, radius=0.8, fill=CYAN_MID if opened else AMBER_MID, outline=INK, width=5)
    # Teclado à esquerda
    for ky in (14.5, 17.8, 21.1):
        for kx in (7.5, 10.8):
            d.rectangle([p(kx), p(ky), p(kx + 2.0), p(ky + 2.0)], fill=STEEL_DARK)
    # Leitor de cartão/bypass à direita
    rrect(d, 15.5, 13.5, 21.5, 23.5, radius=1.0, fill=STEEL_DARK, outline=INK, width=5)
    if opened:
        # Cartão inserido brilhando em ciano
        rrect(d, 16.5, 15.0, 20.5, 22.0, radius=0.6, fill=CYAN_HOT)
    else:
        d.rectangle([p(17.8), p(15.5), p(19.2), p(21.5)], fill=RED_MID)
    return finish(im, spec, seed=1040 + int(opened))


# ---------------------------------------------------------------------------
# 4. TERMINAL DE EXTRAÇÃO SILENCIOSA (locked / ready, 36x56 -> 108x168)
# ---------------------------------------------------------------------------
def draw_extraction_silent(spec: SpriteSpec, ready: bool) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 9
    # Escotilha/porta blindada de saída clandestina (silhueta totalmente diferente da torre de alarme!)
    rrect(d, 3, 6, 33, 55.2, radius=2.5, fill=STEEL_DARK, outline=INK, width=ol)
    # Luz de cabeçalho (escura/âmbar trancada -> ciano-verde liberada!)
    rrect(d, 7, 2.5, 29, 9.5, radius=1.5, fill=STEEL_MID, outline=INK, width=ol)
    if ready:
        rrect(d, 10, 4.5, 26, 7.8, radius=0.8, fill=CYAN_MID)
        rrect(d, 13, 5.3, 23, 7.0, radius=0.5, fill=CYAN_HOT)
    else:
        rrect(d, 10, 4.5, 26, 7.8, radius=0.8, fill=RED_DARK)
        rrect(d, 16, 5.2, 20, 7.1, radius=0.5, fill=RED_MID)
    # Vão da escotilha de fuga
    rrect(d, 7, 13, 29, 53, radius=2.0, fill=(14, 24, 24, 255) if ready else STEEL_MID, outline=INK, width=ol)
    if ready:
        # Escotilha aberta mostrando escada/saída iluminada em ciano suave!
        rrect(d, 9.5, 15.5, 26.5, 51, radius=1.4, fill=CYAN_DARK)
        for ry in (22, 30, 38, 46):
            d.line([(p(13), p(ry)), (p(23), p(ry))], fill=CYAN_HOT, width=7)
        d.line([(p(13), p(17)), (p(13), p(50))], fill=CYAN_MID, width=6)
        d.line([(p(23), p(17)), (p(23), p(50))], fill=CYAN_MID, width=6)
    else:
        # Porta blindada fechada com volante de trava pesado e barra diagonal
        d.line([(p(8), p(33)), (p(28), p(33))], fill=INK, width=10)
        d.ellipse([p(12), p(27), p(24), p(39)], fill=RUST_DARK, outline=INK, width=8)
        d.ellipse([p(15), p(30), p(21), p(36)], fill=STEEL_DARK, outline=INK, width=6)
        d.rectangle([p(10), p(18), p(26), p(22)], fill=AMBER_DARK, outline=INK, width=5)
    rivet(d, 5.5, 14, 0.7)
    rivet(d, 30.5, 14, 0.7)
    rivet(d, 5.5, 50, 0.7)
    rivet(d, 30.5, 50, 0.7)
    return finish(im, spec, seed=1050 + int(ready))


DRAWERS = {
    "icon_multitool": draw_icon_multitool,
    "icon_save_slot": draw_icon_save_slot,
    "icon_brightness": draw_icon_brightness,
    "prop_crate_military": draw_crate_military,
    "prop_crate_medical": draw_crate_medical,
    "prop_crate_tech": draw_crate_tech,
    "prop_silent_lever_off": lambda s: draw_silent_lever(s, False),
    "prop_silent_lever_on": lambda s: draw_silent_lever(s, True),
    "prop_hacker_terminal_idle": lambda s: draw_hacker_terminal(s, False),
    "prop_hacker_terminal_done": lambda s: draw_hacker_terminal(s, True),
    "prop_override_panel_locked": lambda s: draw_override_panel(s, False),
    "prop_override_panel_open": lambda s: draw_override_panel(s, True),
    "prop_extraction_silent_locked": lambda s: draw_extraction_silent(s, False),
    "prop_extraction_silent_ready": lambda s: draw_extraction_silent(s, True),
}


def generate_all() -> dict[str, Image.Image]:
    images: dict[str, Image.Image] = {}
    for spec in P4_SPECS:
        im = DRAWERS[spec.key](spec)
        out_path = STAGED_DIR / spec.rel_path
        out_path.parent.mkdir(parents=True, exist_ok=True)
        im.save(out_path, format="PNG", optimize=True)
        images[spec.key] = im
        print(f"  [OK] {spec.key:30s} -> {spec.rel_path:40s} HD {im.width}x{im.height}")
    return images


def verify_qa(images: dict[str, Image.Image]) -> None:
    errors: list[str] = []
    for spec in P4_SPECS:
        im = images[spec.key]
        if im.mode != "RGBA":
            errors.append(f"{spec.key}: modo != RGBA")
        if im.size != (spec.hd_w, spec.hd_h):
            errors.append(f"{spec.key}: tamanho {im.size} != ({spec.hd_w}, {spec.hd_h})")
        if im.getchannel("A").getbbox() is None:
            errors.append(f"{spec.key}: vazio")
        lo, _ = im.getchannel("A").getextrema()
        if lo > 0:
            errors.append(f"{spec.key}: sem alpha transparente")
    if errors:
        raise RuntimeError("FALHA QA:\n- " + "\n- ".join(errors))
    print(f"[QA PASS] Todos os {len(P4_SPECS)} PNGs HD 3x do P4 aprovados (staging).")


def build_qa_sheet(images: dict[str, Image.Image]) -> Path:
    QA_DIR.mkdir(parents=True, exist_ok=True)
    cols = 7
    rows = 2
    cell_w, cell_h = 176, 232
    margin = 20
    header_h = 46
    w = margin * 2 + cols * cell_w
    h = header_h + rows * cell_h + margin
    canvas = Image.new("RGBA", (w, h), (11, 15, 14, 255))
    draw = ImageDraw.Draw(canvas)
    draw.text(
        (margin, 14),
        "QA LOTE P4 (STAGING HD 3x | MULTITOOL + CAIXAS TEMATICAS + 3 GATILHOS SECRETOS + EXTRACAO SILENCIOSA)",
        fill=(210, 232, 220, 255),
    )

    for idx, spec in enumerate(P4_SPECS):
        r, c = divmod(idx, cols)
        x0 = margin + c * cell_w
        y0 = header_h + r * cell_h
        bw, bh = cell_w - 10, cell_h - 38
        bg = draw_checkerboard(bw, bh, tile=8)
        bdraw = ImageDraw.Draw(bg)
        bdraw.rectangle([bw // 2, 0, bw, bh], fill=(17, 23, 21, 255))
        canvas.paste(bg, (x0, y0))
        draw.rectangle([x0, y0, x0 + bw, y0 + bh], outline=(62, 82, 74, 255))

        im = images[spec.key]
        scale = min((bw - 16) / im.width, (bh - 16) / im.height, 1.4)
        pw = max(1, int(round(im.width * scale)))
        ph = max(1, int(round(im.height * scale)))
        prev = im.resize((pw, ph), Image.Resampling.BICUBIC)
        canvas.paste(prev, (x0 + (bw - pw) // 2, y0 + (bh - ph) // 2), prev)

        draw.text((x0 + 2, y0 + bh + 4), spec.key[:26], fill=(208, 228, 218, 255))
        draw.text((x0 + 2, y0 + bh + 18), f"{spec.logical_w}x{spec.logical_h} -> {im.width}x{im.height}", fill=(128, 156, 144, 255))

    out_qa = QA_DIR / "contact_sheet_p4_vector.png"
    canvas.save(out_qa, format="PNG", optimize=True)
    print(f"[QA SHEET] Salvo em: {out_qa}")
    return out_qa


def publish_to_public() -> None:
    for spec in P4_SPECS:
        src = STAGED_DIR / spec.rel_path
        dst = PUB_ASSETS / spec.rel_path
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)

    with open(CATALOG_PATH, "r", encoding="utf-8") as f:
        catalog = json.load(f)

    assets = catalog["assets"]
    for spec in P4_SPECS:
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

    print(f"[PUBLISH OK] {len(P4_SPECS)} assets do P4 publicados. Total no catálogo: {len(assets)}.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Gera Lote P4 vetorial HD 3x.")
    parser.add_argument("--publish", action="store_true", help="Publica em public/assets e asset_catalog.json.")
    args = parser.parse_args()

    images = generate_all()
    verify_qa(images)
    build_qa_sheet(images)
    if args.publish:
        publish_to_public()


if __name__ == "__main__":
    main()
