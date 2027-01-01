import { expect, it } from "vitest";
import { allFacts } from "./facts";

const shown = (albumLink: string) =>
  new Map(allFacts({ albumLink }, "metric", false)).get("Photo album");

it("shortens a long link to an album, and still tells two apart", () => {
  expect(shown("https://photos.example/album")).toBe("photos.example/album");
  const long = `https://photos.example/share/${"x".repeat(1900)}`;
  expect(shown(`${long}?key=one`)).toMatch(/^photos\.example\/share\/x+…x+\?key=one$/);
  expect(shown(`${long}?key=one`)?.length).toBeLessThan(50);
  expect(shown(`${long}?key=two`)).not.toBe(shown(`${long}?key=one`));
});
