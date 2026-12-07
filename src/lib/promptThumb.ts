/**
 * Small copies of prompt images, for cards (20261208000000_prompt_thumbnails.sql).
 *
 * Each image <user id>/<uuid>.<ext> in prompt-images can have a small copy
 * next to it, <user id>/<uuid>.thumb.jpg, about 640px wide. The name is the
 * same whatever the image's type, so a card works out its address from the
 * image's alone. Kept apart from the storage service so cards don't load it.
 */

// <user id>/<uuid>.<ext>, the only shape a prompt image is stored in.
const PROMPT_IMAGE_PATH = /^([0-9a-f-]{36}\/[0-9a-f-]{36})\.(jpg|png|webp)$/;

/**
 * Where an image's small copy lives: next to it, as <uuid>.thumb.jpg, whatever
 * the image's own type (see 20261208000000_prompt_thumbnails.sql). Null for a
 * path that has none.
 */
export function promptThumbPath(imagePath: string): string | null {
  const match = imagePath.match(PROMPT_IMAGE_PATH);
  return match ? `${match[1]}.thumb.jpg` : null;
}

/**
 * The address of a prompt image's small copy, for cards. Images stored
 * anywhere else come back unchanged. The copy may not exist yet, for images
 * from before copies were made, so show it with a fallback to the original
 * (see CardImage).
 */
export function promptThumbUrl(imageUrl: string): string {
  const [base, query] = imageUrl.split('?');
  const marker = '/prompt-images/';
  const at = base.indexOf(marker);
  if (at === -1 || !base.includes('/storage/v1/object/public/')) return imageUrl;

  const thumbPath = promptThumbPath(base.slice(at + marker.length));
  if (!thumbPath) return imageUrl;
  const url = `${base.slice(0, at + marker.length)}${thumbPath}`;
  return query ? `${url}?${query}` : url;
}
