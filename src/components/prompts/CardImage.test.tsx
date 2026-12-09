import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CardImage } from "./CardImage";

const BASE = "https://x.supabase.co/storage/v1/object/public/prompt-images/f1dfd48a-0520-4a46-8e2c-22b8825a39e6";
const IMAGE = `${BASE}/4465f647-e5d3-41ca-bbbd-80b4f62b8a27.webp`;
const CDN = "https://images.parostudios.in/f1dfd48a-0520-4a46-8e2c-22b8825a39e6";
const THUMB = `${CDN}/4465f647-e5d3-41ca-bbbd-80b4f62b8a27.thumb.jpg`;

describe("CardImage", () => {
  it("shows the small copy, from the image cache", () => {
    render(<CardImage imageUrl={IMAGE} alt="A" />);
    expect(screen.getByRole("img")).toHaveAttribute("src", THUMB);
  });

  it("falls back to the full image from the cache, then from Supabase, and stops there", () => {
    render(<CardImage imageUrl={IMAGE} alt="A" />);
    const img = screen.getByRole("img");

    fireEvent.error(img);
    expect(img).toHaveAttribute("src", `${CDN}/4465f647-e5d3-41ca-bbbd-80b4f62b8a27.webp`);

    fireEvent.error(img);
    expect(img).toHaveAttribute("src", IMAGE);

    fireEvent.error(img);
    expect(img).toHaveAttribute("src", IMAGE);
  });

  it("starts from the small copy again when the card shows another prompt", () => {
    const { rerender } = render(<CardImage imageUrl={IMAGE} alt="A" />);
    fireEvent.error(screen.getByRole("img"));
    fireEvent.error(screen.getByRole("img"));

    const other = IMAGE.replace("4465f647", "5565f647");
    rerender(<CardImage imageUrl={other} alt="B" />);
    expect(screen.getByRole("img")).toHaveAttribute("src", THUMB.replace("4465f647", "5565f647"));
  });

  it("shows the full image from the image cache on the prompt page", () => {
    render(<CardImage full imageUrl={IMAGE} alt="A" />);
    const img = screen.getByRole("img");
    expect(img).toHaveAttribute("src", `${CDN}/4465f647-e5d3-41ca-bbbd-80b4f62b8a27.webp`);

    fireEvent.error(img);
    expect(img).toHaveAttribute("src", IMAGE);
  });
});
