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
 * When a picture fails it tries the next one along, so it never shows broken:
 * 1. the small copy from the cache (cards only)
 * 2. the full image from the cache, for images with no small copy, such as
 *    ones posted from app versions that didn't make one
 * 3. the full image straight from Supabase, in case the cache is down
 */
export function CardImage({ imageUrl, alt, className, loading, full = false }: CardImageProps) {
  const fullFromCache = promptImageCdnUrl(imageUrl);
  const tries = [...new Set([...(full ? [] : [promptImageCdnUrl(promptThumbUrl(imageUrl))]), fullFromCache, imageUrl])];

  // Keyed by the image, so a card that is reused for another prompt starts
  // from that prompt's first choice again.
  const [failed, setFailed] = useState<{ imageUrl: string; count: number }>({ imageUrl, count: 0 });
  const count = failed.imageUrl === imageUrl ? failed.count : 0;
  const src = tries[Math.min(count, tries.length - 1)];

  return (
    <img
      src={src}
      alt={alt}
      className={className}
      loading={loading}
      onError={() => {
        if (count < tries.length - 1) setFailed({ imageUrl, count: count + 1 });
      }}
    />
  );
}
