/** Movement of a cake layer along straight pieces, as a function of time. */

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A piece of the way: where it ends and how long it takes. */
export interface Leg {
  readonly to: Point;
  readonly ms: number;
}

/** How long a layer takes to rise from its plate. */
export const LIFT_MS = 100;
export const ACROSS_MS = 120;
export const DROP_MS = 100;
const WOBBLE_MS = 260;

export class Motion {
  private from: Point;
  private legs: readonly Leg[] = [];
  private startedAt = 0;
  private wobbleAt = -Infinity;

  constructor(at: Point) {
    this.from = at;
  }

  /** Sends the layer along `legs` from wherever it is at `now`. */
  follow(legs: readonly Leg[], now: number): void {
    this.from = this.at(now);
    this.legs = legs;
    this.startedAt = now;
  }

  /** Shakes the layer from side to side. */
  wobble(now: number): void {
    this.wobbleAt = now;
  }

  at(now: number): Point {
    let time = Math.max(0, now - this.startedAt);
    let from = this.from;
    for (const { to, ms } of this.legs) {
      if (time < ms) {
        const part = ease(time / ms);
        return {
          x: from.x + (to.x - from.x) * part,
          y: from.y + (to.y - from.y) * part,
        };
      }
      time -= ms;
      from = to;
    }
    return from;
  }

  /** The sideways shift of a wobble, in parts of its full swing. */
  swing(now: number): number {
    const part = (now - this.wobbleAt) / WOBBLE_MS;
    return part >= 0 && part < 1
      ? Math.sin(part * Math.PI * 6) * (1 - part)
      : 0;
  }

  busy(now: number): boolean {
    const total = this.legs.reduce((sum, leg) => sum + leg.ms, 0);
    return now < this.startedAt + total || now < this.wobbleAt + WOBBLE_MS;
  }
}

function ease(part: number): number {
  return part * part * (3 - 2 * part);
}
