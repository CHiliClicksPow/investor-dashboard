'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

// Top bar for founders: logo and Sign out only. No links into the admin side.
export default function FounderNav() {
  const router = useRouter();
  const supabase = createClient();
  const [isAdmin, setIsAdmin] = useState(false);

  // The admin can open a founder page to preview it; give them a way back.
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      setIsAdmin((data.user?.email || '').toLowerCase() === 'investment@pitchourway.com');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function signOut() {
    await supabase.auth.signOut();
    router.push('/login');
  }

  return (
    <div style={styles.bar}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
        <img src="/logo.png" alt="Pitch Our Way" style={{ height: 26, width: 'auto' }} />
        {isAdmin && (
          <Link href="/deals" style={{ color: '#4F3FE0', fontSize: 13, fontWeight: 600, textDecoration: 'none' }}>
            ← Back to deals (admin preview)
          </Link>
        )}
      </div>
      <button onClick={signOut} style={styles.signOut}>Sign out</button>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  bar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '18px 32px',
    background: '#FFFFFF',
    borderBottom: '1px solid #ECEBF5',
    fontFamily: "'DM Sans', system-ui, sans-serif",
  },
  signOut: {
    background: '#23223A',
    border: 'none',
    color: '#fff',
    borderRadius: 8,
    padding: '9px 18px',
    fontSize: 12.5,
    fontWeight: 700,
    fontFamily: "'Sora', system-ui, sans-serif",
    cursor: 'pointer',
  },
};
