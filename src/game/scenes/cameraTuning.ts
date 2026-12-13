/**
 * Tuning de câmera do gameplay.
 *
 * O Chibi 1.6H mantém o mundo e o tile em 48 px; o zoom fica em 1.0 nesta
 * fase e é uma constante nomeada para a decisão de aproximar a câmera depois
 * de ver os sprites HD 3× em jogo ser trivial (mudar um único número).
 */
export const GAMEPLAY_CAMERA_ZOOM = 1 as const;
