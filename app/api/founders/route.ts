import { NextResponse } from 'next/server';
import { randomInt } from 'crypto';
import { requireAdmin, isAdminEmail } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const maxDuration = 30;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// No look-alike characters (0/O, 1/l/I) so a password read out loud or typed from a message works first time.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

function generatePassword(): string {
  const chars = Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]);
  return [chars.slice(0, 4), chars.slice(4, 8), chars.slice(8, 12)].map((g) => g.join('')).join('-');
}

function deny() {
  return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
}

async function findUserByEmail(admin: any, email: string) {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(error.message);
    const hit = data.users.find((u: any) => (u.email || '').toLowerCase() === email);
    if (hit) return hit;
    if (data.users.length < 1000) break;
  }
  return null;
}

// Give a founder access to one deal. Creates their login the first time.
// Body: { dealId, email, password?, resetPassword? }
//  - password given   -> that password is used (new login, or replaces the old one)
//  - password omitted -> a strong one is generated when needed
// The password is returned ONCE in the response and is never stored in readable form.
export async function POST(req: Request) {
  if (!(await requireAdmin())) return deny();
  try {
    const body = await req.json();
    const dealId = String(body.dealId || '');
    const email = String(body.email || '').trim().toLowerCase();
    const customPassword = typeof body.password === 'string' && body.password ? body.password : null;
    const resetPassword = body.resetPassword === true;

    if (!UUID.test(dealId)) return NextResponse.json({ error: 'dealId is required' }, { status: 400 });
    if (!EMAIL.test(email)) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
    if (isAdminEmail(email)) return NextResponse.json({ error: 'That is your own admin login. Use the founder\'s email.' }, { status: 400 });
    if (customPassword && customPassword.length < 8) {
      return NextResponse.json({ error: 'Password must be at least 8 characters.' }, { status: 400 });
    }

    const admin = createAdminClient();

    const { data: deal } = await admin.from('deals').select('id').eq('id', dealId).maybeSingle();
    if (!deal) return NextResponse.json({ error: 'Deal not found' }, { status: 404 });

    const { data: allowedRow } = await admin.from('allowed_emails').select('role').eq('email', email).maybeSingle();
    if (allowedRow?.role === 'admin') {
      return NextResponse.json({ error: 'That email is an admin account.' }, { status: 400 });
    }

    let user = await findUserByEmail(admin, email);
    let password: string | null = null;
    const isNew = !user;

    if (!user) {
      password = customPassword || generatePassword();
      // The sign-up lock only lets allow-listed emails be created, so add the email first.
      const { error: allowErr } = await admin
        .from('allowed_emails')
        .upsert({ email, role: 'founder', note: 'Founder login' }, { onConflict: 'email' });
      if (allowErr) throw new Error(allowErr.message);

      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { role: 'founder', password_updated_at: new Date().toISOString() },
      });
      if (createErr || !created?.user) {
        if (!allowedRow) await admin.from('allowed_emails').delete().eq('email', email).eq('role', 'founder');
        throw new Error(createErr?.message || 'Could not create the login');
      }
      user = created.user;
    } else if (customPassword || resetPassword) {
      password = customPassword || generatePassword();
      const { error: pwErr } = await admin.auth.admin.updateUserById(user.id, { password });
      if (pwErr) throw new Error(pwErr.message);
    }

    const { error: linkErr } = await admin
      .from('deal_founders')
      .upsert({ deal_id: dealId, user_id: user.id, email }, { onConflict: 'deal_id,user_id' });
    if (linkErr) throw new Error(linkErr.message);

    return NextResponse.json({ ok: true, email, password, newLogin: isNew });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unknown error' }, { status: 500 });
  }
}

// Take a founder's access to a deal away. If that was their last deal, the
// login itself is deleted.
export async function DELETE(req: Request) {
  if (!(await requireAdmin())) return deny();
  try {
    const { dealId, userId } = await req.json();
    if (!UUID.test(String(dealId || '')) || !UUID.test(String(userId || ''))) {
      return NextResponse.json({ error: 'dealId and userId are required' }, { status: 400 });
    }
    const admin = createAdminClient();

    const { data: row } = await admin
      .from('deal_founders')
      .select('email')
      .eq('deal_id', dealId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!row) return NextResponse.json({ error: 'Founder not found on this deal' }, { status: 404 });

    const { error: delErr } = await admin.from('deal_founders').delete().eq('deal_id', dealId).eq('user_id', userId);
    if (delErr) throw new Error(delErr.message);

    const { count } = await admin.from('deal_founders').select('id', { count: 'exact', head: true }).eq('user_id', userId);
    let loginRemoved = false;
    if ((count ?? 0) === 0 && !isAdminEmail(row.email)) {
      const { data: allowedRow } = await admin.from('allowed_emails').select('role').eq('email', row.email).maybeSingle();
      if (allowedRow?.role === 'founder') {
        await admin.auth.admin.deleteUser(userId);
        await admin.from('allowed_emails').delete().eq('email', row.email).eq('role', 'founder');
        loginRemoved = true;
      }
    }
    return NextResponse.json({ ok: true, loginRemoved });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unknown error' }, { status: 500 });
  }
}
