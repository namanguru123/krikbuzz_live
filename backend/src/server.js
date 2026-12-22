import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';

const fastify = Fastify({
  logger: true,
});

await fastify.register(cors, { origin: true });

fastify.get('/api/health', async (request, reply) => {
    return { status: 'ok' };
});

const PORT = process.env.PORT || 4000;

try {
    fastify.listen({ port: PORT, host: '0.0.0.0' });
} catch (error) {
    fastify.log.error(error);
    process.exit(1);
}
