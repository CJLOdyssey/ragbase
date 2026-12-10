// WCAG / CIE 色彩计算工具，build-tokens 与 check-tokens 共用，避免两套公式漂移。

export const hex2rgb = (hex) => {
  const v = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(v)) throw new Error(`不是 6 位 hex：${hex}`);
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16));
};

const srgbToLinear = (c) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

/** WCAG 2.x 相对亮度 */
export const relativeLuminance = (hex) => {
  const [r, g, b] = hex2rgb(hex).map(srgbToLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** WCAG 对比度，返回 1~21 */
export const contrast = (a, b) => {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** CIE Lab 的 L*（0~100）。tone 档位就是它的取整，用来保证"档号越大越亮"。 */
export const lstar = (hex) => {
  const y = relativeLuminance(hex);
  const t = y > 216 / 24389 ? Math.cbrt(y) : ((24389 / 27) * y + 16) / 116;
  return 116 * t - 16;
};

export const isAlphaColor = (value) => /^(rgba?|hsla?)\(/i.test(value.trim());

/**
 * sRGB 直通道 alpha 合成：把 fg 以 alpha 叠在 bg 上，返回不透明 hex。
 * 用来复现徽标的 "color-mix(in srgb, color 12%, transparent)" 效果 ——
 * 徽标底色不是独立的 token，而是文字色自身叠在表面上，必须按合成后算对比度。
 */
export const mixOver = (fg, alpha, bg) => {
  const f = hex2rgb(fg);
  const b = hex2rgb(bg);
  const out = f.map((c, i) => Math.round(c * alpha + b[i] * (1 - alpha)));
  return `#${out.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
};
