'use client';

// Paiement par carte des commandes en ligne, via Stripe Connect (compte Express du commerçant).
// Le client paie directement le compte Stripe du commerçant : Stockman ne détient jamais les
// fonds et ne prend aucune commission. L'inscription, l'espace commerçant et la page de paiement
// sont hébergés par Stripe ; Stockman ne fait que demander des liens au serveur et les ouvrir.
// Proposé à tous les plans, sans lien avec Wave et Orange Money (réservés au Sénégal).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2, CreditCard, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import { ecommerce as ecommerceApi, type StripeConnectStatus } from '../services/api';
import { useFeedback } from './ui/Feedback';
import Button from './ui/Button';

type BusyAction = 'onboarding' | 'dashboard' | 'enabled' | 'disconnect' | 'refresh' | null;

// Un lien Stripe ne s'ouvre que s'il mène bien chez Stripe, en HTTPS.
function isStripeUrl(value: string): boolean {
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && (url.hostname === 'stripe.com' || url.hostname.endsWith('.stripe.com'));
    } catch {
        return false;
    }
}

export default function StripeConnectPanel({ onStatusChange, onNotice }: {
    onStatusChange?: (status: StripeConnectStatus | null) => void;
    onNotice?: (tone: 'success' | 'error', message: string) => void;
} = {}) {
    const { t } = useTranslation();
    const { confirm: confirmDialog } = useFeedback();
    const [status, setStatus] = useState<StripeConnectStatus | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [busy, setBusy] = useState<BusyAction>(null);
    const lastSyncRef = useRef(0);
    const mountedRef = useRef(true);

    const applyStatus = useCallback((next: StripeConnectStatus) => {
        if (!mountedRef.current) return;
        setStatus(next);
        setLoadError(null);
        onStatusChange?.(next);
    }, [onStatusChange]);

    const load = useCallback(async (refresh: boolean, force = false) => {
        const now = Date.now();
        // Le retour sur l'onglet relit l'état, sans marteler le serveur à chaque focus.
        if (!force && now - lastSyncRef.current < 3000) return;
        lastSyncRef.current = now;
        try {
            applyStatus(await ecommerceApi.getStripeConnectStatus(refresh));
        } catch (err: any) {
            if (!mountedRef.current) return;
            setLoadError(err?.message || t('stripe_connect.load_error', 'Impossible de lire l’état du paiement par carte pour le moment.'));
        } finally {
            if (mountedRef.current) setLoading(false);
        }
    }, [applyStatus, t]);

    useEffect(() => {
        mountedRef.current = true;
        // Retour de l'inscription Stripe (?stripe_connect=return) : resynchroniser tout de suite.
        const params = new URLSearchParams(window.location.search);
        const returned = params.has('stripe_connect');
        if (returned) {
            params.delete('stripe_connect');
            const query = params.toString();
            window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
        }
        void load(returned, true);
        const onFocus = () => void load(true);
        const onVisibility = () => {
            if (document.visibilityState === 'visible') void load(true);
        };
        window.addEventListener('focus', onFocus);
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            mountedRef.current = false;
            window.removeEventListener('focus', onFocus);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [load]);

    // Le lien est demandé au clic puis ouvert dans un nouvel onglet : il expire vite,
    // il ne doit jamais être gardé en réserve ni réutilisé.
    const openStripeLink = async (kind: 'onboarding' | 'dashboard') => {
        setBusy(kind);
        setActionError(null);
        try {
            const link = kind === 'onboarding'
                ? await ecommerceApi.createStripeOnboardingLink()
                : await ecommerceApi.createStripeDashboardLink();
            if (link.status) applyStatus(link.status);
            if (!link.url || !isStripeUrl(link.url)) {
                throw new Error(t('stripe_connect.link_invalid', 'Stripe n’a pas renvoyé de lien sécurisé. Réessayez dans un instant.'));
            }
            const opened = window.open(link.url, '_blank', 'noopener,noreferrer');
            if (!opened) {
                setActionError(t('stripe_connect.popup_blocked', 'Votre navigateur a bloqué l’ouverture de la page Stripe. Autorisez les fenêtres pour ce site, puis réessayez.'));
            }
        } catch (err: any) {
            setActionError(err?.message || t('stripe_connect.link_error', 'Impossible d’ouvrir la page Stripe pour le moment.'));
            void load(true, true);
        } finally {
            if (mountedRef.current) setBusy(null);
        }
    };

    const toggleEnabled = async (enabled: boolean) => {
        setBusy('enabled');
        setActionError(null);
        try {
            applyStatus(await ecommerceApi.setStripeConnectEnabled(enabled));
            onNotice?.('success', enabled
                ? t('stripe_connect.enabled_notice', 'Le paiement par carte est proposé à vos clients.')
                : t('stripe_connect.disabled_notice', 'Le paiement par carte n’est plus proposé à vos clients.'));
        } catch (err: any) {
            setActionError(err?.message || t('stripe_connect.enabled_error', 'Impossible de changer ce réglage pour le moment.'));
            void load(true, true);
        } finally {
            if (mountedRef.current) setBusy(null);
        }
    };

    const disconnect = async () => {
        const confirmed = await confirmDialog({
            title: t('stripe_connect.disconnect_title', 'Déconnecter Stripe ?'),
            message: t('stripe_connect.disconnect_message', 'La carte disparaîtra de votre boutique et vos clients ne pourront plus payer par carte. Votre compte Stripe, votre argent et votre historique restent chez Stripe, et les commandes déjà payées restent remboursables depuis Stockman. Vous pourrez reconnecter le même compte plus tard.'),
            confirmLabel: t('stripe_connect.disconnect_confirm', 'Déconnecter'),
            danger: true,
        });
        if (!confirmed) return;
        setBusy('disconnect');
        setActionError(null);
        try {
            applyStatus(await ecommerceApi.disconnectStripeConnect());
            onNotice?.('success', t('stripe_connect.disconnected_notice', 'Stripe est déconnecté : la carte n’est plus proposée dans votre boutique.'));
        } catch (err: any) {
            setActionError(err?.message || t('stripe_connect.disconnect_error', 'Impossible de déconnecter Stripe pour le moment.'));
        } finally {
            if (mountedRef.current) setBusy(null);
        }
    };

    const refreshNow = async () => {
        setBusy('refresh');
        await load(true, true);
        if (mountedRef.current) setBusy(null);
    };

    const reason = status?.reason_code || '';
    const requirements = status?.requirements_summary || status?.requirements || {};
    const requirementsCount = typeof requirements.entries_count === 'number' ? requirements.entries_count : null;
    const actionRequired = Boolean(status?.requirements_action_required) || reason === 'action_required';
    const onboardingLabel = !status?.connected
        ? t('stripe_connect.connect', 'Connecter Stripe et activer la carte')
        : reason === 'disconnected'
            ? t('stripe_connect.reconnect', 'Reconnecter mon compte Stripe')
            : t('stripe_connect.continue_onboarding', 'Continuer l’inscription Stripe');

    const stateView = (() => {
        if (!status) return null;
        if (!status.eligible) {
            return {
                tone: 'neutral' as const,
                title: t('stripe_connect.not_eligible_title', 'Carte bancaire : boutiques en France, en euros'),
                text: t('stripe_connect.not_eligible_text', 'Le paiement par carte Stripe est proposé aux boutiques situées en France et facturant en euros. Votre boutique ne remplit pas encore ces conditions ; vos autres moyens de paiement restent inchangés.'),
            };
        }
        if (!status.platform_enabled || !(status.configured ?? status.platform_configured)) {
            return {
                tone: 'neutral' as const,
                title: t('stripe_connect.not_open_title', 'Le paiement par carte arrive bientôt'),
                text: t('stripe_connect.not_open_text', 'Stockman n’a pas encore ouvert le paiement par carte Stripe. Rien à faire de votre côté pour le moment : cette rubrique vous permettra de connecter votre compte dès l’ouverture.'),
            };
        }
        if (reason === 'closed') {
            return {
                tone: 'error' as const,
                title: t('stripe_connect.closed_title', 'Votre compte Stripe est fermé'),
                text: t('stripe_connect.closed_text', 'Stripe a fermé ce compte : la carte n’est plus proposée à vos clients. Contactez le support Stockman avant d’en ouvrir un autre.'),
            };
        }
        if (reason === 'rejected' || reason === 'unsupported') {
            return {
                tone: 'error' as const,
                title: t('stripe_connect.rejected_title', 'Stripe ne peut pas activer la carte pour ce compte'),
                text: t('stripe_connect.rejected_text', 'Après vérification, Stripe n’autorise pas les paiements par carte sur ce compte. Ouvrez votre espace Stripe pour voir le motif et, si possible, le corriger.'),
            };
        }
        if (status.card_available) {
            return {
                tone: 'success' as const,
                title: t('stripe_connect.active_title', 'Vos clients peuvent payer par carte'),
                text: status.payouts_enabled
                    ? t('stripe_connect.active_text', 'La carte est proposée dans votre boutique. Stripe verse l’argent directement sur votre compte bancaire, selon son calendrier de versement.')
                    : t('stripe_connect.active_no_payout_text', 'La carte est proposée dans votre boutique. Les versements vers votre compte bancaire ne sont pas encore actifs : vérifiez votre espace Stripe.'),
            };
        }
        if (status.charges_enabled && !status.enabled) {
            return {
                tone: 'neutral' as const,
                title: t('stripe_connect.paused_title', 'Carte prête, mais non proposée'),
                text: t('stripe_connect.paused_text', 'Votre compte Stripe peut encaisser par carte, mais vous avez retiré ce moyen de paiement de votre boutique. Réactivez-le quand vous voulez.'),
            };
        }
        if (actionRequired || reason === 'restricted') {
            return {
                tone: 'warning' as const,
                title: t('stripe_connect.action_required_title', 'Stripe attend des informations de votre part'),
                text: requirementsCount
                    ? t('stripe_connect.action_required_count_text', 'Il reste {{count}} point(s) à compléter chez Stripe pour activer ou garder la carte. Continuez l’inscription pour les fournir.', { count: requirementsCount })
                    : t('stripe_connect.action_required_text', 'Continuez l’inscription Stripe pour fournir les informations demandées et activer la carte.'),
            };
        }
        if (reason === 'verification_pending') {
            return {
                tone: 'warning' as const,
                title: t('stripe_connect.verification_title', 'Stripe vérifie votre compte'),
                text: t('stripe_connect.verification_text', 'Votre inscription est envoyée : Stripe vérifie vos informations. Revenez ici dans un moment, l’état se mettra à jour tout seul.'),
            };
        }
        if (status.connected && reason !== 'disconnected') {
            return {
                tone: 'warning' as const,
                title: t('stripe_connect.incomplete_title', 'Terminez votre inscription Stripe'),
                text: t('stripe_connect.incomplete_text', 'Votre compte Stripe est créé, mais l’inscription n’est pas terminée : la carte ne sera proposée à vos clients qu’une fois l’activation confirmée par Stripe.'),
            };
        }
        return {
            tone: 'neutral' as const,
            title: t('stripe_connect.not_connected_title', 'Encaissez par carte, directement sur votre compte'),
            text: t('stripe_connect.not_connected_text', 'Connectez un compte Stripe Express en quelques minutes : vos clients paieront par carte sur la page sécurisée de Stripe, et l’argent arrivera directement sur votre compte, sans passer par Stockman.'),
        };
    })();

    const showOnboarding = Boolean(status?.eligible && status.platform_enabled && (status.configured ?? status.platform_configured)
        && status.onboarding_available && !status.charges_enabled
        && !['closed', 'rejected', 'unsupported'].includes(reason));
    const showDashboard = Boolean(status?.connected && status.dashboard_available);
    const showToggle = Boolean(status?.connected && status.charges_enabled && reason !== 'closed');
    const showDisconnect = Boolean(status?.connected && reason !== 'disconnected' && reason !== 'closed');

    return (
        <section className="flex flex-col gap-4 rounded-3xl border border-white/10 bg-white/[0.02] p-5" aria-labelledby="stripe-connect-title">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h3 id="stripe-connect-title" className="flex items-center gap-2 text-base font-black text-white">
                        <CreditCard className="h-5 w-5 text-primary" aria-hidden="true" />
                        {t('stripe_connect.title', 'Paiement par carte (Stripe)')}
                    </h3>
                    <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-400">
                        {t('stripe_connect.intro', 'Vos clients paient par carte sur la page sécurisée de Stripe. L’argent est versé directement sur votre compte Stripe, puis sur votre compte bancaire : Stockman ne détient jamais ces fonds et ne prend aucune commission (0 %).')}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => void refreshNow()}
                    disabled={loading || busy !== null}
                    className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-bold text-slate-200 transition hover:bg-white/10 disabled:opacity-50"
                >
                    <RefreshCw className={`h-4 w-4 ${busy === 'refresh' ? 'animate-spin' : ''}`} aria-hidden="true" />
                    {t('stripe_connect.refresh', 'Actualiser')}
                </button>
            </div>

            {loading && !status ? (
                <p role="status" className="flex items-center gap-2 text-sm text-slate-300">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    {t('stripe_connect.loading', 'Lecture de l’état du paiement par carte…')}
                </p>
            ) : loadError && !status ? (
                <div role="alert" className="rounded-2xl border border-rose-400/30 bg-rose-500/10 p-4 text-sm leading-6 text-rose-100">
                    <p>{loadError}</p>
                    <button type="button" onClick={() => void refreshNow()} className="mt-2 font-bold underline underline-offset-4">
                        {t('stripe_connect.retry', 'Réessayer')}
                    </button>
                </div>
            ) : stateView && status ? (
                <>
                    <div className={`rounded-2xl border p-4 ${stateView.tone === 'success'
                        ? 'border-emerald-400/30 bg-emerald-500/[0.06]'
                        : stateView.tone === 'warning'
                            ? 'border-amber-400/30 bg-amber-500/[0.06]'
                            : stateView.tone === 'error'
                                ? 'border-rose-400/30 bg-rose-500/[0.06]'
                                : 'border-white/10 bg-white/[0.03]'}`}>
                        <p className="flex items-center gap-2 text-sm font-black text-white">
                            {stateView.tone === 'success'
                                ? <CheckCircle2 className="h-4 w-4 text-emerald-300" aria-hidden="true" />
                                : stateView.tone === 'warning' || stateView.tone === 'error'
                                    ? <AlertTriangle className={`h-4 w-4 ${stateView.tone === 'error' ? 'text-rose-300' : 'text-amber-300'}`} aria-hidden="true" />
                                    : <CreditCard className="h-4 w-4 text-slate-400" aria-hidden="true" />}
                            {stateView.title}
                            {status.connected && status.livemode === false && (
                                <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-black uppercase tracking-wide text-amber-200">
                                    {t('stripe_connect.test_mode', 'Mode test')}
                                </span>
                            )}
                        </p>
                        <p className="mt-1 text-sm leading-6 text-slate-300">{stateView.text}</p>
                        {status.sync_error && (
                            <p role="status" className="mt-2 text-xs leading-5 text-amber-200">
                                {t('stripe_connect.sync_error', 'La dernière synchronisation avec Stripe a échoué ({{error}}). L’état affiché peut être en retard ; actualisez dans un moment.', { error: status.sync_error })}
                            </p>
                        )}
                        {status.last_synced_at && (
                            <p className="mt-2 text-xs text-slate-500">
                                {t('stripe_connect.last_synced', 'Dernière synchronisation avec Stripe : {{date}}', {
                                    date: new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(status.last_synced_at)),
                                })}
                            </p>
                        )}
                    </div>

                    {showToggle && (
                        <div className="flex items-start justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                            <div>
                                <p className="text-sm font-black text-white">{t('stripe_connect.toggle_label', 'Proposer la carte dans ma boutique')}</p>
                                <p className="mt-1 text-sm leading-6 text-slate-400">
                                    {status.enabled
                                        ? t('stripe_connect.toggle_on_hint', 'Vos clients voient le paiement par carte en premier au moment de commander.')
                                        : t('stripe_connect.toggle_off_hint', 'La carte est retirée de votre boutique ; votre compte Stripe reste connecté.')}
                                </p>
                            </div>
                            <button
                                type="button"
                                role="switch"
                                aria-checked={status.enabled}
                                aria-label={t('stripe_connect.toggle_label', 'Proposer la carte dans ma boutique')}
                                disabled={busy !== null}
                                onClick={() => void toggleEnabled(!status.enabled)}
                                className={`relative h-7 w-12 shrink-0 rounded-full transition disabled:opacity-50 ${status.enabled ? 'bg-primary' : 'bg-white/15'}`}
                            >
                                <span aria-hidden="true" className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${status.enabled ? 'left-6' : 'left-1'}`} />
                            </button>
                        </div>
                    )}

                    {(showOnboarding || showDashboard || showDisconnect) && (
                        <div className="flex flex-wrap gap-2">
                            {showOnboarding && (
                                <Button type="button" variant="primary" size="md" loading={busy === 'onboarding'} disabled={busy !== null} onClick={() => void openStripeLink('onboarding')}>
                                    {onboardingLabel}
                                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                                </Button>
                            )}
                            {showDashboard && (
                                <Button type="button" variant="secondary" size="md" loading={busy === 'dashboard'} disabled={busy !== null} onClick={() => void openStripeLink('dashboard')}>
                                    {t('stripe_connect.dashboard', 'Ouvrir mon espace Stripe')}
                                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                                </Button>
                            )}
                            {showDisconnect && (
                                <Button type="button" variant="ghost" size="md" loading={busy === 'disconnect'} disabled={busy !== null} onClick={() => void disconnect()} className="text-rose-300 hover:bg-rose-500/10 hover:text-rose-200">
                                    {t('stripe_connect.disconnect', 'Déconnecter Stripe')}
                                </Button>
                            )}
                        </div>
                    )}

                    {actionError && <p role="alert" className="rounded-2xl border border-rose-400/30 bg-rose-500/10 p-4 text-sm font-semibold leading-6 text-rose-100">{actionError}</p>}

                    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-sm leading-6 text-slate-400">
                        <p className="font-black text-slate-200">{t('stripe_connect.money_title', 'Où va l’argent, et qui paie quoi')}</p>
                        <ul className="mt-2 list-disc space-y-1 pl-5">
                            <li>{t('stripe_connect.money_direct', 'Chaque paiement par carte est versé directement sur votre compte Stripe : Stockman ne reçoit, ne garde et ne reverse jamais cet argent.')}</li>
                            <li>{t('stripe_connect.money_commission', 'Commission Stockman : 0 %. Vous ne payez que les frais de Stripe, prélevés par Stripe sur vos encaissements selon ses tarifs en vigueur.')}</li>
                            <li>{t('stripe_connect.money_responsibility', 'Vous restez le vendeur : remboursements, litiges clients, TVA et obligations légales de vos ventes vous incombent. Les remboursements se font depuis la commande, dans Stockman.')}</li>
                        </ul>
                    </div>
                </>
            ) : null}
        </section>
    );
}
