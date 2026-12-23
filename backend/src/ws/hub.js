import { pool } from '../db/pool.js';
import { redis } from '../db/redis.js';

const rooms = new Map();
const sub = redis.duplicate();

sub.on('message', (channel, payload) => {
  const clients = rooms.get(channel);
  if (!clients || clients.size === 0) return;

  let data;
  try {
    data = JSON.parse(payload);
  } catch {
    return;
  }

  for (const client of clients) {
    if (client.ready) {
      if (data.type === 'ball' && data.seq <= client.lastSeq) continue;
      if (data.type === 'ball') client.lastSeq = data.seq;
      if (client.socket.readyState === 1) {
        client.socket.send(payload);
      }
    } else {
      client.buffer.push(data);
    }
  }
});

async function joinRoom(channel, client) {
  let set = rooms.get(channel);
  if (!set) {
    set = new Set();
    rooms.set(channel, set);
    await sub.subscribe(channel);
  }
  set.add(client);
}

async function leaveRoom(channel, client) {
  const set = rooms.get(channel);
  if (!set) return;
  set.delete(client);
  if (set.size === 0) {
    rooms.delete(channel);
    await sub.unsubscribe(channel);
  }
}

export async function wsRoutes(fastify) {
  fastify.get('/ws', { websocket: true }, async (socket, req) => {
    const matchId = req.query.matchId || 'demo';
    const sinceRaw = Number(req.query.since ?? 0);
    const since = Number.isNaN(sinceRaw) || sinceRaw < 0 ? 0 : sinceRaw;
    const channel = `match:${matchId}`;

    const client = {
      socket,
      ready: false,
      lastSeq: since,
      buffer: [],
    };

    await joinRoom(channel, client);

    socket.on('close', () => {
      leaveRoom(channel, client);
    });

    try {
      const res = await pool.query(
        `SELECT id, match_id, seq, innings, over_num, ball_num, runs, is_wicket, event_type, commentary, created_at
         FROM balls
         WHERE match_id = $1 AND seq > $2
         ORDER BY seq ASC`,
        [matchId, since]
      );

      for (const row of res.rows) {
        if (row.seq > client.lastSeq) {
          client.lastSeq = row.seq;
          if (socket.readyState === 1) {
            socket.send(JSON.stringify({ type: 'ball', ...row }));
          }
        }
      }

      for (const msg of client.buffer) {
        if (msg.type === 'ball' && msg.seq <= client.lastSeq) continue;
        if (msg.type === 'ball') client.lastSeq = msg.seq;
        if (socket.readyState === 1) {
          socket.send(JSON.stringify(msg));
        }
      }

      client.buffer = [];
      client.ready = true;
    } catch (err) {
      console.error('ws error:', err.message);
      socket.close();
    }
  });
}