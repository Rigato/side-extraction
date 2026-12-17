#!/usr/bin/env python3
"""
Gera os 3 novos ícones UI HD 3x (vetoriais provisórios) da Onda P5:
  - icon_backpack_pouch       (32x32 lógico -> 96x96 HD 3x) — Pochete Improvisada (Tier 1, 3x3)
  - icon_backpack_expedition  (32x32 lógico -> 96x96 HD 3x) — Mochila de Expedição (Tier 5, 10x7)
  - icon_medkit_large         (32x32 lógico -> 96x96 HD 3x) — Medkit Tático (2x1, +75 HP)

Estilo: "Noir Industrial Recortado" (contornos escuros nítidos, paleta 70/25/5,
sombreamento fosco/desgastado, supersampling 4x sobre HD 3x).
Marcados com a tag "ai-upgrade-pending" para futura troca plug-and-play via IA.

Uso:
  python3 scripts/assets/generate_p5_vector_assets.py           # staging + QA sheet
  python3 scripts/assets/generate_p5_vector_assets.py --publish # publica em public/assets + catálogo
"""

from __future__ import annotations

import argparse
import json
import random
import shutil
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
STAGED_DIR = ROOT / "art-raw" / "p5" / "staged"
QA_DIR = ROOT / "art-raw" / "p5" / "qa"
PUB_ASSETS = ROOT / "public" / "assets"
CATALOG_PATH = PUB_ASSETS / "asset_catalog.json"

PIXEL_DENSITY = 3
S_PER_LOG = PIXEL_DENSITY * 4  # 12 px internos por 1 px lógico

# Paleta Noir Industrial 70/25/5
INK = (14, 18, 17, 255)
GUN_DARK = (32, 39, 37, 255)
GUN_MID = (56, 65, 62, 255)
GUN_HI = (94, 106, 101, 255)

OLIVE_DARK = (46, 56, 44, 255)
OLIVE_MID = (76, 90, 68, 255)
OLIVE_LIGHT = (108, 122, 96, 255)

TAN_DARK = (86, 72, 54, 255)
TAN_MID = (126, 108, 82, 255)
TAN_LIGHT = (158, 138, 108, 255)

RUST_MID = (138, 76, 46, 255)
AMBER_MID = (218, 148, 38, 255)
AMBER_HOT = (248, 198, 92, 255)
RED_MED = (196, 56, 52, 255)
RED_HOT = (232, 92, 86, 255)
WHITE_CREAM = (232, 236, 228, 255)
CYAN_MID = (52, 186, 204, 255)
CYAN_HOT = (146, 238, 246, 255)


@dataclass(frozen=True)
class SpriteSpec:
    key: str
    category: str
    rel_path: str
    logical_w: int
    logical_h: int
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


P5_SPECS: list[SpriteSpec] = [
    SpriteSpec(
        key="icon_backpack_pouch",
        category="ui/icons",
        rel_path="ui/icons/icon_backpack_pouch.png",
        logical_w=32,
        logical_h=32,
        pivot={"x": 16, "y": 16},
        sockets={},
        fallback={"shape": "rect", "color": "#7e6c52", "label": "POUCH"},
        tags=["ui", "icon", "equipment", "backpack", "p5", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="icon_backpack_expedition",
        category="ui/icons",
        rel_path="ui/icons/icon_backpack_expedition.png",
        logical_w=32,
        logical_h=32,
        pivot={"x": 16, "y": 16},
        sockets={},
        fallback={"shape": "rect", "color": "#3d595c", "label": "EXPED"},
        tags=["ui", "icon", "equipment", "backpack", "p5", "ai-upgrade-pending"],
    ),
    SpriteSpec(
        key="icon_medkit_large",
        category="ui/icons",
        rel_path="ui/icons/icon_medkit_large.png",
        logical_w=32,
        logical_h=32,
        pivot={"x": 16, "y": 16},
        sockets={},
        fallback={"shape": "rect", "color": "#c43834", "label": "MED+"},
        tags=["ui", "icon", "consumable", "medical", "p5", "ai-upgrade-pending"],
    ),
]


def p(v: float) -> int:
    return int(round(v * S_PER_LOG))


def make_canvas(spec: SpriteSpec) -> tuple[Image.Image, ImageDraw.ImageDraw]:
    im = Image.new("RGBA", (spec.logical_w * S_PER_LOG, spec.logical_h * S_PER_LOG), (0, 0, 0, 0))
    return im, ImageDraw.Draw(im)


def rect(
    d: ImageDraw.ImageDraw,
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    *,
    radius: int = 0,
    fill: tuple[int, int, int, int] | None = None,
    outline: tuple[int, int, int, int] | None = None,
    width: int = 1,
) -> None:
    box = [p(x0), p(y0), p(x1), p(y1)]
    if radius > 0:
        d.rounded_rectangle(box, radius=radius, fill=fill, outline=outline, width=width)
    else:
        d.rectangle(box, fill=fill, outline=outline, width=width)


def apply_subtle_grain(im: Image.Image, seed: int, strength: int = 5) -> Image.Image:
    rng = random.Random(seed)
    px = im.load()
    w, h = im.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 180 or (r < 24 and g < 26 and b < 25):
                continue
            delta = rng.randint(-strength, strength)
            px[x, y] = (
                max(0, min(255, r + delta)),
                max(0, min(255, g + delta)),
                max(0, min(255, b + delta)),
                a,
            )
    return im


def finish_sprite(im: Image.Image, spec: SpriteSpec, seed: int) -> Image.Image:
    hd = im.resize((spec.hd_w, spec.hd_h), Image.Resampling.LANCZOS)
    return apply_subtle_grain(hd, seed=seed, strength=5)


def draw_icon_backpack_pouch(spec: SpriteSpec) -> Image.Image:
    """Pochete Improvisada (Tier 1, 3x3): bolsa compacta horizontal de lona surrada com cinta."""
    im, d = make_canvas(spec)
    ol = 12
    # Cinta/alça de cintura saindo dos dois lados
    rect(d, 2.2, 12.2, 8.0, 16.4, radius=6, fill=GUN_DARK, outline=INK, width=10)
    rect(d, 24.0, 12.2, 29.8, 16.4, radius=6, fill=GUN_DARK, outline=INK, width=10)
    # Fivela simples na ponta esquerda da cinta
    rect(d, 2.2, 11.4, 5.2, 17.2, radius=4, fill=GUN_MID, outline=INK, width=8)
    # Corpo compacto horizontal (pochete humilde de lona gasta)
    rect(d, 6.2, 9.6, 25.8, 24.6, radius=24, fill=TAN_MID, outline=INK, width=ol)
    # Aba superior dobrada
    rect(d, 6.8, 10.0, 25.2, 16.6, radius=18, fill=TAN_LIGHT, outline=INK, width=10)
    # Costura/remendo lateral rústico
    rect(d, 8.6, 18.4, 23.4, 22.8, radius=10, fill=TAN_DARK, outline=INK, width=8)
    # Fecho central enferrujado
    rect(d, 14.0, 14.4, 18.0, 19.2, radius=6, fill=RUST_MID, outline=INK, width=8)
    rect(d, 15.1, 15.6, 16.9, 17.6, radius=3, fill=GUN_HI)
    return finish_sprite(im, spec, seed=551)


def draw_icon_backpack_expedition(spec: SpriteSpec) -> Image.Image:
    """Mochila de Expedição (Tier 5, 10x7): cargueira com exoesqueleto metálico, cases e LED ciano."""
    im, d = make_canvas(spec)
    ol = 12
    # Barra superior de armação metálica (exo-frame externo)
    rect(d, 5.0, 1.8, 27.0, 6.2, radius=10, fill=GUN_MID, outline=INK, width=10)
    rect(d, 7.2, 2.6, 24.8, 4.4, radius=4, fill=GUN_HI)
    # Bolsos rígidos laterais (hard-cases) com cintas
    rect(d, 1.8, 10.0, 7.2, 28.4, radius=10, fill=GUN_DARK, outline=INK, width=10)
    rect(d, 24.8, 10.0, 30.2, 28.4, radius=10, fill=GUN_DARK, outline=INK, width=10)
    rect(d, 2.2, 15.2, 7.0, 17.6, radius=3, fill=AMBER_MID, outline=INK, width=6)
    rect(d, 25.0, 15.2, 29.8, 17.6, radius=3, fill=AMBER_MID, outline=INK, width=6)
    # Corpo principal blindado alto e largo
    rect(d, 5.6, 5.4, 26.4, 30.2, radius=16, fill=OLIVE_DARK, outline=INK, width=ol)
    # Tampa superior reforçada com chassi de polímero
    rect(d, 6.2, 5.8, 25.8, 13.6, radius=12, fill=GUN_MID, outline=INK, width=10)
    # Duas fivelas pesadas âmbar
    rect(d, 9.0, 11.8, 12.6, 17.0, radius=4, fill=AMBER_MID, outline=INK, width=7)
    rect(d, 19.4, 11.8, 23.0, 17.0, radius=4, fill=AMBER_MID, outline=INK, width=7)
    rect(d, 9.8, 12.6, 11.8, 14.2, radius=2, fill=AMBER_HOT)
    rect(d, 20.2, 12.6, 22.2, 14.2, radius=2, fill=AMBER_HOT)
    # Módulo central MOLLE + painel inferior blindado
    rect(d, 8.0, 18.2, 24.0, 28.6, radius=10, fill=OLIVE_MID, outline=INK, width=9)
    d.line([(p(9.6), p(21.4)), (p(22.4), p(21.4))], fill=INK, width=7)
    d.line([(p(9.6), p(24.2)), (p(22.4), p(24.2))], fill=INK, width=7)
    d.line([(p(9.6), p(26.8)), (p(22.4), p(26.8))], fill=INK, width=7)
    # Transponder / LED ciano high-tech (identificador de item raro/endgame)
    rect(d, 14.0, 7.6, 18.0, 10.6, radius=4, fill=GUN_DARK, outline=INK, width=6)
    d.ellipse([p(14.9), p(8.2), p(17.1), p(10.0)], fill=CYAN_MID)
    d.ellipse([p(15.4), p(8.5), p(16.5), p(9.5)], fill=CYAN_HOT)
    return finish_sprite(im, spec, seed=552)


def draw_icon_medkit_large(spec: SpriteSpec) -> Image.Image:
    """Medkit Tático (2x1, +75 HP): maleta médica rígida larga com alça, fechos âmbar e cruz vermelha."""
    im, d = make_canvas(spec)
    ol = 12
    # Alça superior rígida
    rect(d, 10.8, 3.6, 21.2, 8.2, radius=8, fill=GUN_MID, outline=INK, width=10)
    rect(d, 12.6, 5.2, 19.4, 7.6, radius=4, fill=(0, 0, 0, 0), outline=INK, width=6)
    # Corpo principal largo tipo maleta tática
    rect(d, 2.2, 7.4, 29.8, 26.8, radius=18, fill=OLIVE_DARK, outline=INK, width=ol)
    # Tampa superior + friso metálico
    rect(d, 2.8, 7.8, 29.2, 13.0, radius=12, fill=GUN_MID, outline=INK, width=9)
    # Fechos laterais âmbar
    rect(d, 5.2, 10.6, 8.6, 14.4, radius=4, fill=AMBER_MID, outline=INK, width=7)
    rect(d, 23.4, 10.6, 26.8, 14.4, radius=4, fill=AMBER_MID, outline=INK, width=7)
    # Emblema médico central branco + cruz vermelha destacada
    rect(d, 10.4, 14.4, 21.6, 24.4, radius=10, fill=WHITE_CREAM, outline=INK, width=9)
    rect(d, 14.4, 15.8, 17.6, 23.0, radius=3, fill=RED_MED)
    rect(d, 12.0, 17.8, 20.0, 21.0, radius=3, fill=RED_MED)
    rect(d, 15.1, 16.4, 16.9, 18.0, radius=2, fill=RED_HOT)
    # Faixa tática lateral ciano discreta (identificador de kit avançado)
    rect(d, 4.4, 17.2, 7.2, 23.4, radius=4, fill=CYAN_MID, outline=INK, width=6)
    rect(d, 24.8, 17.2, 27.6, 23.4, radius=4, fill=CYAN_MID, outline=INK, width=6)
    return finish_sprite(im, spec, seed=553)


DRAWERS = {
    "icon_backpack_pouch": draw_icon_backpack_pouch,
    "icon_backpack_expedition": draw_icon_backpack_expedition,
    "icon_medkit_large": draw_icon_medkit_large,
}


def draw_checkerboard(w: int, h: int, tile: int = 8) -> Image.Image:
    im = Image.new("RGBA", (w, h), (30, 36, 34, 255))
    d = ImageDraw.Draw(im)
    for y in range(0, h, tile):
        for x in range(0, w, tile):
            if ((x // tile) + (y // tile)) % 2 == 0:
                d.rectangle([x, y, x + tile - 1, y + tile - 1], fill=(42, 50, 48, 255))
    return im


def generate_all() -> dict[str, Image.Image]:
    images: dict[str, Image.Image] = {}
    for spec in P5_SPECS:
        im = DRAWERS[spec.key](spec)
        out_path = STAGED_DIR / spec.rel_path
        out_path.parent.mkdir(parents=True, exist_ok=True)
        im.save(out_path, format="PNG", optimize=True)
        images[spec.key] = im
        print(f"  [OK] {spec.key:28s} -> {spec.rel_path:38s} HD {im.width}x{im.height}")
    return images


def verify_qa(images: dict[str, Image.Image]) -> None:
    errors: list[str] = []
    for spec in P5_SPECS:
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
    print(f"[QA PASS] Todos os {len(P5_SPECS)} PNGs HD 3x do P5.3 aprovados (staging).")


def build_qa_sheet(images: dict[str, Image.Image]) -> Path:
    QA_DIR.mkdir(parents=True, exist_ok=True)
    cols = len(P5_SPECS)
    cell_w, cell_h = 200, 220
    margin = 20
    header_h = 44
    w = margin * 2 + cols * cell_w
    h = header_h + cell_h + margin
    canvas = Image.new("RGBA", (w, h), (11, 15, 14, 255))
    draw = ImageDraw.Draw(canvas)
    draw.text(
        (margin, 14),
        "QA LOTE P5.3 (HD 3x | POUCH + EXPEDITION BACKPACK)",
        fill=(210, 232, 220, 255),
    )

    for idx, spec in enumerate(P5_SPECS):
        x0 = margin + idx * cell_w
        y0 = header_h
        bw, bh = cell_w - 12, cell_h - 38
        bg = draw_checkerboard(bw, bh, tile=8)
        bdraw = ImageDraw.Draw(bg)
        bdraw.rectangle([bw // 2, 0, bw, bh], fill=(17, 23, 21, 255))
        canvas.paste(bg, (x0, y0))
        draw.rectangle([x0, y0, x0 + bw, y0 + bh], outline=(62, 82, 74, 255))

        im = images[spec.key]
        prev = im.resize((im.width, im.height), Image.Resampling.NEAREST)
        canvas.paste(prev, (x0 + (bw - prev.width) // 2, y0 + (bh - prev.height) // 2), prev)
        draw.text((x0 + 2, y0 + bh + 4), spec.key, fill=(208, 228, 218, 255))
        draw.text((x0 + 2, y0 + bh + 18), f"{spec.logical_w}x{spec.logical_h} -> {im.width}x{im.height}", fill=(128, 156, 144, 255))

    out_qa = QA_DIR / "contact_sheet_p5_vector.png"
    canvas.save(out_qa, format="PNG", optimize=True)
    print(f"[QA SHEET] Salvo em: {out_qa}")
    return out_qa


def publish_to_public() -> None:
    for spec in P5_SPECS:
        src = STAGED_DIR / spec.rel_path
        dst = PUB_ASSETS / spec.rel_path
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)

    with open(CATALOG_PATH, "r", encoding="utf-8") as f:
        catalog = json.load(f)

    assets = catalog["assets"]
    for spec in P5_SPECS:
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

    print(f"[PUBLISH OK] {len(P5_SPECS)} assets do P5.3 publicados. Total no catálogo: {len(assets)}.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Gera Lote P5.3 vetorial HD 3x.")
    parser.add_argument("--publish", action="store_true", help="Publica em public/assets e asset_catalog.json.")
    args = parser.parse_args()

    images = generate_all()
    verify_qa(images)
    build_qa_sheet(images)
    if args.publish:
        publish_to_public()


if __name__ == "__main__":
    main()
