'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useSamhita } from '@/lib/store';
import { api, ApiFailure, getToken, storeAuth } from '@/lib/api';
import { Icon } from '@/components/icons';
import { Avatar, Toasts } from '@/components/Shell';
import { GradientCanvas } from '@/components/GradientCanvas';
import { useLiquidGlassPointer } from '@/lib/useLiquidGlassPointer';
import { Role, USERS } from '@/lib/demo';

type ServerInvite = { email: string; role: string; expires_at: string };

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const rootRef = useLiquidGlassPointer<HTMLDivElement>();
  const { state, user, ready, acceptInvite, addMember, login, logout } = useSamhita();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [serverInv, setServerInv] = useState<ServerInvite | null>(null);
  const [peekState, setPeekState] = useState<'idle' | 'loading' | 'invalid' | 'ok'>('idle');
  const [signupName, setSignupName] = useState('');
  const [signupPassword, setSignupPassword] = useState('');

  const localInv = state.invitations.find((i) => i.token === token);
  const isBackendToken = !localInv && !token.startsWith('inv-');

  useEffect(() => {
    if (localInv || !isBackendToken) return;
    let alive = true;
    setPeekState('loading');
    api<ServerInvite>(`/invitations/${encodeURIComponent(token)}`, { silent: true })
      .then((res) => {
        if (!alive) return;
        if (res && res.email) {
          setServerInv(res);
          setPeekState('ok');
        } else {
          setPeekState('invalid');
        }
      })
      .catch(() => { if (alive) setPeekState('invalid'); });
    return () => { alive = false; };
  }, [token, localInv, isBackendToken]);

  const email = localInv ? localInv.email : serverInv?.email || '';
  const role = localInv ? localInv.role : serverInv?.role || 'invited_reviewer';
  const expiresAt = localInv ? localInv.expiresAt : serverInv ? Date.parse(serverInv.expires_at) : 0;
  const expired = localInv ? Date.now() > localInv.expiresAt : serverInv ? Date.now() > expiresAt : false;
  const used = localInv ? !!localInv.usedAt : false;
  const exists = Boolean(localInv || serverInv);
  const loading = isBackendToken && peekState !== 'ok' && peekState !== 'invalid';
  const roleLabel = role === 'invited_reviewer' ? 'Invited reviewer' : role === 'editor' ? 'Editor' : role;

  const accept = async () => {
    setBusy(true);
    setMsg(null);
    try {
      if (localInv) {
        await new Promise((r) => setTimeout(r, 250));
        const res = acceptInvite(token);
        if (res.ok) {
          setMsg({ ok: true, text: `Invitation accepted. You now have access to ${res.matterId}. Redirecting to the matter…` });
          setTimeout(() => router.replace(`/matter/${res.matterId}`), 900);
        } else {
          setMsg({ ok: false, text: res.error || 'This invitation could not be accepted.' });
        }
      } else {
        const accessToken = getToken();
        const res = await api<{ ok: boolean; matter_id: string; role: string; user?: unknown; access_token?: string }>(
          `/invitations/${encodeURIComponent(token)}/accept`,
          {
            body: accessToken ? { access_token: accessToken } : { name: signupName.trim(), password: signupPassword },
          },
        );
        if (res.access_token && res.user) storeAuth(res.access_token, res.user);
        if (!accessToken && signupPassword) {
          // Establish the browser session for a brand-new account created from this invitation.
          await login(email, signupPassword);
        }
        addMember(res.matter_id, user?.id || 'A-REVIEWER', (res.role as Role) || 'invited_reviewer');
        setMsg({ ok: true, text: `Invitation accepted. You now have ${roleLabel.toLowerCase()} access. Redirecting…` });
        setTimeout(() => router.replace(`/matter/${res.matter_id}`), 900);
      }
    } catch (err) {
      const f = err as ApiFailure;
      setMsg({ ok: false, text: f.message || 'This invitation could not be accepted.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={rootRef} className="lg-shell flex min-h-screen items-center justify-center px-4 py-10 text-ink">
      <GradientCanvas mono />
      <div className="lg-tint" aria-hidden="true" />
      <div className="relative z-10 w-full max-w-[480px]">
        <Link href="/login" className="mb-5 inline-flex items-center gap-2 text-[12px] text-ink-faint hover:text-ink">
          <span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-md bg-black p-0.5 ring-1 ring-white/15"><img src="/samhita-emblem.png" alt="" className="h-full w-full object-contain" /></span>
          <span className="display text-[17px] text-ink">Samhita</span> · invitation
        </Link>
        <div className="card rounded-2xl p-6 sm:p-7">
          {loading ? (
            <>
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white/[0.06] text-ink-soft"><Icon.Spinner size={22} /></div>
              <h1 className="display mt-4 text-[28px] leading-tight">Checking this invitation…</h1>
              <p className="mt-2 text-[13px] leading-relaxed text-ink-faint">Validating the single-use link with the server. It only takes a moment.</p>
            </>
          ) : !exists ? (
            <>
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-seal/10 text-seal"><Icon.Alert size={22} /></div>
              <h1 className="display mt-4 text-[28px] leading-tight">This link is not valid</h1>
              <p className="mt-2 text-[13px] leading-relaxed text-ink-faint">
                No invitation matches this token. Invitation links are single-use and expire; ask the partner who invited you for a fresh link.
                The server answers the same way for unknown, expired, revoked and already-used tokens so private matters are not revealed.
              </p>
              <Link href="/login" className="btn btn-primary mt-5">Go to sign in</Link>
            </>
          ) : used ? (
            <>
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-ink/5 text-ink-soft"><Icon.Stop size={20} /></div>
              <h1 className="display mt-4 text-[28px] leading-tight">This invitation was already used</h1>
              <p className="mt-2 text-[13px] leading-relaxed text-ink-faint">
                Invitation links work only once. This link was accepted on {new Date(localInv!.usedAt!).toLocaleString()} and cannot be reused — even by the same account.
              </p>
              {user ? <Link href="/app" className="btn btn-primary mt-5">Open my matters</Link> : <Link href="/login" className="btn btn-primary mt-5">Sign in</Link>}
            </>
          ) : expired ? (
            <>
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-ochre/15 text-ochre"><Icon.Clock size={22} /></div>
              <h1 className="display mt-4 text-[28px] leading-tight">This invitation has expired</h1>
              <p className="mt-2 text-[13px] leading-relaxed text-ink-faint">
                The link for <strong>{email}</strong> expired on {new Date(expiresAt).toLocaleString()}. Invitations are time-limited; ask a partner for a fresh link.
              </p>
              <Link href="/login" className="btn btn-primary mt-5">Go to sign in</Link>
            </>
          ) : (
            <>
              <div className="eyebrow">Single-use invitation</div>
              <h1 className="display mt-1.5 text-[30px] leading-tight">You are invited to review</h1>
              <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.05] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold">Exclusive workspace invitation</span>
                  <span className="chip chip-cobalt">{roleLabel}</span>
                </div>
                <div className="mt-1 text-[12px] text-ink-soft">Invited email: <strong>{email}</strong></div>
                <div className="text-[12px] text-ink-faint">
                  {localInv ? `Created by ${USERS.find((u) => u.id === localInv.createdBy)?.name || localInv.createdBy} · ` : 'Verified by server · '}
                  expires {new Date(expiresAt).toLocaleString()}
                </div>
              </div>

              {!ready ? (
                <div className="mt-4 flex items-center gap-2 text-[12.5px] text-ink-faint"><Icon.Spinner size={14} /> Restoring session…</div>
              ) : !user ? (
                <>
                  <p className="mt-4 text-[13px] leading-relaxed text-ink-soft">Sign in with the invited account to accept. Quick sign-in as <strong>{USERS.find((u) => u.email.toLowerCase() === email.toLowerCase())?.name || email}</strong>:</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {USERS.filter((u) => u.email.toLowerCase() === email.toLowerCase()).map((u) => (
                      <button key={u.id} className="btn btn-primary" onClick={async () => { setBusy(true); await login(u.username, u.password); setBusy(false); }}>
                        <Avatar name={u.name} size={18} tone="paper" /> Sign in as {u.name}
                      </button>
                    ))}
                    <Link href="/login" className="btn">Choose another account</Link>
                  </div>
                  {!localInv && (
                    <div className="mt-5 border-t hairline pt-4">
                      <div className="text-[12px] font-semibold text-ink-soft">New to Samhita? Create your account from this invitation</div>
                      <div className="mt-2 grid gap-2">
                        <input className="input" placeholder="Full name" value={signupName} onChange={(e) => setSignupName(e.target.value)} aria-label="Full name" />
                        <input className="input" type="password" placeholder="Create a password (8+ characters)" value={signupPassword} onChange={(e) => setSignupPassword(e.target.value)} aria-label="Password" />
                        <button
                          className="btn btn-primary"
                          disabled={busy || signupName.trim().length < 2 || signupPassword.length < 8}
                          onClick={() => void accept()}
                        >
                          {busy ? <Icon.Spinner size={14} /> : <Icon.Check size={14} />} Accept &amp; create account
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  {email.toLowerCase() !== user.email.toLowerCase() ? (
                    <div className="mt-4 rounded-lg border border-seal/30 bg-seal/[0.05] px-3.5 py-3 text-[12.5px] leading-relaxed text-seal" role="alert">
                      <strong>Wrong account.</strong> This invitation was issued to <strong>{email}</strong>, but you are signed in as {user.name} ({user.email}). Sign out and sign in with the invited account.
                      <div className="mt-2">
                        <button className="btn btn-sm btn-danger" onClick={() => { logout(); router.replace('/login'); }}>Sign out</button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="mt-4 text-[13px] leading-relaxed text-ink-soft">
                        Signed in as <strong>{user.name}</strong>. Accepting adds you to this matter with the role above. The link is spent the moment it is accepted and cannot be used again.
                      </p>
                      <button className="btn btn-primary mt-4 w-full !h-10" onClick={() => void accept()} disabled={busy}>
                        {busy ? <Icon.Spinner size={15} /> : <Icon.Check size={15} />} Accept invitation
                      </button>
                    </>
                  )}
                </>
              )}
            </>
          )}

          {msg && (
            <div className={`mt-4 rounded-lg px-3.5 py-2.5 text-[12.5px] leading-snug ${msg.ok ? 'bg-moss/10 text-moss' : 'bg-seal/10 text-seal'}`} role="status">{msg.text}</div>
          )}

          <div className="mt-5 border-t hairline pt-3 text-[11px] leading-relaxed text-ink-faint">
            Invitation links are stored as hashes on the backend, expire after the chosen window, and work only once. When an email provider is configured in Admin → API services, the same exclusive link is delivered by email.
          </div>
        </div>
        <Toasts />
      </div>
    </div>
  );
}
