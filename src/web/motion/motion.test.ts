import { afterEach, describe, expect, it, vi } from "vitest";
import { breathe, rise } from "./bubbles";
import { dipScene } from "./dip";
import { hasAngelfishIn, schoolIn, swim, type Water, waterOf } from "./fish";
import { Chances } from "./passing";
import { Ripples } from "./ripples";
import { play, type Scene } from "./stage";
import { startOf } from "./Tally";

/** The same "chance" every time. */
const chance = () => {
  let seed = 7;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
};
const FRAME = 1 / 60;

describe("the surface", () => {
  const range = (ripples: Ripples) => {
    const heights = Array.from({ length: 200 }, (_, index) => ripples.at(index * 5));
    return Math.max(...heights) - Math.min(...heights);
  };

  it("only swells by a few pixels when left alone", () => {
    const ripples = new Ripples();
    ripples.resize(1000);
    for (let frame = 0; frame < 600; frame++) ripples.step(FRAME);
    expect(range(ripples)).toBeGreaterThan(1);
    expect(range(ripples)).toBeLessThan(9);
  });

  it("ripples where it is touched, and calms down", () => {
    const [touched, calm] = [new Ripples(), new Ripples()];
    for (const one of [touched, calm]) one.resize(1000);
    for (let move = 0; move < 60; move++) {
      touched.touch(480 + move, 2);
      for (const one of [touched, calm]) one.step(FRAME);
    }
    const stirred = () =>
      Math.max(
        ...Array.from({ length: 200 }, (_, index) =>
          Math.abs(touched.at(index * 5) - calm.at(index * 5)),
        ),
      );
    expect(stirred()).toBeGreaterThan(2);
    for (let frame = 0; frame < 900; frame++) for (const one of [touched, calm]) one.step(FRAME);
    expect(stirred()).toBeLessThan(0.5);
  });

  it("doesn't sink, however long it is touched", () => {
    const ripples = new Ripples();
    ripples.resize(600);
    let sum = 0;
    for (let move = 0; move < 1200; move++) {
      ripples.touch(200 + (move % 200), 2);
      ripples.step(FRAME);
      if (move >= 600) for (let x = 0; x < 600; x += 6) sum += ripples.at(x);
    }
    expect(Math.abs(sum / 600 / 100)).toBeLessThan(1.5);
  });

  it("can be touched outside its edges", () => {
    const ripples = new Ripples();
    ripples.resize(300);
    ripples.touch(-50, 2);
    ripples.touch(900, 2);
    ripples.step(FRAME);
    expect(ripples.at(300)).not.toBeNaN();
    expect(ripples.at(-20)).not.toBeNaN();
  });
});

describe("fish", () => {
  /** Down to 300 px in the middle, like the letter V. */
  const valley = (x: number) => 300 * (1 - Math.abs(x - 500) / 500);

  it.each([
    ["left alone", undefined],
    ["fleeing into the seabed", { x: 500, y: 60 }],
  ])("stay in the water, %s", (_, pointer) => {
    const water = waterOf(1000, valley) as Water;
    const school = schoolIn(water, chance());
    for (let frame = 0; frame < 3600; frame++) {
      swim(school, water, frame * FRAME, FRAME, pointer);
      for (const { x, y } of school) {
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(valley(x));
      }
    }
  });

  it("keep away from a pointer", () => {
    const water = waterOf(1000, () => 300) as Water;
    const school = schoolIn(water, chance());
    const pointer = { x: 500, y: 110 };
    for (let frame = 0; frame < 300; frame++) swim(school, water, 0, FRAME, pointer);
    for (const { x, y } of school) expect(Math.hypot(x - 500, y - 110)).toBeGreaterThan(35);
  });

  it("swim around what is written on the water", () => {
    const words = [
      { x: 500, y: 110 },
      { x: 420, y: 210 },
    ];
    const water = waterOf(1000, () => 300, words) as Water;
    const school = schoolIn(water, chance());
    for (let frame = 0; frame < 7200; frame++) {
      swim(school, water, frame * FRAME, FRAME);
      for (const { x, y } of school)
        for (const word of words)
          expect(Math.abs(x - word.x) < 26 && Math.abs(y - word.y) < 13).toBe(false);
    }
  });

  it("aren't there without room for them", () => {
    expect(waterOf(1000, () => 40)).toBeUndefined();
    expect(waterOf(1000, (x) => (x > 400 && x < 480 ? 300 : 0))).toBeUndefined();
  });

  it("have a single large one, and more of them in a wide window", () => {
    const [narrow, wide] = [390, 1280].map((width) => schoolIn(waterOf(width, () => 300) as Water));
    expect([narrow?.length, wide?.length]).toEqual([6, 8]);
    expect(wide?.filter(({ isLarge }) => isLarge)).toHaveLength(1);
  });
});

describe("the large fish", () => {
  it.each([
    [[{ name: "French angelfish" }], true],
    [[{ name: "Turtle" }, { name: "two Angel Fish" }], true],
    [[{ name: "Queen", species: { taxonId: 1, latin: "Holacanthus ciliaris" } }], true],
    [[{ name: "Angel shark" }], false],
    [undefined, false],
  ])("is an angelfish only if one was seen: %j", (wildlife, expected) => {
    expect(hasAngelfishIn(wildlife)).toBe(expected);
  });
});

describe("the way into a dive", () => {
  const dip = (isDown: boolean, isHalfway = false) => {
    let time = 0;
    let isDone = false;
    const covered: number[] = [];
    const scene = dipScene({
      depthMeters: 18,
      isDown,
      isHalfway,
      write: String,
      onCovered: () => covered.push(time),
      onDone: () => {
        isDone = true;
      },
    });
    scene.resize(390, 844);
    while (!isDone && time < 5) {
      time += FRAME;
      scene.step(FRAME);
    }
    return { time, covered };
  };

  it.each([true, false])(
    "changes the page once, halfway, while water covers it: down %s",
    (isDown) => {
      const { time, covered } = dip(isDown);
      expect(time).toBeLessThan(1.3);
      expect(covered).toHaveLength(1);
      expect(covered[0]).toBeGreaterThan(0.3);
      expect(covered[0]).toBeLessThan(0.7);
    },
  );

  it("starts under water when the page has changed already", () => {
    const { time, covered } = dip(true, true);
    expect(covered).toEqual([FRAME]);
    expect(time).toBeLessThan(0.7);
  });
});

describe("bubbles", () => {
  it.each([700, 120])("all rise to the number within two seconds, from %s px", (y) => {
    const to = { x: 20, y: 100, width: 60 };
    let bubbles = breathe({ x: 200, y, width: 120 }, to, chance());
    expect(bubbles.length).toBeGreaterThan(10);
    for (let time = 0; time < 2; time += FRAME) bubbles = rise(bubbles, to, FRAME);
    expect(bubbles).toEqual([]);
  });
});

describe("where bubbles start", () => {
  afterEach(() => vi.unstubAllGlobals());
  const to = { x: 20, y: 440, width: 60 };
  it.each([
    ["the button", { x: 20, y: 700, width: 120 }, 700],
    [
      "the foot of the window, if the number took the place of the button",
      { x: 20, y: 427, width: 120 },
      800,
    ],
    ["the foot of the window, if the button was out of view", undefined, 800],
  ])("is %s", (_, from, y) => {
    vi.stubGlobal("innerHeight", 800);
    expect(startOf(from, to).y).toBe(y);
  });
});

describe("what passes by", () => {
  /** How many of many visits have seen a large animal by then. */
  const seenBy = (minutes: number) => {
    const random = chance();
    const visits = 2000;
    let seen = 0;
    for (let visit = 0; visit < visits; visit++) {
      const chances = new Chances(random);
      for (let second = 0; second < minutes * 60 + 5; second++)
        if (chances.step(1).visitor) {
          seen++;
          break;
        }
    }
    return seen / visits;
  };

  it("is there on one visit in ten, and more likely the longer the page is open", () => {
    expect(Math.abs(seenBy(0) - 0.1)).toBeLessThan(0.02);
    expect(Math.abs(seenBy(3) - 0.62)).toBeLessThan(0.04);
    expect(seenBy(10)).toBeGreaterThan(0.93);
  });

  it("is a few small fish about once a minute", () => {
    const chances = new Chances(chance());
    let times = 0;
    for (let second = 0; second < 3600; second++) if (chances.step(1).hasFish) times++;
    expect(times).toBeGreaterThan(45);
    expect(times).toBeLessThan(75);
  });
});

describe("a scene", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A stand-in for a browser that only draws when told to. */
  const open = (isStill = false, isEmpty = () => false) => {
    let frame: ((now: number) => void) | undefined;
    let show = (_: boolean) => {};
    let heard = () => {};
    const still = {
      matches: isStill,
      addEventListener: (_: string, listener: () => void) => {
        heard = listener;
      },
      removeEventListener: () => {},
    };
    let resize = () => {};
    const pen = { clearRect() {}, save() {}, restore() {}, scale() {} };
    const canvas = { clientWidth: 100, clientHeight: 50, getContext: () => pen };
    vi.stubGlobal("devicePixelRatio", 1);
    vi.stubGlobal("matchMedia", () => still);
    vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
    vi.stubGlobal("requestAnimationFrame", (next: typeof frame) => {
      frame = next;
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {
      frame = undefined;
    });
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe: () => void;
        disconnect() {}
        constructor(resized: () => void) {
          this.observe = resized;
          resize = resized;
        }
      },
    );
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(listener: (entries: { isIntersecting: boolean }[]) => void) {
          show = (isIntersecting) => listener([{ isIntersecting }]);
        }
        observe() {}
        disconnect() {}
      },
    );
    const scene = { resize: vi.fn(), step: vi.fn(), draw: vi.fn(), isEmpty } satisfies Scene;
    const stop = play(canvas as unknown as HTMLCanvasElement, scene);
    return {
      scene,
      stop,
      show: (isInView: boolean) => show(isInView),
      resize: () => resize(),
      setStill: (matches: boolean) => {
        still.matches = matches;
        heard();
      },
      isPlaying: () => frame !== undefined,
      next: (now: number) => frame?.(now),
    };
  };

  it("plays only while it is in view", () => {
    const { show, isPlaying, next, scene, stop } = open();
    expect(isPlaying()).toBe(false);
    show(true);
    scene.draw.mockClear();
    next(performance.now() + 5000);
    expect(scene.draw).toHaveBeenCalledOnce();
    // No jump, however long the wait was.
    expect(scene.step.mock.calls[0]?.[0]).toBeLessThan(0.05);
    show(false);
    expect(isPlaying()).toBe(false);
    show(true);
    stop();
    expect(isPlaying()).toBe(false);
  });

  it("is drawn again at once in a new size, which empties the canvas", () => {
    const { show, resize, scene } = open();
    show(true);
    scene.draw.mockClear();
    resize();
    expect(scene.draw).toHaveBeenCalledOnce();
  });

  it("isn't drawn while there is nothing in it", () => {
    const { show, next, scene } = open(false, () => true);
    show(true);
    next(performance.now() + 20);
    expect(scene.step).toHaveBeenCalledOnce();
    expect(scene.draw).not.toHaveBeenCalled();
  });

  it("keeps still where reduced motion is asked for, also later", () => {
    const { show, isPlaying, setStill } = open(true);
    show(true);
    expect(isPlaying()).toBe(false);
    setStill(false);
    expect(isPlaying()).toBe(true);
    setStill(true);
    expect(isPlaying()).toBe(false);
  });
});
