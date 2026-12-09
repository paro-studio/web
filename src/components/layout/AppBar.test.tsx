import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppBar } from "./AppBar";

const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36";

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppBar />
    </MemoryRouter>
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("AppBar", () => {
  it("shows nothing off Android", () => {
    renderAt("/");
    expect(screen.queryByRole("complementary", { name: "Paro Android app" })).toBeNull();
  });

  it("opens a prompt in the app on Android", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(ANDROID);
    renderAt("/prompt/abc");
    expect(screen.getByRole("link", { name: "Open" }).getAttribute("href")).toMatch(/^intent:\/\/www\.parostudios\.in\/prompt\/abc#Intent;/);
  });

  it("links to the Play Store elsewhere, and stays closed once closed", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(ANDROID);
    const { unmount } = renderAt("/");
    expect(screen.getByRole("link", { name: "Get" }).getAttribute("href")).toMatch(/^https:\/\/play\.google\.com\//);

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("link", { name: "Get" })).toBeNull();

    unmount();
    renderAt("/");
    expect(screen.queryByRole("link", { name: "Get" })).toBeNull();
  });
});
