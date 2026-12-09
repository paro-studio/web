/**
 * Links from the website to the Paro Android app.
 *
 * Every Play Store link carries a referrer naming where on the site it was
 * tapped, so Play Console can show how many installs each spot brings in.
 */

export const ANDROID_PACKAGE = "in.parostudios.app";

/** Where on the website a link to the app sits, as Play Console will show it. */
export type AppLinkSpot = "app_bar" | "copy" | "footer";

export function playStoreUrl(spot: AppLinkSpot): string {
  const referrer = `utm_source=website&utm_medium=${spot}`;
  return `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}&referrer=${encodeURIComponent(referrer)}`;
}

export function isAndroid(userAgent: string = typeof navigator === "undefined" ? "" : navigator.userAgent): boolean {
  return /Android/i.test(userAgent);
}

/** Pages the app opens itself, the same ones its intent filter lists in app.json. */
export function isAppPage(pathname: string): boolean {
  return /^\/(prompt|profile)\/[^/]+\/?$/.test(pathname);
}

/**
 * On a prompt or profile page: a link that opens that page in the app when it
 * is installed, and the Play Store when it isn't. Android decides which, so
 * the site never needs to know whether the app is there. A plain link to the
 * same address would stay in Chrome, which never hands a site's own links to
 * an app.
 *
 * Anywhere else: the Play Store, which shows Open when the app is installed.
 */
export function openInAppUrl(pathname: string, spot: AppLinkSpot): string {
  const store = playStoreUrl(spot);
  if (!isAppPage(pathname)) return store;
  return (
    `intent://www.parostudios.in${pathname}#Intent;scheme=https;package=${ANDROID_PACKAGE};` +
    `S.browser_fallback_url=${encodeURIComponent(store)};end`
  );
}

const DAY = 24 * 60 * 60 * 1000;

function readTime(key: string): number {
  try {
    return Number(localStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
}

function writeTime(key: string, time: number) {
  try {
    localStorage.setItem(key, String(time));
  } catch {
    // Private mode: it shows again next visit, which is fine.
  }
}

const APP_BAR_KEY = "paro:app-bar-hidden-at";
const APP_BAR_HIDDEN_FOR = 30 * DAY;

/** The app bar stays hidden for 30 days after someone closes it. */
export function appBarHidden(now = Date.now()): boolean {
  return now - readTime(APP_BAR_KEY) < APP_BAR_HIDDEN_FOR;
}

export function hideAppBar(now = Date.now()) {
  writeTime(APP_BAR_KEY, now);
}

const COPY_HINT_KEY = "paro:copy-app-hint-at";
const COPY_HINT_EVERY = 7 * DAY;

/**
 * Whether this copy should mention the app: on Android, at most once a week,
 * so copying many prompts in a row doesn't keep advertising.
 */
export function takeCopyAppHint(now = Date.now(), userAgent?: string): boolean {
  if (!isAndroid(userAgent)) return false;
  if (now - readTime(COPY_HINT_KEY) < COPY_HINT_EVERY) return false;
  writeTime(COPY_HINT_KEY, now);
  return true;
}
