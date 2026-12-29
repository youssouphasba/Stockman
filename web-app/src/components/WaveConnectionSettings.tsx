'use client';

// Connexion Wave Business du commerçant (QR dynamique en caisse et en boutique).
// La clé API et le secret webhook sont saisis une fois, envoyés au serveur, puis
// effacés de l'écran : ils ne sont jamais réaffichés, seul l'état « configuré »
// est visible. L'argent va directement sur le compte Wave du commerçant.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, Circle, Copy, Loader2, QrCode } from 'lucide-react';
import { inputClass } from './ui/Field';
import { isWaveConnected, wave as waveApi, type WaveStatus } from '../services/api';
import { trWeb } from '../lib/webText';
import { useTranslation } from 'react-i18next';

export default function WaveConnectionSettings({ disabled = false, onStatusChange }: {
    disabled?: boolean;
    /** Prévient la carte paiement : Wave est proposé dès que la connexion est active. */
    onStatusChange?: (connected: boolean) => void;
}) {
    useTranslation();
    const [status, setStatus] = useState<WaveStatus | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [busy, setBusy] = useState<'connect' | 'disconnect' | null>(null);
    const [apiKey, setApiKey] = useState('');
    const [webhookSecret, setWebhookSecret] = useState('');
    const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
    const [copied, setCopied] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const mountedRef = useRef(true);

    useEffect(() => {
        mountedRef.current = true;
        return () => { mountedRef.current = false; };
    }, []);

    const applyStatus = useCallback((next: WaveStatus | null) => {
        if (!mountedRef.current) return;
        setStatus(next);
        onStatusChange?.(isWaveConnected(next));
    }, [onStatusChange]);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const next = await waveApi.status();
            if (!mountedRef.current) return;
            setLoadError(false);
            applyStatus(next);
        } catch {
            if (!mountedRef.current) return;
            setLoadError(true);
            applyStatus(null);
        } finally {
            if (mountedRef.current) setLoading(false);
        }
    }, [applyStatus]);

    useEffect(() => { void load(); }, [load]);

    const connected = isWaveConnected(status);
    useEffect(() => {
        if (connected) setExpanded(true);
    }, [connected]);
    const canSubmit = !disabled && !busy && apiKey.trim().length > 0 && webhookSecret.trim().length > 0;

    async function connect() {
        if (!canSubmit) return;
        setBusy('connect');
        setFeedback(null);
        try {
            const next = await waveApi.updateConnection({
                api_key: apiKey.trim(),
                webhook_secret: webhookSecret.trim(),
            });
            // Les secrets ne restent jamais dans l'écran après l'enregistrement.
            setApiKey('');
            setWebhookSecret('');
            applyStatus(next);
            setFeedback({
                tone: 'success',
                message: trWeb('web_text.wave_est_connecte_vos_clients_paient_0f91f7', 'Wave est connecté : vos clients paient par QR code ou lien, montant déjà rempli, en caisse et sur votre boutique.'),
            });
        } catch (error) {
            setFeedback({
                tone: 'error',
                message: error instanceof Error && error.message
                    ? error.message
                    : trWeb('web_text.connexion_wave_impossible_verifiez_la_cle_170b02', 'Connexion Wave impossible. Vérifiez la clé API et le secret webhook, puis réessayez.'),
            });
        } finally {
            if (mountedRef.current) setBusy(null);
        }
    }

    async function disconnect() {
        if (disabled || busy) return;
        if (!window.confirm(trWeb('web_text.deconnecter_wave_le_qr_code_dynamique_07f96a', 'Déconnecter Wave ? Le QR code dynamique Wave ne sera plus proposé en caisse ni sur votre boutique. Votre numéro Wave reste affiché si vous l’avez renseigné.'))) return;
        setBusy('disconnect');
        setFeedback(null);
        try {
            const next = await waveApi.disconnect();
            setApiKey('');
            setWebhookSecret('');
            applyStatus(next);
            setFeedback({ tone: 'success', message: trWeb('web_text.wave_est_deconnecte_aa5c18', 'Wave est déconnecté.') });
        } catch (error) {
            setFeedback({
                tone: 'error',
                message: error instanceof Error && error.message ? error.message : trWeb('web_text.deconnexion_wave_impossible_pour_le_moment_b85339', 'Déconnexion Wave impossible pour le moment.'),
            });
        } finally {
            if (mountedRef.current) setBusy(null);
        }
    }

    async function copyWebhookUrl() {
        if (!status?.webhook_url) return;
        try {
            await navigator.clipboard.writeText(status.webhook_url);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2500);
        } catch {
            setCopied(false);
        }
    }

    const step = (number: string, title: string, description: string) => (
        <div className="flex gap-3">
            <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1DC3FF] text-xs font-black text-[#06202E]">{number}</span>
            <div>
                <p className="text-sm font-bold text-white">{title}</p>
                <p className="mt-0.5 text-xs leading-5 text-slate-500">{description}</p>
            </div>
        </div>
    );

    const secretField = (
        label: string,
        value: string,
        onChange: (value: string) => void,
        placeholder: string,
        configured: boolean | undefined,
        fieldName: string,
    ) => (
        <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-slate-300">{label}</span>
            <input
                name={fieldName}
                type="password"
                autoComplete="new-password"
                data-lpignore="true"
                data-1p-ignore="true"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={value}
                placeholder={configured ? trWeb('web_text.deja_enregistre_collez_en_un_nouveau_c45d16', 'Déjà enregistré — collez-en un nouveau pour le remplacer') : placeholder}
                disabled={disabled || Boolean(busy)}
                onChange={(event) => onChange(event.target.value)}
                className={inputClass}
            />
        </label>
    );

    return (
        <div className="flex flex-col gap-3 border-t border-white/10 pt-4 md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-black text-white">{trWeb('web_text.qr_dynamique_wave_caisse_et_boutique_c2496d', 'QR dynamique Wave Business (optionnel — automatique)')}</p>
                        {loading ? (
                            <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-hidden="true" />
                        ) : (
                            <span className={`inline-flex items-center gap-1.5 text-xs font-bold ${connected ? 'text-emerald-300' : 'text-slate-500'}`}>
                                {connected ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : <Circle className="h-4 w-4" aria-hidden="true" />}
                                {connected ? trWeb('web_text.connecte_ce0995', 'Connecté') : 'Option avancée'}
                            </span>
                        )}
                    </div>
                    <p className="mt-1 text-xs leading-5 text-slate-500">
                        {connected
                            ? 'Vos clients paient par QR code ou lien avec montant déjà rempli et validation automatique.'
                            : 'Votre numéro Wave ci-dessus suffit pour encaisser. Ouvrez cette option uniquement si vous avez un compte Wave Business API.'}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => setExpanded((prev) => !prev)}
                    aria-expanded={expanded}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:bg-white/10"
                >
                    {expanded ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
                    {expanded ? 'Masquer' : 'Configurer avec Wave Business API'}
                </button>
            </div>

            {expanded && (
                loadError && !loading ? (
                    <div className="flex flex-col gap-2">
                        <p className="text-xs leading-5 text-slate-500">{trWeb('web_text.l_etat_de_la_connexion_wave_85a9ea', 'L’état de la connexion Wave n’a pas pu être chargé. Réessayez dans un instant.')}</p>
                        <button type="button" onClick={() => void load()} className="self-start rounded-xl border border-white/15 px-4 py-2 text-sm font-bold text-slate-200 hover:bg-white/5">
                            {trWeb('web_text.reessayer_895d41', 'Réessayer')} </button>
                    </div>
                ) : (
                    <>
                        <p className="text-xs leading-5 text-slate-500">
                            {trWeb('web_text.connectez_votre_compte_wave_business_le_263ab0', 'Connectez votre compte Wave Business : le client scanne un QR code ou ouvre un lien avec le montant déjà rempli, et la vente se valide toute seule dès le paiement confirmé. L’argent arrive directement sur votre compte Wave.')} </p>
                        {step('1', 'Récupérez votre clé API Wave Business', 'Dans votre espace Wave Business, section API / développeur, créez ou copiez la clé API de votre compte marchand.')}
                        {step('2', 'Créez le webhook de paiement', status?.webhook_url
                            ? 'Toujours dans Wave Business, créez un webhook de notification de paiement avec l’adresse ci-dessous, puis copiez son secret de signature.'
                            : 'Toujours dans Wave Business, créez un webhook de notification de paiement, puis copiez son secret de signature : il permet à Stockman de confirmer chaque paiement automatiquement.')}
                        {status?.webhook_url && (
                            <div className="flex flex-wrap items-center gap-2">
                                <code className="break-all rounded-lg bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200">{status.webhook_url}</code>
                                <button type="button" onClick={() => void copyWebhookUrl()} className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-white/5">
                                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span aria-live="polite">{copied ? trWeb('web_text.adresse_copiee_a402ef', 'Adresse copiée') : 'Copier l’adresse'}</span>
                                </button>
                            </div>
                        )}
                        {step('3', 'Collez les deux secrets ici', 'Ils sont enregistrés côté serveur et ne seront plus jamais affichés. Pour les changer, collez simplement les nouveaux.')}

                        <div className="grid gap-3 md:grid-cols-2">
                            {secretField('Clé API Wave Business', apiKey, setApiKey, 'Collez votre clé API Wave', status?.api_key_configured, 'wave_business_api_key')}
                            {secretField('Secret webhook Wave', webhookSecret, setWebhookSecret, 'Collez le secret de signature du webhook', status?.webhook_secret_configured, 'wave_business_webhook_secret')}
                        </div>

                        {feedback && (
                            <p role="status" className={`text-xs font-semibold leading-5 ${feedback.tone === 'success' ? 'text-emerald-300' : 'text-rose-300'}`}>
                                {feedback.message}
                            </p>
                        )}

                        <div className="flex flex-wrap items-center gap-3">
                            <button
                                type="button"
                                onClick={() => void connect()}
                                disabled={!canSubmit}
                                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#1DC3FF] px-5 py-2.5 text-sm font-black text-[#06202E] transition hover:opacity-90 disabled:opacity-50"
                            >
                                {busy === 'connect' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <QrCode className="h-4 w-4" aria-hidden="true" />}
                                {connected ? trWeb('web_text.remplacer_la_connexion_wave_d72f56', 'Remplacer la connexion Wave') : 'Connecter Wave'}
                            </button>
                            {connected && (
                                <button
                                    type="button"
                                    onClick={() => void disconnect()}
                                    disabled={disabled || Boolean(busy)}
                                    className="text-sm font-bold text-rose-300 hover:text-rose-200 disabled:opacity-50"
                                >
                                    {busy === 'disconnect' ? trWeb('web_text.deconnexion_f7ef90', 'Déconnexion…') : trWeb('web_text.deconnecter_wave_1077e3', 'Déconnecter Wave')}
                                </button>
                            )}
                        </div>
                    </>
                )
            )}
        </div>
    );
}
