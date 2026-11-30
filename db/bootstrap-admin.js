import { transaction } from '../src/config/database.js';

// Keep the plaintext password out of source control and frontend assets.
export const startupAdmin = Object.freeze({
  name: 'Admin',
  email: 'admin@tshongkhang.local',
  passwordHash: '62453330925da817babfc3375bc87ca8:e843a31bc5c1ade6d96ae56b238046868b0717e4adb9696d6a97819662cb3b2686c4f22de3c80d67d04123d62c036de1717de99b2d3076c4292e291bc3add844',
});

export async function bootstrapAdmin(pool, account = startupAdmin) {
  return transaction(pool, async client => {
    const result = await client.query(`INSERT INTO admins (name, email, password_hash)
      VALUES ($1, $2, $3)
      ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash
      WHERE admins.password_hash IS DISTINCT FROM EXCLUDED.password_hash
      RETURNING id, name, email`, [account.name, account.email, account.passwordHash]);
    if (!result.rowCount) return null;
    await client.query('DELETE FROM admin_sessions WHERE admin_id = $1', [result.rows[0].id]);
    return result.rows[0];
  });
}
