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
    low_excess: float = 24.0,
    high_excess: float = 110.0,
) -> Image.Image:
    """Remove fundo chroma-key #FF00FF com unmixing de cor para evitar halo nas bordas."""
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

            # Transição anti-aliased: calcula cobertura real e desfaz a mistura com #FF00FF.
            bg_mix = (excess - low_excess) / (high_excess - low_excess)
            fg_alpha = max(0.0, min(1.0, 1.0 - bg_mix))
            new_alpha = int(round(a * fg_alpha))
            if new_alpha <= 8 or fg_alpha <= 0.05:
                pixels[x, y] = (0, 0, 0, 0)
                continue

            # Unmix linear contra fundo (255, 0, 255): fg = (obs - bg_mix * bg) / fg_alpha
            clean_r = int(round(max(0.0, min(255.0, (r - bg_mix * 255.0) / fg_alpha))))
            clean_g = int(round(max(0.0, min(255.0, g / fg_alpha))))
            clean_b = int(round(max(0.0, min(255.0, (b - bg_mix * 255.0) / fg_alpha))))
            # Despill de segurança: impede R/B de ultrapassarem G em pixels de borda neutra/escura
            cap = int(round(clean_g + 10))
            clean_r = min(clean_r, cap)
            clean_b = min(clean_b, cap)
            pixels[x, y] = (clean_r, clean_g, clean_b, new_alpha)

    return rgba


def trim_and_fit(
    rgba: Image.Image,
    target_width: int,
    target_height: int,
    alpha_threshold: int = 16,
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
