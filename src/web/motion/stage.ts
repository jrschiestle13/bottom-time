/** What the device asks for when its owner wants things to keep still. */
export const STILL = "(prefers-reduced-motion: reduce)";

export interface Scene {
  /** Called first, and again whenever the size changes. */
  resize(width: number, height: number): void;
  /** Moves everything on by a part of a second. */
  step(seconds: number): void;
  /** Whether there is nothing to draw right now, which saves the work of it. */
  isEmpty?(): boolean;
  /** Draws on an empty canvas. Takes colours, and any other property of the canvas in CSS, as they are in this theme. */
  draw(pen: CanvasRenderingContext2D, colour: (name: string) => string): void;
}

/** A longer wait between two frames counts as this much, so that nothing jumps after a pause. */
const LONGEST_STEP = 0.04;

/** How many pixels of a canvas are as wide as one in CSS. Sharper than this can't be seen in something that moves. */
export const density = () => Math.min(2, devicePixelRatio);

/**
 * Plays a scene on a canvas, in the size that CSS gives it. Only while it is in view, and never where
 * reduced motion is asked for: the canvas is empty then. Returns what stops it.
 */
export function play(canvas: HTMLCanvasElement, scene: Scene): () => void {
  // Nothing in it is worth telling to someone who can't see it.
  canvas.ariaHidden = "true";
  const pen = canvas.getContext("2d");
  if (!pen) return () => {};
  const still = matchMedia(STILL);
  const colours = getComputedStyle(canvas);
  const colour = (name: string) => colours.getPropertyValue(name).trim();
  let [inView, width, height, before, frame] = [false, 0, 0, 0, 0];
  let isClear = true;

  const draw = () => {
    const isEmpty = scene.isEmpty?.() ?? false;
    if (!isClear || !isEmpty) pen.clearRect(0, 0, width, height);
    if (!isEmpty) {
      pen.save();
      scene.draw(pen, colour);
      pen.restore();
    }
    isClear = isEmpty;
  };
  const next = (now: number) => {
    // First, because a step may be the last and stop this.
    frame = requestAnimationFrame(next);
    scene.step(Math.min(LONGEST_STEP, (now - before) / 1000));
    before = now;
    draw();
  };
  const update = () => {
    cancelAnimationFrame(frame);
    if (still.matches) pen.clearRect(0, 0, width, height);
    else if (inView && width > 0) {
      before = performance.now();
      frame = requestAnimationFrame(next);
    }
  };

  const size = new ResizeObserver(() => {
    [width, height] = [canvas.clientWidth, canvas.clientHeight];
    const scale = density();
    canvas.width = width * scale;
    canvas.height = height * scale;
    pen.scale(scale, scale);
    if (width > 0) {
      scene.resize(width, height);
      // A new size empties the canvas, which would show until the next frame. The first size counts too, out of view or
      // not: water that hides a page has to be there as soon as the page changes.
      if (!still.matches) draw();
    }
    update();
  });
  const view = new IntersectionObserver((entries) => {
    inView = entries.at(-1)?.isIntersecting ?? false;
    update();
  });
  size.observe(canvas);
  view.observe(canvas);
  still.addEventListener("change", update);
  return () => {
    cancelAnimationFrame(frame);
    size.disconnect();
    view.disconnect();
    still.removeEventListener("change", update);
  };
}
