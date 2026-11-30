import { randomBytes, createHash } from 'node:crypto';
import { HttpError } from './errors.js';

const cookieName = 'tshongkhang_admin';
const options = () => ({ httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/api/admin' });
const digest = token => createHash('sha256').update(token).digest('hex');
function readToken(req) {
  const token = (req.headers.cookie || '').split(';').map(part => part.trim())
    .find(part => part.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
  return /^[a-f0-9]{64}$/.test(token || '') ? token : null;
}
export async function endAdminSession(pool, req, res) {
  const token = readToken(req);
  if (token) await pool.query('DELETE FROM admin_sessions WHERE token_hash = $1', [digest(token)]);
  res.clearCookie(cookieName, options());
}
export async function startAdminSession(pool, res, adminId) {
  const token = randomBytes(32).toString('hex');
  await pool.query('DELETE FROM admin_sessions WHERE expires_at <= now()');
  await pool.query(`INSERT INTO admin_sessions (token_hash, admin_id, expires_at)
    VALUES ($1, $2, now() + interval '8 hours')`, [digest(token), adminId]);
  res.cookie(cookieName, token, { ...options(), maxAge: 8 * 60 * 60 * 1000 });
}
export function requireAdmin(pool) {
  return async (req, res, next) => {
    const token = readToken(req);
    if (!token) throw new HttpError(401, 'Log in with an admin account to continue');
    const result = await pool.query(`SELECT a.id, a.name, a.email FROM admins a
      JOIN admin_sessions s ON s.admin_id = a.id WHERE s.token_hash = $1 AND s.expires_at > now()`, [digest(token)]);
    if (!result.rowCount) throw new HttpError(401, 'Your admin session has expired. Log in again');
    req.admin = result.rows[0];
    next();
  };
}
