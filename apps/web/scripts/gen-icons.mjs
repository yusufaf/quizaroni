// Generates the favicons, app icons and splash screens from the logo.
// Sources: brand/logo.svg, and brand/logo-small.svg for 48px and under.
// Run via `pnpm gen:icons`.

import sharp from 'sharp';
import pngToIco from 'png-to-ico';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repo = resolve(web, '../..');
const PUBLIC = resolve(web, 'public');
const SPLASH = resolve(PUBLIC, 'splash');

const BACKGROUND = '#1b1c21';
const OUTLINE = '#f2f2ef';
const SMALL_MAX = 48;

const inner = (svg) => svg.replace(/<\/?svg[^>]*>/g, '');
const read = (name) => readFile(resolve(web, 'brand', name), 'utf8');
const logo = inner(await read('logo.svg')).replaceAll('currentColor', OUTLINE);
const logoSmall = inner(await read('logo-small.svg'));

// The drawing centred on the background, at `scale` of the shorter side.
// `radius` rounds the background's corners, as a share of the size.
function icon(width, height, { scale, radius = 0 }) {
    const small = Math.max(width, height) <= SMALL_MAX;
    const box = small ? 32 : 120;
    const side = Math.min(width, height) * scale;
    const x = (width - side) / 2;
    const y = (height - side) / 2;
    const origin = small ? 0 : -6;
    const art = small
        ? `<g fill="none" stroke="#fdbb2d" stroke-width="7">${logoSmall}</g>`
        : `<g fill="none">${logo}</g>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="${width * radius}" fill="${BACKGROUND}"/><g transform="translate(${x} ${y}) scale(${side / box}) translate(${origin} ${origin})">${art}</g></svg>`;
    return sharp(Buffer.from(svg)).png({ compressionLevel: 9 });
}

const rounded = (size) =>
    icon(size, size, { scale: size <= SMALL_MAX ? 0.86 : 0.78, radius: 0.22 });
// iOS and Android cut their own corners, so these fill the whole square.
const square = (size) => icon(size, size, { scale: 0.78 });
// Android can crop a maskable icon to its middle 80%.
const maskable = (size) => icon(size, size, { scale: 0.6 });

await mkdir(SPLASH, { recursive: true });
const write = (image, path) => image.toFile(resolve(PUBLIC, path));

// Chrome only updates an installed app's icon when its URL changes, so rename
// these three whenever the logo does.
await write(rounded(192), 'app-icon-192.png');
await write(rounded(512), 'app-icon-512.png');
await write(maskable(512), 'app-icon-512-maskable.png');

await write(square(180), 'apple-touch-icon.png');
for (const size of [120, 152, 167, 180]) {
    await write(square(size), `apple-touch-icon-${size}x${size}.png`);
}
await write(rounded(16), 'favicon-16x16.png');
await write(rounded(32), 'favicon-32x32.png');
const ico = await pngToIco(
    await Promise.all([16, 32, 48].map((size) => rounded(size).toBuffer()))
);
await writeFile(resolve(PUBLIC, 'favicon.ico'), ico);

// The README and the docs site.
const docs = resolve(repo, 'docs');
await rounded(1024).toFile(resolve(repo, 'logo.png'));
await rounded(512).toFile(resolve(docs, 'src/assets/logo-512.png'));
await rounded(120)
    .webp({ lossless: true })
    .toFile(resolve(docs, 'src/assets/logo.webp'));
await writeFile(resolve(docs, 'public/favicon.ico'), ico);

// iOS splash screens.
for (const [width, height] of [
    [1320, 2868],
    [1179, 2556],
    [1284, 2778],
    [1170, 2532],
    [1242, 2688],
    [828, 1792],
    [1125, 2436],
    [1242, 2208],
    [750, 1334],
    [2048, 2732],
    [1668, 2388],
    [1640, 2360],
    [1620, 2160],
    [1488, 2266],
]) {
    await write(
        icon(width, height, { scale: 0.35 }),
        `splash/apple-splash-${width}-${height}.png`
    );
}

console.log('icons generated.');
