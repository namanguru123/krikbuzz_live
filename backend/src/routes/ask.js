import { GoogleGenAI } from '@google/genai';
import { pool } from '../db/pool.js';
import { redis } from '../db/redis.js';

const ai =
  process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'your_gemini_api_key_here'
    ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
    : null;

function isLegalBall(eventType) {
  return eventType !== 'wide' && eventType !== 'noball';
}

async function getMatchStats(matchId) {
  const res = await pool.query(
    `SELECT seq, innings, over_num, ball_num, runs, is_wicket, event_type
     FROM balls
     WHERE match_id = $1
     ORDER BY seq ASC`,
    [matchId]
  );

  const balls = res.rows;
  if (balls.length === 0) {
    return null;
  }

  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;
  let fours = 0;
  let sixes = 0;
  const overRuns = {};

  for (const b of balls) {
    totalRuns += b.runs;
    if (b.is_wicket) wickets += 1;
    if (b.event_type === 'four') fours += 1;
    if (b.event_type === 'six') sixes += 1;
    if (isLegalBall(b.event_type)) legalBalls += 1;

    const key = `${b.innings}.${b.over_num}`;
    overRuns[key] = (overRuns[key] || 0) + b.runs;
  }

  const overs = `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
  const runRate = legalBalls > 0 ? Number(((totalRuns / legalBalls) * 6).toFixed(2)) : 0;
  const last = balls[balls.length - 1];

  return {
    matchId,
    totalRuns,
    wickets,
    overs,
    runRate,
    fours,
    sixes,
    totalDeliveries: balls.length,
    latestBall: {
      seq: last.seq,
      innings: last.innings,
      over: last.over_num,
      ball: last.ball_num,
      runs: last.runs,
      isWicket: last.is_wicket,
      eventType: last.event_type,
    },
    overRuns,
  };
}

function fallbackAnswer(question, stats) {
  const q = question.toLowerCase();
  if (q.includes('score') || q.includes('run rate') || q.includes('wicket') || q.includes('over')) {
    return `Current score is ${stats.totalRuns}/${stats.wickets} in ${stats.overs} overs (RR ${stats.runRate}), with ${stats.fours} fours and ${stats.sixes} sixes.`;
  }
  if (q.includes('four') || q.includes('six') || q.includes('boundar')) {
    return `There have been ${stats.fours} fours and ${stats.sixes} sixes so far.`;
  }
  return 'I can only answer questions supported by the recorded match data (score, wickets, overs, run rate, fours, sixes).';
}

export async function generateBallCommentary(ball) {
  let line = '';

  if (ball.is_wicket) line = `WICKET! Big breakthrough at ${ball.over_num}.${ball.ball_num}.`;
  else if (ball.event_type === 'six') line = `SIX! Launched over the boundary at ${ball.over_num}.${ball.ball_num}.`;
  else if (ball.event_type === 'four') line = `FOUR! Crisp shot to the fence at ${ball.over_num}.${ball.ball_num}.`;
  else if (ball.event_type === 'wide') line = `Wide ball, extra run added.`;
  else if (ball.event_type === 'noball') line = `No ball! Free run on the board.`;
  else if (ball.runs === 0) line = `Dot ball, tight bowling.`;
  else line = `${ball.runs} run${ball.runs > 1 ? 's' : ''} taken off ${ball.over_num}.${ball.ball_num}.`;

  if (ai) {
    try {
      const res = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: `Write exactly one short, exciting cricket commentary sentence using ONLY this ball data: ${JSON.stringify(ball)}`,
      });
      const text = (res.text || '').trim();
      if (text) line = text;
    } catch {
    }
  }

  await pool.query('UPDATE balls SET commentary = $1 WHERE id = $2', [line, ball.id]);
  await redis.publish(
    `match:${ball.match_id}`,
    JSON.stringify({ type: 'commentary', id: ball.id, seq: ball.seq, commentary: line })
  );
}

export async function askRoutes(fastify) {
  fastify.post('/api/matches/:id/ask', async (req, reply) => {
    const question = (req.body?.question || '').trim();
    if (!question) {
      return reply.code(400).send({ error: 'question is required' });
    }

    const stats = await getMatchStats(req.params.id);
    if (!stats) {
      return { answer: 'No match data is recorded yet for this match.' };
    }

    if (!ai) {
      return { answer: fallbackAnswer(question, stats) };
    }

    try {
      const res = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: `Answer the user's question using ONLY the JSON match stats below. Do NOT invent any player names or numbers. If the data cannot answer the question, clearly refuse.\n\nStats: ${JSON.stringify(stats)}\nQuestion: ${question}`,
      });
      return { answer: (res.text || '').trim() || fallbackAnswer(question, stats) };
    } catch {
      return { answer: fallbackAnswer(question, stats) };
    }
  });
}