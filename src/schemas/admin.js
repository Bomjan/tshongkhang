import { z } from 'zod';
import { sellerSchema, registerSchema, createProductSchema } from './requests.js';

export const adminAccountSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().pipe(z.email().max(254)).transform(value => value.toLowerCase()),
  password: z.string().min(12).max(128),
});
export const adminShopCreate = registerSchema;
export const adminShopUpdate = sellerSchema.extend({ password: z.string().min(8).max(128).optional() });
export const adminProductCreate = createProductSchema.required({ seller_id: true });
export const adminListQuery = z.strictObject({
  q: z.string().trim().max(150).default(''),
  page: z.string().regex(/^[1-9]\d{0,5}$/).transform(Number).default(1),
});
export const orderParams = z.object({ id: z.uuid() });
