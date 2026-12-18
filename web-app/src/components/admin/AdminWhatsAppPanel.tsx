'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { MessageCircle, RefreshCw, Send } from 'lucide-react';
import Button from '../ui/Button';
import { useFeedback } from '../ui/Feedback';
import {
    admin as adminApi,
    type WhatsAppConversation,
    type WhatsAppMessage,
    type WhatsAppStatus,
} from '../../services/api';

type Props = { showToast: (message: string, type?: 'success' | 'error') => void };

const formatDate = (value?: string | null) => {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(date);
};

// Boîte support WhatsApp Stockman Pro, sur le modèle Denkma : conversations,
// statuts Meta, réponses libres dans la fenêtre de 24 heures et modèle de
// reprise hors fenêtre. L'interrupteur global reste fermé par défaut.
export default function AdminWhatsAppPanel({ showToast }: Props) {
    const { confirm: confirmDialog } = useFeedback();
    const [status, setStatus] = useState<WhatsAppStatus | null>(null);
    const [conversations, setConversations] = useState<WhatsAppConversation[]>([]);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [messages, setMessages] = useState<WhatsAppMessage[]>([]);
    const [windowOpen, setWindowOpen] = useState(false);
    const [reply, setReply] = useState('');
    const [notes, setNotes] = useState('');
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const loadConversation = useCallback(async (conversationId: string) => {
        const detail = await adminApi.getWhatsAppConversation(conversationId);
        setSelectedId(conversationId);
        setMessages(detail.messages);
        setWindowOpen(detail.window_open);
        setNotes(detail.conversation.notes || '');
        if (detail.conversation.unread_count > 0) {
            await adminApi.updateWhatsAppConversation(conversationId, { mark_read: true });
            setConversations((items) => items.map((item) => (
                item.conversation_id === conversationId ? { ...item, unread_count: 0 } : item
            )));
        }
    }, []);

    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const [nextStatus, nextConversations] = await Promise.all([
                adminApi.getWhatsAppStatus(),
                adminApi.listWhatsAppConversations('all'),
            ]);
            setStatus(nextStatus);
            setConversations(nextConversations.items);
            const first = nextConversations.items[0];
            if (first && !selectedId) {
                await loadConversation(first.conversation_id);
            }
        } catch (err: any) {
            setError(err?.message || 'Impossible de charger WhatsApp Stockman.');
        } finally {
            setLoading(false);
        }
    }, [loadConversation, selectedId]);

    useEffect(() => {
        void load();
        // Chargé une fois, rechargeable par le bouton.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const selected = conversations.find((item) => item.conversation_id === selectedId) || null;

    const toggleEnabled = async () => {
        if (!status) return;
        const nextEnabled = !status.enabled;
        if (nextEnabled && !status.configured) {
            showToast('Configurez d’abord le numéro WhatsApp Stockman côté Meta et serveur.', 'error');
            return;
        }
        const confirmed = await confirmDialog({
            title: nextEnabled ? 'Activer WhatsApp Stockman ?' : 'Couper WhatsApp Stockman ?',
            message: nextEnabled
                ? 'Les messages partiront seulement aux commerçants ayant donné leur consentement explicite, dans les plafonds réglés ici.'
                : 'Plus aucun message WhatsApp ne partira, y compris les réponses du support. Les conversations restent consultables.',
            confirmLabel: nextEnabled ? 'Activer' : 'Couper',
            danger: !nextEnabled,
        });
        if (!confirmed) return;
        setSaving(true);
        try {
            const result = await adminApi.setWhatsAppSettings({ enabled: nextEnabled });
            setStatus(result.status);
            showToast(nextEnabled ? 'WhatsApp Stockman est activé.' : 'WhatsApp Stockman est coupé.');
        } catch (err: any) {
            showToast(err?.message || 'Modification impossible.', 'error');
        } finally {
            setSaving(false);
        }
    };

    const saveCaps = async (field: 'daily_cap' | 'per_user_daily_cap' | 'marketing_cap_per_user', value: string) => {
        const parsed = Number(value);
        if (!Number.isFinite(parsed) || parsed < 0) return;
        setSaving(true);
        try {
            const result = await adminApi.setWhatsAppSettings({ [field]: parsed });
            setStatus(result.status);
            showToast('Plafonds WhatsApp enregistrés.');
        } catch (err: any) {
            showToast(err?.message || 'Enregistrement impossible.', 'error');
        } finally {
            setSaving(false);
        }
    };

    const sendReply = async () => {
        if (!selectedId || !reply.trim()) return;
        setSaving(true);
        try {
            const result = await adminApi.replyWhatsAppConversation(selectedId, reply.trim());
            setMessages((items) => [...items, result.message]);
            setReply('');
            showToast('Réponse WhatsApp envoyée.');
            await load();
        } catch (err: any) {
            showToast(err?.message || 'Envoi impossible.', 'error');
        } finally {
            setSaving(false);
        }
    };

    const reopen = async () => {
        if (!selectedId) return;
        setSaving(true);
        try {
            await adminApi.reopenWhatsAppConversation(selectedId);
            showToast('Modèle de reprise du support envoyé.');
            await load();
            await loadConversation(selectedId);
        } catch (err: any) {
            showToast(err?.message || 'Reprise impossible.', 'error');
        } finally {
            setSaving(false);
        }
    };

    const updateSelected = async (data: { status?: string; notes?: string }) => {
        if (!selectedId) return;
        setSaving(true);
        try {
            const result = await adminApi.updateWhatsAppConversation(selectedId, data);
            setConversations((items) => items.map((item) => (
                item.conversation_id === selectedId ? result.conversation : item
            )));
            showToast('Conversation mise à jour.');
        } catch (err: any) {
            showToast(err?.message || 'Mise à jour impossible.', 'error');
        } finally {
            setSaving(false);
        }
    };

    if (loading && !status) {
        return <div className="glass-card p-10 text-center text-sm text-slate-400">Chargement de WhatsApp Stockman…</div>;
    }

    if (!status) {
        return (
            <div className="glass-card border border-rose-500/30 p-6">
                <p className="flex items-center gap-2 text-sm font-black text-white"><MessageCircle size={16} /> WhatsApp Stockman Pro</p>
                <p className="mt-2 text-sm text-rose-300">{error || 'Impossible de charger WhatsApp Stockman.'}</p>
                <Button variant="secondary" size="sm" onClick={() => void load()} className="mt-4 text-xs uppercase tracking-widest">
                    <RefreshCw size={14} /> Réessayer
                </Button>
            </div>
        );
    }

    return (
        <div className="glass-card p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="max-w-3xl">
                    <h3 className="flex items-center gap-2 text-base font-black uppercase tracking-tighter text-white">
                        <MessageCircle size={16} /> WhatsApp Stockman Pro
                    </h3>
                    <p className="mt-1 text-xs text-slate-400">
                        Numéro Stockman dédié, consentement explicite, modèles Meta hors fenêtre de 24 heures,
                        réponses libres dans la fenêtre. État : {status.enabled ? 'activé' : 'coupé'} ·{' '}
                        {status.configured ? 'numéro configuré' : 'numéro Meta non configuré'} ·{' '}
                        {status.counts.consents} consentement(s) · {status.counts.unread} conversation(s) non lue(s) ·{' '}
                        {status.counts.sent_today} envoi(s) aujourd’hui.
                    </p>
                    {!status.configured ? (
                        <p className="mt-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
                            Reste côté Meta : créer ou relier le numéro Stockman dédié, nom affiché « Stockman Pro »,
                            faire approuver les modèles ci-dessous, puis renseigner côté serveur l’identifiant du numéro,
                            le jeton, le secret d’application et le jeton de vérification du webhook {status.webhook_path}.
                        </p>
                    ) : null}
                </div>
                <div className="flex items-center gap-3">
                    <button onClick={() => void load()} disabled={loading} className="p-2 text-slate-400 transition-all hover:text-white disabled:opacity-50" aria-label="Recharger WhatsApp">
                        <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
                    </button>
                    <button
                        type="button"
                        role="switch"
                        aria-checked={status.enabled}
                        aria-label={`WhatsApp Stockman : ${status.enabled ? 'activé' : 'coupé'}`}
                        disabled={saving}
                        onClick={() => void toggleEnabled()}
                        className={`relative h-7 w-14 shrink-0 rounded-full transition-all disabled:cursor-not-allowed ${status.enabled ? 'bg-primary' : 'bg-slate-700'}`}
                    >
                        <span className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-white transition-transform ${status.enabled ? 'translate-x-7' : 'translate-x-0'}`} />
                    </button>
                </div>
            </div>

            <div className="mt-5 grid gap-3 md:grid-cols-3">
                {([
                    ['daily_cap', 'Plafond global par jour', status.daily_cap],
                    ['per_user_daily_cap', 'Plafond par commerçant et par jour', status.per_user_daily_cap],
                    ['marketing_cap_per_user', 'Messages marketing d’activation au total', status.marketing_cap_per_user],
                ] as const).map(([field, label, value]) => (
                    <label key={field} className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-xs text-slate-400">
                        {label}
                        <input
                            type="number"
                            min={0}
                            defaultValue={value}
                            disabled={saving}
                            onBlur={(event) => void saveCaps(field, event.target.value)}
                            className="mt-2 w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-sm text-white outline-none focus:border-primary"
                        />
                    </label>
                ))}
            </div>

            <div className="mt-5 grid gap-4 lg:grid-cols-[320px_1fr]">
                <div className="space-y-2">
                    <p className="text-xs font-black uppercase tracking-widest text-slate-400">Conversations</p>
                    {conversations.length === 0 ? (
                        <p className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-slate-400">
                            Aucune conversation pour le moment.
                        </p>
                    ) : conversations.map((conversation) => (
                        <button
                            key={conversation.conversation_id}
                            type="button"
                            onClick={() => void loadConversation(conversation.conversation_id)}
                            className={`w-full rounded-xl border px-4 py-3 text-left transition-all ${conversation.conversation_id === selectedId ? 'border-primary/60 bg-primary/10' : 'border-white/10 bg-white/5 hover:bg-white/10'}`}
                        >
                            <span className="flex items-center justify-between gap-2">
                                <span className="truncate text-sm font-bold text-white">
                                    {conversation.user_name || conversation.profile_name || conversation.phone}
                                </span>
                                {conversation.unread_count > 0 ? (
                                    <span className="rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-black text-white">{conversation.unread_count}</span>
                                ) : null}
                            </span>
                            <span className="mt-1 block truncate text-xs text-slate-400">{conversation.last_message_preview || '—'}</span>
                            <span className="mt-1 block text-[11px] text-slate-500">
                                {conversation.phone} · {conversation.status}{conversation.needs_help ? ' · aide demandée' : ''} · {formatDate(conversation.last_message_at)}
                            </span>
                        </button>
                    ))}
                </div>

                <div className="rounded-xl border border-white/10 bg-white/5 p-4">
                    {!selected ? (
                        <p className="text-sm text-slate-400">Choisissez une conversation.</p>
                    ) : (
                        <>
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div>
                                    <p className="text-sm font-bold text-white">{selected.user_name || selected.profile_name || selected.phone}</p>
                                    <p className="text-xs text-slate-500">
                                        {selected.phone}{selected.user_email ? ` · ${selected.user_email}` : ''} · fenêtre{' '}
                                        {windowOpen ? `ouverte jusqu’au ${formatDate(selected.window_expires_at)}` : 'fermée'}
                                    </p>
                                </div>
                                <select
                                    value={selected.status}
                                    disabled={saving}
                                    onChange={(event) => void updateSelected({ status: event.target.value })}
                                    className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-white"
                                    aria-label="Statut de la conversation"
                                >
                                    <option value="open">Ouverte</option>
                                    <option value="pending">En attente</option>
                                    <option value="closed">Fermée</option>
                                </select>
                            </div>

                            <div className="mt-4 max-h-[420px] space-y-2 overflow-y-auto pr-1">
                                {messages.map((message) => (
                                    <div key={message.message_id} className={`flex ${message.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}>
                                        <div className={`max-w-[80%] rounded-2xl px-4 py-3 text-sm ${message.direction === 'outbound' ? 'bg-primary text-white' : 'bg-slate-800 text-slate-100'}`}>
                                            <p className="whitespace-pre-wrap">{message.body}</p>
                                            <p className="mt-1 text-[10px] opacity-70">
                                                {formatDate(message.created_at)} · {message.status}
                                                {message.scenario ? ` · ${message.scenario}` : ''}
                                                {message.admin_name ? ` · ${message.admin_name}` : ''}
                                            </p>
                                        </div>
                                    </div>
                                ))}
                                {messages.length === 0 ? <p className="text-sm text-slate-400">Aucun message.</p> : null}
                            </div>

                            {windowOpen ? (
                                <div className="mt-4 flex gap-2">
                                    <textarea
                                        value={reply}
                                        onChange={(event) => setReply(event.target.value)}
                                        placeholder="Répondre au commerçant…"
                                        rows={3}
                                        className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-900 px-4 py-3 text-sm text-white outline-none focus:border-primary"
                                    />
                                    <Button onClick={() => void sendReply()} disabled={saving || !reply.trim()} className="self-end">
                                        <Send size={16} /> Envoyer
                                    </Button>
                                </div>
                            ) : (
                                <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
                                    Fenêtre de 24 heures fermée : la réponse libre est interdite par Meta.
                                    <Button variant="secondary" size="sm" onClick={() => void reopen()} disabled={saving} className="ml-3">
                                        Envoyer le modèle de reprise
                                    </Button>
                                </div>
                            )}

                            <label className="mt-4 block text-xs text-slate-400">
                                Notes internes
                                <textarea
                                    value={notes}
                                    onChange={(event) => setNotes(event.target.value)}
                                    onBlur={() => void updateSelected({ notes })}
                                    rows={2}
                                    className="mt-2 w-full rounded-xl border border-white/10 bg-slate-900 px-4 py-3 text-sm text-white outline-none focus:border-primary"
                                />
                            </label>
                        </>
                    )}
                </div>
            </div>

            <div className="mt-5">
                <p className="text-xs font-black uppercase tracking-widest text-slate-400">Modèles Meta à approuver</p>
                <div className="mt-2 space-y-2">
                    {status.templates.map((template) => (
                        <div key={template.scenario} className="rounded-xl border border-white/10 bg-white/5 px-4 py-3">
                            <p className="text-sm font-bold text-white">
                                {template.name} <span className="text-xs font-normal text-slate-500">· {template.category} · {template.language}{template.button_label ? ` · bouton ${template.button_label}` : ''}</span>
                            </p>
                            <p className="mt-1 whitespace-pre-wrap text-xs text-slate-400">{template.body}</p>
                            {template.button_url_base ? (
                                <p className="mt-1 text-[11px] text-slate-500">Lien du bouton : {template.button_url_base}</p>
                            ) : null}
                        </div>
                    ))}
                </div>
                {status.updated_at || status.updated_by ? (
                    <p className="mt-4 text-xs text-slate-500">
                        Dernière modification{status.updated_at ? ` le ${formatDate(status.updated_at)}` : ''}
                        {status.updated_by ? ` par ${status.updated_by}` : ''}.
                    </p>
                ) : null}
            </div>
        </div>
    );
}
