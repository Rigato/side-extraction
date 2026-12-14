#!/usr/bin/env python3
"""Gerador Vetorial/Procedural HD 3x do Lote P1 (Provisório de Alta Qualidade).

Gera os 7 PNGs HD 3x (pixelDensity: 3) no estilo "Noir Industrial Recortado"
com supersampling 4x -> downscale LANCZOS, contornos escuros uniformes,
sombreamento fosco/desgastado e emissivos funcionais (ciano/âmbar):

  1. pet_companion_idle               (24x24 -> 72x72)    Mini-Drone "Mula-01" idle
  2. pet_companion_move               (24x24 -> 72x72)    Mini-Drone "Mula-01" move
  3. prop_extraction_terminal_idle    (36x56 -> 108x168)  Terminal de extração standby
  4. prop_extraction_terminal_active  (36x56 -> 108x168)  Terminal de extração alarme ativo
  5. icon_pet_safe                    (32x32 -> 96x96)    Ícone UI Cofre Seguro do Pet
  6. icon_workbench                   (32x32 -> 96x96)    Ícone UI Bancada de Crafting
  7. icon_disassemble                 (32x32 -> 96x96)    Ícone UI Desmontagem em Campo

NOTA: Assets marcados com tag "ai-upgrade-pending" e registrados em
`./docs/pendencias-arte-ia.md` para futura substituição opcional via Nano Banana
quando a cota semanal resetar.

Uso:
  python3 scripts/assets/generate_p1_vector_assets.py           # staging + QA sheet
  python3 scripts/assets/generate_p1_vector_assets.py --publish # publica em public/assets + catálogo
"""

from __future__ import annotations

import argparse
import json
import math
import random
import shutil
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, str(Path(__file__).resolve().parent))
from process_chibi_v1 import (  # noqa: E402
    PIXEL_DENSITY,
    SpriteSpec,
    bleed_transparent_rgb,
    draw_checkerboard,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
BATCH_DIR = REPO_ROOT / "art-raw" / "chibi" / "p1-vector"
STAGED_DIR = BATCH_DIR / "staged"
QA_DIR = BATCH_DIR / "qa"
PUB_ASSETS = REPO_ROOT / "public" / "assets"
CATALOG_PATH = PUB_ASSETS / "asset_catalog.json"

# Paleta Noir Industrial 70/25/5
INK = (16, 20, 19, 255)
INK_SOFT = (24, 30, 28, 255)
STEEL_DARK = (38, 45, 44, 255)
STEEL_MID = (58, 67, 65, 255)
STEEL_LIGHT = (88, 99, 95, 255)
STEEL_HI = (118, 130, 124, 255)
OLIVE_DARK = (46, 54, 42, 255)
OLIVE_MID = (70, 81, 63, 255)
OLIVE_LIGHT = (96, 108, 86, 255)
RUST_DARK = (92, 46, 30, 255)
RUST_MID = (134, 68, 40, 255)
RUST_HI = (166, 92, 54, 255)
HAZARD_DIM = (118, 96, 42, 255)
HAZARD_BRIGHT = (212, 162, 46, 255)
CYAN_DARK = (20, 104, 100, 255)
CYAN_MID = (45, 212, 191, 255)
CYAN_HOT = (182, 252, 242, 255)
AMBER_DARK = (168, 76, 16, 255)
AMBER_MID = (245, 158, 11, 255)
AMBER_HOT = (254, 240, 138, 255)
GLASS_OFF = (48, 64, 66, 255)
GLASS_OFF_HI = (78, 98, 100, 255)
SCREEN_OFF = (22, 38, 36, 255)

P1_SPECS: list[SpriteSpec] = [
    SpriteSpec(
        key="pet_companion_idle",
        category="world/props",
        rel_path="world/props/pet_companion_idle.png",
        logical_w=24,
        logical_h=24,
        align="center",
        pad_hd=0,
        pivot={"x": 12, "y": 12},
        sockets={},
        fallback={"shape": "rect", "color": "#46513f", "label": "DRONE"},
        tags=["pet", "companion", "safe-container", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="pet_companion_move",
        category="world/props",
        rel_path="world/props/pet_companion_move.png",
        logical_w=24,
        logical_h=24,
        align="center",
        pad_hd=0,
        pivot={"x": 12, "y": 12},
        sockets={},
        fallback={"shape": "rect", "color": "#2dd4bf", "label": "DRONE"},
        tags=["pet", "companion", "safe-container", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="prop_extraction_terminal_idle",
        category="world/props",
        rel_path="world/props/extraction_terminal_idle.png",
        logical_w=36,
        logical_h=56,
        align="bottom",
        pad_hd=0,
        pivot={"x": 18, "y": 56},
        sockets={},
        fallback={"shape": "rect", "color": "#3a4341", "label": "TERM"},
        tags=["world", "prop", "extraction", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="prop_extraction_terminal_active",
        category="world/props",
        rel_path="world/props/extraction_terminal_active.png",
        logical_w=36,
        logical_h=56,
        align="bottom",
        pad_hd=0,
        pivot={"x": 18, "y": 56},
        sockets={},
        fallback={"shape": "rect", "color": "#f59e0b", "label": "EXTRACT!"},
        tags=["world", "prop", "extraction", "emissive", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="icon_pet_safe",
        category="ui/icons",
        rel_path="ui/icons/icon_pet_safe.png",
        logical_w=32,
        logical_h=32,
        align="center",
        pad_hd=0,
        pivot={"x": 16, "y": 16},
        sockets={},
        fallback={"shape": "rect", "color": "#2dd4bf", "label": "SAFE"},
        tags=["ui", "icon", "pet", "safe-container", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="icon_workbench",
        category="ui/icons",
        rel_path="ui/icons/icon_workbench.png",
        logical_w=32,
        logical_h=32,
        align="center",
        pad_hd=0,
        pivot={"x": 16, "y": 16},
        sockets={},
        fallback={"shape": "rect", "color": "#f59e0b", "label": "CRAFT"},
        tags=["ui", "icon", "crafting", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="icon_disassemble",
        category="ui/icons",
        rel_path="ui/icons/icon_disassemble.png",
        logical_w=32,
        logical_h=32,
        align="center",
        pad_hd=0,
        pivot={"x": 16, "y": 16},
        sockets={},
        fallback={"shape": "rect", "color": "#864428", "label": "SCRAP"},
        tags=["ui", "icon", "crafting", "ai-upgrade-pending"],
    ),
]


def add_industrial_weathering(im: Image.Image, seed: int, strength: int = 10) -> Image.Image:
    """Adiciona textura sutil de metal fosco/poeira apenas dentro dos pixels opacos."""
    rng = random.Random(seed)
    out = im.copy()
    px = out.load()
    w, h = out.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 180:
                continue
            # Protege contornos muito escuros e emissivos muito claros
            lum = (r + g + b) / 3.0
            if lum < 28 or lum > 205:
                continue
            delta = rng.randint(-strength, strength)
            px[x, y] = (
                max(0, min(255, r + delta)),
                max(0, min(255, g + delta)),
                max(0, min(255, b + delta)),
                a,
            )
    return out


def draw_rivet(draw: ImageDraw.ImageDraw, cx: float, cy: float, r: float) -> None:
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=INK)
    draw.ellipse([cx - r * 0.65, cy - r * 0.65, cx + r * 0.55, cy + r * 0.55], fill=STEEL_HI)


def draw_drone_canvas(moving: bool) -> Image.Image:
    """Desenha o Mini-Drone Carga 'Mula-01' em 288x288 (4x supersample de 72x72)."""
    S = 288
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    ol = 10  # espessura de contorno (~2.5px em HD 72x72)

    # 1. Antena traseira curvada (topo esquerdo)
    d.line([(86, 86), (62, 34)], fill=INK, width=16)
    d.line([(86, 86), (62, 34)], fill=STEEL_LIGHT, width=6)
    d.ellipse([50, 22, 74, 46], fill=AMBER_MID if moving else STEEL_HI, outline=INK, width=6)

    # 2. Alça superior blindada
    d.rounded_rectangle([96, 56, 186, 94], radius=14, fill=STEEL_MID, outline=INK, width=ol)
    d.rounded_rectangle([114, 70, 168, 88], radius=6, fill=(0, 0, 0, 0), outline=INK, width=7)
    # limpa o miolo da alça para transparência real
    d.rounded_rectangle([118, 72, 164, 86], radius=4, fill=(0, 0, 0, 0))

    # 3. Propulsor traseiro (esquerda) + chama se moving
    if moving:
        # Chama do propulsor traseiro (cel-shaded ciano + núcleo claro)
        d.polygon([(38, 176), (78, 176), (52, 248)], fill=CYAN_MID, outline=INK)
        d.line([(38, 176), (52, 248), (78, 176)], fill=INK, width=7)
        d.polygon([(46, 180), (70, 180), (54, 228)], fill=CYAN_HOT)
        # Chama do propulsor inferior central
        d.polygon([(112, 206), (156, 206), (124, 266)], fill=AMBER_MID, outline=INK)
        d.line([(112, 206), (124, 266), (156, 206)], fill=INK, width=7)
        d.polygon([(120, 210), (146, 210), (128, 246)], fill=AMBER_HOT)

    # Bocal traseiro
    d.rounded_rectangle([38, 118, 86, 180], radius=14, fill=STEEL_DARK, outline=INK, width=ol)
    d.rectangle([48, 128, 76, 146], fill=STEEL_LIGHT)
    d.rectangle([42, 162, 82, 176], fill=STEEL_MID, outline=INK, width=6)

    # 4. Garras/pés dobrados embaixo do chassi
    d.rounded_rectangle([96, 192, 134, 222], radius=8, fill=STEEL_DARK, outline=INK, width=8)
    d.rounded_rectangle([168, 192, 206, 222], radius=8, fill=STEEL_DARK, outline=INK, width=8)
    d.line([(106, 212), (124, 212)], fill=STEEL_LIGHT, width=5)
    d.line([(178, 212), (196, 212)], fill=STEEL_LIGHT, width=5)

    # 5. Corpo principal — caixa-cofre blindada oliva-escuro
    d.rounded_rectangle([72, 84, 232, 202], radius=24, fill=OLIVE_MID, outline=INK, width=ol)
    # Faixa superior de destaque (luz suave de cima)
    d.rounded_rectangle([84, 94, 220, 124], radius=12, fill=OLIVE_LIGHT)
    # Sombra inferior do chassi
    d.rounded_rectangle([82, 166, 222, 192], radius=10, fill=OLIVE_DARK)
    # Re-traça contorno externo limpo
    d.rounded_rectangle([72, 84, 232, 202], radius=24, outline=INK, width=ol)

    # 6. Placa lateral blindada com faixa de cofre seguro (ciano discreto)
    d.rounded_rectangle([88, 122, 168, 184], radius=10, fill=STEEL_MID, outline=INK, width=7)
    d.rectangle([94, 146, 162, 160], fill=CYAN_DARK)
    d.rectangle([94, 150, 162, 156], fill=CYAN_MID)
    draw_rivet(d, 100, 134, 5.5)
    draw_rivet(d, 156, 134, 5.5)
    draw_rivet(d, 100, 172, 5.5)
    draw_rivet(d, 156, 172, 5.5)

    # 7. Visor óptico frontal direito (olho ciano brilhante!)
    d.rounded_rectangle([180, 106, 246, 168], radius=18, fill=STEEL_DARK, outline=INK, width=ol)
    # Moldura metálica interna
    d.rounded_rectangle([192, 118, 236, 156], radius=12, fill=CYAN_DARK, outline=INK, width=6)
    # Lente emissiva ciano
    d.rounded_rectangle([198, 123, 232, 151], radius=9, fill=CYAN_MID)
    # Brilho especular quente
    d.ellipse([204, 127, 220, 139], fill=CYAN_HOT)
    d.ellipse([222, 139, 228, 145], fill=CYAN_HOT)

    # 8. Para-choque frontal inferior
    d.rounded_rectangle([184, 170, 238, 194], radius=8, fill=RUST_MID, outline=INK, width=7)
    d.line([(194, 178), (228, 178)], fill=RUST_HI, width=4)

    if moving:
        # Inclina ~11 graus para frente (horário) mantendo tudo dentro do canvas
        im = im.rotate(-11, resample=Image.Resampling.BICUBIC, expand=False, center=(144, 144))

    im = add_industrial_weathering(im, seed=101 if not moving else 102, strength=8)
    final = im.resize((72, 72), Image.Resampling.LANCZOS)
    return bleed_transparent_rgb(final)


def draw_extraction_terminal(active: bool) -> Image.Image:
    """Desenha Terminal de Extração em 432x672 (4x supersample de 108x168)."""
    W, H = 432, 672
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    ol = 12

    # 1. Cabo enrolado na lateral esquerda
    d.arc([48, 360, 148, 520], start=110, end=270, fill=INK, width=22)
    d.arc([48, 360, 148, 520], start=110, end=270, fill=STEEL_DARK, width=10)
    d.arc([62, 410, 150, 560], start=105, end=265, fill=INK, width=20)
    d.arc([62, 410, 150, 560], start=105, end=265, fill=STEEL_MID, width=8)

    # 2. Aletas / radiadores laterais na coluna superior
    d.rounded_rectangle([118, 222, 162, 310], radius=8, fill=STEEL_DARK, outline=INK, width=ol)
    d.rounded_rectangle([270, 222, 314, 310], radius=8, fill=STEEL_DARK, outline=INK, width=ol)
    for y in (242, 264, 286):
        d.line([(126, y), (154, y)], fill=STEEL_LIGHT, width=6)
        d.line([(278, y), (306, y)], fill=STEEL_LIGHT, width=6)

    # 3. Mastro superior + Cúpula do Sinalizador (Beacon)
    # Suporte do beacon
    d.rounded_rectangle([168, 160, 264, 206], radius=10, fill=STEEL_MID, outline=INK, width=ol)
    d.rectangle([180, 170, 252, 184], fill=STEEL_LIGHT)

    # Se ativo, desenha raios gráficos duros ao redor do sinalizador (zero blur em alpha!)
    if active:
        rays = [
            [(216, 18), (202, 54), (230, 54)],        # topo
            [(116, 48), (156, 78), (144, 96)],        # top-left
            [(316, 48), (288, 96), (276, 78)],        # top-right
            [(94, 118), (144, 110), (144, 130)],      # left
            [(338, 118), (288, 130), (288, 110)],     # right
        ]
        for poly in rays:
            d.polygon(poly, fill=AMBER_MID)
            d.line(poly + [poly[0]], fill=INK, width=6)
            # núcleo brilhante menor
            cx = sum(p[0] for p in poly) / 3
            cy = sum(p[1] for p in poly) / 3
            inner = [(p[0] * 0.55 + cx * 0.45, p[1] * 0.55 + cy * 0.45) for p in poly]
            d.polygon(inner, fill=AMBER_HOT)

    # Cúpula de vidro do beacon
    dome_box = [174, 68, 258, 168]
    if active:
        d.rounded_rectangle(dome_box, radius=38, fill=AMBER_MID, outline=INK, width=ol)
        d.rounded_rectangle([186, 80, 246, 154], radius=28, fill=AMBER_HOT)
        # núcleo interno ciano/branco
        d.ellipse([198, 94, 234, 134], fill=(255, 255, 240, 255))
    else:
        d.rounded_rectangle(dome_box, radius=38, fill=GLASS_OFF, outline=INK, width=ol)
        d.rounded_rectangle([188, 82, 214, 146], radius=12, fill=GLASS_OFF_HI)
    # Grades metálicas de proteção da cúpula
    d.line([(174, 118), (258, 118)], fill=INK, width=9)
    d.line([(216, 68), (216, 166)], fill=INK, width=8)
    d.rounded_rectangle(dome_box, radius=38, outline=INK, width=ol)

    # 4. Coluna estrutural central
    d.rounded_rectangle([146, 198, 286, 560], radius=14, fill=STEEL_MID, outline=INK, width=ol)
    # Highlight vertical esquerda / sombra direita
    d.rectangle([158, 210, 192, 548], fill=STEEL_LIGHT)
    d.rectangle([244, 210, 274, 548], fill=STEEL_DARK)
    d.rounded_rectangle([146, 198, 286, 560], radius=14, outline=INK, width=ol)

    # 5. Painel do Console CRT (meio-superior)
    d.rounded_rectangle([118, 294, 314, 446], radius=16, fill=OLIVE_DARK, outline=INK, width=ol)
    d.rounded_rectangle([130, 304, 302, 322], radius=6, fill=OLIVE_MID)
    # Tela CRT
    scr = [142, 320, 290, 398]
    if active:
        d.rounded_rectangle(scr, radius=10, fill=CYAN_DARK, outline=INK, width=8)
        d.rounded_rectangle([150, 328, 282, 390], radius=6, fill=CYAN_MID)
        # Barras de sinal / waveform na tela
        d.rectangle([162, 342, 218, 352], fill=CYAN_HOT)
        d.rectangle([162, 360, 266, 368], fill=CYAN_HOT)
        d.rectangle([162, 374, 240, 382], fill=INK_SOFT)
        # Botões iluminados abaixo da tela
        d.ellipse([156, 410, 182, 434], fill=CYAN_MID, outline=INK, width=6)
        d.ellipse([198, 410, 224, 434], fill=AMBER_MID, outline=INK, width=6)
        d.rounded_rectangle([240, 412, 284, 432], radius=5, fill=AMBER_HOT, outline=INK, width=6)
    else:
        d.rounded_rectangle(scr, radius=10, fill=SCREEN_OFF, outline=INK, width=8)
        d.line([(156, 358), (210, 358)], fill=CYAN_DARK, width=6)
        d.ellipse([156, 410, 182, 434], fill=STEEL_DARK, outline=INK, width=6)
        d.ellipse([198, 410, 224, 434], fill=RUST_DARK, outline=INK, width=6)
        d.rounded_rectangle([240, 412, 284, 432], radius=5, fill=STEEL_MID, outline=INK, width=6)

    # 6. Faixa diagonal de alerta industrial no pedestal inferior
    d.rectangle([154, 474, 278, 526], fill=HAZARD_BRIGHT if active else HAZARD_DIM, outline=INK, width=8)
    for sx in range(154, 278, 30):
        poly = [(sx, 522), (min(276, sx + 16), 522), (min(276, sx + 30), 478), (min(276, sx + 14), 478)]
        d.polygon(poly, fill=INK_SOFT)
    d.rectangle([154, 474, 278, 526], outline=INK, width=8)

    # 7. Base metálica pesada parafusada no chão (encostada em y = H - 8)
    base_poly = [(68, H - 8), (364, H - 8), (326, 558), (106, 558)]
    d.polygon(base_poly, fill=STEEL_DARK)
    d.polygon([(112, 566), (320, 566), (344, 624), (88, 624)], fill=STEEL_MID)
    d.line(base_poly + [base_poly[0]], fill=INK, width=ol)
    # Placa frontal da base + parafusos
    d.rounded_rectangle([144, 578, 288, 646], radius=8, fill=RUST_DARK, outline=INK, width=8)
    draw_rivet(d, 108, 636, 9)
    draw_rivet(d, 324, 636, 9)
    draw_rivet(d, 162, 594, 7)
    draw_rivet(d, 270, 594, 7)

    im = add_industrial_weathering(im, seed=201 if not active else 202, strength=9)
    final = im.resize((108, 168), Image.Resampling.LANCZOS)
    return bleed_transparent_rgb(final)


def draw_icon_pet_safe() -> Image.Image:
    """Ícone UI HD 3x (96x96) do Cofre Seguro do Pet em 384x384 supersample."""
    S = 384
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    ol = 14

    # Alça superior
    d.rounded_rectangle([126, 44, 258, 104], radius=18, fill=STEEL_MID, outline=INK, width=ol)
    d.rounded_rectangle([152, 66, 232, 92], radius=8, fill=(0, 0, 0, 0), outline=INK, width=10)
    d.rounded_rectangle([158, 70, 226, 88], radius=5, fill=(0, 0, 0, 0))

    # Caixa-cofre blindada
    d.rounded_rectangle([42, 90, 342, 336], radius=28, fill=OLIVE_MID, outline=INK, width=ol)
    d.rounded_rectangle([58, 104, 326, 152], radius=14, fill=OLIVE_LIGHT)
    d.rounded_rectangle([58, 274, 326, 320], radius=14, fill=OLIVE_DARK)
    d.rounded_rectangle([42, 90, 342, 336], radius=28, outline=INK, width=ol)

    # Cantoneiras reforçadas de aço
    for bx, by in [(42, 90), (282, 90), (42, 276), (282, 276)]:
        d.rounded_rectangle([bx, by, bx + 60, by + 60], radius=14, fill=STEEL_DARK, outline=INK, width=10)
        draw_rivet(d, bx + 30, by + 30, 7.5)

    # Faixa horizontal central metálica
    d.rectangle([50, 196, 334, 230], fill=STEEL_DARK, outline=INK, width=9)

    # Escudo / Cadeado Ciano central (identidade visual de Safe Container)
    shield = [
        (192, 134),
        (264, 156),
        (256, 242),
        (192, 294),
        (128, 242),
        (120, 156),
    ]
    d.polygon(shield, fill=STEEL_MID)
    d.line(shield + [shield[0]], fill=INK, width=12)
    inner_shield = [
        (192, 150),
        (248, 168),
        (242, 234),
        (192, 276),
        (142, 234),
        (136, 168),
    ]
    d.polygon(inner_shield, fill=CYAN_DARK)
    # Cadeado brilhante dentro do escudo
    d.arc([164, 166, 220, 218], start=180, end=360, fill=CYAN_HOT, width=12)
    d.rounded_rectangle([156, 198, 228, 250], radius=10, fill=CYAN_MID, outline=INK, width=8)
    d.ellipse([182, 212, 202, 232], fill=INK)
    d.rectangle([188, 224, 196, 240], fill=INK)

    im = add_industrial_weathering(im, seed=301, strength=7)
    final = im.resize((96, 96), Image.Resampling.LANCZOS)
    return bleed_transparent_rgb(final)


def draw_icon_workbench() -> Image.Image:
    """Ícone UI HD 3x (96x96) da Bancada de Crafting (Engrenagem + Chave) em 384x384."""
    S = 384
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    ol = 12
    cx, cy = 192, 192

    # 1. Engrenagem industrial (8 dentes)
    teeth = 8
    pts: list[tuple[float, float]] = []
    r_out, r_in = 148, 114
    for i in range(teeth):
        a0 = (i / teeth) * math.tau
        a1 = ((i + 0.22) / teeth) * math.tau
        a2 = ((i + 0.50) / teeth) * math.tau
        a3 = ((i + 0.72) / teeth) * math.tau
        pts.extend([
            (cx + math.cos(a0) * r_in, cy + math.sin(a0) * r_in),
            (cx + math.cos(a1) * r_out, cy + math.sin(a1) * r_out),
            (cx + math.cos(a2) * r_out, cy + math.sin(a2) * r_out),
            (cx + math.cos(a3) * r_in, cy + math.sin(a3) * r_in),
        ])
    d.polygon(pts, fill=STEEL_MID)
    d.line(pts + [pts[0]], fill=INK, width=ol)
    d.ellipse([cx - 94, cy - 94, cx + 94, cy + 94], fill=STEEL_DARK, outline=INK, width=10)
    d.ellipse([cx - 56, cy - 56, cx + 56, cy + 56], fill=OLIVE_DARK, outline=INK, width=10)
    # Miolo transparente da engrenagem
    d.ellipse([cx - 32, cy - 32, cx + 32, cy + 32], fill=(0, 0, 0, 0), outline=INK, width=10)
    d.ellipse([cx - 24, cy - 24, cx + 24, cy + 24], fill=(0, 0, 0, 0))

    # 2. Chave fixa diagonal (canto inferior esquerdo -> superior direito)
    wrench = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    wd = ImageDraw.Draw(wrench)
    # Corpo da chave horizontal (será rotacionado -42 deg)
    wd.rounded_rectangle([84, 170, 300, 214], radius=12, fill=STEEL_LIGHT, outline=INK, width=12)
    wd.line([(106, 184), (278, 184)], fill=STEEL_HI, width=8)
    # Cabeça direita (boca aberta em C)
    wd.ellipse([268, 142, 356, 242], fill=STEEL_LIGHT, outline=INK, width=12)
    wd.polygon([(310, 172), (366, 166), (366, 218), (310, 212)], fill=(0, 0, 0, 0))
    wd.line([(310, 172), (354, 168)], fill=INK, width=10)
    wd.line([(310, 212), (354, 216)], fill=INK, width=10)
    wd.line([(310, 172), (310, 212)], fill=INK, width=10)
    # Cabeça esquerda (anel)
    wd.ellipse([36, 152, 114, 232], fill=STEEL_LIGHT, outline=INK, width=12)
    wd.ellipse([58, 174, 92, 210], fill=(0, 0, 0, 0), outline=INK, width=10)
    wd.ellipse([64, 180, 86, 204], fill=(0, 0, 0, 0))
    # Destaque âmbar (parafuso/faísca tática no centro da chave)
    wd.rounded_rectangle([168, 176, 216, 208], radius=8, fill=AMBER_MID, outline=INK, width=8)
    wd.ellipse([184, 184, 200, 200], fill=AMBER_HOT)

    wrench = wrench.rotate(42, resample=Image.Resampling.BICUBIC, expand=False, center=(cx, cy))
    im.alpha_composite(wrench)

    im = add_industrial_weathering(im, seed=302, strength=7)
    final = im.resize((96, 96), Image.Resampling.LANCZOS)
    return bleed_transparent_rgb(final)


def draw_icon_disassemble() -> Image.Image:
    """Ícone UI HD 3x (96x96) de Desmontagem (Alicate Industrial + Sucata) em 384x384."""
    S = 384
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    # 1. Chapa de sucata metálica dobrada ao fundo (canto superior direito)
    scrap = [(194, 58), (326, 78), (338, 184), (218, 198), (186, 134)]
    d.polygon(scrap, fill=OLIVE_MID)
    d.line(scrap + [scrap[0]], fill=INK, width=12)
    # Rachadura / corte na sucata
    d.line([(246, 68), (264, 118), (238, 156)], fill=INK, width=10)
    draw_rivet(d, 224, 94, 8)
    draw_rivet(d, 304, 154, 8)
    # Porca/parafuso solto voando (embaixo à direita)
    d.regular_polygon((302, 276, 28), n_sides=6, fill=STEEL_LIGHT, outline=INK)
    d.line([(274, 276), (330, 276)], fill=STEEL_DARK, width=1)
    # contorno forte da porca
    hex_pts = [(302 + math.cos(i * math.tau / 6) * 28, 276 + math.sin(i * math.tau / 6) * 28) for i in range(6)]
    d.polygon(hex_pts, fill=STEEL_LIGHT)
    d.line(hex_pts + [hex_pts[0]], fill=INK, width=10)
    d.ellipse([290, 264, 314, 288], fill=(0, 0, 0, 0), outline=INK, width=8)
    d.ellipse([294, 268, 310, 284], fill=(0, 0, 0, 0))

    # 2. Alicate industrial robusto (cabos rust-âmbar, mordentes aço forjado)
    pliers = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    pd = ImageDraw.Draw(pliers)
    # Cabo superior e inferior
    pd.rounded_rectangle([42, 132, 206, 174], radius=20, fill=RUST_MID, outline=INK, width=12)
    pd.line([(62, 146), (188, 146)], fill=RUST_HI, width=7)
    pd.rounded_rectangle([42, 210, 206, 252], radius=20, fill=RUST_MID, outline=INK, width=12)
    pd.line([(62, 224), (188, 224)], fill=RUST_HI, width=7)

    # Mordentes cruzados em aço
    jaw_top = [(192, 166), (266, 136), (334, 174), (256, 198), (192, 196)]
    jaw_bot = [(192, 218), (266, 248), (334, 210), (256, 186), (192, 188)]
    pd.polygon(jaw_top, fill=STEEL_LIGHT)
    pd.line(jaw_top + [jaw_top[0]], fill=INK, width=12)
    pd.polygon(jaw_bot, fill=STEEL_MID)
    pd.line(jaw_bot + [jaw_bot[0]], fill=INK, width=12)

    # Pivô central do alicate
    pd.ellipse([186, 160, 248, 222], fill=STEEL_DARK, outline=INK, width=12)
    pd.ellipse([204, 178, 230, 204], fill=AMBER_MID, outline=INK, width=7)

    pliers = pliers.rotate(36, resample=Image.Resampling.BICUBIC, expand=False, center=(188, 196))
    im.alpha_composite(pliers)

    im = add_industrial_weathering(im, seed=303, strength=7)
    final = im.resize((96, 96), Image.Resampling.LANCZOS)
    return bleed_transparent_rgb(final)


def generate_all() -> dict[str, Image.Image]:
    images: dict[str, Image.Image] = {
        "pet_companion_idle": draw_drone_canvas(moving=False),
        "pet_companion_move": draw_drone_canvas(moving=True),
        "prop_extraction_terminal_idle": draw_extraction_terminal(active=False),
        "prop_extraction_terminal_active": draw_extraction_terminal(active=True),
        "icon_pet_safe": draw_icon_pet_safe(),
        "icon_workbench": draw_icon_workbench(),
        "icon_disassemble": draw_icon_disassemble(),
    }
    for spec in P1_SPECS:
        im = images[spec.key]
        out_path = STAGED_DIR / spec.rel_path
        out_path.parent.mkdir(parents=True, exist_ok=True)
        im.save(out_path, format="PNG", optimize=True)
        print(f"  [OK] {spec.key:32s} -> {spec.rel_path:44s} HD {im.width}x{im.height}")
    return images


def verify_qa(images: dict[str, Image.Image]) -> None:
    errors: list[str] = []
    for spec in P1_SPECS:
        im = images[spec.key]
        if im.mode != "RGBA":
            errors.append(f"{spec.key}: modo {im.mode} != RGBA")
        if im.size != (spec.hd_w, spec.hd_h):
            errors.append(f"{spec.key}: tamanho {im.size} != ({spec.hd_w}, {spec.hd_h})")
        px = im.load()
        transparent = 0
        opaque = 0
        for y in range(im.height):
            for x in range(im.width):
                _, _, _, a = px[x, y]
                if a == 0:
                    transparent += 1
                elif a > 30:
                    opaque += 1
        if transparent == 0:
            errors.append(f"{spec.key}: 100% opaco")
        if opaque == 0:
            errors.append(f"{spec.key}: vazio")
    if errors:
        raise RuntimeError("FALHA QA:\n- " + "\n- ".join(errors))
    print(f"[QA PASS] Todos os {len(P1_SPECS)} PNGs HD 3x do Lote P1 aprovados.")


def build_qa_sheet(images: dict[str, Image.Image]) -> Path:
    QA_DIR.mkdir(parents=True, exist_ok=True)
    cols = 4
    rows = 2
    cell_w, cell_h = 240, 250
    margin = 20
    header_h = 46
    w = margin * 2 + cols * cell_w
    h = header_h + rows * cell_h + margin
    canvas = Image.new("RGBA", (w, h), (11, 15, 14, 255))
    draw = ImageDraw.Draw(canvas)
    draw.text(
        (margin, 14),
        "QA LOTE P1 (VETORIAL HD 3x PROVISORIO | MARCADOS PARA UPGRADE IA APOS RESET)",
        fill=(210, 232, 220, 255),
    )

    for idx, spec in enumerate(P1_SPECS):
        r, c = divmod(idx, cols)
        x0 = margin + c * cell_w
        y0 = header_h + r * cell_h
        bw, bh = cell_w - 12, cell_h - 38
        bg = draw_checkerboard(bw, bh, tile=10)
        bdraw = ImageDraw.Draw(bg)
        bdraw.rectangle([bw // 2, 0, bw, bh], fill=(17, 23, 21, 255))
        canvas.paste(bg, (x0, y0))
        draw.rectangle([x0, y0, x0 + bw, y0 + bh], outline=(62, 82, 74, 255))

        im = images[spec.key]
        scale = min((bw - 24) / im.width, (bh - 24) / im.height, 2.2)
        pw = max(1, int(round(im.width * scale)))
        ph = max(1, int(round(im.height * scale)))
        prev = im.resize((pw, ph), Image.Resampling.LANCZOS)
        ox = x0 + (bw - pw) // 2
        oy = y0 + (bh - ph) // 2
        canvas.paste(prev, (ox, oy), prev)

        draw.text((x0 + 2, y0 + bh + 4), spec.key[:32], fill=(210, 228, 218, 255))
        draw.text(
            (x0 + 2, y0 + bh + 18),
            f"{spec.logical_w}x{spec.logical_h} -> {im.width}x{im.height} (HD 3x)",
            fill=(132, 160, 148, 255),
        )

    out_qa = QA_DIR / "contact_sheet_p1_vector.png"
    canvas.save(out_qa, format="PNG", optimize=True)
    print(f"[QA SHEET] Salvo em: {out_qa}")
    return out_qa


def publish_to_public() -> None:
    for spec in P1_SPECS:
        src = STAGED_DIR / spec.rel_path
        dst = PUB_ASSETS / spec.rel_path
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)

    with open(CATALOG_PATH, "r", encoding="utf-8") as f:
        catalog = json.load(f)

    assets = catalog["assets"]
    for spec in P1_SPECS:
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

    print(f"[PUBLISH OK] {len(P1_SPECS)} assets P1 publicados. Total no catálogo: {len(assets)}.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Gera Lote P1 vetorial HD 3x.")
    parser.add_argument("--publish", action="store_true", help="Publica em public/assets e asset_catalog.json.")
    args = parser.parse_args()

    images = generate_all()
    verify_qa(images)
    build_qa_sheet(images)
    if args.publish:
        publish_to_public()


if __name__ == "__main__":
    main()
