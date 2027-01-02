import { z } from 'zod';

const email = z.email('Enter a valid email address.').max(254).transform((value) => value.toLowerCase());
// The upper bound stops very long inputs from being used to burn CPU in argon2.
const newPassword = z.string().min(8, 'Use at least 8 characters.').max(128, 'Use at most 128 characters.');

export const LoginBody = z.object({ email, password: z.string().min(1).max(128) });
export const RegisterBody = z.object({ email, password: newPassword });
export const ForgotBody = z.object({ email });
export const ResetBody = z.object({ token: z.string().min(1).max(100), password: newPassword });

export const SessionSchema = z.object({
  accessToken: z.string(),
  user: z.object({ id: z.string(), email: z.string(), role: z.enum(['customer', 'admin']) }),
});
