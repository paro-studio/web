import { useState } from "react";
import { promptImageCdnUrl, promptThumbUrl } from "@/lib/promptThumb";

interface CardImageProps {
  imageUrl: string;
  alt: string;
  className?: string;
  loading?: "eager" | "lazy";
  /** The full image, for the prompt page, instead of the small copy. */
  full?: boolean;
}

/**
 * A prompt's picture, from the Cloudflare image cache (images.parostudios.in).
 * On a card it is the small copy, about 640px, instead of the full image of up
 * to 2048px.
 *
 * If that fails, because the cache is down or an image from before small
 * copies has none, it falls back to the full image straight from Supabase, so
 * a picture never shows broken.
 */
export function CardImage({ imageUrl, alt, className, loading, full = false }: CardImageProps) {
  const first = promptImageCdnUrl(full ? imageUrl : promptThumbUrl(imageUrl));
  // Keyed by the image, so a card that is reused for another prompt starts
  // from that prompt's first choice again.
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const src = failedFor === imageUrl ? imageUrl : first;

  return (
    <img
      src={src}
      alt={alt}
      className={className}
      loading={loading}
      onError={() => {
        if (src !== imageUrl) setFailedFor(imageUrl);
      }}
    />
  );
}
