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
        <img src="/logo.png" alt="Pitch Our Way" style={{ height: 40, width: 'auto' }} />
        {isAdmin && (
          <Link href="/deals" style={{ color: '#1380f0', fontSize: 13, fontWeight: 600, textDecoration: 'none' }}>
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
    padding: '12px 32px',
    position: 'sticky',
    top: 0,
    zIndex: 50,
    background: '#FFFFFF',
    borderBottom: '1px solid #e4ecf5',
    fontFamily: "Inter, system-ui, sans-serif",
  },
  signOut: {
    background: '#1380f0',
    border: 'none',
    color: '#fff',
    borderRadius: 8,
    padding: '11px 20px',
    fontSize: 14,
    fontWeight: 600,
    fontFamily: "Inter, system-ui, sans-serif",
    cursor: 'pointer',
  },
};
