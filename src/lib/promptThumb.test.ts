import { describe, expect, it } from "vitest";
import { promptImageCdnUrl, promptThumbPath, promptThumbUrl } from "./promptThumb";

const U = "f1dfd48a-0520-4a46-8e2c-22b8825a39e6";
const I = "4465f647-e5d3-41ca-bbbd-80b4f62b8a27";
const BASE = "https://x.supabase.co/storage/v1/object/public/prompt-images";

describe("promptThumbPath", () => {
  it.each(["jpg", "png", "webp"])("puts the small copy of a .%s next to it, always as .thumb.jpg", (ext) => {
    expect(promptThumbPath(`${U}/${I}.${ext}`)).toBe(`${U}/${I}.thumb.jpg`);
  });

  it("has nothing for any other shape of path", () => {
    expect(promptThumbPath(`${U}/${I}.thumb.jpg`)).toBeNull();
    expect(promptThumbPath(`${U}/photo.jpg`)).toBeNull();
    expect(promptThumbPath(`${U}/sub/${I}.jpg`)).toBeNull();
  });
});

describe("promptThumbUrl", () => {
  it("points a card at the small copy", () => {
    expect(promptThumbUrl(`${BASE}/${U}/${I}.webp`)).toBe(`${BASE}/${U}/${I}.thumb.jpg`);
  });

  it("keeps a query string", () => {
    expect(promptThumbUrl(`${BASE}/${U}/${I}.jpg?v=1`)).toBe(`${BASE}/${U}/${I}.thumb.jpg?v=1`);
  });

  it("leaves images stored anywhere else alone", () => {
    const elsewhere = "https://picsum.photos/seed/a/800/1000";
    expect(promptThumbUrl(elsewhere)).toBe(elsewhere);
    expect(promptThumbUrl(`${BASE}/${U}/photo.jpg`)).toBe(`${BASE}/${U}/photo.jpg`);
  });
});

describe("promptImageCdnUrl", () => {
  const CDN = "https://images.parostudios.in";

  it.each([`${I}.webp`, `${I}.jpg`, `${I}.thumb.jpg`])("serves %s from the image cache, without the query", (name) => {
    expect(promptImageCdnUrl(`${BASE}/${U}/${name}?v=1`)).toBe(`${CDN}/${U}/${name}`);
  });

  it("leaves anything that isn't a prompt image alone", () => {
    for (const url of [
      "https://picsum.photos/seed/a/800/1000",
      `${BASE}/${U}/photo.jpg`,
      `https://x.supabase.co/storage/v1/object/public/avatars/${U}/${I}.jpg`,
    ]) {
      expect(promptImageCdnUrl(url)).toBe(url);
    }
  });
});
