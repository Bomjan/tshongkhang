import 'dotenv/config';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createPool, transaction } from '../src/config/database.js';
import { hashPassword } from '../src/middleware/auth.js';
import { HttpError } from '../src/middleware/errors.js';
import { adminAccountSchema } from '../src/schemas/admin.js';
import { migrate } from './migrate.js';

const resetSchema = adminAccountSchema.pick({ email: true, password: true });

export async function resetAdminPassword(pool, input) {
  const { email, password } = resetSchema.parse(input);
  const hash = await hashPassword(password);
  return transaction(pool, async client => {
    const result = await client.query(`UPDATE admins SET password_hash = $1
      WHERE email = $2 RETURNING id, name, email`, [hash, email]);
    if (!result.rowCount) throw new HttpError(404, 'No admin exists for that email. Use npm run admin:create to create one.');
    await client.query('DELETE FROM admin_sessions WHERE admin_id = $1', [result.rows[0].id]);
    return result.rows[0];
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const pool = createPool(process.env.DATABASE_URL);
  try {
    await migrate(pool);
    const account = await resetAdminPassword(pool, { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
    console.log(`Admin password reset for ${account.email}. Previous admin sessions were revoked. Open /admin to log in.`);
  } catch (error) {
    console.error(error instanceof HttpError ? error.message
      : error.name === 'ZodError' ? 'Set a valid ADMIN_EMAIL and ADMIN_PASSWORD (12–128 characters).'
        : 'Could not reset admin password. Check the database connection and configuration.');
    process.exitCode = 1;
  } finally { await pool.end(); }
}
