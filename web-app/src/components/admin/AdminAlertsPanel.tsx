import { useCallback, useEffect, useState } from 'react';
import { admin as api } from '../../services/api';

type Props = { showToast: (message: string, type?: 'success' | 'error') => void };

type Recipient = {
  email: string;
  user_id?: string | null;
  name?: string;
  email_enabled: boolean;
  push_enabled: boolean;
  events: Record<string, boolean>;
};

const EVENT_FALLBACK: Record<string, { label: string }> = {
  signup: { label: 'Nouvelle inscription' },
  verification: { label: 'Compte vérifié' },
  first_sale: { label: "Première vente d'un commerçant" },
  whatsapp_reply: { label: "Réponse WhatsApp d'un commerçant" },
  whatsapp_failed: { label: "Échec d'envoi WhatsApp" },
  support_ticket: { label: 'Ticket support (nouveau ou réponse)' },
  payment_failed: { label: "Paiement d'abonnement échoué" },
  stripe_incident: { label: 'Incident Stripe Connect' },
  boxtal_incident: { label: 'Incident Boxtal' },
  supplier_event: { label: 'Événement fournisseur important' },
};

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-emerald-500" />
      {label}
    </label>
  );
}

function extractEmailAddress(value: string): string {
  const match = String(value || '').match(/<([^>]+)>/);
  return (match ? match[1] : String(value || '')).trim().toLowerCase();
}

export default function AdminAlertsPanel({ showToast }: Props) {
  const [settings, setSettings] = useState<any>(null);
  const [events, setEvents] = useState<Record<string, { label: string }>>(EVENT_FALLBACK);
  const [deliveries, setDeliveries] = useState<any[]>([]);
  const [adminUsers, setAdminUsers] = useState<any[]>([]);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [alertsFromEmail, setAlertsFromEmail] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [forbidden, setForbidden] = useState(false);

  const load = useCallback(async () => {
    try {
      const data: any = await (api as any).getAdminAlertSettings();
      setSettings(data.settings);
      setEvents(data.events || EVENT_FALLBACK);
      setDeliveries(data.deliveries || []);
      setAdminUsers(data.admin_users || []);
      setAlertsFromEmail(String(data.alerts_from_email || ''));
      const configured: Recipient[] = data.settings?.recipients || [];
      if (configured.length) {
        setRecipients(configured);
      } else {
        // Par défaut : chaque admin reçoit tout, email + push. L'enregistrement
        // fige ce routage, modifiable ensuite personne par personne.
        setRecipients((data.admin_users || []).filter((u: any) => u.email).map((u: any) => ({
          email: u.email,
          user_id: u.user_id,
          name: u.name || '',
          email_enabled: true,
          push_enabled: true,
          events: Object.fromEntries(Object.keys(EVENT_FALLBACK).map((k) => [k, true])),
        })));
      }
    } catch (error: any) {
      if (String(error?.message || '').includes('403')) setForbidden(true);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (forbidden) return null;
  if (!settings) return null;

  const patch = (values: any) => setSettings((current: any) => ({ ...current, ...values }));

  const save = async () => {
    setSaving(true);
    try {
      const data: any = await (api as any).updateAdminAlertSettings({ ...settings, recipients });
      setSettings(data.settings);
      showToast('Alertes admin enregistrées', 'success');
      load();
    } catch (error: any) {
      showToast(error?.message || 'Enregistrement impossible', 'error');
    } finally {
      setSaving(false);
    }
  };

  const sendTest = async () => {
    setTesting(true);
    try {
      const result: any = await (api as any).testAdminAlert();
      const targetEmails = Array.isArray(result?.recipients) && result.recipients.length
        ? result.recipients.join(', ')
        : 'aucune adresse';
      const pushCount = Number(result?.channels?.push?.tokens || 0);
      showToast(
        result?.status === 'sent'
          ? `Alerte de test envoyée → e-mail : ${targetEmails} · push : ${pushCount} appareil(s)`
          : `Alerte de test non livrée (e-mail : ${targetEmails} · push : ${pushCount} appareil(s)), voir le journal`,
        result?.status === 'sent' ? 'success' : 'error',
      );
      load();
    } catch (error: any) {
      showToast(error?.message || 'Test impossible', 'error');
    } finally {
      setTesting(false);
    }
  };

  const updateRecipient = (index: number, values: Partial<Recipient>) =>
    setRecipients((rows) => rows.map((row, i) => (i === index ? { ...row, ...values } : row)));

  const addRecipient = () => {
    const email = newEmail.trim().toLowerCase();
    if (!email.includes('@') || recipients.some((r) => r.email === email)) return;
    setRecipients((rows) => [...rows, {
      email, user_id: null, name: '', email_enabled: true, push_enabled: false,
      events: Object.fromEntries(Object.keys(EVENT_FALLBACK).map((k) => [k, true])),
    }]);
    setNewEmail('');
  };

  return (
    <div className="glass-card overflow-hidden">
      <div className="p-5 border-b border-white/5 bg-white/5">
        <h3 className="text-base font-black text-white uppercase tracking-tighter">Alertes admin : qui reçoit quoi</h3>
        <p className="mt-1 text-xs text-slate-400">
          Inscription, vérification, première vente, réponse WhatsApp, ticket support, paiement échoué,
          incidents Stripe et Boxtal, événements fournisseurs. Par destinataire : événements et canaux e-mail / push.
        </p>
      </div>
      <div className="p-5 space-y-5">
        {(() => {
          const senderAddress = extractEmailAddress(alertsFromEmail);
          const sameAsSender = senderAddress
            ? recipients.filter((r) => r.email_enabled && extractEmailAddress(r.email) === senderAddress)
            : [];
          return alertsFromEmail ? (
            <div className="space-y-2">
              <div className="rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-xs text-slate-300">
                <span className="font-bold text-slate-400">Expéditeur e-mail :</span>{' '}
                <span className="font-mono text-white">{alertsFromEmail}</span>
              </div>
              {sameAsSender.length > 0 && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200 leading-relaxed">
                  Attention : l’adresse destinataire{' '}
                  <span className="font-mono font-bold">{sameAsSender.map((r) => r.email).join(', ')}</span>{' '}
                  est identique à l’expéditeur. Gmail et Cloudflare Email Routing peuvent bloquer ou masquer les
                  e-mails auto-envoyés. Ajoutez votre adresse e-mail personnelle (ex. Gmail) dans les destinataires ci-dessous.
                </div>
              )}
            </div>
          ) : null;
        })()}
        <div className="flex flex-wrap gap-5">
          <Toggle label="Alertes activées" checked={!!settings.enabled} onChange={(v) => patch({ enabled: v })} />
          <Toggle label="E-mail (Resend)" checked={!!settings.email_enabled} onChange={(v) => patch({ email_enabled: v })} />
          <Toggle label="Push (Expo)" checked={!!settings.push_enabled} onChange={(v) => patch({ push_enabled: v })} />
          <Toggle label="Résumé quotidien" checked={!!settings.daily_digest_enabled} onChange={(v) => patch({ daily_digest_enabled: v })} />
          {settings.daily_digest_enabled ? (
            <label className="flex items-center gap-2 text-xs text-slate-300">
              à
              <input type="number" min={0} max={23} value={settings.daily_digest_hour ?? 8}
                onChange={(e) => patch({ daily_digest_hour: Number(e.target.value) })}
                className="w-16 rounded-lg bg-white/5 border border-white/10 px-2 py-1 text-white" />
              h ({settings.daily_digest_timezone || 'Europe/Paris'})
            </label>
          ) : null}
        </div>

        <div>
          <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-2">Événements actifs pour tous</p>
          <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
            {Object.entries(events).filter(([key]) => key !== 'test').map(([key, meta]) => (
              <Toggle key={key} label={meta.label} checked={settings.events?.[key] !== false}
                onChange={(v) => patch({ events: { ...(settings.events || {}), [key]: v } })} />
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Destinataires</p>
          {recipients.map((recipient, index) => (
            <div key={recipient.email} className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white truncate">{recipient.name || recipient.email}</p>
                  <p className="text-xs text-slate-500 truncate">{recipient.email}{recipient.user_id ? '' : ' · adresse externe, e-mail seulement'}</p>
                </div>
                <Toggle label="E-mail" checked={recipient.email_enabled} onChange={(v) => updateRecipient(index, { email_enabled: v })} />
                <Toggle label="Push" checked={recipient.push_enabled} onChange={(v) => updateRecipient(index, { push_enabled: v })} />
                <button onClick={() => setRecipients((rows) => rows.filter((_, i) => i !== index))}
                  className="ml-auto text-xs font-black uppercase tracking-widest text-rose-300 hover:text-rose-200">
                  Retirer
                </button>
              </div>
              <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
                {Object.entries(events).filter(([key]) => key !== 'test').map(([key, meta]) => (
                  <Toggle key={key} label={meta.label} checked={recipient.events?.[key] !== false}
                    onChange={(v) => updateRecipient(index, { events: { ...recipient.events, [key]: v } })} />
                ))}
              </div>
            </div>
          ))}
          <div className="flex gap-2">
            <input value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="Ajouter une adresse e-mail"
              className="flex-1 rounded-xl bg-white/5 border border-white/10 px-3 py-2 text-sm text-white" />
            <button onClick={addRecipient} className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-black uppercase tracking-widest text-slate-300 hover:bg-white/10">
              Ajouter
            </button>
          </div>
          {adminUsers.length === 0 ? <p className="text-xs text-slate-500">Aucun compte admin trouvé.</p> : null}
        </div>

        <div className="flex flex-wrap gap-2">
          <button onClick={save} disabled={saving} className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black uppercase tracking-widest text-white disabled:opacity-50">
            {saving ? 'Enregistrement…' : 'Enregistrer'}
          </button>
          <button onClick={sendTest} disabled={testing} className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-black uppercase tracking-widest text-slate-300 hover:bg-white/10 disabled:opacity-50">
            {testing ? 'Envoi…' : "Envoyer une alerte de test"}
          </button>
        </div>

        <div>
          <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-2">Journal des alertes</p>
          <div className="divide-y divide-white/5 rounded-2xl border border-white/10">
            {deliveries.slice(0, 20).map((row: any) => {
              const emailList = Array.isArray(row.recipient_emails) ? row.recipient_emails.join(', ') : '';
              const emailChannel = row.channels?.email;
              const pushChannel = row.channels?.push;
              const details: string[] = [];
              if (emailList) details.push(`→ ${emailList}`);
              if (emailChannel) {
                details.push(
                  `email ${emailChannel.ok ? 'OK' : `échec${emailChannel.reason ? ` (${emailChannel.reason})` : ''}`}${emailChannel.attempts > 1 ? ` · ${emailChannel.attempts} tentatives` : ''}`,
                );
              }
              if (pushChannel) {
                details.push(
                  `push : ${pushChannel.tokens ?? 0} appareil(s) (${pushChannel.ok ? 'OK' : pushChannel.reason || 'échec'})${pushChannel.attempts > 1 ? ` · ${pushChannel.attempts} tentatives` : ''}`,
                );
              }
              if (row.reason) details.push(row.reason);
              if (row.fallback_email_used) details.push('secours contact@stockman.pro');
              return (
                <div key={row.alert_id} className="p-3 flex flex-wrap items-center gap-3 text-xs">
                  <span className={row.status === 'sent' ? 'text-emerald-300 font-black' : row.status === 'failed' ? 'text-rose-300 font-black' : 'text-slate-400 font-black'}>
                    {row.status === 'sent' ? 'Envoyée' : row.status === 'failed' ? 'Échouée' : 'Ignorée'}
                  </span>
                  <span className="text-white font-bold">{row.title}</span>
                  <span className="text-slate-400">{details.join(' · ')}</span>
                  <span className="ml-auto text-slate-500">{row.created_at ? new Date(row.created_at).toLocaleString('fr-FR') : ''}</span>
                </div>
              );
            })}
            {deliveries.length === 0 ? <p className="p-3 text-xs text-slate-500">Aucune alerte journalisée pour le moment.</p> : null}
          </div>
        </div>
      </div>
    </div>
  );
}
