'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, MessageCircle, Mic, Paperclip, RefreshCw, Send, Square } from 'lucide-react';
import Button from '../ui/Button';
import { useFeedback } from '../ui/Feedback';
import {
    admin as adminApi,
    type WhatsAppConversation,
    type WhatsAppMessage,
    type WhatsAppReopenTemplate,
    type WhatsAppStatus,
} from '../../services/api';

type Props = { showToast: (message: string, type?: 'success' | 'error') => void };

const formatDate = (value?: string | null) => {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(date);
};

function formatWhatsAppPreview(text?: string | null, contactName?: string | null): string {
    if (!text) return '—';
    const cleanName = (contactName || '').trim();
    return text.replace(/\{\{1\}\}/g, cleanName || 'client');
}

function formatWhatsAppError(raw?: string | null): string {
    if (!raw) return '';
    if (raw.includes('131049')) {
        return 'Bloqué par Meta (131049) : limite anti-spam sur les modèles Marketing tant que le commerçant n’a pas encore répondu. Utilisez un modèle Utilitaire ou attendez 24–48 h.';
    }
    if (raw.includes('131047')) {
        return 'Fenêtre de 24 h fermée par Meta (131047) : utilisez un modèle approuvé pour relancer.';
    }
    if (raw.includes('131026')) {
        return 'Numéro non joignable sur WhatsApp (131026).';
    }
    return raw;
}

function WhatsAppMediaView({ message, onRetry }: { message: WhatsAppMessage; onRetry: () => void }) {
    const media = message.media;
    const [url, setUrl] = useState<string | null>(null);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        let objectUrl: string | null = null;
        let cancelled = false;
        if (media?.storage_id) {
            adminApi.getWhatsAppMediaBlob(media.storage_id)
                .then((blob) => {
                    if (cancelled) return;
                    objectUrl = URL.createObjectURL(blob);
                    setUrl(objectUrl);
                })
                .catch(() => { if (!cancelled) setFailed(true); });
        }
        return () => {
            cancelled = true;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [media?.storage_id]);
    if (!media) return null;
    if (!media.storage_id || failed) {
        return (
            <div className="mt-2 rounded-lg bg-black/20 px-3 py-2 text-xs">
                <p>Média en attente de récupération{media.download_error ? ` : ${media.download_error}` : '.'}</p>
                <button type="button" onClick={onRetry} className="mt-1 font-bold underline">Réessayer</button>
            </div>
        );
    }
    if (!url) return <p className="mt-2 text-xs opacity-70">Chargement du média…</p>;
    const mime = media.mime_type || '';
    return (
        <div className="mt-2 space-y-2">
            {mime.startsWith('audio/') ? <audio controls preload="metadata" src={url} className="max-w-full" /> : null}
            {mime.startsWith('image/') ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url} alt={media.caption || media.filename || 'Image WhatsApp'} className="max-h-64 max-w-full rounded-lg object-contain" />
            ) : null}
            {mime.startsWith('video/') ? <video controls preload="metadata" src={url} className="max-h-64 max-w-full rounded-lg" /> : null}
            <a href={url} download={media.filename || 'fichier-whatsapp'} className="inline-flex items-center gap-1 text-xs font-bold underline">
                <Download size={13} /> {media.filename || 'Télécharger le fichier'}
                {media.size ? ` (${Math.max(1, Math.round(media.size / 1024))} Ko)` : ''}
            </a>
        </div>
    );
}

// Boîte support WhatsApp Stockman Pro, sur le modèle Denkma : conversations,
// statuts Meta, réponses libres dans la fenêtre de 24 heures et modèle de
// reprise hors fenêtre. L'interrupteur global est ouvert par défaut dès que
// le numéro est configuré ; l'admin peut le couper.
export default function AdminWhatsAppPanel({ showToast }: Props) {
    const { confirm: confirmDialog } = useFeedback();
    const [status, setStatus] = useState<WhatsAppStatus | null>(null);
    const [conversations, setConversations] = useState<WhatsAppConversation[]>([]);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [messages, setMessages] = useState<WhatsAppMessage[]>([]);
    const [windowOpen, setWindowOpen] = useState(false);
    const [reopenTemplates, setReopenTemplates] = useState<WhatsAppReopenTemplate[]>([]);
    const [reopenScenario, setReopenScenario] = useState('support_reopen');
    const [reply, setReply] = useState('');
    const [notes, setNotes] = useState('');
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [recording, setRecording] = useState(false);
    const recorderRef = useRef<MediaRecorder | null>(null);
    const recordChunksRef = useRef<Blob[]>([]);
    const recordStreamRef = useRef<MediaStream | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    const loadConversation = useCallback(async (conversationId: string) => {
        const detail = await adminApi.getWhatsAppConversation(conversationId);
        setSelectedId(conversationId);
        setMessages(detail.messages);
        setWindowOpen(detail.window_open);
        setReopenTemplates(detail.reopen_templates || []);
        setReopenScenario(detail.reopen_templates?.[0]?.scenario || 'support_reopen');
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

    const sendMedia = async (file: File | Blob, filename: string) => {
        if (!selectedId) return;
        if (file.size > 16 * 1024 * 1024) {
            showToast('Fichier trop volumineux : 16 Mo maximum.', 'error');
            return;
        }
        setSaving(true);
        try {
            const result = await adminApi.replyWhatsAppMedia(selectedId, file, filename, reply.trim());
            setMessages((items) => [...items, result.message]);
            setReply('');
            showToast('Média WhatsApp envoyé.');
            await load();
        } catch (err: any) {
            showToast(err?.message || 'Envoi du média impossible.', 'error');
            await loadConversation(selectedId).catch(() => undefined);
        } finally {
            setSaving(false);
        }
    };

    const toggleRecording = async () => {
        if (recording) {
            recorderRef.current?.stop();
            return;
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const preferredTypes = [
                'audio/ogg;codecs=opus',
                'audio/webm;codecs=opus',
                'audio/webm',
                'audio/mp4',
            ];
            const supportedType = typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
                ? preferredTypes.find((candidate) => MediaRecorder.isTypeSupported(candidate))
                : undefined;
            const recorder = supportedType ? new MediaRecorder(stream, { mimeType: supportedType }) : new MediaRecorder(stream);
            recordStreamRef.current = stream;
            recordChunksRef.current = [];
            recorder.ondataavailable = (event) => {
                if (event.data.size > 0) recordChunksRef.current.push(event.data);
            };
            recorder.onstop = () => {
                setRecording(false);
                recordStreamRef.current?.getTracks().forEach((track) => track.stop());
                const rawType = recorder.mimeType || supportedType || 'audio/webm';
                const cleanType = rawType.split(';')[0].trim().toLowerCase() || 'audio/webm';
                const blob = new Blob(recordChunksRef.current, { type: cleanType });
                if (blob.size === 0) {
                    showToast('Enregistrement trop court, réessayez.', 'error');
                    return;
                }
                const extension = cleanType.includes('ogg') ? 'ogg' : cleanType.includes('mp4') ? 'm4a' : 'webm';
                void sendMedia(blob, `note-vocale.${extension}`);
            };
            recorderRef.current = recorder;
            recorder.start(250);
            setRecording(true);
        } catch {
            showToast('Micro indisponible ou refusé par le navigateur.', 'error');
        }
    };

    const retryMedia = async (messageId: string) => {
        try {
            const result = await adminApi.retryWhatsAppMedia(messageId);
            setMessages((items) => items.map((item) => item.message_id === messageId ? result.message : item));
            showToast('Média WhatsApp récupéré.');
        } catch (err: any) {
            showToast(err?.message || 'Récupération du média impossible.', 'error');
        }
    };

    const reopen = async () => {
        if (!selectedId) return;
        setSaving(true);
        try {
            await adminApi.reopenWhatsAppConversation(selectedId, reopenScenario);
            showToast('Modèle WhatsApp envoyé.');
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
                        réponses libres texte, vocal, image et fichier dans la fenêtre. État : {status.enabled ? 'activé' : 'coupé'} ·{' '}
                        {status.configured ? 'numéro configuré' : 'numéro Meta non configuré'} ·{' '}
                        {status.counts.consents} consentement(s) · {status.counts.unread} conversation(s) non lue(s) ·{' '}
                        {status.counts.sent_today} envoi(s) aujourd’hui
                        {(status.counts.failed_today ?? 0) > 0 ? (
                            <span className="font-bold text-rose-400"> · {status.counts.failed_today} échec(s) aujourd’hui</span>
                        ) : null}.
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
                            <span className="mt-1 block truncate text-xs text-slate-400">{formatWhatsAppPreview(conversation.last_message_preview, conversation.user_name)}</span>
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
                                            <p className="whitespace-pre-wrap">{formatWhatsAppPreview(message.body, selected?.user_name)}</p>
                                            <WhatsAppMediaView message={message} onRetry={() => void retryMedia(message.message_id)} />
                                            {message.error ? (
                                                <p className="mt-2 rounded-lg bg-black/25 px-2.5 py-1.5 text-[11px] leading-4 text-amber-100">
                                                    {formatWhatsAppError(message.error)}
                                                </p>
                                            ) : null}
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
                                    <div className="flex flex-col gap-2 self-end">
                                        <input
                                            ref={fileInputRef}
                                            type="file"
                                            className="hidden"
                                            disabled={saving}
                                            accept="image/jpeg,image/png,image/webp,audio/*,.pdf,.txt,.csv,.doc,.docx,.xls,.xlsx,.ppt,.pptx"
                                            onChange={(event) => {
                                                const file = event.target.files?.[0];
                                                event.target.value = '';
                                                if (file) void sendMedia(file, file.name);
                                            }}
                                        />
                                        <button
                                            type="button"
                                            disabled={saving}
                                            onClick={() => fileInputRef.current?.click()}
                                            className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-slate-900 p-2.5 text-slate-300 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                                            title="Envoyer une image ou un fichier, 16 Mo maximum"
                                            aria-label="Envoyer une image ou un fichier"
                                        >
                                            <Paperclip size={16} />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => void toggleRecording()}
                                            disabled={saving && !recording}
                                            className={`inline-flex items-center justify-center rounded-lg border p-2.5 ${recording ? 'border-rose-400 bg-rose-500/20 text-rose-200' : 'border-white/10 bg-slate-900 text-slate-300 hover:text-white'}`}
                                            title={recording ? 'Arrêter et envoyer le vocal' : 'Enregistrer un vocal'}
                                            aria-label={recording ? 'Arrêter et envoyer le vocal' : 'Enregistrer un vocal'}
                                        >
                                            {recording ? <Square size={16} /> : <Mic size={16} />}
                                        </button>
                                    </div>
                                    <textarea
                                        value={reply}
                                        onChange={(event) => setReply(event.target.value)}
                                        placeholder="Répondre au commerçant, ou légende de l’image / du fichier…"
                                        rows={3}
                                        className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-900 px-4 py-3 text-sm text-white outline-none focus:border-primary"
                                    />
                                    <Button onClick={() => void sendReply()} disabled={saving || !reply.trim()} className="self-end">
                                        <Send size={16} /> Envoyer
                                    </Button>
                                </div>
                            ) : (
                                <div className="mt-4 space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
                                    <p>Fenêtre de 24 heures fermée : choisissez le modèle adapté à sa situation.</p>
                                    <select
                                        value={reopenScenario}
                                        disabled={saving}
                                        onChange={(event) => setReopenScenario(event.target.value)}
                                        className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-sm text-white"
                                        aria-label="Situation et modèle WhatsApp"
                                    >
                                        {reopenTemplates.map((template) => (
                                            <option key={template.scenario} value={template.scenario}>{template.label}</option>
                                        ))}
                                    </select>
                                    {reopenTemplates.find((template) => template.scenario === reopenScenario) ? (
                                        <div className="rounded-xl bg-emerald-700 px-4 py-3 text-sm text-white">
                                            <p className="whitespace-pre-wrap">{reopenTemplates.find((template) => template.scenario === reopenScenario)?.body}</p>
                                            {reopenTemplates.find((template) => template.scenario === reopenScenario)?.button_label ? (
                                                <p className="mt-2 border-t border-white/30 pt-2 text-center font-bold">
                                                    {reopenTemplates.find((template) => template.scenario === reopenScenario)?.button_label} → écran {reopenTemplates.find((template) => template.scenario === reopenScenario)?.deeplink_path || 'conversation'}
                                                </p>
                                            ) : null}
                                        </div>
                                    ) : null}
                                    <Button variant="secondary" size="sm" onClick={() => void reopen()} disabled={saving || !reopenScenario}>
                                        Envoyer ce modèle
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
                <p className="text-xs font-black uppercase tracking-widest text-slate-400">
                    Derniers envois WhatsApp ({status.recent_deliveries?.length ?? 0})
                </p>
                {!status.recent_deliveries || status.recent_deliveries.length === 0 ? (
                    <p className="mt-2 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-xs text-slate-400">
                        Aucun envoi de modèle enregistré pour le moment.
                    </p>
                ) : (
                    <div className="mt-2 space-y-2">
                        {status.recent_deliveries.map((delivery, idx) => {
                            const isFailed = delivery.status === 'failed';
                            const isSent = delivery.status === 'sent';
                            return (
                                <div
                                    key={delivery.delivery_id || `${delivery.scenario}-${idx}`}
                                    className={`rounded-xl border px-4 py-3 ${isFailed ? 'border-rose-500/30 bg-rose-500/10' : 'border-white/10 bg-white/5'}`}
                                >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <p className="text-sm font-bold text-white">
                                            {delivery.template_name || delivery.scenario || 'Modèle'}{' '}
                                            <span className="text-xs font-normal text-slate-400">
                                                · {delivery.phone || '—'} · {delivery.language || 'fr'}
                                                {delivery.milestone ? ` · ${delivery.milestone}` : ''}
                                            </span>
                                        </p>
                                        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${isSent ? 'bg-emerald-500/20 text-emerald-300' : isFailed ? 'bg-rose-500/20 text-rose-300' : 'bg-amber-500/20 text-amber-300'}`}>
                                            {isSent ? 'Envoyé' : isFailed ? 'Échec' : 'En attente'}
                                        </span>
                                    </div>
                                    {delivery.error ? (
                                        <p className="mt-1 break-words text-xs text-rose-300">
                                            {delivery.meta_error_code ? `Code Meta ${delivery.meta_error_code} : ` : ''}
                                            {delivery.error}
                                        </p>
                                    ) : null}
                                    <p className="mt-1 text-[11px] text-slate-500">
                                        {formatDate(delivery.sent_at || delivery.updated_at || delivery.created_at)}
                                    </p>
                                </div>
                            );
                        })}
                    </div>
                )}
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
