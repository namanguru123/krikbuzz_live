import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from '../db/pool.js';

const JWT_SECRET = process.env.JWT_SECRET;

function signToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

export async function requireAuth(request, reply) {
  const header = request.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;

  if (!token) {
    return reply.code(401).send({ error: 'Missing Bearer token' });
  }

  try {
    request.user = jwt.verify(token, JWT_SECRET);
  } catch {
    return reply.code(401).send({ error: 'Invalid or expired token' });
  }
}

export async function requireAdmin(request, reply) {
  await requireAuth(request, reply);
  if (reply.sent) return;
  if (request.user.role !== 'admin') {
    return reply.code(403).send({ error: 'Admin access required' });
  }
}

export async function authRoutes(fastify) {
  fastify.post('/api/auth/signup', async (request, reply) => {
    const { email, password, name } = request.body || {};

    if (!email || !password || !name) {
      return reply.code(400).send({ error: 'email, password, and name are required' });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    try {
      const result = await pool.query(
        `INSERT INTO users (username, email, password_hash)
         VALUES ($1, $2, $3)
         RETURNING id, username AS name, email, 'fan' AS role`,
        [name.trim(), email.toLowerCase().trim(), passwordHash]
      );

      const user = result.rows[0];
      const token = signToken(user);
      return reply.code(201).send({ token, user });
    } catch (err) {
      if (err.code === '23505') {
        return reply.code(409).send({ error: 'Email or name already exists' });
      }
      throw err;
    }
  });


  fastify.post('/api/auth/login', async (request, reply) => {
    const { email, password } = request.body || {};

    if (!email || !password) {
      return reply.code(400).send({ error: 'email and password are required' });
    }

    const result = await pool.query(
      `SELECT id, username AS name, email, password_hash, 'fan' AS role
       FROM users
       WHERE email = $1`,
      [email.toLowerCase().trim()]
    );

    const row = result.rows[0];
    if (!row) {
      return reply.code(401).send({ error: 'Invalid credentials' });
    }

    const valid = await bcrypt.compare(password, row.password_hash);
    if (!valid) {
      return reply.code(401).send({ error: 'Invalid credentials' });
    }

    const user = { id: row.id, name: row.name, email: row.email, role: row.role };
    const token = signToken(user);
    return { token, user };
  });
}