import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { pool } from './db/pool.js';
import { redis } from './db/redis.js';

import { authRoutes } from './routes/auth.js';
import { matchRoutes } from './routes/matches.js';

import { startDemoSimulator } from './simulator/ballSimulator.js';

import websocket from '@fastify/websocket';
import { wsRoutes } from './ws/hub.js';

import { predictionRoutes } from './routes/predictions.js';
import { chatRoutes } from './routes/chat.js';
import { askRoutes } from './routes/ask.js';

const fastify = Fastify({
  logger: true,
});

await fastify.register(cors, { origin: true });
await fastify.register(websocket);
await fastify.register(wsRoutes);

await fastify.register(authRoutes);
await fastify.register(matchRoutes);

await fastify.register(predictionRoutes);
await fastify.register(chatRoutes);
await fastify.register(askRoutes);

fastify.get('/api/health', async (request, reply) => {
    const dbRes = await pool.query('SELECT 1 AS ok');
    const redisRes = await redis.ping();
    return { 
        status: 'ok',
        db: dbRes.rows[0].ok === 1,
        redis: redisRes === 'PONG',
     };
});

const PORT = process.env.PORT || 4000;

try {
    fastify.listen({ port: PORT, host: '0.0.0.0' });
    if (process.env.ENABLE_DEMO_SIMULATOR === 'true') {
        startDemoSimulator(3000);
    }
} catch (error) {
    fastify.log.error(error);
    process.exit(1);
}
