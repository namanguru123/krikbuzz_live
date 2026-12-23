import { pool } from '../db/pool.js';
import { requireAuth } from './auth.js';

const validBuckets = new Set(['0-5', '6-10', '11+']);

export async function predictionRoutes(fastify) {
  fastify.post('/api/matches/:id/predictions', { preHandler: [requireAuth] }, async (req, reply) => {
    const matchId = req.params.id;
    const { innings, over, bucket } = req.body || {};

    if (!innings || over === undefined || !validBuckets.has(bucket)) {
      return reply.code(400).send({ error: 'invalid prediction data' });
    }

    const lastRes = await pool.query(
      `SELECT innings, over_num
       FROM balls
       WHERE match_id = $1
       ORDER BY seq DESC
       LIMIT 1`,
      [matchId]
    );

    if (lastRes.rows.length > 0) {
      const cur = lastRes.rows[0];
      if (innings < cur.innings || (innings === cur.innings && over <= cur.over_num)) {
        return reply.code(409).send({ error: 'over already started' });
      }
    }

    try {
      const res = await pool.query(
        `INSERT INTO predictions (user_id, match_id, innings, over_num, bucket)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, user_id, match_id, innings, over_num, bucket, points, created_at`,
        [req.user.id, matchId, innings, over, bucket]
      );
      return reply.code(201).send({ prediction: res.rows[0] });
    } catch (err) {
      if (err.code === '23505') {
        return reply.code(409).send({ error: 'prediction already submitted for this over' });
      }
      throw err;
    }
  });

  fastify.get('/api/matches/:id/leaderboard', async (req) => {
    const matchId = req.params.id;
    const res = await pool.query(
      `SELECT u.id, u.username AS name, COALESCE(SUM(p.points), 0)::int AS points
       FROM predictions p
       JOIN users u ON u.id = p.user_id
       WHERE p.match_id = $1
       GROUP BY u.id, u.username
       ORDER BY points DESC, u.username ASC
       LIMIT 50`,
      [matchId]
    );
    return { leaderboard: res.rows };
  });
}