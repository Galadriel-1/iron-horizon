#!/usr/bin/env node
/* ============================================================================
   generate_liberation_art.mjs

   Orders one AI-painted liberation scene per planet in IRON HORIZON, then
   wires the paintings into index.html.

   THE API CALL, in three parts:
     endpoint : https://fal.run/fal-ai/flux/schnell   (the kitchen's address)
     key      : Authorization: Key <FAL_KEY>          (your name on the tab —
                                                       read from .env, never printed)
     prompt   : one per planet, built from the art direction below (your order)

   Usage:  node tools/generate_liberation_art.mjs
   ========================================================================== */

import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT   = join(dirname(fileURLToPath(import.meta.url)), '..');
const TMP    = join(ROOT, '.tmp');
const GAME   = join(ROOT, 'index.html');
const ENDPOINT = 'https://fal.run/fal-ai/flux/schnell';

/* ---- the key: read from .env, used but never displayed ------------------ */
function loadKey(){
  const envPath = join(ROOT, '.env');
  if (!existsSync(envPath)) throw new Error('.env not found — the API key file is missing.');
  const line = readFileSync(envPath, 'utf8').split('\n').find(l => l.startsWith('FAL_KEY='));
  if (!line) throw new Error('FAL_KEY not found in .env');
  const key = line.slice('FAL_KEY='.length).trim().replace(/^["']|["']$/g, '');
  if (!key) throw new Error('FAL_KEY is empty in .env');
  return key;
}

/* ---- the order: her art direction, one prompt per planet ---------------- */
const STYLE = '1980s neon synthwave sci-fi poster painting, hot magenta and cyan neon glow, '
            + 'deep purple sky, retro sun on the horizon, dramatic cinematic lighting, epic scale, '
            + 'highly detailed digital painting, no text, no words, no letters, no logos';

const SCENES = [
  { file:'halcyon.jpg',  prompt:
    'A HUGE crowd of tall crystalline alien beings packed into the plaza of a shining glass city, '
    + 'thousands of them cheering with arms raised in celebration, enormous fireworks bursting across a neon sky above them' },
  { file:'verdania.jpg', prompt:
    'A HUGE crowd of leafy bark-skinned forest aliens filling a vast clearing between colossal ancient trees, '
    + 'thousands of them cheering with arms raised in celebration, enormous fireworks bursting across a neon sky above the canopy' },
  { file:'cygnus.jpg',   prompt:
    'A HUGE crowd of winged bird-like aliens cheering and rising into the air above a city of tall spires, '
    + 'thousands of them celebrating together, enormous fireworks bursting across a neon sky above them' },
  { file:'ashvault.jpg', prompt:
    'A HUGE crowd of rocky aliens with glowing ember veins cheering among the smoking wreckage of defeated giant war machines, '
    + 'thousands of them with arms raised in celebration, enormous fireworks bursting across a neon sky above a volcanic city' },
  { file:'solara.jpg',   prompt:
    'A HUGE crowd of radiant golden sun-people cheering on the wide terraces of a sunlit city, '
    + 'thousands of them with arms raised in celebration, enormous fireworks bursting across a neon sky above them' },
];

/* ---- one API call ------------------------------------------------------- */
async function order(key, scene, i){
  const body = {
    prompt: scene.prompt + '. ' + STYLE,
    image_size: 'landscape_4_3',
    num_images: 1,
    enable_safety_checker: true,
  };
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Authorization': 'Key ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok){
    const text = await res.text();
    throw new Error(`HTTP ${res.status} from fal — ${text.slice(0, 400)}`);
  }
  const json = await res.json();
  const url = json?.images?.[0]?.url;
  if (!url) throw new Error('no image url in response: ' + JSON.stringify(json).slice(0, 400));

  const img = await fetch(url);
  if (!img.ok) throw new Error('could not download image: HTTP ' + img.status);
  const raw = join(TMP, 'raw_' + scene.file);
  writeFileSync(raw, Buffer.from(await img.arrayBuffer()));

  // scale + compress so five paintings can live inside one HTML file
  const small = join(TMP, scene.file);
  execFileSync('sips', ['-Z', '640', '-s', 'format', 'jpeg',
                        '-s', 'formatOptions', '55', raw, '--out', small],
               { stdio: 'ignore' });
  const kb = Math.round(statSync(small).size / 1024);
  console.log(`  [${i + 1}/${SCENES.length}] ${scene.file.padEnd(13)} ${String(kb).padStart(4)} KB`);
  return 'data:image/jpeg;base64,' + readFileSync(small).toString('base64');
}

/* ---- run ---------------------------------------------------------------- */
const key = loadKey();
mkdirSync(TMP, { recursive: true });
console.log(`Ordering ${SCENES.length} paintings from ${ENDPOINT} …`);

const dataUrls = [];
for (let i = 0; i < SCENES.length; i++){
  dataUrls.push(await order(key, SCENES[i], i));
}

const block = '/* ART:BEGIN */\nconst PLANET_ART_SRC = [\n'
            + dataUrls.map(d => '  "' + d + '",').join('\n')
            + '\n  null\n];\n/* ART:END */';

const html = readFileSync(GAME, 'utf8');
if (!/\/\* ART:BEGIN \*\/[\s\S]*?\/\* ART:END \*\//.test(html)){
  throw new Error('ART:BEGIN / ART:END markers not found in index.html');
}
writeFileSync(GAME, html.replace(/\/\* ART:BEGIN \*\/[\s\S]*?\/\* ART:END \*\//, () => block));

console.log(`\nDone. ${dataUrls.length} paintings wired into index.html `
          + `(${Math.round(statSync(GAME).size / 1024)} KB total).`);
