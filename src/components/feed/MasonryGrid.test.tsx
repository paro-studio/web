import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// Columns are read from the screen width when the module loads, so each test
// sets the width it wants and loads the module fresh.
async function gridAt(width: number) {
  vi.resetModules();
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: width >= Number(query.match(/\d+/)![0]),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  return (await import("./MasonryGrid")).MasonryGrid;
}

const columnsOf = (container: HTMLElement) =>
  [...container.querySelectorAll(".masonry-column")].map((column) =>
    [...column.children].map((card) => card.textContent)
  );

const cards = (count: number) => Array.from({ length: count }, (_, i) => <p key={i}>{i + 1}</p>);

describe("MasonryGrid", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("fills the top row left to right, then the next row", async () => {
    const MasonryGrid = await gridAt(1440);
    const { container } = render(<MasonryGrid>{cards(8)}</MasonryGrid>);

    expect(columnsOf(container)).toEqual([["1", "7"], ["2", "8"], ["3"], ["4"], ["5"], ["6"]]);
  });

  it("uses two columns on a phone", async () => {
    const MasonryGrid = await gridAt(390);
    const { container } = render(<MasonryGrid>{cards(5)}</MasonryGrid>);

    expect(columnsOf(container)).toEqual([["1", "3", "5"], ["2", "4"]]);
  });
});
