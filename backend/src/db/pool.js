import pg from 'pg';
import dns from 'node:dns';


dns.setServers(['1.1.1.1', '8.8.8.8']);

const { Pool } = pg;

export const pool = new Pool({
    connectionString : process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
});
