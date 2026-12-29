import { createClient } from '@/lib/supabase/server';

// The one admin account. Must match the row marked role = 'admin' in the
// database table allowed_emails (the database enforces it too; this copy is
// used by the website to decide which screens to show).
export const ADMIN_EMAIL = 'investment@pitchourway.com';

export function isAdminEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === ADMIN_EMAIL;
}

// The signed-in user, verified with Supabase (not just read from a cookie).
export async function getSessionUser() {
  const supabase = createClient();
  const { data } = await supabase.auth.getUser();
  return data.user ?? null;
}

// Returns the admin user, or null if the visitor is anyone else.
export async function requireAdmin() {
  const user = await getSessionUser();
  if (!user || !isAdminEmail(user.email)) return null;
  return user;
}
