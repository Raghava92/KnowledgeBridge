import { z } from 'zod';

// Frontend session model; a future adapter maps confirmed Spring DTOs into this shape.
export const sessionUserSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  role: z.enum(['USER', 'ADMIN']),
  /** 'setup': no second factor yet, so only the security screen works. 'recovery': opened by a backup code or recovery email. */
  restriction: z.enum(['setup', 'recovery']).optional(),
});

export const loginInputSchema = z.object({
  email: z.string().trim().max(254).email('Enter a valid email address.'),
  password: z.string().min(1, 'Enter your password.').max(128, 'Password is too long.'),
});

export type SessionUser = z.infer<typeof sessionUserSchema>;
export type LoginInput = z.infer<typeof loginInputSchema>;
