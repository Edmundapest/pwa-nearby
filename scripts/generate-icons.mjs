/* Rasterise the SVG marks into the PNG sizes referenced by the manifest. */

import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const ICONS = path.resolve('assets/icons');
const icon = await readFile(path.join(ICONS, 'icon.svg'));
const maskable = await readFile(path.join(ICONS, 'maskable.svg'));

async function png(svg, file, size) {
  await sharp(svg, { density: 384 })
    .resize(size, size, { fit: 'cover' })
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toFile(path.join(ICONS, file));
  console.log(`wrote ${file} (${size}×${size})`);
}

await png(icon, 'icon-192.png', 192);
await png(icon, 'icon-512.png', 512);
await png(icon, 'apple-touch-icon-180.png', 180);
await png(icon, 'favicon-32.png', 32);
await png(maskable, 'maskable-512.png', 512);
