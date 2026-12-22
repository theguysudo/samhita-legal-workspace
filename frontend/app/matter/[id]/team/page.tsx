'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { useSamhita } from '@/lib/store';
import { MatterHeader, MatterShell } from '@/components/MatterTabs';
import { Avatar, Chip } from '@/components/Shell';
import { Icon } from '@/components/icons';
import { ROLE_MATRIX, Role, USERS } from '@/lib/demo';
import { api, ApiFailure, getToken } from '@/lib/api';

const ROLE_LABEL: Record<Role, string> = { partner: 'Partner', editor: 'Editor', invited_reviewer: 'Invited reviewer' };
const ROLE_TONE: Record<Role, 'dark' | 'cobalt' | 'ochre'> = { partner: 'dark', editor: 'cobalt', invited_reviewer: 'ochre' };

export default function TeamPage() {
  const { id: matterId } = useParams<{ id: string }>();
  const { state, user, roleIn, isMember, removeMember, setMemberRole, createInvite, acceptInvite, toast, getMatter, addMember, backendOnline } = useSamhita();
  const matter = getMatter(matterId);
  const myRole = roleIn(matterId);
  const isPartner = myRole === 'partner';
  const members = state.team.filter((t) => t.matter_id === matterId);
  const invites = state.invitations.filter((i) => i.matterId === matterId);

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('invited_reviewer');
  const [ttl, setTtl] = useState(24);
  const [lastLink, setLastLink] = useState<{ url: string; expiresAt: number; email: string; delivery?: { sent: boolean; status?: string; provider?: string; message?: string } | null } | null>(null);
  const [serverInvites, setServerInvites] = useState<{ id: string; email: string; role: string; expires_at: string; status: string }[]>([]);
  const [acceptToken, setAcceptToken] = useState('');
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [acceptMsg, setAcceptMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!isPartner || !getToken()) return;
    let alive = true;
    api<{ invitations?: { id: string; email: string; role: string; expires_at: string; status: string }[] }>(`/matters/${matterId}/invitations`, { silent: true })
      .then((res) => { if (alive && Array.isArray(res.invitations)) setServerInvites(res.invitations); })
      .catch(() => { /* history stays local offline */ });
    return () => { alive = false; };
  }, [matterId, isPartner]);

  if (!matter || !isMember(matterId) || !user) return null;


  const makeInvite = async () => {
    setInviteError(null);
    setLastLink(null);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
      setInviteError('Enter a valid email address for the invitee.');
      return;
    }
    if (!isPartner) {
      setInviteError('Only a partner can create invitations.');
      return;
    }
    const inviteRole = role === 'partner' ? 'editor' : role;
    if (getToken() && backendOnline !== false) {
      try {
        const res = await api<{
          id: string; token: string; invite_url?: string; expires_at: string; email: string; role: string;
          email_delivery?: { sent: boolean; status?: string; provider?: string; message?: string };
        }>(`/matters/${matterId}/invitations`, {
          body: { email: email.trim().toLowerCase(), role: inviteRole, ttl_hours: ttl },
        });
        const url = res.invite_url && /^https?:\/\//.test(res.invite_url) ? res.invite_url : `${window.location.origin}/invite/${res.token}`;
        setLastLink({ url, expiresAt: Date.parse(res.expires_at), email: res.email || email.trim().toLowerCase(), delivery: res.email_delivery || null });
        setServerInvites((prev) => [{ id: res.id, email: res.email || email.trim().toLowerCase(), role: res.role || inviteRole, expires_at: res.expires_at, status: 'pending' }, ...prev]);
        toast({
          tone: res.email_delivery?.sent ? 'ok' : 'warn',
          title: res.email_delivery?.sent ? 'Invitation emailed' : 'Invitation created — email not sent',
          body: res.email_delivery?.sent
            ? `Single-use link emailed to ${res.email || email} via ${res.email_delivery.provider || 'configured provider'}.`
            : (res.email_delivery?.message || 'Email delivery is not configured. Copy the exclusive link below.'),
        });
        return;
      } catch (err) {
        const f = err as ApiFailure;
        if (!f.offline) {
          setInviteError(f.message || 'Could not create the invitation on the server.');
          return;
        }
        // Backend unreachable: fall through to the local demo invitation below.
      }
    }
    const inv = createInvite(matterId, email, inviteRole, ttl);
    if (!inv) {
      setInviteError('Only a partner with current access to this matter can invite.');
      return;
    }
    setLastLink({ url: `${window.location.origin}/invite/${inv.token}`, expiresAt: inv.expiresAt, email: inv.email, delivery: null });
    toast({ tone: 'ok', title: 'Invitation created offline', body: `Single-use link for ${inv.email}, expires in ${ttl}h. Start the backend to send it by email.` });
  };

  const useDirect = (token: string) => {
    setAcceptToken(token);
    const res = acceptInvite(token);
    setAcceptMsg({ ok: res.ok, text: res.ok ? `Invitation accepted. You now have ${state.invitations.find((i) => i.token === token)?.role.replace('_', ' ')} access to ${matter.name}.` : res.error || 'Could not accept invitation.' });
  };

  const runAccept = () => {
    const res = acceptInvite(acceptToken.trim());
    setAcceptMsg({ ok: res.ok, text: res.ok ? `Invitation accepted. Access granted to ${matter.name}. The link is now spent.` : res.error || 'Could not accept invitation.' });
  };

  return (
    <MatterShell matterId={matterId}>
      <MatterHeader matterId={matterId} title="Team & access" subtitle="Who can read, edit, review, approve and merge in this matter. Only a partner may change roles, remove members or invite." />

      {!isPartner && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-ochre/30 bg-ochre/[0.07] px-3.5 py-2.5 text-[12.5px] text-[#d7d7d7]">
          <Icon.Eye size={14} /> You are viewing the team as {ROLE_LABEL[myRole!]}. Role changes, removal and invitations are partner-only and disabled here.
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <section className="card rounded-xl p-5">
            <div className="flex items-center justify-between">
              <div>
                <div className="eyebrow">Member access · {matter.id}</div>
                <h3 className="display mt-1 text-[22px]">People in this matter</h3>
              </div>
              <Chip tone="neutral">{members.filter((m) => m.status === 'Active').length} active</Chip>
            </div>
            <div className="mt-4 space-y-2.5">
              {members.map((m) => {
                const u = USERS.find((x) => x.id === m.user_id);
                if (!u) return null;
                const active = m.status === 'Active';
                return (
                  <div key={m.user_id} className={`flex flex-wrap items-center gap-3 rounded-lg border hairline p-3 ${active ? 'bg-paper/60' : 'bg-ink/[0.03] opacity-70'}`}>
                    <Avatar name={u.name} size={36} tone={m.role === 'partner' ? 'ink' : m.role === 'invited_reviewer' ? 'ochre' : 'cobalt'} />
                    <div className="min-w-[160px] flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold">
                        {u.name}
                        {u.id === user.id && <span className="text-[10.5px] font-normal text-ink-faint">(you)</span>}
                        {!active && <Chip tone="seal">Access removed</Chip>}
                        {u.id === 'A-REVIEWER' && active && <span className="text-[10.5px] font-normal text-ink-faint">invited via single-use link</span>}
                      </div>
                      <div className="text-[11.5px] text-ink-faint">{u.email} · {u.firm} · added {m.added}</div>
                    </div>
                    {isPartner && active && u.id !== user.id ? (
                      <div className="flex items-center gap-1.5">
                        <select
                          className="input !h-8 !w-auto !py-0 text-[12px]"
                          value={m.role}
                          onChange={(e) => {
                            setMemberRole(matterId, m.user_id, e.target.value as Role);
                            toast({ tone: 'ok', title: 'Role updated', body: `${u.name} is now ${ROLE_LABEL[e.target.value as Role]}. Open tabs pick this up on their next request.` });
                          }}
                          aria-label={`Role for ${u.name}`}
                        >
                          <option value="partner">Partner</option>
                          <option value="editor">Editor</option>
                          <option value="invited_reviewer">Invited reviewer</option>
                        </select>
                        {confirmRemove === m.user_id ? (
                          <>
                            <button className="btn btn-sm btn-danger" onClick={() => { removeMember(matterId, m.user_id); setConfirmRemove(null); toast({ tone: 'warn', title: 'Access removed', body: `${u.name} can no longer read, edit or subscribe to this matter. Unsent offline edits will be rejected on reconnect.` }); }}>
                              Confirm remove
                            </button>
                            <button className="btn btn-sm" onClick={() => setConfirmRemove(null)}>Cancel</button>
                          </>
                        ) : (
                          <button className="btn btn-sm btn-danger" onClick={() => setConfirmRemove(m.user_id)} title="Remove from matter"><Icon.Trash size={12} /> Remove</button>
                        )}
                      </div>
                    ) : (
                      <Chip tone={ROLE_TONE[m.role]}>{ROLE_LABEL[m.role]}</Chip>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="mt-4 border-t hairline pt-3 text-[12px] leading-relaxed text-ink-faint">
              <strong className="text-ink-soft">Limit:</strong> removing access blocks new reads, writes, live subscriptions and search immediately — including
              from open tabs and reconnects. It cannot erase a file the person already downloaded.
            </p>
          </section>

          <section className="card rounded-xl p-5">
            <div className="eyebrow">Role matrix</div>
            <h3 className="display mt-1 text-[22px]">What each role may do</h3>
            <div className="mt-4 overflow-x-auto thin-scroll">
              <table className="w-full min-w-[520px] border-collapse text-left text-[12.5px]">
                <thead>
                  <tr className="border-b hairline text-[10.5px] uppercase tracking-[0.1em] text-ink-faint">
                    <th className="py-2 pr-3 font-semibold">Capability</th>
                    <th className="px-3 py-2 text-center font-semibold">Partner</th>
                    <th className="px-3 py-2 text-center font-semibold">Editor</th>
                    <th className="px-3 py-2 text-center font-semibold">Invited reviewer</th>
                  </tr>
                </thead>
                <tbody>
                  {ROLE_MATRIX.map((r) => (
                    <tr key={r.capability} className="border-b border-ink/[0.07] last:border-0">
                      <td className="py-2.5 pr-3 text-ink-soft">{r.capability}</td>
                      {[r.partner, r.editor, r.invited_reviewer].map((v, i) => (
                        <td key={i} className="px-3 py-2.5 text-center">
                          {v ? <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-moss/10 text-moss"><Icon.Check size={12} /></span> : <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-ink/5 text-ink-faint"><Icon.X size={11} /></span>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-[11.5px] leading-relaxed text-ink-faint">
              Roles are per matter. A firm partner is not automatically a partner in another firm’s matter; server checks require both firm membership and a matter membership row.
            </p>
          </section>
        </div>

        <div className="space-y-5">
          <section className="card rounded-xl p-5">
            <div className="eyebrow">Invite a lawyer</div>
            <h3 className="display mt-1 text-[22px]">Single-use, expiring link</h3>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-faint">
              Sent by email through the provider configured in Admin → API services (Brevo or Resend). The exclusive link is always shown here too. It works once, expires, and only the invited email can accept it.
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-[11.5px] font-semibold text-ink-soft" htmlFor="inv-email">Email</label>
                <input id="inv-email" className="input" placeholder="name@firm.example" value={email} onChange={(e) => setEmail(e.target.value)} disabled={!isPartner} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-[11.5px] font-semibold text-ink-soft" htmlFor="inv-role">Role</label>
                  <select id="inv-role" className="input" value={role} onChange={(e) => setRole(e.target.value as Role)} disabled={!isPartner}>
                    <option value="invited_reviewer">Invited reviewer</option>
                    <option value="editor">Editor</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-semibold text-ink-soft" htmlFor="inv-ttl">Expires in</label>
                  <select id="inv-ttl" className="input" value={ttl} onChange={(e) => setTtl(Number(e.target.value))} disabled={!isPartner}>
                    <option value={1}>1 hour</option>
                    <option value={24}>24 hours</option>
                    <option value={72}>3 days</option>
                    <option value={168}>7 days</option>
                  </select>
                </div>
              </div>
              <button className="btn btn-primary w-full" onClick={makeInvite} disabled={!isPartner}>
                <Icon.Link size={14} /> Create invitation link
              </button>
              {inviteError && <div className="text-[12px] text-seal" role="alert">{inviteError}</div>}
              {lastLink && (
                <div className="fade-up rounded-lg border border-moss/30 bg-moss/[0.05] p-3">
                  <div className="text-[11.5px] font-semibold text-moss">Link ready for {lastLink.email} · expires {new Date(lastLink.expiresAt).toLocaleString()}</div>
                  <div className={`mt-2 flex items-start gap-2 rounded-md border px-2.5 py-2 text-[11px] leading-snug ${lastLink.delivery?.sent ? 'border-moss/30 bg-moss/10 text-[#d0d0d0]' : 'border-ochre/30 bg-ochre/[0.07] text-[#d7d7d7]'}`}>
                    {lastLink.delivery?.sent ? <Icon.Check size={12} className="mt-0.5 shrink-0" /> : <Icon.Info size={12} className="mt-0.5 shrink-0" />}
                    <span>
                      {lastLink.delivery?.sent
                        ? `Email sent to ${lastLink.email} via ${lastLink.delivery.provider || 'configured provider'}.`
                        : `Email not sent${lastLink.delivery?.message ? ` — ${lastLink.delivery.message}` : ''}. Configure Brevo or Resend in Admin → API services, or copy the link below.`}
                    </span>
                  </div>
                  <div className="mono mt-1.5 break-all rounded bg-white/[0.06] px-2 py-1.5 text-[11px] text-ink-soft">{lastLink.url}</div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button
                      className="btn btn-sm"
                      onClick={() => {
                        navigator.clipboard?.writeText(lastLink.url).catch(() => {});
                        toast({ tone: 'ok', title: 'Link copied', body: 'Sign in as the invited account, then paste it on the invite page.' });
                      }}
                    >
                      Copy link
                    </button>
                    <a className="btn btn-sm" href={lastLink.url} target="_blank" rel="noreferrer">Open link</a>
                  </div>
                </div>
              )}
            </div>
          </section>

          <section className="card rounded-xl p-5">
            <div className="eyebrow">Invitation history</div>
            <div className="mt-3 space-y-2">
              {invites.length === 0 && serverInvites.length === 0 && <div className="text-[12.5px] text-ink-faint">No invitations yet for this matter.</div>}
              {serverInvites.map((i) => {
                const status = i.status === 'pending' ? 'Active' : i.status === 'used' ? 'Used' : i.status === 'revoked' ? 'Revoked' : 'Expired';
                return (
                  <div key={i.id} className="flex items-center justify-between gap-2 rounded-lg border hairline bg-paper/60 px-3 py-2.5 text-[12px]">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{i.email}</div>
                      <div className="text-[11px] text-ink-faint">{i.role === 'invited_reviewer' ? 'Invited reviewer' : i.role === 'editor' ? 'Editor' : i.role} · expires {new Date(i.expires_at).toLocaleString()}</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Chip tone={status === 'Used' ? 'neutral' : status === 'Active' ? 'moss' : 'seal'}>{status}</Chip>
                    </div>
                  </div>
                );
              })}
              {invites.map((i) => {
                const expired = Date.now() > i.expiresAt;
                const status = i.usedAt ? 'Used' : i.revoked ? 'Revoked' : expired ? 'Expired' : 'Active';
                return (
                  <div key={i.id} className="flex items-center justify-between gap-2 rounded-lg border hairline bg-paper/60 px-3 py-2.5 text-[12px]">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{i.email}</div>
                      <div className="text-[11px] text-ink-faint">{ROLE_LABEL[i.role]} · expires {new Date(i.expiresAt).toLocaleString()}</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Chip tone={status === 'Used' ? 'neutral' : status === 'Active' ? 'moss' : 'seal'}>{status}</Chip>
                      {status === 'Active' && !isPartner && user.email.toLowerCase() === i.email.toLowerCase() && (
                        <button className="btn btn-sm" onClick={() => useDirect(i.token)}>Accept</button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="card rounded-xl p-5">
            <div className="eyebrow">Have an invitation token?</div>
            <p className="mt-1.5 text-[12px] leading-relaxed text-ink-faint">Testing single-use links (validity, already used, expired, wrong account):</p>
            <div className="mt-3 flex gap-2">
              <input className="input" placeholder="Paste invitation token or link" value={acceptToken} onChange={(e) => setAcceptToken(e.target.value)} aria-label="Invitation token" />
              <button className="btn btn-primary" onClick={runAccept}>Accept</button>
            </div>
            {acceptMsg && (
              <div className={`mt-2.5 rounded-md px-3 py-2 text-[12px] ${acceptMsg.ok ? 'bg-moss/10 text-moss' : 'bg-seal/10 text-seal'}`} role="status">{acceptMsg.text}</div>
            )}
            <div className="mt-3 flex flex-wrap gap-1.5">
              <button
                className="btn btn-sm"
                onClick={() => {
                  // helper for testing: adds a known demo invite token for a seeded account not yet in this matter
                  const others = USERS.filter((u) => !state.team.some((t) => t.matter_id === matterId && t.user_id === u.id && t.status === 'Active'));
                  const target = others[0];
                  if (!target) return;
                  const inv = createInvite(matterId, target.email, 'invited_reviewer', 24);
                  if (inv) {
                    setAcceptToken(inv.token);
                    setAcceptMsg({ ok: true, text: `Created demo token for ${target.email}. Sign in as ${target.name} to accept it.` });
                  }
                }}
              >
                Generate test token for next eligible account
              </button>
              {isPartner && user.id === 'A-PARTNER' && !state.team.some((t) => t.matter_id === matterId && t.user_id === 'A-EDITOR-2' && t.status === 'Active') && (
                <button className="btn btn-sm" onClick={() => { addMember(matterId, 'A-EDITOR-2', 'editor'); toast({ tone: 'ok', title: 'Nisha restored', body: 'Nisha Verma is an editor in this matter again.' }); }}>
                  Restore Nisha’s editor access
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
    </MatterShell>
  );
}
