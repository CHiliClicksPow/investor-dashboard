import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

const PUBLIC_PATHS = ['/login', '/reset-password'];

// Must match the account marked role = 'admin' in the database (allowed_emails).
const ADMIN_EMAIL = 'investment@pitchourway.com';

// The only places a founder login may open. Everything else is for the admin.
const FOUNDER_PAGES = ['/founder'];
const FOUNDER_APIS = ['/api/outreach/sync', '/api/founder/discover', '/api/founder/confirm'];

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request: { headers: request.headers } });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return request.cookies.get(name)?.value;
        },
        set(name: string, value: string, options: CookieOptions) {
          response.cookies.set({ name, value, ...options });
        },
        remove(name: string, options: CookieOptions) {
          response.cookies.set({ name, value: '', ...options });
        },
      },
    }
  );

  const { data: { user } } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path.startsWith(p));
  const isApi = path.startsWith('/api/');

  if (!user && !isPublic) {
    if (isApi) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
    return NextResponse.redirect(new URL('/login', request.url));
  }

  // Signed in, but not the admin: a founder. Keep them on their own dashboard.
  if (user && (user.email || '').toLowerCase() !== ADMIN_EMAIL && !isPublic) {
    const allowed = isApi
      ? FOUNDER_APIS.some((p) => path === p)
      : FOUNDER_PAGES.some((p) => path === p || path.startsWith(p + '/'));
    if (!allowed) {
      if (isApi) return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
      return NextResponse.redirect(new URL('/founder', request.url));
    }
  }

  return response;
}

export const config = {
  // Image files in /public (the logo etc.) must load on the login page and for founders too.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|gif|webp|ico)$).*)'],
};
