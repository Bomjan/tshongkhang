import 'dotenv/config';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createPool } from '../src/config/database.js';
import { hashPassword } from '../src/middleware/auth.js';
import { adminAccountSchema } from '../src/schemas/admin.js';
import { migrate } from './migrate.js';

// This command creates accounts only. It never overwrites an existing password.
export async function createAdmin(pool, input) {
  const { name, email, password } = adminAccountSchema.parse(input);
  const hash = await hashPassword(password);
  const result = await pool.query(`INSERT INTO admins (name, email, password_hash)
    VALUES ($1,$2,$3) RETURNING id, name, email`, [name, email, hash]);
  return result.rows[0];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const pool = createPool(process.env.DATABASE_URL);
  try {
    await migrate(pool);
    const account = await createAdmin(pool, { name: process.env.ADMIN_NAME, email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
    console.log(`Admin created for ${account.email}. Open /admin to log in.`);
  } catch (error) {
    console.error(error.code === '23505' ? 'That admin email already exists. No changes were made.'
      : error.name === 'ZodError' ? 'Set ADMIN_NAME, a valid ADMIN_EMAIL, and ADMIN_PASSWORD (12–128 characters).'
        : 'Could not create admin. Check the database connection and configuration.');
    process.exitCode = 1;
  } finally { await pool.end(); }
}
