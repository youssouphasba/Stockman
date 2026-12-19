'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Bot, Copy, ExternalLink, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { aiConnections, type AiConnection, type AiConnectorActivity, type AiConnectorStatus } from '../services/api';
import { useFeedback } from './ui/Feedback';
import Button from './ui/Button';

type Props = { onNotice?: (message: string, tone?: 'success' | 'error') => void };

type ProviderId = 'claude' | 'chatgpt' | 'other';

const PROVIDER_URLS: Record<Exclude<ProviderId, 'other'>, string> = {
    claude: 'https://claude.ai/customize/connectors',
    chatgpt: 'https://chatgpt.com/plugins',
};

// Le client IA s'enregistre lui-même : on reconnaît Claude et ChatGPT à leur
// nom, tout le reste tombe dans « Autre IA ». Aucune adresse technique n'est
// montrée sur les cartes Claude et ChatGPT.
const providerOf = (connection: AiConnection): ProviderId => {
    const name = String(connection.client_name || '').toLowerCase();
    if (/claude|anthropic/.test(name)) return 'claude';
    if (/chatgpt|openai/.test(name)) return 'chatgpt';
    return 'other';
};

const formatDate = (value?: string | null) => {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
};

// Connexions IA du commerçant : cartes simples Claude, ChatGPT et Autre IA,
// parcours guidé en 3 étapes, droits accordés, journal des appels et
// déconnexion immédiate. L'adresse du connecteur n'apparaît que dans
// « Autre IA ». Aucun jeton affiché.
export default function AiConnectionsPanel({ onNotice }: Props) {
    const { t, i18n } = useTranslation();
    const { confirm } = useFeedback();
    const [status, setStatus] = useState<AiConnectorStatus | null>(null);
    const [connections, setConnections] = useState<AiConnection[]>([]);
    const [activity, setActivity] = useState<AiConnectorActivity[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [revoking, setRevoking] = useState<string | null>(null);
    const [guide, setGuide] = useState<ProviderId | null>(null);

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
        if (!status) return false;
        try {
            await navigator.clipboard.writeText(status.mcp_url);
            return true;
        } catch {
            onNotice?.(t('ai_connections.copy_error', 'Copie impossible : sélectionnez l’adresse manuellement.'), 'error');
            return false;
        }
    };

    // Copie automatique de l'adresse Stockman, puis ouverture de la page du
    // fournisseur : le commerçant n'a plus qu'à coller. Ni Claude ni ChatGPT
    // ne permettent une installation en un clic depuis Stockman.
    const copyAndOpen = async (provider: Exclude<ProviderId, 'other'>) => {
        if (await copyUrl()) {
            onNotice?.(t('ai_connections.copied_open', 'Adresse Stockman copiée : collez-la dans la page qui s’ouvre.'));
        }
        window.open(PROVIDER_URLS[provider], '_blank', 'noopener,noreferrer');
    };

    const disconnect = async (connection: AiConnection) => {
        const confirmed = await confirm({
            title: t('ai_connections.disconnect_title', 'Déconnecter {{client}} ?', { client: connection.client_name }),
            message: t('ai_connections.revoke_message', '{{client}} ne pourra plus accéder à {{store}}. La révocation est immédiate.', {
                client: connection.client_name,
                store: connection.store_name || t('ai_connections.this_store', 'cette boutique'),
            }),
            confirmLabel: t('ai_connections.disconnect', 'Déconnecter'),
            danger: true,
        });
        if (!confirmed) return;
        setRevoking(connection.connection_id);
        try {
            await aiConnections.revoke(connection.connection_id);
            onNotice?.(t('ai_connections.disconnected', 'Connexion IA déconnectée.'));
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

    const providers: { id: ProviderId; name: string; use: string }[] = [
        {
            id: 'claude',
            name: 'Claude',
            use: t('ai_connections.claude_use', 'Demandez à Claude de regarder vos produits, votre stock et vos ventes, et de préparer vos modifications.'),
        },
        {
            id: 'chatgpt',
            name: 'ChatGPT',
            use: t('ai_connections.chatgpt_use', 'Demandez à ChatGPT de regarder vos produits, votre stock et vos ventes, et de préparer vos modifications.'),
        },
        {
            id: 'other',
            name: t('ai_connections.other_name', 'Autre IA'),
            use: t('ai_connections.other_use', 'Pour un autre assistant IA, ou si la personne qui vous aide demande l’adresse technique.'),
        },
    ];

    const stepsFor = (provider: ProviderId): string[] => {
        if (provider === 'claude') {
            return [
                t('ai_connections.claude_step1', 'Utilisez le bouton ci-dessous : nous copions l’adresse Stockman et nous ouvrons Claude. Dans Claude, choisissez Ajouter, puis Connecteur personnalisé.'),
                t('ai_connections.claude_step2', 'Collez l’adresse, nommez le connecteur « Stockman », laissez les réglages détectés par Claude (si Claude demande comment il s’identifie, choisissez « Register automatically »), puis Ajouter et Connecter.'),
                t('ai_connections.claude_step3', 'Stockman s’ouvre : choisissez votre boutique et les droits accordés, puis autorisez. Revenez ensuite ici, la carte Claude passera à « Connecté ».'),
            ];
        }
        if (provider === 'chatgpt') {
            return [
                t('ai_connections.chatgpt_step1', 'Utilisez le bouton ci-dessous : nous copions l’adresse Stockman et nous ouvrons ChatGPT sur le web. Ouvrez Plugins, choisissez +, puis « Add custom MCP server ».'),
                t('ai_connections.chatgpt_step2', 'Nommez-le « Stockman », collez l’adresse dans « Server URL », laissez la connexion par compte Stockman (OAuth), acceptez l’avertissement de ChatGPT, puis « Create as a plugin ».'),
                t('ai_connections.chatgpt_step3', 'Stockman s’ouvre : choisissez votre boutique et les droits accordés, puis autorisez. Revenez ensuite ici, la carte ChatGPT passera à « Connecté ».'),
            ];
        }
        return [
            t('ai_connections.other_step', 'Donnez l’adresse ci-dessous à votre assistant IA. Il vous enverra sur Stockman pour choisir une boutique et les droits accordés.'),
        ];
    };

    const revoked = connections.filter((connection) => connection.status !== 'active');

    return (
        <div className="space-y-6">
            <div>
                <p className="flex items-center gap-2 text-sm leading-6 text-slate-400">
                    <Bot size={18} className="shrink-0 text-primary" />
                    {t('ai_connections.intro_cards', 'Connectez l’assistant IA que vous utilisez déjà. Il travaillera sur une seule boutique, avec les droits que vous choisissez. Aucun mot de passe ni clé de paiement ne lui est transmis, et vous pouvez le déconnecter à tout moment.')}
                </p>
                {!status.enabled ? (
                    <p className="mt-3 text-xs leading-5 text-amber-200">
                        {t('ai_connections.closed_note_cards', 'Les connexions IA ne sont pas encore ouvertes par Stockman : les boutons Connecter s’activeront après vérification en production.')}
                    </p>
                ) : null}
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
                {providers.map((provider) => {
                    const active = connections.filter(
                        (connection) => connection.status === 'active' && providerOf(connection) === provider.id,
                    );
                    const connected = active.length > 0;
                    const open = guide === provider.id;
                    return (
                        <article key={provider.id} className="flex flex-col rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                            <div className="flex items-center justify-between gap-3">
                                <h4 className="font-black text-white">{provider.name}</h4>
                                <span className={connected
                                    ? 'rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-1 text-[11px] font-bold text-emerald-200'
                                    : 'rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-bold text-slate-400'}
                                >
                                    {connected
                                        ? t('ai_connections.connected', 'Connecté')
                                        : t('ai_connections.not_connected', 'Non connecté')}
                                </span>
                            </div>
                            <p className="mt-2 text-sm leading-6 text-slate-400">{provider.use}</p>

                            {active.map((connection) => (
                                <div key={connection.connection_id} className="mt-3 border-t border-white/10 pt-3">
                                    <p className="text-xs text-slate-500">
                                        {connection.store_name || '—'}
                                        {' · '}{t('ai_connections.last_used', 'dernier appel : {{date}}', { date: formatDate(connection.last_used_at) })}
                                    </p>
                                    <p className="mt-2 text-[11px] font-bold uppercase tracking-widest text-slate-500">
                                        {t('ai_connections.permissions_label', 'Autorisations')}
                                    </p>
                                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                                        {connection.scopes.map((scope) => (
                                            <span key={scope} className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-1 text-[11px] font-bold text-emerald-200">
                                                {scopeLabel(scope)}
                                            </span>
                                        ))}
                                    </div>
                                    <button
                                        type="button"
                                        disabled={revoking === connection.connection_id}
                                        onClick={() => void disconnect(connection)}
                                        className="mt-3 inline-flex items-center gap-2 rounded-xl bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-300 transition hover:bg-rose-500 hover:text-white disabled:opacity-50"
                                    >
                                        {t('ai_connections.disconnect', 'Déconnecter')}
                                    </button>
                                </div>
                            ))}

                            <div className="mt-4">
                                <Button
                                    variant={connected ? 'secondary' : 'primary'}
                                    disabled={!status.enabled}
                                    onClick={() => setGuide(open ? null : provider.id)}
                                >
                                    {connected
                                        ? t('ai_connections.connect_another', 'Connecter une autre boutique')
                                        : t('ai_connections.connect', 'Connecter')}
                                </Button>
                            </div>

                            {open ? (
                                <div className="mt-4 space-y-3 border-t border-white/10 pt-4">
                                    <ol className="list-decimal space-y-2 pl-5 text-sm leading-6 text-slate-300">
                                        {stepsFor(provider.id).map((step, index) => (
                                            <li key={index}>{step}</li>
                                        ))}
                                    </ol>
                                    {provider.id === 'claude' ? (
                                        <p className="text-xs leading-5 text-slate-500">
                                            {t('ai_connections.claude_note', 'Compte Claude gratuit : un seul connecteur personnalisé. Compte Team ou Enterprise : un responsable de l’organisation doit d’abord ajouter Stockman, vous pourrez ensuite vous connecter.')}
                                        </p>
                                    ) : null}
                                    {provider.id === 'chatgpt' ? (
                                        <p className="text-xs leading-5 text-slate-500">
                                            {t('ai_connections.chatgpt_note', 'ChatGPT n’accepte cette connexion que sur le web, pas dans son application mobile. Selon votre compte ChatGPT, elle peut être limitée à la lecture (Pro) ou réservée aux administrateurs (Business, Enterprise) ; si « Add custom MCP server » n’apparaît pas, votre compte ne la permet pas.')}
                                        </p>
                                    ) : null}
                                    {provider.id !== 'other' ? (
                                        <Button variant="primary" onClick={() => void copyAndOpen(provider.id as Exclude<ProviderId, 'other'>)}>
                                            <ExternalLink size={16} />
                                            {provider.id === 'claude'
                                                ? t('ai_connections.guide_open_claude', 'Copier l’adresse et ouvrir Claude')
                                                : t('ai_connections.guide_open_chatgpt', 'Copier l’adresse et ouvrir ChatGPT')}
                                        </Button>
                                    ) : (
                                        <div className="space-y-3">
                                            <p className="text-xs font-bold uppercase tracking-widest text-slate-500">
                                                {t('ai_connections.advanced_address', 'Adresse du connecteur (utilisateurs avancés)')}
                                            </p>
                                            <code className="block break-all rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-emerald-200">
                                                {status.mcp_url}
                                            </code>
                                            <p className="text-xs leading-5 text-slate-500">
                                                {t('ai_connections.api_note', 'API équivalente pour les assistants qui ne parlent pas MCP : GET /api/ai-connector/tools et POST /api/ai-connector/tools/{outil}, avec le même compte Stockman autorisé.')}
                                            </p>
                                            <Button
                                                variant="secondary"
                                                onClick={() => void copyUrl().then((ok) => {
                                                    if (ok) onNotice?.(t('ai_connections.copied', 'Adresse du connecteur copiée.'));
                                                })}
                                            >
                                                <Copy size={16} /> {t('ai_connections.copy', 'Copier')}
                                            </Button>
                                        </div>
                                    )}
                                    <div>
                                        <Button variant="secondary" size="sm" onClick={() => void load()}>
                                            <RefreshCw size={14} /> {t('ai_connections.refresh_after', 'J’ai terminé, vérifier la connexion')}
                                        </Button>
                                    </div>
                                </div>
                            ) : null}
                        </article>
                    );
                })}
            </div>

            {revoked.length > 0 ? (
                <div>
                    <h4 className="text-sm font-black uppercase tracking-widest text-slate-300">
                        {t('ai_connections.revoked_list', 'Connexions déconnectées')}
                    </h4>
                    <ul className="mt-2 space-y-1 text-sm text-slate-500">
                        {revoked.map((connection) => (
                            <li key={connection.connection_id}>
                                {connection.client_name} · {connection.store_name || '—'} · {t('ai_connections.revoked_status', 'révoquée')}
                            </li>
                        ))}
                    </ul>
                </div>
            ) : null}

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
