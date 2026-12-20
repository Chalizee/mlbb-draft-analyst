'use client';

import ChalizeMark, { Glyph } from './ChalizeMark';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import {
  isPrivateWorkspaceEnabled,
  isSupabaseConfigured,
} from '@/lib/supabase/config';

const navItems = [
  { href: '/', label: 'Overview', icon: 'overview' },
  { href: '/scouting', label: 'Scouting', icon: 'scout' },
  { href: '/scrims', label: 'Scrims', icon: 'scrims' },
  { href: '/staff', label: 'Staff Room', icon: 'team' },
] as const;

export default function Sidebar() {
  const pathname = usePathname();
  const [account, setAccount] = useState<{
    email: string;
    role: string;
  } | null>(null);

  useEffect(() => {
    const supabase = createClient();
    if (!supabase) return;

    let cancelled = false;

    void supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user || cancelled) return;

      const { data: membership } = await supabase
        .from('workspace_members')
        .select('role')
        .limit(1)
        .maybeSingle();

      if (cancelled) return;
      setAccount({
        email: data.user.email ?? 'Private device',
        role: membership?.role ?? 'pending',
      });
    });

    return () => {
      cancelled = true;
    };
  }, []);

  async function signOut() {
    const supabase = createClient();
    if (!supabase) return;
    await supabase.auth.signOut();
    window.location.assign(isPrivateWorkspaceEnabled ? '/scrims' : '/login');
  }

  return (
    <>
      <aside className="app-sidebar">
        <Link href="/" className="brand-block" aria-label="Chalize Scouting home">
          <span><ChalizeMark /></span>
          <div>
            <strong>CHALIZE</strong>
            <small>SRG ACADEMY</small>
          </div>
        </Link>

        <nav aria-label="Primary navigation">
          <p>WORKSPACE</p>
          {navItems.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={active ? 'nav-link active' : 'nav-link'}
              >
                <span><Glyph name={item.icon} size={19} /></span>
                <strong>{item.label}</strong>
              </Link>
            );
          })}
        </nav>

        {isSupabaseConfigured ? (
          <div className="sidebar-foot account-foot">
            <span>
              <i />{' '}
              {isPrivateWorkspaceEnabled
                ? 'PRIVATE WORKSPACE'
                : 'SECURE WORKSPACE'}
            </span>
            <strong>
              {account?.email ??
                (isPrivateWorkspaceEnabled
                  ? 'Checking device…'
                  : 'Loading account…')}
            </strong>
            <p>{account?.role ?? 'checking access'}</p>
            <button type="button" onClick={signOut}>
              {isPrivateWorkspaceEnabled ? 'Disconnect device' : 'Sign out'}
            </button>
          </div>
        ) : (
          <div className="sidebar-foot">
            <span><i /> LOCAL MODE</span>
            <p>Your scouting files stay on this device.</p>
          </div>
        )}
      </aside>

      <header className="mobile-header">
        <Link href="/" className="mobile-brand">
          <span><ChalizeMark /></span>
          <strong>CHALIZE</strong>
        </Link>
        <nav aria-label="Mobile navigation">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={pathname === item.href ? 'page' : undefined}
              className={pathname === item.href ? 'active' : ''}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </header>
    </>
  );
}
