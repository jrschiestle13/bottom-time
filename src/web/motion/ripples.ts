/** How far apart the points of a surface are, in pixels. */
const APART = 6;
/** How many points to either side a touch moves. */
const REACH = 4;
/** A wave comes near this height, and never past it. */
const HIGHEST = 7;

/** A water surface that can be touched. Heights are in pixels, and down is positive. */
export class Ripples {
  private heights = new Float32Array(2);
  private speeds = new Float32Array(2);
  private time = 0;
  /** Small steps still to take. */
  private owed = 0;

  /** Starts calm again if the width is another one. */
  resize(width: number) {
    const points = Math.ceil(width / APART) + 2;
    if (points === this.heights.length) return;
    this.heights = new Float32Array(points);
    this.speeds = new Float32Array(points);
  }

  /** Something moved through the water here. */
  touch(x: number, strength: number) {
    const middle = Math.round(x / APART);
    for (let by = -REACH; by <= REACH; by++) {
      const old = this.speeds[middle + by];
      // Down in the middle and up on both sides, so that touching it for long doesn't sink the surface.
      const push = Math.cos((by / REACH) * Math.PI) + 1 / (2 * REACH + 1);
      if (old !== undefined) this.speeds[middle + by] = old + strength * push;
    }
  }

  step(seconds: number) {
    this.time += seconds;
    const { heights, speeds } = this;
    const at = (index: number) =>
      heights[Math.max(0, Math.min(heights.length - 1, index))] as number;
    // In steps of the same size on every screen, or waves would be faster on a quick one.
    this.owed += seconds * 120;
    for (; this.owed >= 1; this.owed--) {
      for (let index = 0; index < heights.length; index++) {
        const pull = (at(index - 1) + at(index + 1)) / 2 - at(index);
        speeds[index] = ((speeds[index] as number) + pull * 0.35 - at(index) * 0.004) * 0.985;
      }
      for (let index = 0; index < heights.length; index++)
        heights[index] = at(index) + (speeds[index] as number);
    }
  }

  /** Where the surface is, from where it is when calm: a slow swell, and what was touched. */
  at(x: number): number {
    const point = Math.max(0, Math.min(this.heights.length - 1.01, x / APART));
    const index = Math.floor(point);
    const [left, right] = [this.heights[index] as number, this.heights[index + 1] as number];
    const swell =
      Math.sin(x * 0.012 + this.time * 1.1) * 2.6 + Math.sin(x * 0.027 - this.time * 1.5) * 1.4;
    const wave = left + (right - left) * (point - index);
    return swell + HIGHEST * Math.tanh(wave / HIGHEST);
  }
}
