// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { Choice } from "./pictures";
import { useTurns } from "./turns";

const lot = (name: string): Choice[] => [{ name, open: async () => undefined }];

it("loses no lot that comes just as another one starts, and ends those left when the page goes", async () => {
  const seen: [string | undefined, boolean][] = [];
  let choose: (photos: Choice[]) => Promise<void> = async () => {};
  const ended = vi.fn();
  const { rerender, unmount } = renderHook(
    ({ busy }) => {
      choose = useTurns(busy, async ([first], hasWaited) => {
        seen.push([first?.name, hasWaited]);
        if (seen.length === 1) choose(lot("second")).then(ended);
      });
    },
    { initialProps: { busy: false } },
  );
  await act(async () => {
    choose(lot("first"));
  });
  expect(seen).toEqual([
    ["first", false],
    ["second", false],
  ]);
  rerender({ busy: true });
  ended.mockClear();
  choose(lot("third")).then(ended);
  choose(lot("fourth")).then(ended);
  await act(async () => {});
  expect(seen.length).toBe(2);
  unmount();
  await vi.waitFor(() => expect(ended).toHaveBeenCalledTimes(2));
});
