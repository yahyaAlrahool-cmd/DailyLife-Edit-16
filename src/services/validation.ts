import { z } from 'zod';
export const idSchema = z.string().uuid();
export const textSchema = z.string().trim().min(1).max(20000);
export const normalizeText = (text: string) => textSchema.parse(text).replace(/\s+/g, ' ').toLowerCase();
export const utcDay = (date = new Date()) => date.toISOString().slice(0, 10);
