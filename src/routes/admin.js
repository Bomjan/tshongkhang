import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { loginSchema, idParams, updateProductSchema } from '../schemas/requests.js';
import { adminShopCreate, adminShopUpdate, adminProductCreate, adminListQuery, orderParams } from '../schemas/admin.js';
import { attemptLimit, verifyPassword, hashPassword, sellerColumns } from '../middleware/auth.js';
import { requireAdmin, startAdminSession, endAdminSession } from '../middleware/admin-auth.js';
import { HttpError } from '../middleware/errors.js';
import { transaction } from '../config/database.js';
import { allocateShopSlug } from '../config/shop.js';

const pageSize = 12;
const shopColumns = sellerColumns.split(', ').map(field => `s.${field}`).join(', ');
const found = (result, label) => {
  if (!result.rowCount) throw new HttpError(404, `${label} not found`);
  return result.rows[0];
};
const searchTerm = q => `%${q.replace(/[\\%_]/g, '\\$&')}%`;

export function adminRoutes(pool) {
  const router = Router();
  router.post('/auth/login', attemptLimit(10), validate(loginSchema), async (req, res) => {
    const { email, password } = req.validated.body;
    const account = await pool.query('SELECT id, name, email, password_hash FROM admins WHERE email = $1', [email]);
    if (!(await verifyPassword(password, account.rows[0]?.password_hash))) throw new HttpError(401, 'Email or password is incorrect');
    await endAdminSession(pool, req, res);
    await startAdminSession(pool, res, account.rows[0].id);
    const { password_hash, ...admin } = account.rows[0];
    res.json(admin);
  });
  router.post('/auth/logout', async (req, res) => {
    await endAdminSession(pool, req, res);
    res.status(204).end();
  });
  router.use(requireAdmin(pool));
  router.get('/auth/me', (req, res) => res.json(req.admin));

  router.get('/analytics', async (req, res) => {
    const result = await transaction(pool, async client => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const summary = await client.query(`SELECT
        (SELECT count(*) FROM sellers) AS shops,
        (SELECT count(*) FROM products) AS products,
        (SELECT count(*) FROM products WHERE stock <= 5) AS low_stock,
        (SELECT count(*) FROM orders) AS orders,
        (SELECT coalesce(sum(total),0)::numeric(24,2) FROM orders) AS order_value`);
      const daily = await client.query(`SELECT to_char(day, 'YYYY-MM-DD') AS day,
        count(o.id) AS orders, coalesce(sum(o.total),0)::numeric(24,2) AS order_value
        FROM generate_series((now() AT TIME ZONE 'Asia/Thimphu')::date - 6,
          (now() AT TIME ZONE 'Asia/Thimphu')::date, interval '1 day') AS day
        LEFT JOIN orders o ON (o.created_at AT TIME ZONE 'Asia/Thimphu')::date = day::date
        GROUP BY day ORDER BY day`);
      const recent = await client.query(`SELECT o.id, o.customer_name, o.total, o.created_at, s.business_name
        FROM orders o JOIN sellers s ON s.id = o.seller_id ORDER BY o.created_at DESC, o.id DESC LIMIT 5`);
      return { ...summary.rows[0], daily: daily.rows, recent_orders: recent.rows };
    });
    res.json(result);
  });

  // Paginated lists keep the admin workspace small as the catalog grows.
  for (const kind of ['shops', 'products', 'orders']) {
    const config = {
      shops: { from: 'sellers s', where: '(s.business_name ILIKE $1 OR s.email ILIKE $1 OR s.location ILIKE $1)',
        columns: `${shopColumns}, (SELECT count(*) FROM products p WHERE p.seller_id = s.id) AS product_count`, order: 's.id DESC' },
      products: { from: 'products p JOIN sellers s ON s.id = p.seller_id', where: '(p.name ILIKE $1 OR s.business_name ILIKE $1)',
        columns: 'p.*, s.business_name', order: 'p.id DESC' },
      orders: { from: 'orders o JOIN sellers s ON s.id = o.seller_id', where: '(o.customer_name ILIKE $1 OR s.business_name ILIKE $1 OR o.id::text ILIKE $1)',
        columns: 'o.id, o.seller_id, o.customer_name, o.total, o.status, o.created_at, s.business_name', order: 'o.created_at DESC, o.id DESC' },
    }[kind];
    router.get(`/${kind}`, validate(adminListQuery, 'query'), async (req, res) => {
      const { q, page } = req.validated.query;
      const term = searchTerm(q);
      const result = await transaction(pool, async client => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
        const count = await client.query(`SELECT count(*) FROM ${config.from} WHERE ${config.where}`, [term]);
        const records = await client.query(`SELECT ${config.columns} FROM ${config.from} WHERE ${config.where}
          ORDER BY ${config.order} LIMIT $2 OFFSET $3`, [term, pageSize, (page - 1) * pageSize]);
        return { items: records.rows, total: Number(count.rows[0].count), page, page_size: pageSize };
      });
      res.json(result);
    });
  }
  router.get('/shops/:id', validate(idParams, 'params'), async (req, res) => {
    res.json(found(await pool.query(`SELECT ${sellerColumns} FROM sellers WHERE id = $1`, [req.validated.params.id]), 'Shop'));
  });
  router.post('/shops', validate(adminShopCreate), async (req, res) => {
    const { business_name, email, password, phone, location, description, logo_url, slug: requested } = req.validated.body;
    const hash = await hashPassword(password);
    const shop = await transaction(pool, async client => {
      const slug = await allocateShopSlug(client, business_name, requested);
      return found(await client.query(`INSERT INTO sellers (business_name, email, password_hash, phone, location, description, logo_url, slug)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${sellerColumns}`,
      [business_name, email, hash, phone, location, description, logo_url, slug]), 'Shop');
    });
    res.status(201).json(shop);
  });
  router.put('/shops/:id', validate(idParams, 'params'), validate(adminShopUpdate), async (req, res) => {
    const { business_name, email, password, phone, location, description, logo_url } = req.validated.body;
    const hash = password ? await hashPassword(password) : null;
    const shop = await transaction(pool, async client => {
      const result = await client.query(`UPDATE sellers SET business_name=$1, email=$2, phone=$3, location=$4,
        description=$5, logo_url=$6, password_hash=coalesce($7,password_hash) WHERE id=$8 RETURNING ${sellerColumns}`,
      [business_name, email, phone, location, description, logo_url, hash, req.validated.params.id]);
      const record = found(result, 'Shop');
      if (hash) await client.query('DELETE FROM seller_sessions WHERE seller_id=$1', [record.id]);
      return record;
    });
    res.json(shop);
  });
  router.delete('/shops/:id', validate(idParams, 'params'), async (req, res) => {
    const result = await pool.query('DELETE FROM sellers WHERE id=$1 RETURNING id', [req.validated.params.id]);
    found(result, 'Shop');
    res.status(204).end();
  });
  router.get('/products/:id', validate(idParams, 'params'), async (req, res) => {
    res.json(found(await pool.query('SELECT * FROM products WHERE id=$1', [req.validated.params.id]), 'Product'));
  });
  router.post('/products', validate(adminProductCreate), async (req, res) => {
    const { seller_id, name, description, price, stock, image_url } = req.validated.body;
    const result = await pool.query(`INSERT INTO products (seller_id, name, description, price, stock, image_url)
      SELECT id,$2,$3,$4,$5,$6 FROM sellers WHERE id=$1 RETURNING *`, [seller_id, name, description, price, stock, image_url]);
    res.status(201).json(found(result, 'Shop'));
  });
  router.put('/products/:id', validate(idParams, 'params'), validate(updateProductSchema), async (req, res) => {
    const { name, description, price, stock, image_url } = req.validated.body;
    res.json(found(await pool.query(`UPDATE products SET name=$1, description=$2, price=$3, stock=$4, image_url=$5
      WHERE id=$6 RETURNING *`, [name, description, price, stock, image_url, req.validated.params.id]), 'Product'));
  });
  router.delete('/products/:id', validate(idParams, 'params'), async (req, res) => {
    found(await pool.query('DELETE FROM products WHERE id=$1 RETURNING id', [req.validated.params.id]), 'Product');
    res.status(204).end();
  });
  router.get('/orders/:id', validate(orderParams, 'params'), async (req, res) => {
    const order = found(await pool.query(`SELECT o.*, s.business_name FROM orders o
      JOIN sellers s ON s.id=o.seller_id WHERE o.id=$1`, [req.validated.params.id]), 'Order');
    const items = await pool.query('SELECT product_id, product_name, unit_price, quantity FROM order_items WHERE order_id=$1 ORDER BY id', [order.id]);
    res.json({ ...order, items: items.rows });
  });
  return router;
}
