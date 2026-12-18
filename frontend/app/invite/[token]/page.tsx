'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useSamhita } from '@/lib/store';
import { Icon } from '@/components/icons';
import { Avatar, Toasts } from '@/components/Shell';
import { USERS } from '@/lib/demo';

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const { state, user, ready, acceptInvite, login, logout } = useSamhita();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const inv = state.invitations.find((i) => i.token === token);
  const matter = inv ? state.team && inv.matterId : null;
  void matter;

  const expired = inv ? Date.now() > inv.expiresAt : false;
  const used = inv ? !!inv.usedAt : false;

  useEffect(() => {
    if (ready && user && inv && !inv.usedAt && !expired && inv.email === user.email.toLowerCase()) {
      // Don't auto-accept: let the user see the terms and press Accept. Keeps single-use explicit.
    }
  }, [ready, user, inv, expired]);

  const accept = () => {
    setBusy(true);
    setTimeout(() => {
      const res = acceptInvite(token);
      setBusy(false);
      if (res.ok) {
        setMsg({ ok: true, text: `Invitation accepted. You now have access to ${res.matterId}. Redirecting to the matter…` });
        setTimeout(() => router.replace(`/matter/${res.matterId}`), 900);
      } else {
        setMsg({ ok: false, text: res.error || 'This invitation could not be accepted.' });
      }
    }, 350);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-paper px-4 py-10">
      <div className="w-full max-w-[480px]">
        <Link href="/login" className="mb-5 inline-flex items-center gap-2 text-[12px] text-ink-faint hover:text-ink">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-cobalt text-white"><Icon.Scale size={14} /></span>
          <span className="display text-[17px] text-ink">Samhita</span> · invitation
        </Link>
        <div className="card rounded-2xl p-6 sm:p-7">
          {!inv ? (
            <>
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-seal/10 text-seal"><Icon.Alert size={22} /></div>
              <h1 className="display mt-4 text-[28px] leading-tight">This link is not valid</h1>
              <p className="mt-2 text-[13px] leading-relaxed text-ink-faint">
                No invitation matches this token. Invitation links are single-use and expire; ask the partner who invited you for a fresh link.
                The server answers the same way for unknown and revoked tokens so private matters are not revealed.
              </p>
              <Link href="/login" className="btn btn-primary mt-5">Go to sign in</Link>
            </>
          ) : used ? (
            <>
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-ink/5 text-ink-soft"><Icon.Stop size={20} /></div>
              <h1 className="display mt-4 text-[28px] leading-tight">This invitation was already used</h1>
              <p className="mt-2 text-[13px] leading-relaxed text-ink-faint">
                Invitation links work only once. This link was accepted on {new Date(inv.usedAt!).toLocaleString()} and cannot be reused — even by the same account.
              </p>
              {user ? <Link href="/app" className="btn btn-primary mt-5">Open my matters</Link> : <Link href="/login" className="btn btn-primary mt-5">Sign in</Link>}
            </>
          ) : expired ? (
            <>
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-ochre/15 text-ochre"><Icon.Clock size={22} /></div>
              <h1 className="display mt-4 text-[28px] leading-tight">This invitation has expired</h1>
              <p className="mt-2 text-[13px] leading-relaxed text-ink-faint">
                The link for <strong>{inv.email}</strong> expired on {new Date(inv.expiresAt).toLocaleString()}. Invitations are time-limited; ask a partner for a fresh link.
              </p>
              <Link href="/login" className="btn btn-primary mt-5">Go to sign in</Link>
            </>
          ) : (
            <>
              <div className="eyebrow">Single-use invitation</div>
              <h1 className="display mt-1.5 text-[30px] leading-tight">You are invited to review</h1>
              <div className="mt-4 rounded-xl border hairline bg-paper/60 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold">Matter <span className="mono">{inv.matterId}</span></span>
                  <span className="chip chip-cobalt">{inv.role === 'invited_reviewer' ? 'Invited reviewer' : inv.role}</span>
                </div>
                <div className="mt-1 text-[12px] text-ink-soft">Invited email: <strong>{inv.email}</strong></div>
                <div className="text-[12px] text-ink-faint">Created by {USERS.find((u) => u.id === inv.createdBy)?.name || inv.createdBy} · expires {new Date(inv.expiresAt).toLocaleString()}</div>
              </div>

              {!user ? (
                <>
                  <p className="mt-4 text-[13px] leading-relaxed text-ink-soft">Sign in with the invited account to accept. Quick sign-in as <strong>{USERS.find((u) => u.email.toLowerCase() === inv.email.toLowerCase())?.name || inv.email}</strong>:</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {USERS.filter((u) => u.email.toLowerCase() === inv.email.toLowerCase()).map((u) => (
                      <button key={u.id} className="btn btn-primary" onClick={async () => { setBusy(true); await login(u.id); setBusy(false); }}>
                        <Avatar name={u.name} size={18} tone="paper" /> Sign in as {u.name}
                      </button>
                    ))}
                    <Link href="/login" className="btn">Choose another account</Link>
                  </div>
                </>
              ) : (
                <>
                  {inv.email !== user.email.toLowerCase() ? (
                    <div className="mt-4 rounded-lg border border-seal/30 bg-seal/[0.05] px-3.5 py-3 text-[12.5px] leading-relaxed text-seal" role="alert">
                      <strong>Wrong account.</strong> This invitation was issued to <strong>{inv.email}</strong>, but you are signed in as {user.name} ({user.email}). Sign out and sign in with the invited account.
                      <div className="mt-2">
                        <button className="btn btn-sm btn-danger" onClick={() => { logout(); router.replace('/login'); }}>Sign out</button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="mt-4 text-[13px] leading-relaxed text-ink-soft">
                        Signed in as <strong>{user.name}</strong>. Accepting adds you to this matter with the role above. The link is spent the moment it is accepted and cannot be used again.
                      </p>
                      <button className="btn btn-primary mt-4 w-full !h-10" onClick={accept} disabled={busy}>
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
            Invitation links are stored as hashes on the backend, expire after the chosen window, and work only once. No email is sent in this local prototype.
          </div>
        </div>
        <Toasts />
      </div>
    </div>
  );
}
