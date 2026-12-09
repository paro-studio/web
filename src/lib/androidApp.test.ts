import { afterEach, describe, expect, it } from "vitest";
import { appBarHidden, hideAppBar, isAndroid, isAppPage, openInAppUrl, playStoreUrl, takeCopyAppHint } from "./androidApp";

const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
const DAY = 24 * 60 * 60 * 1000;

afterEach(() => localStorage.clear());

describe("android app links", () => {
  it("tags Play Store links with where they were tapped", () => {
    const url = new URL(playStoreUrl("footer"));
    expect(url.searchParams.get("id")).toBe("in.parostudios.app");
    expect(url.searchParams.get("referrer")).toBe("utm_source=website&utm_medium=footer");
  });

  it("only treats Android as Android", () => {
    expect(isAndroid(ANDROID)).toBe(true);
    expect(isAndroid(IPHONE)).toBe(false);
  });

  it("knows which pages the app opens", () => {
    expect(isAppPage("/prompt/abc")).toBe(true);
    expect(isAppPage("/profile/abc")).toBe(true);
    expect(isAppPage("/")).toBe(false);
    expect(isAppPage("/tags/vintage")).toBe(false);
    expect(isAppPage("/prompt/abc/extra")).toBe(false);
  });

  it("opens a prompt in the app, falling back to the Play Store", () => {
    const url = openInAppUrl("/prompt/abc", "app_bar");
    expect(url.startsWith("intent://www.parostudios.in/prompt/abc#Intent;scheme=https;package=in.parostudios.app;")).toBe(true);
    expect(url).toContain(`S.browser_fallback_url=${encodeURIComponent(playStoreUrl("app_bar"))};end`);
  });

  it("sends other pages to the Play Store", () => {
    expect(openInAppUrl("/", "app_bar")).toBe(playStoreUrl("app_bar"));
  });

  it("keeps the app bar hidden for 30 days after it is closed", () => {
    const now = Date.now();
    expect(appBarHidden(now)).toBe(false);
    hideAppBar(now);
    expect(appBarHidden(now + 29 * DAY)).toBe(true);
    expect(appBarHidden(now + 31 * DAY)).toBe(false);
  });

  it("mentions the app on copy at most once a week, and only on Android", () => {
    const now = Date.now();
    expect(takeCopyAppHint(now, IPHONE)).toBe(false);
    expect(takeCopyAppHint(now, ANDROID)).toBe(true);
    expect(takeCopyAppHint(now + DAY, ANDROID)).toBe(false);
    expect(takeCopyAppHint(now + 8 * DAY, ANDROID)).toBe(true);
  });
});
