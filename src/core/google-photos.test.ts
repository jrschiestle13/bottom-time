import { describe, expect, it } from "vitest";
import { askAt, CLIENT_ID, pictureSchema, readAnswer, sessionSchema } from "./google-photos";

describe("choosing from Google Photos", () => {
  it("asks only for the photos that are picked, and to come back to our page", () => {
    const { origin, searchParams } = new URL(
      askAt("1-a.apps.googleusercontent.com", "https://log.test/google-photos", "me"),
    );
    expect(origin).toBe("https://accounts.google.com");
    expect(Object.fromEntries(searchParams)).toEqual({
      client_id: "1-a.apps.googleusercontent.com",
      redirect_uri: "https://log.test/google-photos",
      response_type: "token",
      scope: "https://www.googleapis.com/auth/photospicker.mediaitems.readonly",
      state: "me",
    });
  });

  it("reads Google's answer, also a no", () => {
    expect(readAnswer("#state=me&access_token=abc&token_type=Bearer&expires_in=3599")).toEqual({
      state: "me",
      token: "abc",
      seconds: 3599,
    });
    expect(readAnswer("#error=access_denied&state=me")).toEqual({
      state: "me",
      token: undefined,
      seconds: 0,
    });
  });

  it("takes only Google's own window", () => {
    const at = (pickerUri: string) => sessionSchema.safeParse({ id: "one", pickerUri }).success;
    expect(at("https://photos.google.com/picker/one")).toBe(true);
    expect(at("https://photos.google.com.example.com/picker")).toBe(false);
    expect(at("javascript:alert(1)")).toBe(false);
  });

  it("sends the key only to where Google keeps photos", () => {
    const to = (url: string) => pictureSchema.safeParse({ url, token: "abc" }).success;
    expect(to("https://lh3.googleusercontent.com/ppa/one=d")).toBe(true);
    for (const url of [
      "http://lh3.googleusercontent.com/one",
      "https://lh3.googleusercontent.com.example.com/one",
      "https://example.com/lh3.googleusercontent.com",
      "https://lh3.googleusercontent.com@example.com/one",
      "https://script.googleusercontent.com/one",
    ])
      expect(to(url), url).toBe(false);
  });

  it("tells the id from the secret beside it", () => {
    expect(CLIENT_ID.test("123-abc.apps.googleusercontent.com")).toBe(true);
    expect(CLIENT_ID.test("GOCSPX-made-up")).toBe(false);
  });
});
