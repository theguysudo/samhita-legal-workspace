import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Collapse a hex/rgb colour string to strict neutral grayscale (luminance). */
export function monoColor(value?: string | null): string | undefined {
  if (!value) return undefined;
  const v = value.trim();
  const hex = v.match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split("").map((c) => c + c).join("") : hex[1];
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    const y = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
    const two = y.toString(16).padStart(2, "0");
    return `#${two}${two}${two}`;
  }
  const rgb = v.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([0-9.]+))?\s*\)$/);
  if (rgb) {
    const y = Math.round(0.2126 * Number(rgb[1]) + 0.7152 * Number(rgb[2]) + 0.0722 * Number(rgb[3]));
    if (rgb[4] !== undefined) return `rgba(${y}, ${y}, ${y}, ${rgb[4]})`;
    return `rgb(${y}, ${y}, ${y})`;
  }
  return v;
}
