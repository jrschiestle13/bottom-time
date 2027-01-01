// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { expect, it, vi } from "vitest";
import type { Choice } from "./pictures";
import { useTurns } from "./turns";

const lot = (name: string): Choice[] => [{ name, open: async () => undefined }];

it("loses no lot that comes just as another one starts, and ends those left when the page goes", async () => {
  const seen: [string | undefined, boolean][] = [];
  let choose: (photos: Choice[]) => Promise<void> = async () => {};
  const ended = vi.fn();
  let isFirst = false;
  const { rerender, unmount } = renderHook(
    ({ busy }) => {
      choose = useTurns(busy, async ([first], adds) => {
        seen.push([first?.name, adds]);
      });
      // After this render, and before the first lot is taken.
      useLayoutEffect(() => {
        if (isFirst) choose(lot("second"));
        isFirst = false;
      });
    },
    { initialProps: { busy: false } },
  );
  isFirst = true;
  await act(async () => {
    choose(lot("first"));
  });
  expect(seen).toEqual([
    ["first", false],
    ["second", false],
  ]);
  rerender({ busy: true });
  choose(lot("third")).then(ended);
  choose(lot("fourth")).then(ended);
  await act(async () => {});
  expect(seen.length).toBe(2);
  unmount();
  await vi.waitFor(() => expect(ended).toHaveBeenCalledTimes(2));
});

it("adds to what the page says after waiting, also behind a lot that came just before", async () => {
  const seen: boolean[] = [];
  let choose: (photos: Choice[]) => Promise<void> = async () => {};
  const { rerender } = renderHook(
    ({ busy }) => {
      choose = useTurns(busy, async (_photos, adds) => {
        seen.push(adds);
        rerender({ busy: true });
      });
    },
    { initialProps: { busy: false } },
  );
  await act(async () => {
    choose(lot("first"));
    choose(lot("second"));
  });
  expect(seen).toEqual([false]);
  await act(async () => rerender({ busy: false }));
  expect(seen).toEqual([false, true]);
});

it("adds to what the page says if it comes just as the work before ends", async () => {
  const work = vi.fn(async () => {});
  let choose: (photos: Choice[]) => Promise<void> = async () => {};
  const { rerender } = renderHook(
    ({ busy }) => {
      choose = useTurns(busy, work);
    },
    { initialProps: { busy: false } },
  );
  rerender({ busy: true });
  await act(async () => {
    choose([]);
    rerender({ busy: false });
  });
  expect(work).toHaveBeenCalledWith([], true);
});
