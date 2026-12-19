'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Bot, Copy, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { aiConnections, type AiConnection, type AiConnectorActivity, type AiConnectorStatus } from '../services/api';
import { useFeedback } from './ui/Feedback';
import Button from './ui/Button';

type Props = { onNotice?: (message: string, tone?: 'success' | 'error') => void };

const formatDate = (value?: string | null) => {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
};

// Connexions IA du commerçant : adresse MCP à donner à son client IA, droits
// accordés, journal des appels et révocation immédiate. Aucun jeton affiché.
export default function AiConnectionsPanel({ onNotice }: Props) {
    const { t, i18n } = useTranslation();
    const { confirm } = useFeedback();
    const [status, setStatus] = useState<AiConnectorStatus | null>(null);
    const [connections, setConnections] = useState<AiConnection[]>([]);
    const [activity, setActivity] = useState<AiConnectorActivity[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [revoking, setRevoking] = useState<string | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const [nextStatus, nextConnections, nextActivity] = await Promise.all([
                aiConnections.getStatus(),
                aiConnections.list(),
                aiConnections.activity(30),
            ]);
            setStatus(nextStatus);
            setConnections(nextConnections.connections);
            setActivity(nextActivity.activity);
        } catch (err: any) {
            setError(err?.message || t('ai_connections.load_error', 'Connexions IA indisponibles pour le moment.'));
        } finally {
            setLoading(false);
        }
    }, [t]);

    useEffect(() => { void load(); }, [load]);

    const scopeLabel = (scope: string) => {
        const found = status?.scopes.find((item) => item.scope === scope);
        if (!found) return scope;
        return i18n.language?.startsWith('en') ? found.label_en : found.label_fr;
    };

    const copyUrl = async () => {
        if (!status) return;
        try {
            await navigator.clipboard.writeText(status.mcp_url);
            onNotice?.(t('ai_connections.copied', 'Adresse du connecteur copiée.'));
        } catch {
            onNotice?.(t('ai_connections.copy_error', 'Copie impossible : sélectionnez l’adresse manuellement.'), 'error');
        }
    };

    const revoke = async (connection: AiConnection) => {
        const confirmed = await confirm({
            title: t('ai_connections.revoke_title', 'Révoquer cette connexion IA ?'),
            message: t('ai_connections.revoke_message', '{{client}} ne pourra plus accéder à {{store}}. La révocation est immédiate.', {
                client: connection.client_name,
                store: connection.store_name || t('ai_connections.this_store', 'cette boutique'),
            }),
            confirmLabel: t('ai_connections.revoke', 'Révoquer'),
            danger: true,
        });
        if (!confirmed) return;
        setRevoking(connection.connection_id);
        try {
            await aiConnections.revoke(connection.connection_id);
            onNotice?.(t('ai_connections.revoked', 'Connexion IA révoquée.'));
            await load();
        } catch (err: any) {
            onNotice?.(err?.message || t('ai_connections.revoke_error', 'Révocation impossible.'), 'error');
        } finally {
            setRevoking(null);
        }
    };

    if (loading && !status) {
        return <p className="text-sm text-slate-400">{t('ai_connections.loading', 'Chargement des connexions IA…')}</p>;
    }
    if (!status) {
        return (
            <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4">
                <p className="text-sm text-rose-200">{error}</p>
                <Button variant="secondary" size="sm" className="mt-3" onClick={() => void load()}>
                    <RefreshCw size={14} /> {t('ai_connections.retry', 'Réessayer')}
                </Button>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                <p className="flex items-center gap-2 text-sm font-black text-white">
                    <Bot size={18} className="text-primary" />
                    {status.enabled
                        ? t('ai_connections.open', 'Connecteur ouvert par Stockman')
                        : t('ai_connections.closed', 'Connecteur pas encore ouvert par Stockman')}
                </p>
                <p className="mt-2 text-sm leading-6 text-slate-400">
                    {t('ai_connections.intro', 'Donnez cette adresse à votre client IA, par exemple Claude. Il vous demandera de choisir une boutique et les droits accordés. Aucun mot de passe ni clé de paiement ne lui est transmis.')}
                </p>
                <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                    <code className="min-w-0 flex-1 break-all rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-emerald-200">
                        {status.mcp_url}
                    </code>
                    <Button variant="secondary" onClick={() => void copyUrl()} disabled={!status.enabled}>
                        <Copy size={16} /> {t('ai_connections.copy', 'Copier')}
                    </Button>
                </div>
                {!status.enabled ? (
                    <p className="mt-3 text-xs leading-5 text-amber-200">
                        {t('ai_connections.closed_note', 'L’adresse est prête, mais aucun client IA ne peut encore se connecter. Stockman l’ouvrira après vérification en production.')}
                    </p>
                ) : null}
            </div>

            <div>
                <h4 className="flex items-center gap-2 text-sm font-black uppercase tracking-widest text-slate-300">
                    <ShieldCheck size={16} className="text-primary" />
                    {t('ai_connections.connections', 'Connexions accordées')}
                </h4>
                {connections.length === 0 ? (
                    <p className="mt-3 text-sm text-slate-500">{t('ai_connections.none', 'Aucun client IA n’est connecté à votre boutique.')}</p>
                ) : (
                    <div className="mt-3 space-y-3">
                        {connections.map((connection) => (
                            <article key={connection.connection_id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                    <div>
                                        <p className="font-black text-white">{connection.client_name}</p>
                                        <p className="mt-1 text-xs text-slate-500">
                                            {connection.store_name || '—'} · {connection.status === 'active'
                                                ? t('ai_connections.active', 'active')
                                                : t('ai_connections.revoked_status', 'révoquée')}
                                            {' · '}{t('ai_connections.created', 'créée le {{date}}', { date: formatDate(connection.created_at) })}
                                            {' · '}{t('ai_connections.last_used', 'dernier appel : {{date}}', { date: formatDate(connection.last_used_at) })}
                                        </p>
                                    </div>
                                    {connection.status === 'active' ? (
                                        <button
                                            type="button"
                                            disabled={revoking === connection.connection_id}
                                            onClick={() => void revoke(connection)}
                                            className="inline-flex items-center gap-2 rounded-xl bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-300 transition hover:bg-rose-500 hover:text-white disabled:opacity-50"
                                        >
                                            <Trash2 size={14} /> {t('ai_connections.revoke', 'Révoquer')}
                                        </button>
                                    ) : null}
                                </div>
                                <div className="mt-3 flex flex-wrap gap-2">
                                    {connection.scopes.map((scope) => (
                                        <span key={scope} className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-1 text-[11px] font-bold text-emerald-200">
                                            {scopeLabel(scope)}
                                        </span>
                                    ))}
                                </div>
                            </article>
                        ))}
                    </div>
                )}
            </div>

            <div>
                <h4 className="text-sm font-black uppercase tracking-widest text-slate-300">
                    {t('ai_connections.activity', 'Derniers appels')}
                </h4>
                {activity.length === 0 ? (
                    <p className="mt-3 text-sm text-slate-500">{t('ai_connections.no_activity', 'Aucun appel pour le moment.')}</p>
                ) : (
                    <ul className="mt-3 divide-y divide-white/5 rounded-2xl border border-white/10 bg-white/[0.03]">
                        {activity.map((item) => (
                            <li key={item.call_id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                                <span className="text-slate-200">
                                    <strong>{item.client_name}</strong> · {item.tool}
                                    {item.write ? ` · ${t('ai_connections.write', 'écriture')}` : ''}
                                </span>
                                <span className={item.status === 'success' ? 'text-emerald-300' : 'text-amber-300'}>
                                    {item.status === 'success'
                                        ? t('ai_connections.success', 'réussi')
                                        : item.status === 'denied'
                                            ? t('ai_connections.denied', 'refusé')
                                            : t('ai_connections.failed', 'échoué')}
                                    {' · '}{formatDate(item.created_at)}
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </div>
    );
}
