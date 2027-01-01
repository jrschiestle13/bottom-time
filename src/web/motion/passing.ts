const VISITORS = ["turtle", "ray", "shark"] as const;
type Visitor = (typeof VISITORS)[number];

/** The chance that one comes when the page opens, and for each minute after that. */
const AT_FIRST = 0.1;
const EACH_MINUTE = 0.25;
/** When one that comes at first does so, in seconds. */
const SOON = 3;
/** The seconds from one group of small fish to the next. About a minute, and never on the dot. */
const BETWEEN_FISH = [35, 85] as const;
/** The first ones are a little earlier. */
const FIRST_FISH = [10, 45] as const;

/** Decides what comes by, and when. Counts only time in which the page is seen. */
export class Chances {
  private time = 0;
  private asked = 0;
  private fishAt: number;
  private isComing: boolean;

  constructor(private random: () => number = Math.random) {
    this.isComing = random() < AT_FIRST;
    this.fishAt = this.between(FIRST_FISH);
  }

  private between = ([from, to]: readonly [number, number]) => from + this.random() * (to - from);

  /** What starts to cross in this part of a second. */
  step(seconds: number): { visitor?: Visitor | undefined; hasFish: boolean } {
    this.time += seconds;
    const hasFish = this.time >= this.fishAt;
    if (hasFish) this.fishAt = this.time + this.between(BETWEEN_FISH);
    let comes = false;
    if (this.isComing && this.time >= SOON) {
      this.isComing = false;
      comes = true;
    }
    if (this.time >= (this.asked + 1) * 60) {
      this.asked++;
      comes ||= this.random() < EACH_MINUTE;
    }
    const visitor = comes ? VISITORS[Math.floor(this.random() * VISITORS.length)] : undefined;
    return { visitor, hasFish };
  }
}

type Pen = CanvasRenderingContext2D;

const oval = (pen: Pen, x: number, y: number, long: number, wide: number, turned = 0) => {
  pen.beginPath();
  pen.ellipse(x, y, long, wide, turned, 0, 2 * Math.PI);
  pen.fill();
};

/** Seen from above, heading right, with the middle at 0 and about 1 long. `time` moves their limbs. */
const DRAWN: Record<Visitor, (pen: Pen, time: number) => void> = {
  turtle(pen, time) {
    const stroke = Math.sin(time * 1.7);
    for (const side of [-1, 1]) {
      pen.save();
      pen.scale(1, side);
      pen.save();
      pen.translate(0.17, 0.17);
      pen.rotate(-0.25 + stroke * 0.42);
      pen.beginPath();
      pen.moveTo(-0.07, -0.04);
      pen.bezierCurveTo(0.1, 0.02, 0.08, 0.22, -0.1, 0.4);
      pen.bezierCurveTo(-0.13, 0.42, -0.14, 0.38, -0.12, 0.33);
      pen.bezierCurveTo(-0.06, 0.2, -0.1, 0.08, -0.07, -0.04);
      pen.fill();
      pen.restore();
      pen.translate(-0.26, 0.13);
      pen.rotate(0.5 - stroke * 0.2);
      oval(pen, -0.08, 0.03, 0.12, 0.045, 0.3);
      pen.restore();
    }
    pen.beginPath();
    pen.moveTo(0.31, 0);
    pen.bezierCurveTo(0.28, 0.2, 0.08, 0.26, -0.08, 0.23);
    pen.bezierCurveTo(-0.24, 0.2, -0.33, 0.08, -0.38, 0);
    pen.bezierCurveTo(-0.33, -0.08, -0.24, -0.2, -0.08, -0.23);
    pen.bezierCurveTo(0.08, -0.26, 0.28, -0.2, 0.31, 0);
    pen.fill();
    oval(pen, 0.38, stroke * 0.006, 0.1, 0.065);
  },

  ray(pen, time) {
    const beat = Math.sin(time * 1.5);
    const [tipX, tipY] = [-0.06 - 0.05 * beat, 0.425 - 0.045 * beat];
    pen.beginPath();
    pen.moveTo(0.33, 0);
    pen.quadraticCurveTo(0.32, 0.055, 0.25, 0.075);
    pen.bezierCurveTo(0.18, 0.16, 0.05, 0.34, tipX, tipY);
    pen.bezierCurveTo(-0.08, 0.3, -0.14, 0.12, -0.24, 0.05);
    pen.lineTo(-0.24, -0.05);
    pen.bezierCurveTo(-0.14, -0.12, -0.08, -0.3, tipX, -tipY);
    pen.bezierCurveTo(0.05, -0.34, 0.18, -0.16, 0.25, -0.075);
    pen.quadraticCurveTo(0.32, -0.055, 0.33, 0);
    pen.fill();
    for (const side of [-1, 1]) oval(pen, -0.25, side * 0.05, 0.06, 0.03, side * -0.5);
    pen.lineCap = "round";
    pen.lineWidth = 0.014;
    pen.beginPath();
    pen.moveTo(-0.22, 0);
    pen.bezierCurveTo(
      -0.5,
      0.05 * beat,
      -0.7,
      -0.06 * beat,
      -0.95,
      0.05 * Math.sin(time * 1.5 - 1),
    );
    pen.stroke();
  },

  shark(pen, time) {
    /** How far the body bends to the side, and how wide it is, from nose (0) to tail (1). */
    const bend = (at: number) => 0.075 * at * at * Math.sin(at * 4.2 - time * 2.4);
    const wide = (at: number) => 0.082 * Math.sin(Math.PI * (at * 0.97) ** 0.58) ** 0.8 + 0.004;
    const steps = Array.from({ length: 31 }, (_, index) => (index / 30) ** 2);
    // Closer together at the nose, which is the roundest.
    pen.beginPath();
    for (const at of steps) pen.lineTo(0.5 - at, bend(at) - wide(at));
    for (const at of steps.toReversed()) pen.lineTo(0.5 - at, bend(at) + wide(at));
    pen.fill();
    const fins = (at: number, long: number, back: number, base: number) => {
      const [x, y] = [0.5 - at, bend(at)];
      for (const side of [-1, 1]) {
        pen.beginPath();
        pen.moveTo(x, y + side * wide(at) * 0.6);
        pen.quadraticCurveTo(x - back / 2, y + side * long * 0.75, x - back * 1.5, y + side * long);
        pen.quadraticCurveTo(
          x - back * 1.1,
          y + side * long * 0.5,
          x - base,
          y + side * wide(at) * 0.6,
        );
        pen.fill();
      }
    };
    fins(0.3, 0.27, 0.1, 0.13);
    fins(0.66, 0.1, 0.05, 0.06);
    pen.translate(-0.49, bend(1));
    pen.rotate(Math.atan((bend(0.9) - bend(1)) / 0.1));
    pen.beginPath();
    pen.moveTo(0.05, -0.012);
    pen.quadraticCurveTo(-0.09, -0.03, -0.2, -0.035);
    pen.quadraticCurveTo(-0.12, 0, -0.1, 0.018);
    pen.lineTo(0.05, 0.012);
    pen.fill();
  },
};

/** How large each is, in parts of the window, and how far its tail reaches behind it. */
const SIZES: Record<Visitor, [size: number, tail: number]> = {
  turtle: [0.42, 0.5],
  ray: [0.52, 1],
  shark: [0.7, 0.75],
};
/** The seconds it takes to cross. */
const CROSSING = 20;

/** One animal on its way across. */
export class Crossing {
  private time = 0;
  private direction: 1 | -1;
  private height: number;
  /** Kept until the width changes: the window of a phone grows and shrinks while it scrolls. */
  private window = { width: 0, height: 0 };
  constructor(
    private visitor: Visitor,
    random: () => number = Math.random,
  ) {
    this.direction = random() < 0.5 ? 1 : -1;
    this.height = 0.35 + random() * 0.3;
  }

  get isOver() {
    return this.time > CROSSING;
  }

  step(seconds: number) {
    this.time += seconds;
  }

  draw(pen: Pen, width: number, windowHeight: number) {
    if (this.window.width !== width) this.window = { width, height: windowHeight };
    const { height } = this.window;
    const [part, tail] = SIZES[this.visitor];
    const size = part * Math.min(height, width * 1.1);
    const done = this.time / CROSSING;
    const way = width + size * (tail + 0.5);
    // A slow curve, and always turned the way it goes.
    const curve = (at: number) => height * (this.height + 0.1 * Math.sin(at * 4.4));
    const slope = (curve(done + 0.01) - curve(done)) / (0.01 * way);
    pen.save();
    if (this.direction < 0) {
      pen.translate(width, 0);
      pen.scale(-1, 1);
    }
    pen.translate(-size * 0.5 + done * way, curve(done));
    pen.rotate(Math.atan(slope));
    pen.scale(size, size);
    DRAWN[this.visitor](pen, this.time);
    pen.restore();
  }
}
