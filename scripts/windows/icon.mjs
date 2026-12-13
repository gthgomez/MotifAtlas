// Rasterize our own studio mark for Explorer. This is a developer asset
// build step only. Existing icons are never overwritten.
import { chromium } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

if (!process.argv[2]) throw new Error('Choose a new .ico filename');
const mark = await readFile(new URL('../../src/mark.svg', import.meta.url));
const sizes = [16, 24, 32, 48, 64, 96, 128, 256];
const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
});
try {
  const page = await browser.newPage();
  await page.route('**/*', (route) => route.abort());
  const pngs = await page.evaluate(
    async ({ url, sizes }) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      return sizes.map((size) => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        canvas.getContext('2d').drawImage(img, 0, 0, size, size);
        return canvas.toDataURL('image/png').split(',')[1];
      });
    },
    { url: 'data:image/svg+xml;base64,' + mark.toString('base64'), sizes }
  );
  const dir = Buffer.alloc(6 + 16 * pngs.length);
  dir.writeUInt16LE(1, 2);
  dir.writeUInt16LE(sizes.length, 4);
  let offset = dir.length;
  const images = pngs.map((png, i) => {
    const data = Buffer.from(png, 'base64');
    const row = 6 + i * 16;
    dir[row] = dir[row + 1] = sizes[i] % 256;
    dir.writeUInt16LE(1, row + 4);
    dir.writeUInt16LE(32, row + 6);
    dir.writeUInt32LE(data.length, row + 8);
    dir.writeUInt32LE(offset, row + 12);
    offset += data.length;
    return data;
  });
  await writeFile(resolve(process.argv[2]), Buffer.concat([dir, ...images]), { flag: 'wx' });
  console.log(sizes.length, 'icon sizes,', offset, 'bytes');
} finally {
  await browser.close();
}
