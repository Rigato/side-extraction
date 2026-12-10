#!/usr/bin/env python3
"""Pós-processamento de sprites brutos (#FF00FF) para PNGs finais com alpha real.

Uso:
  python3 scripts/assets/process_asset.py \
    --input art-raw/weapons/smg_raw.jpg \
    --output public/assets/weapons/smg.png \
    --width 58 \
    --height 26
"""

from __future__ import annotations

import argparse
from pathlib import Path
from PIL import Image


def remove_chroma_magenta(
    image: Image.Image,
    low_excess: float = 28.0,
    high_excess: float = 115.0,
) -> Image.Image:
    """Remove fundo chroma-key #FF00FF com rampa suave de alpha e despill."""
    rgba = image.convert("RGBA")
    pixels = rgba.load()
    width, height = rgba.size

    for y in range(height):
        for x in range(width):
            r, g, b, a = pixels[x, y]
            if a == 0:
                continue

            # Mede quanto R e B excedem G (máximo em magenta puro #FF00FF).
            min_rb = min(r, b)
            excess = float(min_rb - g)

            if excess <= low_excess:
                continue

            if excess >= high_excess:
                pixels[x, y] = (0, 0, 0, 0)
                continue

            # Transição anti-aliased na borda: reduz alpha e remove contaminação magenta.
            t = (excess - low_excess) / (high_excess - low_excess)
            new_alpha = int(round(a * (1.0 - t)))
            if new_alpha <= 4:
                pixels[x, y] = (0, 0, 0, 0)
                continue

            # Despill: limita R e B para não deixar halo rosa sobre fundos escuros.
            cap = int(round(g + low_excess * 0.5))
            clean_r = min(r, cap)
            clean_b = min(b, cap)
            pixels[x, y] = (clean_r, g, clean_b, new_alpha)

    return rgba


def trim_and_fit(
    rgba: Image.Image,
    target_width: int,
    target_height: int,
    alpha_threshold: int = 12,
    padding: int = 0,
) -> Image.Image:
    """Recorta a caixa útil (alpha >= threshold) e centraliza no tamanho alvo."""
    alpha = rgba.getchannel("A")
    mask = alpha.point(lambda v: 255 if v >= alpha_threshold else 0)
    bbox = mask.getbbox()
    if bbox is None:
        raise ValueError("Nenhum pixel opaco encontrado após remoção do chroma key.")

    cropped = rgba.crop(bbox)
    inner_w = max(1, target_width - padding * 2)
    inner_h = max(1, target_height - padding * 2)

    scale = min(inner_w / cropped.width, inner_h / cropped.height)
    new_w = max(1, int(round(cropped.width * scale)))
    new_h = max(1, int(round(cropped.height * scale)))

    resized = cropped.resize((new_w, new_h), Image.Resampling.LANCZOS)

    canvas = Image.new("RGBA", (target_width, target_height), (0, 0, 0, 0))
    offset_x = (target_width - new_w) // 2
    offset_y = (target_height - new_h) // 2
    canvas.paste(resized, (offset_x, offset_y), resized)
    return canvas


def process_sprite(
    input_path: Path,
    output_path: Path,
    target_width: int,
    target_height: int,
    padding: int = 0,
) -> tuple[int, int]:
    """Processa um sprite bruto #FF00FF e grava o PNG final com alpha real."""
    raw = Image.open(input_path)
    keyed = remove_chroma_magenta(raw)
    final_img = trim_and_fit(
        keyed,
        target_width=target_width,
        target_height=target_height,
        padding=padding,
    )

    output_path.parent.mkdir(parents=True, exist_ok=True)
    final_img.save(output_path, format="PNG", optimize=True)
    return final_img.size


def main() -> None:
    parser = argparse.ArgumentParser(description="Processa sprite bruto #FF00FF para PNG final.")
    parser.add_argument("--input", required=True, type=Path, help="Caminho da imagem bruta.")
    parser.add_argument("--output", required=True, type=Path, help="Caminho do PNG final.")
    parser.add_argument("--width", required=True, type=int, help="Largura alvo em px.")
    parser.add_argument("--height", required=True, type=int, help="Altura alvo em px.")
    parser.add_argument("--padding", type=int, default=0, help="Margem interna opcional em px.")
    args = parser.parse_args()

    size = process_sprite(args.input, args.output, args.width, args.height, args.padding)
    print(f"Exportado {args.output} ({size[0]}x{size[1]} RGBA)")


if __name__ == "__main__":
    main()
