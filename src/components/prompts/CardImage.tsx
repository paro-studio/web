import { useState } from "react";
import { promptThumbUrl } from "@/lib/promptThumb";

interface CardImageProps {
  imageUrl: string;
  alt: string;
  className?: string;
  loading?: "eager" | "lazy";
}

/**
 * A prompt's picture on a card: its small copy, about 640px, instead of the
 * full image of up to 2048px. Falls back to the full image when the copy is
 * missing, as it is for images from before copies were made, so a card never
 * shows a broken picture.
 */
export function CardImage({ imageUrl, alt, className, loading }: CardImageProps) {
  const thumbUrl = promptThumbUrl(imageUrl);
  // Keyed by the image, so a card that is reused for another prompt starts
  // from that prompt's small copy again.
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const src = failedFor === imageUrl ? imageUrl : thumbUrl;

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
