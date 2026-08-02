#!/usr/bin/env node
/* ============================================================================
   generate_victory_film.mjs

   Orders the IRON HORIZON victory cinematic from Seedance 2.0 and saves it as
   victory.mp4 next to index.html.

   Same three parts as the art call — endpoint, key, prompt — but this one uses
   fal's QUEUE API, because a film takes minutes to render rather than seconds:
     1. POST the order, get back a request id
     2. poll the status url until it says COMPLETED
     3. GET the response url and download the video

   Usage:  node tools/generate_victory_film.mjs
   ========================================================================== */

import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT  = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT   = join(ROOT, 'victory.mp4');
const MODEL = 'bytedance/seedance-2.0/fast/text-to-video';
const QUEUE = 'https://queue.fal.run/' + MODEL;

function loadKey(){
  const envPath = join(ROOT, '.env');
  if (!existsSync(envPath)) throw new Error('.env not found — the API key file is missing.');
  const line = readFileSync(envPath, 'utf8').split('\n').find(l => l.startsWith('FAL_KEY='));
  if (!line) throw new Error('FAL_KEY not found in .env');
  const key = line.slice('FAL_KEY='.length).trim().replace(/^["']|["']$/g, '');
  if (!key) throw new Error('FAL_KEY is empty in .env');
  return key;
}

const PROMPT =
  'Cinematic sci-fi sequence in 1980s neon synthwave style, hot magenta and cyan neon glow, '
+ 'deep purple sky, dramatic cinematic lighting. '
+ 'Shot one: a slow push-in on the face of a young space fighter pilot in an open-visor helmet, '
+ 'neon light reflecting on her face, her eyes filling with relief and triumph as the war finally ends. '
+ 'Shot two: cut to a vast ceremonial hall where five regal alien queens — one crystalline, one leafy and '
+ 'forest-born, one winged, one with glowing ember veins, one radiant and golden — stand together and '
+ 'present her with a shining medal for bravery, immense crowds and banners behind them. '
+ 'Shot three: a triumphant epic wide shot, the pilot raising the medal high as enormous fireworks explode '
+ 'over a liberated neon city and her rocket streaks across the sky. '
+ 'Epic, emotional, victorious. No text, no words, no letters, no logos.';

const key = loadKey();
const sleep = ms => new Promise(r => setTimeout(r, ms));

console.log('Ordering the victory film from ' + MODEL + ' …');
const submit = await fetch(QUEUE, {
  method: 'POST',
  headers: { 'Authorization': 'Key ' + key, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    prompt: PROMPT,
    duration: 12,
    resolution: '720p',
    aspect_ratio: '16:9',
  }),
});
if (!submit.ok){
  throw new Error(`HTTP ${submit.status} submitting the order — ${(await submit.text()).slice(0, 600)}`);
}
const queued = await submit.json();
const statusUrl   = queued.status_url;
const responseUrl = queued.response_url;
if (!statusUrl || !responseUrl){
  throw new Error('unexpected queue response: ' + JSON.stringify(queued).slice(0, 600));
}
console.log('Order accepted. Rendering — this takes a few minutes.');

const auth = { 'Authorization': 'Key ' + key };
const started = Date.now();
let status = 'IN_QUEUE';
while (status !== 'COMPLETED'){
  await sleep(10000);
  const r = await fetch(statusUrl, { headers: auth });
  if (!r.ok) throw new Error(`HTTP ${r.status} polling status — ${(await r.text()).slice(0, 400)}`);
  const s = await r.json();
  status = s.status;
  const mins = ((Date.now() - started) / 60000).toFixed(1);
  console.log(`  ${mins} min — ${status}`);
  if (status === 'FAILED' || status === 'ERROR'){
    throw new Error('render failed: ' + JSON.stringify(s).slice(0, 600));
  }
  if (Date.now() - started > 20 * 60 * 1000) throw new Error('timed out after 20 minutes');
}

const done = await fetch(responseUrl, { headers: auth });
if (!done.ok) throw new Error(`HTTP ${done.status} fetching result — ${(await done.text()).slice(0, 400)}`);
const result = await done.json();
const videoUrl = result?.video?.url || result?.videos?.[0]?.url;
if (!videoUrl) throw new Error('no video url in response: ' + JSON.stringify(result).slice(0, 600));

const file = await fetch(videoUrl);
if (!file.ok) throw new Error('could not download the film: HTTP ' + file.status);
writeFileSync(OUT, Buffer.from(await file.arrayBuffer()));

console.log(`\nDone. victory.mp4 saved (${Math.round(statSync(OUT).size / 1024)} KB).`);
