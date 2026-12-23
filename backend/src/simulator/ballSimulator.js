import { pool } from '../db/pool.js';
import { redis } from '../db/redis.js';

import { generateBallCommentary } from '../routes/ask.js';

const outcomes = [
  { runs: 0, isWicket: false, eventType: 'dot' },
  { runs: 1, isWicket: false, eventType: 'run' },
  { runs: 2, isWicket: false, eventType: 'run' },
  { runs: 3, isWicket: false, eventType: 'run' },
  { runs: 4, isWicket: false, eventType: 'four' },
  { runs: 6, isWicket: false, eventType: 'six' },
  { runs: 0, isWicket: true, eventType: 'wicket' },
  { runs: 1, isWicket: false, eventType: 'wide' },
  { runs: 1, isWicket: false, eventType: 'noball' },
];

const weights = [26, 30, 10, 2, 12, 6, 6, 4, 4];

function pickOutcome() {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < outcomes.length; i++) {
    r -= weights[i];
    if (r <= 0) return outcomes[i];
  }
  return outcomes[0];
}

function isLegal(eventType) {
  return eventType !== 'wide' && eventType !== 'noball';
}

function getBucket(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

function scoreBucket(predicted, actual) {
  const order = ['0-5', '6-10', '11+'];
  const diff = Math.abs(order.indexOf(predicted) - order.indexOf(actual));
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

async function settleOver(matchId, innings, overNum) {
  const runsRes = await pool.query(
    `SELECT COALESCE(SUM(runs), 0)::int AS total
     FROM balls
     WHERE match_id = $1 AND innings = $2 AND over_num = $3`,
    [matchId, innings, overNum]
  );
  const actualBucket = getBucket(runsRes.rows[0].total);

  const predsRes = await pool.query(
    `SELECT id, bucket
     FROM predictions
     WHERE match_id = $1 AND innings = $2 AND over_num = $3`,
    [matchId, innings, overNum]
  );

  for (const row of predsRes.rows) {
    const pts = scoreBucket(row.bucket, actualBucket);
    await pool.query('UPDATE predictions SET points = $1 WHERE id = $2', [pts, row.id]);
  }

  const lbRes = await pool.query(
    `SELECT u.id, u.username AS name, COALESCE(SUM(p.points), 0)::int AS points
     FROM predictions p
     JOIN users u ON u.id = p.user_id
     WHERE p.match_id = $1
     GROUP BY u.id, u.username
     ORDER BY points DESC, u.username ASC
     LIMIT 50`,
    [matchId]
  );

  await redis.publish(
    `match:${matchId}`,
    JSON.stringify({ type: 'leaderboard', leaderboard: lbRes.rows })
  );
}

export async function generateNextBall(matchId = 'demo') {
  const lastRes = await pool.query(
    `SELECT seq, innings, over_num, ball_num, event_type
     FROM balls
     WHERE match_id = $1
     ORDER BY seq DESC
     LIMIT 1`,
    [matchId]
  );

  let seq = 1;
  let innings = 1;
  let overNum = 0;
  let ballNum = 0;

  if (lastRes.rows.length > 0) {
    const prev = lastRes.rows[0];
    seq = prev.seq + 1;
    innings = prev.innings;
    overNum = prev.over_num;
    ballNum = prev.ball_num;

    if (isLegal(prev.event_type)) {
      ballNum += 1;
      if (ballNum >= 6) {
        ballNum = 0;
        overNum += 1;
      }
      if (overNum >= 20) {
        overNum = 0;
        innings = innings === 1 ? 2 : 1;
      }
    }
  }

  const pick = pickOutcome();

  const insertRes = await pool.query(
    `INSERT INTO balls (match_id, seq, innings, over_num, ball_num, runs, is_wicket, event_type)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, match_id, seq, innings, over_num, ball_num, runs, is_wicket, event_type, commentary, created_at`,
    [matchId, seq, innings, overNum, ballNum, pick.runs, pick.isWicket, pick.eventType]
  );

  const ball = insertRes.rows[0];
  await redis.publish(`match:${matchId}`, JSON.stringify({ type: 'ball', ...ball }));

  generateBallCommentary(ball).catch((err) => console.error('commentary error:', err.message));

  if (isLegal(ball.event_type) && ball.ball_num === 5) {
    await settleOver(matchId, ball.innings, ball.over_num);
  }
  
  return ball;
}

let demoTimer = null;

export function startDemoSimulator(intervalMs = 3000) {
  if (demoTimer) return;
  demoTimer = setInterval(async () => {
    try {
      await generateNextBall('demo');
    } catch (err) {
      console.error('sim error:', err.message);
    }
  }, intervalMs);
}

export function stopDemoSimulator() {
  if (!demoTimer) return;
  clearInterval(demoTimer);
  demoTimer = null;
}