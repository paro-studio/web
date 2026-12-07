/**
 * One-off: make the small copy of every prompt image that doesn't have one.
 *
 * Cards show <user id>/<uuid>.thumb.jpg, the small copy stored next to each
 * prompt image (supabase/migrations/20261208000000_prompt_thumbnails.sql).
 * New uploads make their own. This makes them for images posted before that,
 * from the images themselves, so each copy shows exactly what its prompt was
 * checked with. Until it has run, cards fall back to the full image.
 *
 * It only ever adds files. Images, prompts and every other row are left
 * alone, and a copy that already exists is skipped, so it is safe to run more
 * than once and to stop halfway.
 *
 *   node scripts/make-thumbnails.mjs             # dry run, changes nothing
 *   node scripts/make-thumbnails.mjs --apply     # actually upload
 *
 * Needs SUPABASE_SERVICE_ROLE_KEY in .env.local, which is gitignored. Putting
 * it on the command line would leave it in your shell history. The key skips
 * storage's rules, which is what lets it add a copy for an image that is
 * already on a prompt.
 */

import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const APPLY = process.argv.includes('--apply');
const BUCKET = 'prompt-images';

// Same as THUMB_BOUNDS in src/services/supabase/storage.ts. Keep them in step.
const THUMB = { maxWidth: 640, maxHeight: 1600, quality: 80 };

// Same shape as src/lib/promptThumb.ts.
const IMAGE_PATH = /^([0-9a-f-]{36}\/[0-9a-f-]{36})\.(jpg|png|webp)$/;

function loadEnv() {
  const path = join(root, '.env.local');
  if (!existsSync(path)) {
    console.error('No .env.local found. Copy .env.example and fill it in.');
    process.exit(1);
  }

  const env = {};
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match) env[match[1]] = match[2].replace(/^["']|["']$/g, '');
  }

  const url = env.VITE_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url) {
    console.error('VITE_SUPABASE_URL missing from .env.local');
    process.exit(1);
  }
  if (!key) {
    console.error(
      'SUPABASE_SERVICE_ROLE_KEY missing.\n\n' +
        'Add it to .env.local (gitignored). Find it in the Supabase dashboard\n' +
        'under Settings, API, service_role. It bypasses RLS, so keep it local\n' +
        'and never commit it.'
    );
    process.exit(1);
  }

  return { url, key };
}

const kb = (n) => `${(n / 1024).toFixed(0)}kB`;

/** Every prompt's image path in our bucket. Others have nothing to copy. */
async function promptImagePaths(client, url) {
  const prefix = `${url}/storage/v1/object/public/${BUCKET}/`;
  const paths = new Set();

  for (let from = 0; ; from += 1000) {
    const { data, error } = await client
      .from('prompts')
      .select('image_url')
      .order('created_at', { ascending: true })
      .range(from, from + 999);
    if (error) throw new Error(`Reading prompts: ${error.message}`);

    for (const { image_url } of data) {
      if (!image_url?.startsWith(prefix)) continue;
      const path = image_url.slice(prefix.length).split('?')[0];
      if (IMAGE_PATH.test(path)) paths.add(path);
    }
    if (data.length < 1000) break;
  }

  return [...paths];
}

/** The small copies already in a user's folder. */
async function existingThumbs(storage, folder) {
  const thumbs = new Set();
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await storage.from(BUCKET).list(folder, { limit: 1000, offset });
    if (error) throw new Error(`Listing ${folder}: ${error.message}`);
    for (const file of data ?? []) {
      if (file.name.endsWith('.thumb.jpg')) thumbs.add(`${folder}/${file.name}`);
    }
    if ((data ?? []).length < 1000) return thumbs;
  }
}

const { url, key } = loadEnv();
const client = createClient(url, key, { auth: { persistSession: false } });

if (!APPLY) console.log('DRY RUN. Nothing will be uploaded. Re-run with --apply to do it.\n');

const paths = await promptImagePaths(client, url);
const thumbsByFolder = new Map();
let made = 0;
let skipped = 0;
let failed = 0;
let before = 0;
let after = 0;

for (const path of paths) {
  const folder = path.split('/')[0];
  if (!thumbsByFolder.has(folder)) thumbsByFolder.set(folder, await existingThumbs(client.storage, folder));

  const thumbPath = path.replace(IMAGE_PATH, '$1.thumb.jpg');
  if (thumbsByFolder.get(folder).has(thumbPath)) {
    skipped++;
    continue;
  }

  const { data, error } = await client.storage.from(BUCKET).download(path);
  if (error) {
    console.log(`  !  ${path}  download failed: ${error.message}`);
    failed++;
    continue;
  }
  const image = Buffer.from(await data.arrayBuffer());

  let thumb;
  try {
    thumb = await sharp(image)
      .rotate() // honour EXIF orientation, as the browser does
      .resize(THUMB.maxWidth, THUMB.maxHeight, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: THUMB.quality })
      .toBuffer();
  } catch {
    console.log(`  !  ${path}  not an image we can read, leaving it alone`);
    failed++;
    continue;
  }

  before += image.length;
  after += thumb.length;
  made++;
  console.log(`  ${APPLY ? '->' : ' ~'} ${thumbPath}  ${kb(image.length)} -> ${kb(thumb.length)}`);

  if (!APPLY) continue;

  // Never overwrite: a copy that appeared since the listing is kept.
  const { error: uploadError } = await client.storage
    .from(BUCKET)
    .upload(thumbPath, thumb, { upsert: false, contentType: 'image/webp' });
  if (uploadError) {
    console.log(`  !  ${thumbPath}  upload failed: ${uploadError.message}`);
    failed++;
    made--;
  }
}

console.log(`\n${'-'.repeat(52)}`);
console.log(`${paths.length} prompt images: ${made} ${APPLY ? 'copies made' : 'to copy'}, ${skipped} already had one, ${failed} failed`);
if (made) console.log(`Cards for these load ${kb(after)} instead of ${kb(before)}`);
if (!APPLY) console.log('Dry run, nothing changed. Add --apply to write.');
