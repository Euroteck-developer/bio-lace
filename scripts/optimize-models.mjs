#!/usr/bin/env node
/**
 * Download realistic CC0 models from Poly Haven and shrink them for the web.
 *
 *   node scripts/optimize-models.mjs <download-dir> [name,name,...]   (optional: only these outputs)
 *
 * Each model is fetched as glTF (+ .bin + textures) into <download-dir>/<id>/,
 * then `gltf-transform optimize` welds, optionally simplifies, resizes textures
 * to WebP and writes a meshopt-compressed GLB into public/models/.
 */
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const MODELS = [
  // id                       output name     simplify ratio  texture size   (ratios tuned on an Intel UHD 620:
  ['painted_wooden_bench',   'bench',        null,           1024],          //  these props are seen from metres away,
  ['street_lamp_01',         'lamp',         0.12,           512],           //  so ~1–3k triangles each is plenty)
  ['shrub_02',               'shrub',        0.1,            1024, 'variants'],   // strip of variants: keep them as separate meshes
  ['grass_medium_01',        'grassclump',   0.06,           512,  'variants'],
  ['flower_gazania',         'flowers',      0.12,           512,  'variants'],
  ['island_tree_02',         'tree',         0.012,          1024],
];

const dl = resolve(process.argv[2] || 'tmp-models');
const out = resolve('public/models');
await mkdir(out, { recursive: true });

async function fetchTo(url, file) {
  if (existsSync(file)) return;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, Buffer.from(await res.arrayBuffer()));
}

const cli = resolve('node_modules/@gltf-transform/cli/bin/cli.js');
const only = process.argv[3] ? process.argv[3].split(',') : null;

for (const [id, name, ratio, texSize, kind] of MODELS) {
  if (only && !only.includes(name)) continue;
  const files = await (await fetch(`https://api.polyhaven.com/files/${id}`)).json();
  const g = files.gltf?.['1k']?.gltf;
  if (!g) { console.warn('no glTF for', id); continue; }
  const dir = join(dl, id);
  const main = join(dir, g.url.split('/').pop());
  await fetchTo(g.url, main);
  for (const [rel, inc] of Object.entries(g.include || {})) await fetchTo(inc.url, join(dir, rel));

  const target = join(out, `${name}.glb`);
  const args = [cli, 'optimize', main, target, '--compress', 'meshopt', '--texture-compress', 'webp', '--texture-size', String(texSize)];
  if (ratio) args.push('--simplify', 'true', '--simplify-ratio', String(ratio), '--simplify-error', ratio < 0.05 ? '0.03' : '0.02');
  else args.push('--simplify', 'false');
  // Poly Haven 'variant strip' assets lay several clumps side by side: joining them would make one
  // metres-wide mesh, so keep each variant as its own mesh (instanced one variant per placement)
  if (kind === 'variants') args.push('--join', 'false', '--flatten', 'false');
  execFileSync(process.execPath, args, { stdio: 'inherit' });
  console.log(`${name}.glb  ${((await stat(target)).size / 1e6).toFixed(2)} MB  (from ${id})`);
}

/* ---- scene textures: JPG → WebP (same 1k resolution, much smaller) ---- */
const { default: sharp } = await import('sharp');
for (const f of ['wall_diff', 'wall_nor', 'mud_diff', 'mud_nor', 'grass_diff', 'grass_nor', 'water_nor1', 'water_nor2']) {
  const src = resolve(`assets-src/textures/${f}.jpg`), dst = resolve(`public/textures/${f}.webp`);
  if (!existsSync(src)) continue;
  // normal maps must stay near-lossless or the lighting turns blocky
  await sharp(src).webp(f.includes('nor') ? { quality: 92 } : { quality: 80 }).toFile(dst);
  console.log(`${f}.webp  ${((await stat(dst)).size / 1e3).toFixed(0)} KB (jpg ${((await stat(src)).size / 1e3).toFixed(0)} KB)`);
}
