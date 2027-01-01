/** One bubble. Pixels in the window. */
export interface Bubble {
  x: number;
  y: number;
  size: number;
  speed: number;
  /** Seconds until it is let go. */
  wait: number;
  swayed: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
}

/** How many there are, and the seconds most of them take. */
const COUNT = 18;
const LENGTH = 1.3;

/** A breath of bubbles, from all along a button up to a line. */
export const breathe = (from: Box, to: Box, random = Math.random): Bubble[] =>
  Array.from({ length: COUNT }, () => {
    const between = (low: number, high: number) => low + random() * (high - low);
    return {
      x: from.x + between(0.05, 0.95) * from.width,
      y: from.y,
      size: between(2, 7),
      speed: (Math.max(80, from.y - to.y) / LENGTH) * between(0.85, 1.25),
      wait: between(0, 0.5),
      swayed: between(0, 6),
    };
  });

/** Moves them up, and towards what they rise to. Gives those that haven't arrived. */
export const rise = (bubbles: Bubble[], to: Box, seconds: number): Bubble[] =>
  bubbles.filter((bubble) => {
    bubble.wait -= seconds;
    if (bubble.wait > 0) return true;
    bubble.swayed += seconds * 4;
    bubble.size += seconds * 0.5;
    const aim = Math.max(to.x, Math.min(to.x + to.width, bubble.x));
    bubble.x +=
      (aim - bubble.x) * Math.min(1, seconds * 2) + Math.sin(bubble.swayed) * 16 * seconds;
    bubble.y -= bubble.speed * seconds;
    return bubble.y > to.y;
  });
