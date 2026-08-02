/* ============================================================================
   /api/scores  —  the IRON HORIZON world leaderboard

   This is YOUR API. The game calls it exactly the way we called fal.ai:
     endpoint : /api/scores        (this file — the kitchen's address)
     request  : GET or POST        (the order)
     response : JSON top 5         (the food)

   Storage is one Redis sorted set. Redis keeps it permanently ordered by
   score, so "give me the top 5" is a single instant read no matter how many
   thousands of runs are in there.

   Credentials are injected by the Vercel Marketplace. Depending on how the
   store was provisioned they arrive as either KV_REST_API_* or
   UPSTASH_REDIS_REST_* — we accept both. No key is ever written down here.
   ========================================================================== */

import { Redis } from '@upstash/redis';

const KEY        = 'ironhorizon:scores';
const BOARD_SIZE = 5;    // how many the game shows
const KEEP       = 100;  // how many we bother storing
const MAX_SCORE  = 10_000_000;

/* ---- read the top N ------------------------------------------------------ */
async function topScores(redis){
  // withScores gives us [member, score, member, score, …]
  const flat = await redis.zrange(KEY, 0, BOARD_SIZE - 1, { rev: true, withScores: true });
  const out = [];
  for (let i = 0; i < flat.length; i += 2){
    const member = String(flat[i]);
    out.push({ name: member.split('|')[0], score: Number(flat[i + 1]) });
  }
  return out;
}

/* ---- clean whatever the client sent us ----------------------------------- */
function cleanName(raw){
  const name = String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, '')
    .trim()
    .slice(0, 10);
  return name || null;
}
function cleanScore(raw){
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  const i = Math.floor(n);
  if (i < 0 || i > MAX_SCORE) return null;
  return i;
}

export default async function handler(req, res){
  res.setHeader('Cache-Control', 'no-store');

  const url   = process.env.KV_REST_API_URL   || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token){
    return res.status(500).json({ error: 'leaderboard storage is not configured' });
  }
  const redis = new Redis({ url, token });

  try {
    if (req.method === 'GET'){
      return res.status(200).json({ scores: await topScores(redis) });
    }

    if (req.method === 'POST'){
      // Vercel usually parses JSON for us; be tolerant if it arrives as a string
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const name  = cleanName(body.name);
      const score = cleanScore(body.score);
      if (!name)            return res.status(400).json({ error: 'name must be 1-10 letters, numbers or spaces' });
      if (score === null)   return res.status(400).json({ error: 'score must be a whole number between 0 and ' + MAX_SCORE });

      // the suffix keeps two identical names with identical scores as separate runs
      const member = `${name}|${Date.now()}|${Math.random().toString(36).slice(2, 8)}`;
      await redis.zadd(KEY, { score, member });
      // drop everything below the top KEEP so the set can't grow forever
      await redis.zremrangebyrank(KEY, 0, -(KEEP + 1));

      return res.status(200).json({ scores: await topScores(redis) });
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'method not allowed' });

  } catch (err) {
    return res.status(500).json({ error: 'leaderboard unavailable' });
  }
}
