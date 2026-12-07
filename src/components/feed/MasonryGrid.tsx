import { Children, useSyncExternalStore, type ReactNode } from "react";

// Columns at each width, widest first. Same breakpoints the grid always had.
const COLUMNS_AT: [minWidth: number, columns: number][] = [
  [1280, 6],
  [1024, 5],
  [768, 4],
  [640, 3],
];
const FEWEST_COLUMNS = 2;

const queries =
  typeof window === "undefined"
    ? []
    : COLUMNS_AT.map(([minWidth, columns]) => ({ columns, media: window.matchMedia(`(min-width: ${minWidth}px)`) }));

function columnCount(): number {
  return queries.find(({ media }) => media.matches)?.columns ?? FEWEST_COLUMNS;
}

function subscribe(onChange: () => void) {
  queries.forEach(({ media }) => media.addEventListener("change", onChange));
  return () => queries.forEach(({ media }) => media.removeEventListener("change", onChange));
}

/**
 * The staggered card grid, filled left to right: the first cards make the top
 * row and the order carries on row by row, so the newest prompt is top left
 * and the next ones sit beside it. CSS columns, which this replaced, filled
 * the first column top to bottom before starting the second, so a feed of
 * newest prompts read downwards and the second newest was halfway down.
 *
 * Cards are dealt to the columns in turn. Each column then stacks its cards
 * at their own heights, which keeps the staggered look.
 */
export function MasonryGrid({ children }: { children: ReactNode }) {
  const count = useSyncExternalStore(subscribe, columnCount, () => FEWEST_COLUMNS);
  const columns: ReactNode[][] = Array.from({ length: count }, () => []);
  Children.toArray(children).forEach((child, index) => columns[index % count].push(child));

  return (
    <div className="masonry-grid">
      {columns.map((cards, column) => (
        <div key={column} className="masonry-column">
          {cards}
        </div>
      ))}
    </div>
  );
}
