import { GoogleGenAI } from '@google/genai';
import { pool } from '../db/pool.js';
import { redis } from '../db/redis.js';
import { requireAuth } from './auth.js';

const bannedWords = ['idiot', 'stupid', 'trash', 'loser', 'shut up', 'hate'];
const ai =
  process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'your_gemini_api_key_here'
    ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
    : null;

async function isRateLimited(userId) {
  const key = `chat:rl:${userId}`;
  const count = await redis.incr(key);
  if (count === 1) {
    await redis.expire(key, 10);
  }
  return count > 5;
}

async function isAbusive(text) {
  const lower = text.toLowerCase();
  if (bannedWords.some((word) => lower.includes(word))) {
    return true;
  }

  if (!ai) return false;

  try {
    const res = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: `Reply only YES or NO. Is this sports fan chat message abusive, hateful, harassing, or explicit? Message: "${text}"`,
    });
    const answer = (res.text || '').trim().toUpperCase();
    return answer.startsWith('YES');
  } catch {
    return false;
  }
}

export async function chatRoutes(fastify) {
  fastify.get('/api/matches/:id/chat', async (req) => {
    const res = await pool.query(
      `SELECT c.id, c.match_id, c.user_id, u.username AS name, c.text, c.created_at
       FROM chat_messages c
       JOIN users u ON u.id = c.user_id
       WHERE c.match_id = $1
       ORDER BY c.created_at DESC
       LIMIT 50`,
      [req.params.id]
    );
    return { messages: res.rows.reverse() };
  });

  fastify.post('/api/matches/:id/chat', { preHandler: [requireAuth] }, async (req, reply) => {
    const matchId = req.params.id;
    const text = (req.body?.text || '').trim();

    if (!text) {
      return reply.code(400).send({ error: 'text is required' });
    }

    if (text.length > 300) {
      return reply.code(400).send({ error: 'message too long' });
    }

    const limited = await isRateLimited(req.user.id);
    if (limited) {
      return reply.code(429).send({ error: 'rate limit exceeded' });
    }

    const blocked = await isAbusive(text);
    if (blocked) {
      return reply.code(422).send({ error: 'message blocked by moderation' });
    }

    const res = await pool.query(
      `INSERT INTO chat_messages (match_id, user_id, text)
       VALUES ($1, $2, $3)
       RETURNING id, match_id, user_id, text, created_at`,
      [matchId, req.user.id, text]
    );

    const msg = {
      ...res.rows[0],
      name: req.user.email.split('@')[0],
    };

    await redis.publish(`match:${matchId}`, JSON.stringify({ type: 'chat', ...msg }));
    return reply.code(201).send({ message: msg });
  });
}