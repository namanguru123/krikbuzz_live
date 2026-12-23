import { pool } from '../db/pool.js';
import { requireAdmin } from './auth.js';
import { generateNextBall } from '../simulator/ballSimulator.js';

export async function matchRoutes(fastify) {
  fastify.get('/api/matches', async () => {
    const res = await pool.query(
      'SELECT id, title, team_a, team_b, status, created_at FROM matches ORDER BY created_at DESC'
    );
    return { matches: res.rows };
  });

  fastify.get('/api/matches/:id/balls', async (req, reply) => {
    const { id } = req.params;
    const since = Number(req.query.since ?? 0);

    if (Number.isNaN(since) || since < 0) {
      return reply.code(400).send({ error: 'invalid since value' });
    }

    const res = await pool.query(
      `SELECT id, match_id, seq, innings, over_num, ball_num, runs, is_wicket, event_type, commentary, created_at
       FROM balls
       WHERE match_id = $1 AND seq > $2
       ORDER BY seq ASC`,
      [id, since]
    );

    return { balls: res.rows };
  });

  fastify.post('/api/matches/:id/simulate', { preHandler: [requireAdmin] }, async (req) => {
    const ball = await generateNextBall(req.params.id);
    return { ball };
  });
}