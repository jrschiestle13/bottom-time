import { afterEach, describe, expect, it, vi } from "vitest";
import { breathe, rise } from "./bubbles";
import { dipScene, leadsToDives } from "./dip";
import { type Fish, groupOf, Passage, type Spot, swim, type Water, waterOf } from "./fish";
import { surfacesOf } from "./floor";
import { type Kind, kindsIn, SMALL } from "./kinds";
import { Chances } from "./passing";
import { Ripples } from "./ripples";
import { play, type Scene } from "./stage";
import { startOf } from "./Tally";
import { inColumns } from "./Waterline";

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
  const flat = (x: number) => (x >= 0 && x <= 1000 ? 300 : 0);
  const [turtle, jack, shark] = kindsIn([
    { name: "Green turtle" },
    { name: "Horse-eye jack" },
    { name: "Nurse shark" },
  ]) as [Kind, Kind, Kind];
  const cross = (school: Fish[], water: Water, each: (fish: Fish) => void, pointer?: Spot) => {
    for (let frame = 0; frame < 6000; frame++) {
      swim(school, water, FRAME, pointer);
      for (const fish of school) each(fish);
    }
  };
  const hidden = ({ x, kind, size }: Fish, width = 1000) =>
    x < (-kind.long * size) / 2 || x > width + (kind.long * size) / 2;

  it.each([SMALL, turtle, jack])(
    "come from out of sight and leave on the other side: $name",
    (kind) => {
      const random = chance();
      for (let time = 0; time < 20; time++) {
        const water = waterOf(1000, flat) as Water;
        const school = groupOf(kind, water, random);
        expect(school.every((fish) => hidden(fish))).toBe(true);
        const sides = school.map(({ heading }) => heading);
        cross(school, water, () => {});
        expect(school.map(({ x }) => Math.sign(x - 500))).toEqual(sides);
        expect(school.every((fish) => hidden(fish))).toBe(true);
      }
    },
  );

  it("swim over a hill, and below the surface", () => {
    const hill = (x: number) => flat(x) - 180 * Math.exp(-(((x - 500) / 120) ** 2));
    const random = chance();
    for (let time = 0; time < 20; time++) {
      const water = waterOf(1000, hill) as Water;
      cross(groupOf(time % 2 ? turtle : SMALL, water, random), water, ({ x, y }) => {
        if (y <= 0 || (x > 0 && x < 1000 && y >= hill(x))) expect({ x, y }).toBe("in the water");
      });
    }
  });

  it("keep away from a pointer, and still leave", () => {
    const water = waterOf(1000, flat) as Water;
    const random = chance();
    let nearest = 1000;
    for (let time = 0; time < 20; time++) {
      const school = groupOf(SMALL, water, random);
      const pointer = { x: 500, y: school[0]?.lane ?? 0 };
      cross(
        school,
        water,
        ({ x, y }) => {
          nearest = Math.min(nearest, Math.hypot(x - pointer.x, y - pointer.y));
        },
        pointer,
      );
      expect(school.every((fish) => hidden(fish))).toBe(true);
    }
    expect(nearest).toBeGreaterThan(25);
  });

  it.each([
    [1000, [110, 210]],
    [390, [70, 140, 210]],
  ])("swim around what is written on water %i wide", (width, depths) => {
    const words = depths.map((y, index) => ({ x: width * (0.45 - index * 0.12), y }));
    // Shallower to the right, like most dives.
    const floor = (x: number) => (x < 0 || x > width ? 0 : 300 * (1 - x / width));
    const water = waterOf(width, floor, words) as Water;
    const random = chance();
    let covered = 0;
    for (let time = 0; time < 40; time++)
      cross(
        groupOf([SMALL, turtle, jack, shark][time % 4] as Kind, water, random),
        water,
        (fish) => {
          const [long, high] = [fish.kind.long * fish.size, fish.kind.high * fish.size];
          for (const word of words)
            if (
              Math.abs(fish.x - word.x) < long / 2 + 12 &&
              Math.abs(fish.y - word.y) < high / 2 + 5
            )
              covered++;
        },
      );
    expect(covered).toBe(0);
  });

  /** Down, up to a part of the depth, and down again. */
  const twice = (width: number, height: number, up: number) => (x: number) =>
    x < 0 || x > width
      ? 0
      : height *
        Math.min(1, (6 * Math.min(x, width - x)) / width) *
        (1 - up * Math.exp(-(((x - width / 2) / (width / 10)) ** 2)));

  it.each([
    [390, 0.7],
    [1280, 0.7],
    [1280, 1],
  ])("keep clear of the words on a dive with a hill, %i wide and %f high", (width, up) => {
    const words = [
      { x: width * 0.27, y: 90 },
      { x: width * 0.73, y: 190 },
    ];
    const water = waterOf(width, twice(width, 300, up), words) as Water;
    const random = chance();
    let covered = 0;
    for (let time = 0; time < 24; time++)
      cross(groupOf([turtle, shark, jack][time % 3] as Kind, water, random), water, (fish) => {
        const [long, high] = [fish.kind.long * fish.size, fish.kind.high * fish.size];
        for (const word of words)
          if (Math.abs(fish.x - word.x) < long / 2 + 12 && Math.abs(fish.y - word.y) < high / 2 + 2)
            covered++;
      });
    expect(covered).toBe(0);
  });

  it("aren't held up by a pointer that rests somewhere", () => {
    const random = chance();
    const water = waterOf(1000, valley) as Water;
    for (let time = 0; time < 150; time++) {
      const school = groupOf([turtle, SMALL, shark][time % 3] as Kind, water, random);
      const pointer = { x: 100 + random() * 800, y: random() * 200 };
      for (let frame = 0; frame < 7200; frame++) swim(school, water, FRAME, pointer);
      expect(school.every((fish) => hidden(fish))).toBe(true);
    }
  });

  it("come from the side if there is nowhere to hide", () => {
    // Shallow wherever it is looked at, and deep in between.
    const comb = (x: number) => (x < 404 || x > 596 ? 0 : x % 8 === 4 ? 300 : 70);
    const school = groupOf(shark, waterOf(1000, comb) as Water, () => 0.99);
    expect(school.every((fish) => hidden(fish))).toBe(true);
  });

  it("aren't there without room for them", () => {
    expect(waterOf(1000, () => 40)).toBeUndefined();
    expect(waterOf(1000, (x) => (x > 400 && x < 480 ? 300 : 0))).toBeUndefined();
  });

  const watch = (seen: Kind[], width = 1000) => {
    const passage = new Passage(waterOf(width, () => 300) as Water, seen, chance());
    const groups = new Set<Fish[]>();
    let [empty, most] = [0, 0];
    const frames = 60 * 60 * 10;
    for (let frame = 0; frame < frames; frame++) {
      passage.step(FRAME);
      for (const group of passage.groups) groups.add(group);
      most = Math.max(most, passage.groups.length);
      if (!passage.groups.length) empty++;
    }
    return { groups: [...groups], empty: empty / frames, most };
  };

  it("come in varying numbers, with moments without any", () => {
    for (const [width, groups] of [
      [390, 2],
      [1000, 3],
    ] as const) {
      const seen = watch([], width);
      expect(seen.most).toBeLessThanOrEqual(groups);
      expect(seen.empty).toBeGreaterThan(0.03);
      expect(new Set(seen.groups.map(({ length }) => length)).size).toBeGreaterThan(4);
    }
  });

  it("leave the water empty at times, however slow they are", () => {
    const jellyfish = kindsIn([{ name: "Moon jelly" }]);
    expect(watch(jellyfish, 1280).empty).toBeGreaterThan(0.05);
  });

  it("are only what was seen on the dive, and plain small ones", () => {
    const kindOf = (group: Fish[]) => group[0]?.kind;
    expect(new Set(watch([]).groups.map(kindOf))).toEqual(new Set([SMALL]));
    const { groups } = watch([turtle, jack]);
    expect(new Set(groups.map(kindOf))).toEqual(new Set([turtle, jack, SMALL]));
    expect(kindOf(groups[0] ?? [])).not.toBe(SMALL);
  });

  it("start hidden right behind a slope", () => {
    const water = waterOf(1000, valley) as Water;
    const random = chance();
    for (let time = 0; time < 40; time++) {
      const school = groupOf([SMALL, turtle][time % 2] as Kind, water, random);
      for (const { x, y, kind, size } of school)
        expect(valley(x)).toBeLessThanOrEqual(y - (kind.high * size) / 2);
      // Within a second or so, unless it is a slow one.
      const [first] = school as [Fish];
      const front = first.x + (first.heading * first.kind.long * first.size) / 2;
      expect(valley(front + first.heading * 60)).toBeGreaterThan(0);
    }
  });

  it("aren't stopped by a slope at either side", () => {
    const water = waterOf(1000, valley) as Water;
    const school = groupOf(turtle, water, chance());
    cross(school, water, () => {});
    expect(school.every((fish) => hidden(fish))).toBe(true);
  });
});

describe("the kinds seen on a dive", () => {
  it.each([
    [[{ name: "French angelfish" }], ["angelfish"]],
    [
      [{ name: "Turtle" }, { name: "two Angel Fish" }],
      ["turtle", "angelfish"],
    ],
    [[{ name: "Queen", species: { taxonId: 1, latin: "Holacanthus ciliaris" } }], ["angelfish"]],
    [[{ name: "Angel shark" }, { name: "Whale shark" }], ["shark"]],
    [
      [{ name: "Spotted eagle ray" }, { name: "Moray" }],
      ["ray", "eel"],
    ],
    [
      [{ name: "Manta" }, { name: "Two parrotfishes" }, { name: "Catshark" }],
      ["manta", "parrotfish", "shark"],
    ],
    [[{ name: "Hermit crab" }, { name: "Crayfish" }, { name: "Jackknife fish" }], []],
    [
      [{ name: "Coral grouper" }, { name: "Turtle and shrimp" }, { name: "Morays near coral" }],
      ["grouper", "turtle", "eel"],
    ],
    [[{ name: "Turtle grass" }, { name: "Shark nose goby" }, { name: "Jack-knifefish" }], []],
    [[{ name: "Molly Miller", species: { taxonId: 2, latin: "Scartella cristata" } }], []],
    [undefined, []],
  ])("are told by name or species: %j", (wildlife, expected) => {
    expect(kindsIn(wildlife).map(({ name }) => name)).toEqual(expected);
  });
});

describe("the surface of a profile", () => {
  const shape = { end: 1000, deepest: 20 };

  it("is as long as the readings, with a break at a gap, and knows its depth", () => {
    const readings = { seconds: [0, 100, 200, 600, 700, 800], values: [0, 10, 0, 0, 20, 0] };
    const surfaces = surfacesOf({ ...shape, readings })(500, 200);
    expect(surfaces.map(({ from, to }) => [from, to])).toEqual([
      [0, 100],
      [300, 400],
    ]);
    expect([0, 25, 50, 200, 350].map((x) => surfaces[0]?.depthAt(x))).toEqual([0, 50, 100, 0, 200]);
  });

  it("leaves out what is too short to see", () => {
    const seconds = Array.from(
      { length: 2000 },
      (_, index) => Math.floor(index / 2) * 200 + (index % 2),
    );
    const readings = { seconds, values: seconds.map(() => 10) };
    expect(surfacesOf({ readings, end: 200_000, deepest: 20 })(500, 200)).toEqual([]);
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

  it("goes through water from every page that lists dives, and from none that belongs to one", () => {
    const listing = ["/", "/dives", "/wildlife", "/photos", "/training", "/training/abc"];
    const others = [
      "/dives/abc",
      "/dives/abc/edit",
      "/dives/new",
      "/import",
      "/training/new",
      "/training/abc/edit",
    ];
    expect(listing.filter(leadsToDives)).toEqual(listing);
    expect(others.filter(leadsToDives)).toEqual([]);
  });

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

describe("the surface of columns", () => {
  it("meets on a whole pixel of the canvas, whatever its density", () => {
    const spot = (left: number, right: number) => ({
      getBoundingClientRect: () => ({ left, right, height: 50 }),
    });
    const columns = [spot(10, 195.3), spot(195.3, 373.54)].map((one) => ({
      ...one,
      querySelector: () => ({ ...one, clientHeight: 50 }),
    }));
    const box = { ...spot(10, 400), classList: { contains: () => false }, children: columns };
    for (const scale of [1, 1.25, 1.5, 2]) {
      const [one, two] = inColumns(box as unknown as HTMLElement, 390, scale);
      expect(one?.to).toBe(two?.from);
      expect((one?.to ?? 0) * scale).toBeCloseTo(Math.round(185.3 * scale));
    }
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
