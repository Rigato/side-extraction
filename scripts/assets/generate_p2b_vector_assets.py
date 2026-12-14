#!/usr/bin/env python3
"""Gerador Vetorial/Procedural HD 3x da Onda P2-B (Inimigos, Mutantes, Anomalias e Boss).

Gera 20 novos PNGs HD 3x (pixelDensity: 3) no estilo "Noir Industrial Recortado"
com supersampling 4x -> downscale LANCZOS, seguindo exatamente o contrato de
rig modular Chibi 1.6H (4 peças) para humanoides/boss e sprites dedicados 2-frame
para mutantes e anomalias:

  1. Corporativo Pesado / Juggernaut (4 peças, rig 1.6H padrão):
     - char_heavy_body (36x44), char_heavy_backpack (20x24),
       char_heavy_foot (14x10), char_heavy_hand (10x10)
  2. Pesquisador / Técnico Hazmat (4 peças, rig 1.6H padrão):
     - char_researcher_body (36x44), char_researcher_backpack (20x24),
       char_researcher_foot (14x10), char_researcher_hand (10x10)
  3. Mutantes Subterrâneos (4 sprites, 2 frames cada):
     - enemy_mutant_stalker_idle / _move (36x28)
     - enemy_mutant_brute_idle / _move   (44x48)
  4. Anomalias Ambientais (4 sprites, 2 frames cada):
     - fx_anomaly_electric_1 / _2 (48x48)
     - fx_anomaly_thermal_1 / _2  (48x48)
  5. Chefe de Setor — "Vigia de Caldeira" (4 peças, rig Boss ~1.45x):
     - boss_warden_body (52x64), boss_warden_backpack (28x34),
       boss_warden_foot (20x14), boss_warden_hand (14x14)

Todos marcados com a tag "ai-upgrade-pending" para troca plug-and-play via
Nano Banana após reset da cota.

Uso:
  python3 scripts/assets/generate_p2b_vector_assets.py           # STAGING + QA (não toca em public/assets)
  python3 scripts/assets/generate_p2b_vector_assets.py --publish # publica em public/assets + asset_catalog.json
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
BATCH_DIR = REPO_ROOT / "art-raw" / "chibi" / "p2b-vector"
STAGED_DIR = BATCH_DIR / "staged"
QA_DIR = BATCH_DIR / "qa"
PUB_ASSETS = REPO_ROOT / "public" / "assets"
CATALOG_PATH = PUB_ASSETS / "asset_catalog.json"

S_PER_LOG = PIXEL_DENSITY * 4  # 12 px internos por 1 px lógico

# Paleta Noir Industrial 70/25/5
INK = (15, 19, 18, 255)
INK_SOFT = (28, 33, 32, 255)
SLATE_DARK = (34, 42, 48, 255)
SLATE_MID = (54, 66, 74, 255)
SLATE_LIGHT = (84, 98, 108, 255)
SLATE_HI = (118, 134, 144, 255)
HAZ_DARK = (92, 88, 48, 255)
HAZ_MID = (138, 132, 74, 255)
HAZ_LIGHT = (176, 168, 98, 255)
IRON_DARK = (44, 38, 36, 255)
IRON_MID = (68, 60, 56, 255)
IRON_LIGHT = (98, 86, 78, 255)
RUST_DARK = (92, 42, 28, 255)
RUST_MID = (142, 66, 38, 255)
RUST_HI = (182, 92, 52, 255)
SKIN_DARK = (72, 78, 74, 255)
SKIN_MID = (108, 116, 110, 255)
SKIN_LIGHT = (142, 150, 142, 255)
BRUTE_DARK = (56, 48, 48, 255)
BRUTE_MID = (86, 74, 72, 255)
BRUTE_LIGHT = (116, 100, 96, 255)
TOXIC_DARK = (84, 128, 34, 255)
TOXIC_MID = (164, 224, 56, 255)
TOXIC_HOT = (232, 255, 168, 255)
CYAN_DARK = (20, 104, 100, 255)
CYAN_MID = (45, 212, 191, 255)
CYAN_HOT = (196, 254, 248, 255)
AMBER_DARK = (168, 76, 16, 255)
AMBER_MID = (245, 158, 11, 255)
AMBER_HOT = (254, 240, 138, 255)
RED_DARK = (136, 24, 24, 255)
RED_MID = (239, 68, 68, 255)
RED_HOT = (255, 178, 168, 255)

# Sockets canônicos do rig modular humanoide 1.6H (idênticos ao corporate/operator)
HUMANOID_BODY_PIVOT = {"x": 18.0, "y": 44.0}
HUMANOID_BODY_SOCKETS = {
    "back": {"x": 7.5, "y": 31.0},
    "weapon_anchor": {"x": 25.0, "y": 34.0},
    "eye": {"x": 24.0, "y": 14.5},
    "feet_origin": {"x": 18.0, "y": 44.0},
}
HUMANOID_PACK_PIVOT = {"x": 16.0, "y": 12.0}
HUMANOID_PACK_SOCKETS = {"back": {"x": 16.0, "y": 12.0}}
HUMANOID_FOOT_PIVOT = {"x": 7.0, "y": 10.0}
HUMANOID_FOOT_SOCKETS = {"sole": {"x": 7.0, "y": 10.0}, "ankle": {"x": 7.0, "y": 2.0}}
HUMANOID_HAND_PIVOT = {"x": 5.0, "y": 5.0}
HUMANOID_HAND_SOCKETS = {"grip": {"x": 5.0, "y": 5.0}}

# Sockets proporcionais ~1.45x do Chefe de Setor ("Vigia de Caldeira")
BOSS_BODY_PIVOT = {"x": 26.0, "y": 64.0}
BOSS_BODY_SOCKETS = {
    "back": {"x": 11.0, "y": 45.0},
    "weapon_anchor": {"x": 36.0, "y": 49.0},
    "eye": {"x": 34.5, "y": 21.0},
    "feet_origin": {"x": 26.0, "y": 64.0},
}
BOSS_PACK_PIVOT = {"x": 22.5, "y": 17.0}
BOSS_PACK_SOCKETS = {"back": {"x": 22.5, "y": 17.0}}
BOSS_FOOT_PIVOT = {"x": 10.0, "y": 14.0}
BOSS_FOOT_SOCKETS = {"sole": {"x": 10.0, "y": 14.0}, "ankle": {"x": 10.0, "y": 3.0}}
BOSS_HAND_PIVOT = {"x": 7.0, "y": 7.0}
BOSS_HAND_SOCKETS = {"grip": {"x": 7.0, "y": 7.0}}

HEAVY_SPECS: list[SpriteSpec] = [
    SpriteSpec(
        key="char_heavy_body",
        category="characters",
        rel_path="characters/heavy/body.png",
        logical_w=36,
        logical_h=44,
        align="bottom",
        pad_hd=0,
        pivot=HUMANOID_BODY_PIVOT,
        sockets=HUMANOID_BODY_SOCKETS,
        fallback={"shape": "capsule", "color": "#36424a", "label": "HEAVY"},
        tags=["enemy", "faction:corporate", "elite", "rig:body", "emissive", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="char_heavy_backpack",
        category="characters",
        rel_path="characters/heavy/backpack.png",
        logical_w=20,
        logical_h=24,
        align="center-right",
        pad_hd=0,
        pivot=HUMANOID_PACK_PIVOT,
        sockets=HUMANOID_PACK_SOCKETS,
        fallback={"shape": "rect", "color": "#2b353c", "label": "HVY PACK"},
        tags=["enemy", "faction:corporate", "elite", "rig:backpack", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="char_heavy_foot",
        category="characters",
        rel_path="characters/heavy/foot.png",
        logical_w=14,
        logical_h=10,
        align="bottom",
        pad_hd=0,
        pivot=HUMANOID_FOOT_PIVOT,
        sockets=HUMANOID_FOOT_SOCKETS,
        fallback={"shape": "capsule", "color": "#232b30", "label": "HVY FOOT"},
        tags=["enemy", "faction:corporate", "elite", "rig:foot", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="char_heavy_hand",
        category="characters",
        rel_path="characters/heavy/hand.png",
        logical_w=10,
        logical_h=10,
        align="center",
        pad_hd=0,
        pivot=HUMANOID_HAND_PIVOT,
        sockets=HUMANOID_HAND_SOCKETS,
        fallback={"shape": "circle", "color": "#36424a", "label": "HVY HAND"},
        tags=["enemy", "faction:corporate", "elite", "rig:hand", "ai-upgrade-pending"],
    ),
]

RESEARCHER_SPECS: list[SpriteSpec] = [
    SpriteSpec(
        key="char_researcher_body",
        category="characters",
        rel_path="characters/researcher/body.png",
        logical_w=36,
        logical_h=44,
        align="bottom",
        pad_hd=0,
        pivot=HUMANOID_BODY_PIVOT,
        sockets=HUMANOID_BODY_SOCKETS,
        fallback={"shape": "capsule", "color": "#8a844a", "label": "TECH"},
        tags=["enemy", "faction:researcher", "rig:body", "emissive", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="char_researcher_backpack",
        category="characters",
        rel_path="characters/researcher/backpack.png",
        logical_w=20,
        logical_h=24,
        align="center-right",
        pad_hd=0,
        pivot=HUMANOID_PACK_PIVOT,
        sockets=HUMANOID_PACK_SOCKETS,
        fallback={"shape": "rect", "color": "#5c6048", "label": "LAB PACK"},
        tags=["enemy", "faction:researcher", "rig:backpack", "emissive", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="char_researcher_foot",
        category="characters",
        rel_path="characters/researcher/foot.png",
        logical_w=14,
        logical_h=10,
        align="bottom",
        pad_hd=0,
        pivot=HUMANOID_FOOT_PIVOT,
        sockets=HUMANOID_FOOT_SOCKETS,
        fallback={"shape": "capsule", "color": "#3c4036", "label": "LAB FOOT"},
        tags=["enemy", "faction:researcher", "rig:foot", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="char_researcher_hand",
        category="characters",
        rel_path="characters/researcher/hand.png",
        logical_w=10,
        logical_h=10,
        align="center",
        pad_hd=0,
        pivot=HUMANOID_HAND_PIVOT,
        sockets=HUMANOID_HAND_SOCKETS,
        fallback={"shape": "circle", "color": "#5c6048", "label": "LAB HAND"},
        tags=["enemy", "faction:researcher", "rig:hand", "ai-upgrade-pending"],
    ),
]

MUTANT_SPECS: list[SpriteSpec] = [
    SpriteSpec(
        key="enemy_mutant_stalker_idle",
        category="characters",
        rel_path="characters/mutants/stalker_idle.png",
        logical_w=36,
        logical_h=28,
        align="bottom",
        pad_hd=0,
        pivot={"x": 18.0, "y": 28.0},
        sockets={"eye": {"x": 28.0, "y": 11.5}, "feet_origin": {"x": 18.0, "y": 28.0}},
        fallback={"shape": "capsule", "color": "#6c746e", "label": "STALKER"},
        tags=["enemy", "faction:mutant", "melee", "emissive", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="enemy_mutant_stalker_move",
        category="characters",
        rel_path="characters/mutants/stalker_move.png",
        logical_w=36,
        logical_h=28,
        align="bottom",
        pad_hd=0,
        pivot={"x": 18.0, "y": 28.0},
        sockets={"eye": {"x": 29.5, "y": 10.5}, "feet_origin": {"x": 18.0, "y": 28.0}},
        fallback={"shape": "capsule", "color": "#7b847d", "label": "STALKER"},
        tags=["enemy", "faction:mutant", "melee", "emissive", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="enemy_mutant_brute_idle",
        category="characters",
        rel_path="characters/mutants/brute_idle.png",
        logical_w=44,
        logical_h=48,
        align="bottom",
        pad_hd=0,
        pivot={"x": 22.0, "y": 48.0},
        sockets={"eye": {"x": 33.5, "y": 17.5}, "feet_origin": {"x": 22.0, "y": 48.0}},
        fallback={"shape": "capsule", "color": "#584c4a", "label": "BRUTE"},
        tags=["enemy", "faction:mutant", "heavy", "melee", "emissive", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="enemy_mutant_brute_move",
        category="characters",
        rel_path="characters/mutants/brute_move.png",
        logical_w=44,
        logical_h=48,
        align="bottom",
        pad_hd=0,
        pivot={"x": 22.0, "y": 48.0},
        sockets={"eye": {"x": 35.0, "y": 16.5}, "feet_origin": {"x": 22.0, "y": 48.0}},
        fallback={"shape": "capsule", "color": "#685856", "label": "BRUTE"},
        tags=["enemy", "faction:mutant", "heavy", "melee", "emissive", "ai-upgrade-pending"],
    ),
]

ANOMALY_SPECS: list[SpriteSpec] = [
    SpriteSpec(
        key="fx_anomaly_electric_1",
        category="world/props",
        rel_path="world/props/fx_anomaly_electric_1.png",
        logical_w=48,
        logical_h=48,
        align="center",
        pad_hd=0,
        pivot={"x": 24, "y": 24},
        sockets={},
        fallback={"shape": "circle", "color": "#2dd4bf", "label": "ELEC"},
        tags=["fx", "hazard", "anomaly", "electric", "emissive", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="fx_anomaly_electric_2",
        category="world/props",
        rel_path="world/props/fx_anomaly_electric_2.png",
        logical_w=48,
        logical_h=48,
        align="center",
        pad_hd=0,
        pivot={"x": 24, "y": 24},
        sockets={},
        fallback={"shape": "circle", "color": "#38bdf8", "label": "ELEC"},
        tags=["fx", "hazard", "anomaly", "electric", "emissive", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="fx_anomaly_thermal_1",
        category="world/props",
        rel_path="world/props/fx_anomaly_thermal_1.png",
        logical_w=48,
        logical_h=48,
        align="center",
        pad_hd=0,
        pivot={"x": 24, "y": 24},
        sockets={},
        fallback={"shape": "circle", "color": "#f59e0b", "label": "THERM"},
        tags=["fx", "hazard", "anomaly", "thermal", "emissive", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="fx_anomaly_thermal_2",
        category="world/props",
        rel_path="world/props/fx_anomaly_thermal_2.png",
        logical_w=48,
        logical_h=48,
        align="center",
        pad_hd=0,
        pivot={"x": 24, "y": 24},
        sockets={},
        fallback={"shape": "circle", "color": "#ea580c", "label": "THERM"},
        tags=["fx", "hazard", "anomaly", "thermal", "emissive", "ai-upgrade-pending"],
    ),
]

BOSS_SPECS: list[SpriteSpec] = [
    SpriteSpec(
        key="boss_warden_body",
        category="characters",
        rel_path="characters/boss_warden/body.png",
        logical_w=52,
        logical_h=64,
        align="bottom",
        pad_hd=0,
        pivot=BOSS_BODY_PIVOT,
        sockets=BOSS_BODY_SOCKETS,
        fallback={"shape": "capsule", "color": "#5c4238", "label": "WARDEN"},
        tags=["enemy", "boss", "rig:body", "emissive", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="boss_warden_backpack",
        category="characters",
        rel_path="characters/boss_warden/backpack.png",
        logical_w=28,
        logical_h=34,
        align="center-right",
        pad_hd=0,
        pivot=BOSS_PACK_PIVOT,
        sockets=BOSS_PACK_SOCKETS,
        fallback={"shape": "rect", "color": "#6b3c28", "label": "BOILER"},
        tags=["enemy", "boss", "rig:backpack", "emissive", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="boss_warden_foot",
        category="characters",
        rel_path="characters/boss_warden/foot.png",
        logical_w=20,
        logical_h=14,
        align="bottom",
        pad_hd=0,
        pivot=BOSS_FOOT_PIVOT,
        sockets=BOSS_FOOT_SOCKETS,
        fallback={"shape": "capsule", "color": "#362e2b", "label": "B FOOT"},
        tags=["enemy", "boss", "rig:foot", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="boss_warden_hand",
        category="characters",
        rel_path="characters/boss_warden/hand.png",
        logical_w=14,
        logical_h=14,
        align="center",
        pad_hd=0,
        pivot=BOSS_HAND_PIVOT,
        sockets=BOSS_HAND_SOCKETS,
        fallback={"shape": "circle", "color": "#4c3e39", "label": "B HAND"},
        tags=["enemy", "boss", "rig:hand", "ai-upgrade-pending"],
    ),
]

ALL_SPECS: list[SpriteSpec] = HEAVY_SPECS + RESEARCHER_SPECS + MUTANT_SPECS + ANOMALY_SPECS + BOSS_SPECS


# ---------------------------------------------------------------------------
# Helpers de desenho (12 px internos por 1 px lógico)
# ---------------------------------------------------------------------------
def make_canvas(spec: SpriteSpec) -> tuple[Image.Image, ImageDraw.ImageDraw]:
    im = Image.new("RGBA", (spec.logical_w * S_PER_LOG, spec.logical_h * S_PER_LOG), (0, 0, 0, 0))
    return im, ImageDraw.Draw(im)


def p(val: float) -> int:
    return int(round(val * S_PER_LOG))


def rrect(d: ImageDraw.ImageDraw, x0: float, y0: float, x1: float, y1: float, radius: float = 1.0, **kw) -> None:
    d.rounded_rectangle([p(x0), p(y0), p(x1), p(y1)], radius=p(radius), **kw)


def poly(d: ImageDraw.ImageDraw, pts: list[tuple[float, float]], fill, outline=INK, width_px: int = 10) -> None:
    spts = [(p(x), p(y)) for x, y in pts]
    d.polygon(spts, fill=fill)
    if outline is not None and width_px > 0:
        d.line(spts + [spts[0]], fill=outline, width=width_px, joint="curve")


def rivet(d: ImageDraw.ImageDraw, x: float, y: float, r_log: float = 0.6) -> None:
    cx, cy, r = p(x), p(y), max(2, int(round(r_log * S_PER_LOG)))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=INK)
    r2 = max(1, int(round(r * 0.55)))
    d.ellipse([cx - r2, cy - r2, cx + r2, cy + r2], fill=SLATE_HI)


def finish_sprite(im: Image.Image, spec: SpriteSpec, seed: int, weather: int = 8) -> Image.Image:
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
# 1. CORPORATIVO PESADO / JUGGERNAUT (36x44 rig padrão, silhueta super blindada)
# ---------------------------------------------------------------------------
def draw_heavy_body(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 11
    # Torso blindado largo (y=24..40.5 — deixa ~3.5 px embaixo para encaixe das botas em y=44)
    rrect(d, 5.5, 24.0, 30.5, 40.5, radius=3.5, fill=SLATE_DARK, outline=INK, width=ol)
    # Placa cerâmica peitoral com faixa de perigo âmbar
    rrect(d, 9.0, 26.2, 28.5, 37.5, radius=2.2, fill=SLATE_MID, outline=INK, width=9)
    rrect(d, 10.5, 29.8, 27.5, 32.2, radius=0.6, fill=AMBER_MID, outline=INK, width=7)
    # Ombreira pesada esquerda (lado frontal visível)
    rrect(d, 4.0, 23.0, 14.5, 33.0, radius=3.0, fill=SLATE_LIGHT, outline=INK, width=ol)
    rivet(d, 7.2, 26.2, 0.7)
    rivet(d, 11.4, 26.2, 0.7)
    # Gola balística alta protegendo o pescoço
    rrect(d, 7.5, 21.0, 28.5, 26.8, radius=2.0, fill=SLATE_DARK, outline=INK, width=ol)

    # Cabeça Chibi 1.6H enorme — Capacete Juggernaut Altyn/Balístico (y=2.5..24.0)
    d.ellipse([p(4.5), p(2.5), p(31.5), p(24.5)], fill=SLATE_MID, outline=INK, width=ol)
    # Highlight superior do capacete
    d.arc([p(7.5), p(4.8), p(28.5), p(18.0)], start=195, end=335, fill=SLATE_HI, width=14)
    # Escudo facial blindado basculante (faceplate pesado cobrindo a frente direita!)
    rrect(d, 15.0, 9.2, 32.5, 22.8, radius=3.0, fill=SLATE_DARK, outline=INK, width=ol)
    rrect(d, 16.5, 10.2, 31.0, 12.6, radius=1.0, fill=SLATE_LIGHT)
    # Visor fenda blindada vermelho incandescente (alinhado ao socket eye 24.0, 14.5)
    rrect(d, 19.2, 13.0, 31.2, 16.5, radius=1.1, fill=RED_DARK, outline=INK, width=8)
    rrect(d, 20.2, 13.6, 30.2, 15.9, radius=0.7, fill=RED_MID)
    rrect(d, 22.0, 14.0, 28.8, 15.1, radius=0.4, fill=RED_HOT)
    # Grade de respiração na parte inferior do escudo facial
    for gx in (20.5, 23.0, 25.5, 28.0):
        d.line([(p(gx), p(18.2)), (p(gx), p(21.2))], fill=INK, width=7)
    # Dobradiça lateral do escudo facial
    d.ellipse([p(12.2), p(11.6), p(17.4), p(16.8)], fill=SLATE_LIGHT, outline=INK, width=8)
    rivet(d, 14.8, 14.2, 0.7)
    return finish_sprite(im, spec, seed=601)


def draw_heavy_backpack(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 10
    # Mochila blindada / unidade de energia pesada (encaixe direito x=16, y=12)
    rrect(d, 3.0, 3.5, 17.5, 21.0, radius=2.4, fill=SLATE_DARK, outline=INK, width=ol)
    rrect(d, 4.5, 5.0, 15.5, 11.5, radius=1.2, fill=SLATE_MID, outline=INK, width=7)
    # Faixa hazard âmbar + antena curta
    rrect(d, 4.5, 13.0, 15.0, 15.5, radius=0.5, fill=AMBER_MID, outline=INK, width=6)
    d.line([(p(6.5), p(3.8)), (p(4.5), p(0.8))], fill=INK, width=10)
    d.ellipse([p(3.5), p(0.2), p(5.8), p(2.4)], fill=RED_MID, outline=INK, width=5)
    rivet(d, 6.2, 18.2, 0.65)
    rivet(d, 13.2, 18.2, 0.65)
    return finish_sprite(im, spec, seed=602)


def draw_boot(spec: SpriteSpec, body_col, sole_col, toe_col, seed: int) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 9
    w, h = spec.logical_w, spec.logical_h
    # Cano da bota + biqueira apontando para a direita, sola rente a y = h - 0.5
    poly(
        d,
        [
            (w * 0.22, h * 0.14),
            (w * 0.64, h * 0.14),
            (w * 0.68, h * 0.48),
            (w * 0.92, h * 0.58),
            (w * 0.92, h * 0.92),
            (w * 0.14, h * 0.92),
        ],
        body_col,
        width_px=ol,
    )
    # Sola reforçada
    rrect(d, w * 0.14, h * 0.76, w * 0.92, h * 0.95, radius=0.6, fill=sole_col, outline=INK, width=7)
    # Biqueira metálica
    rrect(d, w * 0.68, h * 0.56, w * 0.90, h * 0.80, radius=0.8, fill=toe_col, outline=INK, width=6)
    return finish_sprite(im, spec, seed=seed)


def draw_glove(spec: SpriteSpec, col, hi_col, seed: int) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 9
    w, h = spec.logical_w, spec.logical_h
    d.ellipse([p(w * 0.14), p(h * 0.14), p(w * 0.86), p(h * 0.86)], fill=col, outline=INK, width=ol)
    d.ellipse([p(w * 0.28), p(h * 0.24), p(w * 0.64), p(h * 0.56)], fill=hi_col)
    return finish_sprite(im, spec, seed=seed)


# ---------------------------------------------------------------------------
# 2. PESQUISADOR / TÉCNICO HAZMAT (36x44 rig padrão)
# ---------------------------------------------------------------------------
def draw_researcher_body(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 11
    # Traje hazmat amarelo-oliva encardido (y=24..40.5)
    rrect(d, 7.5, 24.0, 28.5, 40.5, radius=3.5, fill=HAZ_MID, outline=INK, width=ol)
    rrect(d, 8.8, 25.2, 27.0, 29.0, radius=1.5, fill=HAZ_LIGHT)
    # Zíper central / fita de vedação preta + crachá ciano no peito
    d.line([(p(20.5), p(24.5)), (p(20.5), p(40.0))], fill=INK, width=9)
    rrect(d, 22.2, 28.8, 26.8, 32.8, radius=0.8, fill=SLATE_DARK, outline=INK, width=6)
    rrect(d, 23.2, 29.8, 25.8, 31.8, radius=0.4, fill=CYAN_MID)
    # Cinto técnico escuro
    rrect(d, 7.4, 35.5, 28.6, 38.6, radius=0.8, fill=SLATE_DARK, outline=INK, width=8)
    rrect(d, 18.5, 35.2, 22.8, 39.0, radius=0.6, fill=SLATE_LIGHT, outline=INK, width=6)

    # Capuz Hazmat grande Chibi 1.6H (y=2.8..24.5)
    d.ellipse([p(5.5), p(2.8), p(30.5), p(24.8)], fill=HAZ_MID, outline=INK, width=ol)
    d.arc([p(8.2), p(5.0), p(27.5), p(17.5)], start=195, end=330, fill=HAZ_LIGHT, width=13)
    # Colarinho de vedação metálico
    rrect(d, 8.5, 22.0, 27.5, 25.6, radius=1.4, fill=SLATE_MID, outline=INK, width=9)

    # Amplo visor de vidro panorâmico ciano-frio (eye em 24.0, 14.5)
    rrect(d, 15.2, 7.6, 30.8, 19.6, radius=3.8, fill=SLATE_DARK, outline=INK, width=ol)
    rrect(d, 16.8, 9.0, 29.5, 18.2, radius=2.8, fill=CYAN_DARK, outline=INK, width=7)
    rrect(d, 17.8, 9.8, 28.6, 17.4, radius=2.2, fill=CYAN_MID)
    # Reflexo diagonal no visor de vidro
    poly(d, [(19.0, 10.6), (23.2, 10.6), (20.4, 15.8), (18.4, 15.8)], CYAN_HOT, outline=None, width_px=0)
    # Filtro respirador pequeno no queixo
    rrect(d, 23.0, 19.0, 29.8, 23.4, radius=1.2, fill=SLATE_MID, outline=INK, width=8)
    return finish_sprite(im, spec, seed=605)


def draw_researcher_backpack(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 10
    # Cilindro duplo de oxigênio/amostras com tubo bioluminescente ciano
    rrect(d, 4.5, 3.0, 16.8, 21.5, radius=3.0, fill=SLATE_MID, outline=INK, width=ol)
    rrect(d, 6.2, 6.5, 12.6, 17.5, radius=1.6, fill=CYAN_DARK, outline=INK, width=7)
    rrect(d, 7.2, 8.2, 11.6, 16.2, radius=1.0, fill=CYAN_MID)
    rrect(d, 8.0, 9.2, 9.6, 15.0, radius=0.5, fill=CYAN_HOT)
    # Válvula superior
    rrect(d, 7.5, 1.4, 13.8, 4.2, radius=0.8, fill=HAZ_MID, outline=INK, width=7)
    return finish_sprite(im, spec, seed=606)


# ---------------------------------------------------------------------------
# 3. MUTANTES SUBTERRÂNEOS (silhuetas inconfundíveis no cone da lanterna!)
# ---------------------------------------------------------------------------
def draw_mutant_stalker(spec: SpriteSpec, moving: bool) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 10
    # Rastejador quadrúpede ágil (36x28, apontando para direita, pés em y=27.5)
    # Pernas traseiras (esquerda)
    if moving:
        poly(d, [(5.5, 15.0), (11.5, 15.0), (5.5, 22.0), (2.0, 27.2), (6.5, 27.2), (10.5, 21.5)], SKIN_DARK, width_px=ol)
        poly(d, [(20.5, 15.0), (26.5, 15.0), (32.5, 22.5), (34.5, 27.2), (29.8, 27.2), (25.5, 21.0)], SKIN_DARK, width_px=ol)
    else:
        poly(d, [(6.5, 15.5), (12.5, 15.5), (8.5, 22.0), (6.2, 27.2), (10.8, 27.2), (12.8, 22.0)], SKIN_DARK, width_px=ol)
        poly(d, [(20.0, 15.5), (25.8, 15.5), (27.8, 22.2), (30.5, 27.2), (25.5, 27.2), (23.2, 21.5)], SKIN_DARK, width_px=ol)

    # Espinhos dorsais serrilhados ao longo da coluna
    for sx, sy, sh in [(9.0, 10.5, 5.2), (13.8, 8.8, 6.0), (18.8, 8.6, 5.4), (23.2, 9.8, 4.2)]:
        poly(d, [(sx - 2.2, sy + 2.5), (sx - 0.8, sy - sh * 0.55), (sx + 2.4, sy + 2.5)], RUST_DARK, width_px=8)

    # Dorso encurvado magro (pele pálida cinza-esverdeada)
    y_shift = -1.0 if moving else 0.0
    poly(
        d,
        [
            (6.0, 16.5 + y_shift),
            (12.5, 10.2 + y_shift),
            (22.5, 9.8 + y_shift),
            (28.0, 14.2 + y_shift),
            (24.0, 19.2 + y_shift),
            (11.0, 19.5 + y_shift),
        ],
        SKIN_MID,
        width_px=ol,
    )
    # Costelas / marcas escuras
    for rx in (13.5, 16.8, 20.0):
        d.line([(p(rx), p(12.8 + y_shift)), (p(rx - 1.2), p(17.5 + y_shift))], fill=SKIN_DARK, width=6)

    # Cabeça predatória projetada para frente direita + mandíbula + olhos vermelhos
    hx = 29.5 if moving else 28.0
    hy = 11.2 + y_shift
    poly(
        d,
        [(hx - 5.2, hy - 3.6), (hx + 3.2, hy - 2.8), (hx + 5.2, hy + 1.8), (hx + 1.6, hy + 5.2), (hx - 4.2, hy + 4.0)],
        SKIN_LIGHT,
        width_px=ol,
    )
    # Dentes/mandíbula escura
    d.line([(p(hx + 0.5), p(hy + 2.6)), (p(hx + 4.4), p(hy + 2.2))], fill=INK, width=7)
    # Dois olhos brilhantes vermelho-âmbar
    d.ellipse([p(hx - 0.8), p(hy - 1.5), p(hx + 2.2), p(hy + 1.3)], fill=RED_MID, outline=INK, width=6)
    d.ellipse([p(hx + 0.2), p(hy - 0.8), p(hx + 1.4), p(hy + 0.4)], fill=AMBER_HOT)
    return finish_sprite(im, spec, seed=610 + int(moving))


def draw_mutant_brute(spec: SpriteSpec, moving: bool) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 12
    # Mutante Bruto / Bloater corcunda massivo (44x48, pés em y=47.5)
    step = 2.6 if moving else 0.0
    # Pernas curtas e grossas
    rrect(d, 10.0 - step, 35.0, 19.0 - step, 47.2, radius=2.5, fill=BRUTE_DARK, outline=INK, width=ol)
    rrect(d, 22.0 + step, 35.0, 31.5 + step, 47.2, radius=2.5, fill=BRUTE_DARK, outline=INK, width=ol)

    # Bolsas bioluminescentes tóxicas pulsando nas costas corcundas!
    for bx, by, br in [(11.5, 11.2, 5.2), (18.5, 8.2, 5.8), (15.5, 16.5, 4.4)]:
        d.ellipse([p(bx - br), p(by - br), p(bx + br), p(by + br)], fill=TOXIC_DARK, outline=INK, width=ol)
        d.ellipse([p(bx - br * 0.7), p(by - br * 0.7), p(bx + br * 0.6), p(by + br * 0.6)], fill=TOXIC_MID)
        d.ellipse([p(bx - br * 0.35), p(by - br * 0.4), p(bx + br * 0.2), p(by + br * 0.15)], fill=TOXIC_HOT)

    # Tronco corcunda massivo
    poly(
        d,
        [(8.5, 16.0), (22.0, 9.5), (34.5, 15.5), (35.5, 31.0), (28.5, 39.5), (12.0, 39.0), (7.5, 29.0)],
        BRUTE_MID,
        width_px=ol,
    )
    # Cicatrizes / destaque superior
    d.arc([p(13.0), p(12.0), p(31.0), p(25.0)], start=200, end=340, fill=BRUTE_LIGHT, width=14)

    # Cabeça pequena enfurecida encaixada na frente direita
    hx = 34.5 if moving else 33.0
    hy = 18.0
    d.ellipse([p(hx - 6.5), p(hy - 6.0), p(hx + 6.5), p(hy + 6.5)], fill=BRUTE_LIGHT, outline=INK, width=ol)
    # Olho feroz + mandíbula aberta
    d.ellipse([p(hx + 0.5), p(hy - 2.2), p(hx + 4.4), p(hy + 1.2)], fill=AMBER_MID, outline=INK, width=7)
    d.ellipse([p(hx + 1.8), p(hy - 1.2), p(hx + 3.4), p(hy + 0.3)], fill=AMBER_HOT)
    poly(d, [(hx - 1.0, hy + 2.8), (hx + 5.6, hy + 2.5), (hx + 4.2, hy + 5.6), (hx - 0.5, hy + 5.2)], INK, width_px=4)

    # Braço frontal enorme tipo gorila com garras (balança pra frente no move)
    arm_x = 32.0 + (2.5 if moving else 0.0)
    poly(
        d,
        [(20.0, 21.0), (28.5, 21.5), (arm_x + 4.5, 34.5), (arm_x + 2.5, 42.5), (arm_x - 4.5, 41.5), (arm_x - 3.5, 33.5), (18.5, 28.5)],
        BRUTE_DARK,
        width_px=ol,
    )
    # Garras ósseas
    for cx in (arm_x - 3.2, arm_x - 0.5, arm_x + 2.0):
        poly(d, [(cx - 1.0, 41.5), (cx + 1.2, 41.5), (cx + 0.8, 45.8)], SKIN_LIGHT, width_px=6)
    return finish_sprite(im, spec, seed=612 + int(moving))


# ---------------------------------------------------------------------------
# 4. ANOMALIAS AMBIENTAIS (48x48, 2 frames de loop cada)
# ---------------------------------------------------------------------------
def draw_anomaly_electric(spec: SpriteSpec, frame: int) -> Image.Image:
    im, d = make_canvas(spec)
    cx, cy = 24.0, 24.0
    # Anel de distorção escuro / ionizado
    r_ring = 15.5 if frame == 1 else 17.0
    d.ellipse([p(cx - r_ring), p(cy - r_ring), p(cx + r_ring), p(cy + r_ring)], fill=(18, 46, 52, 165), outline=CYAN_DARK, width=10)
    # Núcleo energético ciano
    r_core = 8.2 if frame == 1 else 9.4
    d.ellipse([p(cx - r_core), p(cy - r_core), p(cx + r_core), p(cy + r_core)], fill=CYAN_MID, outline=INK, width=8)
    d.ellipse([p(cx - r_core * 0.55), p(cy - r_core * 0.55), p(cx + r_core * 0.55), p(cy + r_core * 0.55)], fill=CYAN_HOT)
    # 6 raios elétricos quebrados irradiando em ângulos alternados por frame
    rng = random.Random(701 + frame * 17)
    base_angle = 0.0 if frame == 1 else math.pi / 6
    for i in range(6):
        ang = base_angle + i * (math.tau / 6)
        pts = [(cx + math.cos(ang) * 6.0, cy + math.sin(ang) * 6.0)]
        for step_r in (11.5, 16.5, 21.5):
            jitter = rng.uniform(-0.28, 0.28)
            pts.append((cx + math.cos(ang + jitter) * step_r, cy + math.sin(ang + jitter) * step_r))
        spts = [(p(x), p(y)) for x, y in pts]
        d.line(spts, fill=INK, width=18, joint="curve")
        d.line(spts, fill=CYAN_MID, width=10, joint="curve")
        d.line(spts, fill=CYAN_HOT, width=4, joint="curve")
    return finish_sprite(im, spec, seed=700 + frame, weather=4)


def draw_anomaly_thermal(spec: SpriteSpec, frame: int) -> Image.Image:
    im, d = make_canvas(spec)
    cx, cy = 24.0, 24.0
    # Vórtice de calor/brasas âmbar-carmesim
    r_outer = 18.0 if frame == 1 else 16.8
    d.ellipse([p(cx - r_outer), p(cy - r_outer), p(cx + r_outer), p(cy + r_outer)], fill=(86, 26, 16, 165), outline=RED_DARK, width=10)
    # Línguas espirais de calor (5 pétalas angulares rotacionadas entre frame 1 e 2)
    rot = 0.0 if frame == 1 else 0.55
    for i in range(5):
        a0 = rot + i * (math.tau / 5)
        a1 = a0 + 0.55
        a2 = a0 + 1.05
        petal = [
            (cx + math.cos(a0) * 6.5, cy + math.sin(a0) * 6.5),
            (cx + math.cos(a1) * 20.5, cy + math.sin(a1) * 20.5),
            (cx + math.cos(a2) * 11.5, cy + math.sin(a2) * 11.5),
        ]
        poly(d, petal, AMBER_MID if i % 2 == 0 else RED_MID, outline=INK, width_px=8)
    # Núcleo incandescente
    r_c = 9.0 if frame == 1 else 10.2
    d.ellipse([p(cx - r_c), p(cy - r_c), p(cx + r_c), p(cy + r_c)], fill=AMBER_MID, outline=INK, width=8)
    d.ellipse([p(cx - r_c * 0.58), p(cy - r_c * 0.58), p(cx + r_c * 0.58), p(cy + r_c * 0.58)], fill=AMBER_HOT)
    # Faíscas flutuando
    for sx, sy in ([(8, 10), (39, 13), (38, 37), (10, 38)] if frame == 1 else [(13, 7), (41, 22), (31, 41), (7, 27)]):
        d.ellipse([p(sx - 1.8), p(sy - 1.8), p(sx + 1.8), p(sy + 1.8)], fill=AMBER_HOT, outline=INK, width=6)
    return finish_sprite(im, spec, seed=710 + frame, weather=4)


# ---------------------------------------------------------------------------
# 5. CHEFE DE SETOR — "VIGIA DE CALDEIRA" (Boss Warden, ~1.45x rig 52x64)
# ---------------------------------------------------------------------------
def draw_boss_warden_body(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 13
    # Exoesqueleto industrial colossal (y=34..59 — deixa 5px embaixo para botas em y=64)
    rrect(d, 7.0, 33.5, 45.0, 59.0, radius=4.8, fill=IRON_DARK, outline=INK, width=ol)
    # Peitoral de fornalha rebitado com grade luminosa âmbar-vermelha no centro!
    rrect(d, 13.0, 36.5, 42.0, 54.5, radius=3.0, fill=IRON_MID, outline=INK, width=10)
    rrect(d, 19.5, 40.5, 37.5, 49.0, radius=1.8, fill=AMBER_DARK, outline=INK, width=8)
    rrect(d, 21.0, 41.8, 36.0, 47.6, radius=1.2, fill=AMBER_MID)
    for gx in (24.0, 28.5, 33.0):
        d.line([(p(gx), p(40.8)), (p(gx), p(48.8))], fill=INK, width=9)
    # Faixa hazard enferrujada no abdômen
    rrect(d, 13.0, 51.0, 41.0, 55.5, radius=1.0, fill=RUST_MID, outline=INK, width=8)
    # Ombreira colossal blindada de ferro com listra amarela/preta
    rrect(d, 4.5, 30.0, 20.5, 46.0, radius=4.2, fill=RUST_DARK, outline=INK, width=ol)
    rrect(d, 6.2, 32.0, 18.8, 36.5, radius=1.5, fill=RUST_MID)
    rrect(d, 6.5, 38.5, 18.5, 42.5, radius=1.0, fill=AMBER_MID, outline=INK, width=7)
    rivet(d, 8.8, 34.0, 0.9)
    rivet(d, 16.0, 34.0, 0.9)

    # Colarinho de ferro rebitado de escafandro/fornalha
    rrect(d, 10.0, 29.0, 42.0, 36.5, radius=2.5, fill=IRON_LIGHT, outline=INK, width=ol)
    for rx in (14.5, 21.0, 27.5, 34.0, 39.5):
        rivet(d, rx, 32.8, 0.85)

    # Capacete de Caldeira / Escafandro Blindado (y=4.0..32.5)
    d.ellipse([p(7.5), p(4.5), p(44.5), p(33.5)], fill=IRON_MID, outline=INK, width=ol)
    d.arc([p(11.5), p(7.5), p(40.5), p(24.0)], start=195, end=335, fill=IRON_LIGHT, width=16)
    # Chifre/válvula de escapamento no topo do capacete
    rrect(d, 15.0, 1.5, 22.5, 7.5, radius=1.2, fill=RUST_MID, outline=INK, width=9)
    # Visor fenda de fornalha vermelho incandescente (eye em 34.5, 21.0)
    rrect(d, 22.0, 16.0, 45.2, 26.2, radius=3.0, fill=IRON_DARK, outline=INK, width=ol)
    rrect(d, 24.8, 18.2, 43.2, 23.8, radius=1.4, fill=RED_DARK, outline=INK, width=8)
    rrect(d, 26.0, 19.2, 42.0, 22.8, radius=0.9, fill=RED_MID)
    rrect(d, 28.0, 20.0, 40.5, 21.8, radius=0.5, fill=RED_HOT)
    # Barras verticais de proteção sobre o visor
    d.line([(p(31.5), p(17.2)), (p(31.5), p(25.0))], fill=INK, width=8)
    d.line([(p(37.5), p(17.2)), (p(37.5), p(25.0))], fill=INK, width=8)
    return finish_sprite(im, spec, seed=620)


def draw_boss_warden_backpack(spec: SpriteSpec) -> Image.Image:
    im, d = make_canvas(spec)
    ol = 12
    # Caldeira/tanque pressurizado nas costas com 2 chaminés de escapamento + manômetro âmbar
    rrect(d, 6.0, 1.5, 11.5, 9.0, radius=1.2, fill=IRON_DARK, outline=INK, width=9)
    rrect(d, 14.0, 2.5, 19.5, 9.0, radius=1.2, fill=IRON_DARK, outline=INK, width=9)
    rrect(d, 3.0, 7.0, 24.5, 31.5, radius=4.2, fill=RUST_DARK, outline=INK, width=ol)
    rrect(d, 5.0, 9.0, 22.0, 15.0, radius=2.0, fill=RUST_MID)
    # Faixas de aço prendendo o tanque
    rrect(d, 3.0, 14.5, 24.5, 18.0, radius=0.8, fill=IRON_MID, outline=INK, width=8)
    rrect(d, 3.0, 24.0, 24.5, 27.5, radius=0.8, fill=IRON_MID, outline=INK, width=8)
    # Manômetro brilhante âmbar/vermelho no flanco
    d.ellipse([p(8.5), p(17.2), p(17.5), p(26.2)], fill=IRON_DARK, outline=INK, width=9)
    d.ellipse([p(10.2), p(18.9), p(15.8), p(24.5)], fill=AMBER_MID)
    d.line([(p(13.0), p(21.7)), (p(15.2), p(19.8))], fill=RED_DARK, width=6)
    return finish_sprite(im, spec, seed=621)


DRAWERS = {
    "char_heavy_body": draw_heavy_body,
    "char_heavy_backpack": draw_heavy_backpack,
    "char_heavy_foot": lambda s: draw_boot(s, SLATE_DARK, INK_SOFT, SLATE_LIGHT, 603),
    "char_heavy_hand": lambda s: draw_glove(s, SLATE_MID, SLATE_HI, 604),
    "char_researcher_body": draw_researcher_body,
    "char_researcher_backpack": draw_researcher_backpack,
    "char_researcher_foot": lambda s: draw_boot(s, SLATE_DARK, INK_SOFT, HAZ_MID, 607),
    "char_researcher_hand": lambda s: draw_glove(s, HAZ_DARK, HAZ_LIGHT, 608),
    "enemy_mutant_stalker_idle": lambda s: draw_mutant_stalker(s, moving=False),
    "enemy_mutant_stalker_move": lambda s: draw_mutant_stalker(s, moving=True),
    "enemy_mutant_brute_idle": lambda s: draw_mutant_brute(s, moving=False),
    "enemy_mutant_brute_move": lambda s: draw_mutant_brute(s, moving=True),
    "fx_anomaly_electric_1": lambda s: draw_anomaly_electric(s, 1),
    "fx_anomaly_electric_2": lambda s: draw_anomaly_electric(s, 2),
    "fx_anomaly_thermal_1": lambda s: draw_anomaly_thermal(s, 1),
    "fx_anomaly_thermal_2": lambda s: draw_anomaly_thermal(s, 2),
    "boss_warden_body": draw_boss_warden_body,
    "boss_warden_backpack": draw_boss_warden_backpack,
    "boss_warden_foot": lambda s: draw_boot(s, IRON_DARK, INK_SOFT, RUST_MID, 622),
    "boss_warden_hand": lambda s: draw_glove(s, IRON_MID, RUST_HI, 623),
}


def generate_all() -> dict[str, Image.Image]:
    images: dict[str, Image.Image] = {}
    for spec in ALL_SPECS:
        im = DRAWERS[spec.key](spec)
        out_path = STAGED_DIR / spec.rel_path
        out_path.parent.mkdir(parents=True, exist_ok=True)
        im.save(out_path, format="PNG", optimize=True)
        images[spec.key] = im
        print(f"  [OK] {spec.key:28s} -> {spec.rel_path:38s} HD {im.width}x{im.height}")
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
    if errors:
        raise RuntimeError("FALHA QA:\n- " + "\n- ".join(errors))
    print(f"[QA PASS] Todos os {len(ALL_SPECS)} PNGs HD 3x da Onda P2-B aprovados (staging).")


def assemble_rig_preview(
    images: dict[str, Image.Image],
    body_spec: SpriteSpec,
    pack_spec: SpriteSpec,
    foot_spec: SpriteSpec,
    hand_spec: SpriteSpec,
) -> Image.Image:
    """Monta preview completo do rig modular 4 peças para conferência visual de proporção e sockets."""
    canvas_w, canvas_h = 260, 260
    im = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
    ground_y = 232
    center_x = 138
    pd = PIXEL_DENSITY

    body = images[body_spec.key]
    pack = images[pack_spec.key]
    foot = images[foot_spec.key]
    hand = images[hand_spec.key]

    bx = int(round(center_x - body_spec.pivot["x"] * pd))
    by = int(round(ground_y - body_spec.pivot["y"] * pd))

    # 1. Backpack atrás no socket 'back'
    back_s = body_spec.sockets["back"]
    px = int(round(bx + back_s["x"] * pd - pack_spec.pivot["x"] * pd))
    py = int(round(by + back_s["y"] * pd - pack_spec.pivot["y"] * pd))
    im.alpha_composite(pack, (px, py))

    # 2. Pé traseiro + pé dianteiro no chão
    foot_dx = int(round(body_spec.logical_w * 0.22 * pd))
    fx_back = int(round(center_x - foot_dx - foot_spec.pivot["x"] * pd))
    fx_front = int(round(center_x + foot_dx - foot_spec.pivot["x"] * pd))
    fy = int(round(ground_y - foot_spec.pivot["y"] * pd))
    im.alpha_composite(foot, (fx_back, fy))
    im.alpha_composite(foot, (fx_front, fy))

    # 3. Body
    im.alpha_composite(body, (bx, by))

    # 4. Mão no weapon_anchor
    wa = body_spec.sockets["weapon_anchor"]
    hx = int(round(bx + wa["x"] * pd - hand_spec.pivot["x"] * pd))
    hy = int(round(by + wa["y"] * pd - hand_spec.pivot["y"] * pd))
    im.alpha_composite(hand, (hx, hy))
    return im


def build_qa_sheet(images: dict[str, Image.Image]) -> Path:
    QA_DIR.mkdir(parents=True, exist_ok=True)
    W, H = 1140, 960
    canvas = Image.new("RGBA", (W, H), (11, 15, 14, 255))
    draw = ImageDraw.Draw(canvas)
    draw.text(
        (20, 14),
        "QA ONDA P2-B (STAGING VETORIAL HD 3x | RIGS MONTADOS + MUTANTES + ANOMALIAS + BOSS WARDEN)",
        fill=(210, 232, 220, 255),
    )

    # Linha 1: Comparativo de escala montada no mesmo chão! Heavy vs Researcher vs Stalker vs Brute vs Boss Warden
    lineup_y = 48
    lineup_h = 268
    bg_l = draw_checkerboard(W - 40, lineup_h, tile=12)
    bdraw = ImageDraw.Draw(bg_l)
    bdraw.rectangle([(W - 40) // 2, 0, W - 40, lineup_h], fill=(16, 22, 20, 255))
    canvas.paste(bg_l, (20, lineup_y))
    draw.rectangle([20, lineup_y, W - 20, lineup_y + lineup_h], outline=(62, 82, 74, 255))
    ground_y = lineup_y + 232
    draw.line([(36, ground_y), (W - 36, ground_y)], fill=(96, 130, 114, 255), width=2)

    rigs = [
        ("HEAVY JUGGERNAUT\n(36x44 rig)", assemble_rig_preview(images, *HEAVY_SPECS)),
        ("RESEARCHER HAZMAT\n(36x44 rig)", assemble_rig_preview(images, *RESEARCHER_SPECS)),
        ("STALKER (36x28)", images["enemy_mutant_stalker_move"]),
        ("BRUTE (44x48)", images["enemy_mutant_brute_idle"]),
        ("BOSS WARDEN\n(52x64 rig ~1.45x)", assemble_rig_preview(images, *BOSS_SPECS)),
    ]
    slot_w = (W - 60) // len(rigs)
    for idx, (label, prev) in enumerate(rigs):
        cx = 30 + idx * slot_w + slot_w // 2
        if prev.size == (260, 260):
            canvas.alpha_composite(prev, (cx - 138, lineup_y))
        else:
            canvas.alpha_composite(prev, (cx - prev.width // 2, ground_y - prev.height))
        draw.text((36 + idx * slot_w, lineup_y + lineup_h + 6), label, fill=(208, 230, 218, 255))

    # Grade inferior: Todos os 20 PNGs individuais (5 cols x 4 rows)
    base_y = 360
    cols = 5
    cell_w, cell_h = 220, 146
    for idx, spec in enumerate(ALL_SPECS):
        r, c = divmod(idx, cols)
        x0 = 20 + c * cell_w
        y0 = base_y + r * cell_h
        bw, bh = cell_w - 12, cell_h - 32
        bg = draw_checkerboard(bw, bh, tile=8)
        bdraw = ImageDraw.Draw(bg)
        bdraw.rectangle([bw // 2, 0, bw, bh], fill=(17, 23, 21, 255))
        canvas.paste(bg, (x0, y0))
        draw.rectangle([x0, y0, x0 + bw, y0 + bh], outline=(62, 82, 74, 255))

        im = images[spec.key]
        scale = min((bw - 16) / im.width, (bh - 16) / im.height, 1.6)
        pw = max(1, int(round(im.width * scale)))
        ph = max(1, int(round(im.height * scale)))
        prev = im.resize((pw, ph), Image.Resampling.BICUBIC)
        ox = x0 + (bw - pw) // 2
        oy = y0 + (bh - ph) // 2
        canvas.paste(prev, (ox, oy), prev)

        draw.text((x0 + 2, y0 + bh + 3), spec.key[:28], fill=(210, 228, 218, 255))
        draw.text((x0 + 2, y0 + bh + 15), f"{spec.logical_w}x{spec.logical_h} -> {im.width}x{im.height}", fill=(132, 160, 148, 255))

    out_qa = QA_DIR / "contact_sheet_p2b_vector.png"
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

    print(f"[PUBLISH OK] {len(ALL_SPECS)} assets da Onda P2-B publicados. Total no catálogo: {len(assets)}.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Gera Lote P2-B vetorial HD 3x.")
    parser.add_argument("--publish", action="store_true", help="Publica em public/assets e asset_catalog.json.")
    args = parser.parse_args()

    images = generate_all()
    verify_qa(images)
    build_qa_sheet(images)
    if args.publish:
        publish_to_public()


if __name__ == "__main__":
    main()
