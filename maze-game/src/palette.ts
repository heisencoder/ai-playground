import { randomInt, type Rng } from './rng';

/** A color: red, green and blue, each 0..BYTE_MAX. */
export type Rgb = readonly [number, number, number];
/** The largest value of a byte: full strength of a color channel. */
export const BYTE_MAX = 255;

/** Colors that the view, the maps and the confetti share. */
export const SAPPHIRE_COLOR: Rgb = [90, 220, 255];
export const RUBY_COLOR: Rgb = [255, 40, 70];
export const EXIT_COLOR: Rgb = [70, 255, 170];
export const PLAYER_COLOR: Rgb = [255, 196, 90];
export const START_COLOR: Rgb = [255, 107, 139];

/** A color for a canvas or a style sheet; `alpha` runs from 0 to 1. */
export function cssColor(color: Rgb, alpha = 1): string {
  return `rgba(${color.join(', ')}, ${alpha})`;
}

/** The color a `share` of the way, 0..1, from one color to another. */
export function mixColors(from: Rgb, to: Rgb, share: number): Rgb {
  const mix = (channel: 0 | 1 | 2): number =>
    Math.round(from[channel] + (to[channel] - from[channel]) * share);
  return [mix(0), mix(1), mix(2)];
}

/** A color with each channel as a share, 0..1, of its full strength. */
export function unitColor(color: Rgb): number[] {
  return color.map((channel) => channel / BYTE_MAX);
}

export interface Palette {
  readonly name: string;
  readonly wall: Rgb;
  readonly floor: Rgb;
  readonly ceiling: Rgb;
  /** Tint for floor tiles the player has already walked on. */
  readonly trail: Rgb;
}

export const PALETTES: readonly Palette[] = [
  {
    name: 'Dungeon',
    wall: [176, 150, 128],
    floor: [92, 84, 96],
    ceiling: [48, 44, 56],
    trail: [255, 196, 96],
  },
  {
    name: 'Overgrown',
    wall: [96, 164, 96],
    floor: [104, 88, 64],
    ceiling: [36, 60, 52],
    trail: [240, 232, 120],
  },
  {
    name: 'Glacier',
    wall: [136, 184, 224],
    floor: [80, 104, 136],
    ceiling: [40, 52, 84],
    trail: [200, 244, 255],
  },
  {
    name: 'Ember',
    wall: [200, 112, 88],
    floor: [100, 72, 64],
    ceiling: [60, 36, 40],
    trail: [255, 168, 88],
  },
];

export function pickPalette(rng: Rng): Palette {
  return PALETTES[randomInt(rng, PALETTES.length)];
}
