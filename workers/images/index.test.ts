import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "./index";

const ORIGIN = "https://ctcqtgepqokecmnwijiq.supabase.co/storage/v1/object/public/prompt-images/";

const IMAGE = "f1dfd48a-0520-4a46-8e2c-22b8825a39e6/4465f647-e5d3-41ca-bbbd-80b4f62b8a27";

function upstream(status: number) {
  const fetchMock = vi.fn(async () =>
    new Response(status === 200 ? "jpeg bytes" : "missing", {
      status,
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=3600", "Set-Cookie": "x=1" },
    })
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const get = (path: string, method = "GET") => worker.fetch(new Request(`https://images.parostudios.in${path}`, { method }));

describe("image worker", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("serves a prompt image and its small copy, for browsers to keep for a year", async () => {
    const fetchMock = upstream(200);

    for (const name of [`${IMAGE}.jpg`, `${IMAGE}.webp`, `${IMAGE}.thumb.jpg`]) {
      const response = await get(`/${name}`);
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("jpeg bytes");
      expect(response.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
      expect(response.headers.get("Content-Type")).toBe("image/jpeg");
      expect(response.headers.get("Set-Cookie")).toBeNull();
    }
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `${ORIGIN}${IMAGE}.jpg`,
      `${ORIGIN}${IMAGE}.webp`,
      `${ORIGIN}${IMAGE}.thumb.jpg`,
    ]);
  });

  it("asks Supabase without the query string, so one can't skip the cache", async () => {
    const fetchMock = upstream(200);
    await get(`/${IMAGE}.jpg?bust=123`);
    expect(fetchMock).toHaveBeenCalledWith(`${ORIGIN}${IMAGE}.jpg`, expect.anything());
  });

  it("refuses anything that isn't a prompt image name, without asking Supabase", async () => {
    const fetchMock = upstream(200);
    for (const path of ["/", "/avatars/x.jpg", "/x/../../avatars/a.jpg", `/${IMAGE}.gif`, `/${IMAGE}.jpg/extra`]) {
      expect((await get(path)).status).toBe(404);
    }
    expect((await get(`/${IMAGE}.jpg`, "POST")).status).toBe(405);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("passes on a missing image without letting browsers keep the miss", async () => {
    upstream(404);
    const response = await get(`/${IMAGE}.thumb.jpg`);
    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});
