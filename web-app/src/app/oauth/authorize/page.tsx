'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Bot, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { aiConnections, type AiConnectorStatus } from '@/services/api';
import Button from '@/components/ui/Button';
import { trWeb } from '../../../lib/webText';

// Écran de consentement OAuth : le commerçant choisit une seule boutique et
// peut retirer des droits demandés avant d'autoriser le client IA.
function ConsentContent() {
    const params = useSearchParams();
    const { t, i18n } = useTranslation();
    const requestedScopes = useMemo(
        () => (params.get('scope') || '').split(/\s+/).filter(Boolean),
        [params],
    );
    const [status, setStatus] = useState<AiConnectorStatus | null>(null);
    const [storeId, setStoreId] = useState<string>('');
    const [approvedScopes, setApprovedScopes] = useState<string[]>(requestedScopes);
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [needsLogin, setNeedsLogin] = useState(false);

    useEffect(() => { setApprovedScopes(requestedScopes); }, [requestedScopes]);

    useEffect(() => {
        const clientId = params.get('client_id') || undefined;
        aiConnections.getStatus(clientId)
            .then((next) => {
                setStatus(next);
                const active = next.stores.find((store) => store.store_id === next.active_store_id) || next.stores[0];
                setStoreId(active?.store_id || '');
                setApprovedScopes(requestedScopes.filter((scope) => {
                    const found = next.scopes.find((item) => item.scope === scope);
                    return found?.available;
                }));
            })
            .catch((err: any) => {
                if (err?.status === 401) {
                    sessionStorage.setItem(
                        'stockman_oauth_return',
                        `${window.location.pathname}${window.location.search}`,
                    );
                    setNeedsLogin(true);
                } else {
                    setError(err?.message || t('ai_connections.consent_load_error', 'Demande d’autorisation illisible.'));
                }
            })
            .finally(() => setLoading(false));
        // Les paramètres OAuth sont figés pour cette demande.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const decide = async (approved: boolean) => {
        setSubmitting(true);
        setError(null);
        try {
            const result = await aiConnections.consent({
                client_id: params.get('client_id') || '',
                redirect_uri: params.get('redirect_uri') || '',
                response_type: params.get('response_type') || 'code',
                code_challenge: params.get('code_challenge') || '',
                code_challenge_method: params.get('code_challenge_method') || 'S256',
                scope: params.get('scope') || '',
                state: params.get('state') || undefined,
                resource: params.get('resource') || undefined,
                store_id: storeId || null,
                approved_scopes: approvedScopes,
                approved,
            });
            window.location.assign(result.redirect_url);
        } catch (err: any) {
            setError(err?.message || t('ai_connections.consent_error', 'Autorisation impossible.'));
            setSubmitting(false);
        }
    };

    if (loading) {
        return <main className="mx-auto max-w-2xl px-6 py-16 text-sm text-slate-400">{t('ai_connections.loading', 'Chargement des connexions IA…')}</main>;
    }

    if (needsLogin) {
        return (
            <main className="mx-auto max-w-2xl px-6 py-16">
                <section className="glass-card p-8">
                    <h1 className="text-2xl font-black text-white">{t('ai_connections.login_title', 'Connectez-vous à Stockman')}</h1>
                    <p className="mt-3 text-sm leading-6 text-slate-400">
                        {t('ai_connections.login_text', 'Connectez-vous avec le compte du propriétaire ou d’un administrateur de la boutique. Vous reviendrez ensuite à cette demande d’autorisation.')}
                    </p>
                    <Button className="mt-6" onClick={() => window.location.assign('/')}>
                        {t('ai_connections.login', 'Se connecter')}
                    </Button>
                </section>
            </main>
        );
    }

    if (!status) {
        return (
            <main className="mx-auto max-w-2xl px-6 py-16">
                <section className="glass-card border border-rose-500/30 p-8">
                    <h1 className="text-2xl font-black text-white">{t('ai_connections.consent_title', 'Autoriser un client IA')}</h1>
                    <p className="mt-3 text-sm text-rose-200">{error}</p>
                </section>
            </main>
        );
    }

    const clientName = status.client?.client_name || t('ai_connections.client', 'Un client IA');
    const requested = status.scopes.filter((item) => requestedScopes.includes(item.scope));

    return (
        <main className="mx-auto max-w-2xl px-6 py-12">
            <section className="glass-card p-8">
                <p className="flex items-center gap-2 text-xs font-black uppercase tracking-[0.2em] text-primary">
                    <Bot size={16} /> {trWeb('web_text.stockman_e14846', 'Stockman')} </p>
                <h1 className="mt-4 text-3xl font-black text-white">
                    {t('ai_connections.consent_heading', '{{client}} demande l’accès à votre boutique', { client: clientName })}
                </h1>
                {status.client?.client_uri ? (
                    <p className="mt-2 break-all text-xs text-slate-500">{status.client.client_uri}</p>
                ) : null}
                <p className="mt-3 text-sm leading-6 text-slate-400">
                    {t('ai_connections.consent_intro', 'Choisissez la boutique et les droits accordés. Vous pourrez révoquer cette connexion à tout moment dans Réglages, Sécurité, Connexions IA. Aucun mot de passe ni clé de paiement ne sera transmis.')}
                </p>

                {!status.enabled ? (
                    <p className="mt-5 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
                        {t('ai_connections.closed_note', 'L’adresse est prête, mais aucun client IA ne peut encore se connecter. Stockman l’ouvrira après vérification en production.')}
                    </p>
                ) : null}
                {error ? <p className="mt-5 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-100">{error}</p> : null}

                <label className="mt-7 block text-sm font-bold text-white" htmlFor="ai-store">
                    {t('ai_connections.store', 'Boutique autorisée')}
                </label>
                <select
                    id="ai-store"
                    value={storeId}
                    onChange={(event) => setStoreId(event.target.value)}
                    className="mt-2 w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none focus:border-primary/60"
                >
                    {status.stores.map((store) => (
                        <option key={store.store_id || 'default'} value={store.store_id || ''} className="bg-slate-900">
                            {store.name}{store.city ? ` · ${store.city}` : ''}
                        </option>
                    ))}
                </select>

                <fieldset className="mt-7">
                    <legend className="flex items-center gap-2 text-sm font-bold text-white">
                        <ShieldCheck size={16} className="text-primary" />
                        {t('ai_connections.scopes', 'Droits demandés')}
                    </legend>
                    <div className="mt-3 space-y-2">
                        {requested.map((item) => {
                            const checked = approvedScopes.includes(item.scope);
                            return (
                                <label
                                    key={item.scope}
                                    className={`flex items-start gap-3 rounded-2xl border px-4 py-3 ${item.available ? 'border-white/10 bg-white/[0.03]' : 'border-white/5 bg-white/[0.01] opacity-60'}`}
                                >
                                    <input
                                        type="checkbox"
                                        checked={checked}
                                        disabled={!item.available}
                                        onChange={(event) => setApprovedScopes((current) => event.target.checked
                                            ? [...current, item.scope]
                                            : current.filter((scope) => scope !== item.scope))}
                                        className="mt-1 h-4 w-4 accent-emerald-500"
                                    />
                                    <span>
                                        <span className="block text-sm font-bold text-white">
                                            {i18n.language?.startsWith('en') ? item.label_en : item.label_fr}
                                        </span>
                                        <span className="mt-0.5 block text-xs text-slate-500">
                                            {item.write
                                                ? t('ai_connections.write_scope', 'Écriture : le client IA devra demander votre confirmation avant chaque modification.')
                                                : t('ai_connections.read_scope', 'Lecture seule.')}
                                            {!item.available ? ` ${t('ai_connections.unavailable_scope', 'Indisponible pour cette boutique.')}` : ''}
                                        </span>
                                    </span>
                                </label>
                            );
                        })}
                    </div>
                </fieldset>

                <p className="mt-6 break-all text-xs leading-5 text-slate-500">
                    {t('ai_connections.redirect_note', 'Après votre choix, vous serez renvoyé vers : {{url}}', { url: params.get('redirect_uri') || '' })}
                </p>
                <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                    <Button variant="secondary" disabled={submitting} onClick={() => void decide(false)}>
                        {t('ai_connections.refuse', 'Refuser')}
                    </Button>
                    <Button
                        disabled={submitting || !status.enabled || approvedScopes.length === 0}
                        loading={submitting}
                        onClick={() => void decide(true)}
                    >
                        {t('ai_connections.authorize', 'Autoriser')}
                    </Button>
                </div>
            </section>
        </main>
    );
}

export default function AiAuthorizePage() {
    useTranslation();
    return (
        <Suspense fallback={<main className="mx-auto max-w-2xl px-6 py-16 text-sm text-slate-400">{trWeb('web_text.chargement_01cba1', 'Chargement…')}</main>}>
            <ConsentContent />
        </Suspense>
    );
}
