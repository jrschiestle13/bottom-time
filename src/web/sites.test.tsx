// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const HEADER = "name\tplace\tcountry\tlatitude\tlongitude\tother names";

/** The names in what loads, with these addresses failing. */
async function namesWithout(failing?: string) {
  vi.resetModules();
  vi.stubGlobal("fetch", async (address: string) => {
    const [name] = /wrecks|sites(?=[^/]*\.tsv)/.exec(address.split("/").at(-1) ?? "") ?? [];
    return new Response(`${HEADER}\nFrom ${name}\t\tEgypt\t27\t34\t`, {
      status: name === failing ? 503 : 200,
    });
  });
  const { useSites } = await import("./sites");
  const { result } = renderHook(() => useSites(true));
  await waitFor(() => expect(result.current).toBeDefined());
  return result.current?.map(({ siteName }) => siteName);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the database of sites", () => {
  it("has the wrecks too", async () => {
    expect(await namesWithout()).toEqual(["From sites", "From wrecks"]);
  });

  it("does without the wrecks if only they don't load", async () => {
    expect(await namesWithout("wrecks")).toEqual(["From sites"]);
  });
});
