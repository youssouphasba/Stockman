'use client';

// Domaine du site : adresse Stockman, connexion d'un domaine en trois étapes et suivi de son état.
// Mêmes règles que la carte mobile (lib/ecommerceDomain.ts) ; le serveur vérifie chaque opération.
import { useFeedback } from './ui/Feedback';
import React, { useEffect, useRef, useState } from 'react';
import { Check, Clock, Code2, Copy, Eye, ExternalLink, Globe, Info, Link2, MessageCircle, Palette, RefreshCw, ShoppingBag, Sparkles, Trash2, X } from 'lucide-react';
import { ecommerce as ecommerceApi, type EcommerceSite } from '../services/api';
import DomainPurchasePanel from './DomainPurchasePanel';
import DataMigrationModal from './DataMigrationModal';
import {
    buildEmbedAiPrompt,
    buildEmbedCode,
    buildEmbedDevMessage,
    resolveEmbedRegionalCopy,
    type EmbedSnippetMode,
} from '../lib/ecommerceEmbed';
import {
    DNS_PROVIDERS,
    describeDomainState,
    domainInputProblem,
    domainRecords,
    domainState,
    formatCheckedAt,
    providerDnsDashboardUrl,
    providerDnsTip,
    recordPurpose,
    redirectHint,
    shouldAutoCheck,
    type DomainTone,
} from '../lib/ecommerceDomain';
import { trWeb, getWebLocale } from '../lib/webText';
import { useTranslation } from 'react-i18next';

const TONES: Record<DomainTone, { box: string; icon: React.ReactNode }> = {
    neutral: { box: 'border-white/15 bg-white/[0.03]', icon: <Globe size={18} className="text-slate-300" aria-hidden="true" /> },
    progress: { box: 'border-sky-400/40 bg-sky-500/10', icon: <Clock size={18} className="text-sky-300" aria-hidden="true" /> },
    warning: { box: 'border-amber-400/40 bg-amber-500/10', icon: <Info size={18} className="text-amber-300" aria-hidden="true" /> },
    success: { box: 'border-emerald-400/40 bg-emerald-500/10', icon: <Check size={18} className="text-emerald-300" aria-hidden="true" /> },
};
const smallButton = 'inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-bold text-white transition-colors hover:bg-white/10 disabled:opacity-50';
const mainButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl px-5 text-sm font-black transition-colors disabled:opacity-50';

export default function EcommerceDomainPanel({ site, canEdit, canManageDomain, readOnlyMessage, onSiteChange, onNotice, onOpenAppearance }: {
    site: EcommerceSite;
    canEdit: boolean;
    canManageDomain?: boolean;
    readOnlyMessage?: string;
    onSiteChange: (site: EcommerceSite) => void;
    onNotice: (tone: 'success' | 'error', message: string) => void;
    onOpenAppearance?: () => void;
}) {
    useTranslation();
    const domainEditable = canManageDomain ?? canEdit;
    const { confirm: confirmDialog } = useFeedback();
    const [domain, setDomain] = useState(() => {
        const defaultFromSite = () => {
            if (site.custom_domain) return '';
            const raw = String(site.last_imported_website_url || '').trim();
            if (!raw) return '';
            try {
                const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
                return new URL(withProto).hostname.replace(/^www\./i, '').toLowerCase();
            } catch {
                return raw.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split(/[/?#]/)[0].toLowerCase();
            }
        };
        if (typeof window === 'undefined') return defaultFromSite();
        try {
            const pendingConnect = (sessionStorage.getItem('stockman_connect_domain') || '').trim();
            if (pendingConnect) {
                sessionStorage.removeItem('stockman_connect_domain');
                return pendingConnect;
            }
        } catch {
            // Ignore storage errors
        }
        return defaultFromSite();
    });
    const [prefix, setPrefix] = useState(site.slug_prefix || site.slug);
    const [savingPrefix, setSavingPrefix] = useState(false);
    const [busy, setBusy] = useState<null | 'connect' | 'check' | 'disconnect'>(null);
    const [provider, setProvider] = useState<string | null>(null);
    const [detectedProviderKey, setDetectedProviderKey] = useState<string | null>(null);
    const [detectedProviderLabel, setDetectedProviderLabel] = useState<string | null>(null);
    const [showAllProviders, setShowAllProviders] = useState(false);
    const [showManualDns, setShowManualDns] = useState(false);
    const [showWebsiteImport, setShowWebsiteImport] = useState(false);
    const [websiteImportedLocally, setWebsiteImportedLocally] = useState(false);
    const productsAlreadyImportedFromSite = Boolean(site.website_products_imported || websiteImportedLocally);
    const [domainChoiceTarget, setDomainChoiceTarget] = useState<string | null>(null);
    const [embedModalDomain, setEmbedModalDomain] = useState<string | null>(null);
    const [embedTab, setEmbedTab] = useState<'code' | 'ai' | 'dev'>('code');
    const [embedCodeMode, setEmbedCodeMode] = useState<EmbedSnippetMode>('catalog');
    const [embedBusy, setEmbedBusy] = useState(false);
    const [autoConnectUrl, setAutoConnectUrl] = useState<string | null>(null);
    const autoChecked = useRef<string | null>(null);
    const autoConnectChecked = useRef<string | null>(null);

    const state = domainState(site);
    const status = describeDomainState(site);
    const records = domainRecords(site);
    const checkedAt = formatCheckedAt(site.domain_checked_at);
    const redirect = redirectHint(site);
    const stockmanUrl = site.stockman_site_url || site.site_url;
    const inputProblem = domain.trim() ? domainInputProblem(domain) : null;
    useEffect(() => { setPrefix(site.slug_prefix || site.slug); }, [site.slug_prefix, site.slug]);
    const prefixChanged = prefix.trim().toLowerCase() !== (site.slug_prefix || site.slug);
    const nextChange = site.slug_change_available_at ? new Date(site.slug_change_available_at) : null;
    const prefixLocked = !!nextChange && nextChange.getTime() > Date.now();
    const siteHost = records.find((record) => record.purpose === 'site')?.host || site.custom_domain || 'www.votredomaine.com';

    // Tant que le domaine attend le DNS ou son certificat, une vérification part à l'ouverture.
    // Au retour de l'écran d'approbation du fournisseur (Domain Connect), elle part
    // tout de suite, sans attendre le délai habituel.
    useEffect(() => {
        let returning = false;
        try {
            returning = sessionStorage.getItem('stockman_domain_connect_return') === '1';
            if (returning) sessionStorage.removeItem('stockman_domain_connect_return');
        } catch {
            // Ignore storage errors
        }
        if (!domainEditable || !site.custom_domain || autoChecked.current === site.custom_domain || (!returning && !shouldAutoCheck(site))) return;
        autoChecked.current = site.custom_domain;
        ecommerceApi.checkDomain().then(onSiteChange).catch(() => undefined);
    }, [domainEditable, site, onSiteChange]);

    // Détecte silencieusement l'hébergeur DNS (NS) et si Domain Connect (1 clic) est supporté.
    useEffect(() => {
        if (!domainEditable || !site.custom_domain || state === 'not_connected' || state === 'active') {
            setAutoConnectUrl(null);
            setDetectedProviderKey(null);
            setDetectedProviderLabel(null);
            setProvider(null);
            setShowAllProviders(false);
            setShowManualDns(false);
            autoConnectChecked.current = null;
            return;
        }
        if (autoConnectChecked.current === site.custom_domain) return;
        autoConnectChecked.current = site.custom_domain;
        setAutoConnectUrl(null);
        setDetectedProviderKey(null);
        setDetectedProviderLabel(null);
        setProvider(null);
        setShowAllProviders(false);
        setShowManualDns(false);
        ecommerceApi.connectDomainAuto(site.custom_domain)
            .then((res) => {
                setAutoConnectUrl(res.automatic && res.connect_url ? res.connect_url : null);
                setDetectedProviderKey(res.detected_provider_key || null);
                setDetectedProviderLabel(res.detected_provider_label || null);
                setProvider(res.detected_provider_key || null);
            })
            .catch(() => {
                setAutoConnectUrl(null);
                setDetectedProviderKey(null);
                setDetectedProviderLabel(null);
                setProvider(null);
            });
    }, [domainEditable, site.custom_domain, state]);

    async function run(kind: 'connect' | 'check' | 'disconnect', action: () => Promise<EcommerceSite>, success: (next: EcommerceSite) => string, fallback: string) {
        if (busy) return null;
        setBusy(kind);
        try {
            const next = await action();
            onSiteChange(next);
            onNotice('success', success(next));
            return next;
        } catch (error: any) {
            onNotice('error', error?.message || fallback);
            return null;
        } finally {
            setBusy(null);
        }
    }

    const regionalEmbed = resolveEmbedRegionalCopy(site);
    const embedDomains = Array.isArray(site.embed_domains) ? site.embed_domains : [];

    async function connect(event: React.FormEvent) {
        event.preventDefault();
        const problem = domainInputProblem(domain);
        if (problem) {
            onNotice('error', problem);
            return;
        }
        setDomainChoiceTarget(domain.trim());
    }

    async function confirmConnectStockmanModel(targetDomain?: string) {
        const value = (targetDomain ?? domain).trim();
        const problem = domainInputProblem(value);
        if (problem) {
            onNotice('error', problem);
            return;
        }
        setDomainChoiceTarget(null);
        const next = await run('connect', () => ecommerceApi.connectDomain(value), (res) => (domainState(res) === 'active' ? 'Domaine connecté : votre site est en ligne.' : 'Domaine enregistré. Ajoutez maintenant les enregistrements indiqués.'), 'Impossible de connecter ce domaine pour le moment.');
        if (next) setDomain('');
    }

    async function confirmKeepCurrentSite(targetDomain: string) {
        if (embedBusy) return;
        setEmbedBusy(true);
        try {
            const next = await ecommerceApi.addEmbedDomain(targetDomain);
            onSiteChange(next);
            const saved = (next.embed_domains || []).slice(-1)[0] || targetDomain;
            setDomainChoiceTarget(null);
            setDomain('');
            setEmbedTab('code');
            setEmbedCodeMode('catalog');
            setEmbedModalDomain(saved);
            onNotice('success', `Panier Stockman prêt pour ${saved}. Votre site actuel reste intact.`);
        } catch (error: any) {
            onNotice('error', error?.message || 'Impossible d’enregistrer ce site pour le moment.');
        } finally {
            setEmbedBusy(false);
        }
    }

    async function removeEmbedSite(targetDomain: string) {
        if (!(await confirmDialog(`Retirer ${targetDomain} de la liste des sites utilisant le panier Stockman ?`))) return;
        try {
            const next = await ecommerceApi.removeEmbedDomain(targetDomain);
            onSiteChange(next);
            if (embedModalDomain === targetDomain) setEmbedModalDomain(null);
            onNotice('success', 'Site retiré.');
        } catch (error: any) {
            onNotice('error', error?.message || 'Impossible de retirer ce site pour le moment.');
        }
    }

    function shareEmbedDevWhatsapp(targetDomain: string) {
        const message = buildEmbedDevMessage(site, targetDomain);
        window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
    }

    async function savePrefix(event: React.FormEvent) {
        event.preventDefault();
        if (!prefixChanged || savingPrefix) return;
        if (!(await confirmDialog("Modifier le préfixe de votre boutique ? L'ancienne adresse redirigera vers la nouvelle pendant 90 jours. Vous pourrez le modifier à nouveau dans 30 jours."))) return;
        setSavingPrefix(true);
        try {
            const next = await ecommerceApi.updateSite({ slug_prefix: prefix.trim() });
            onSiteChange(next);
            onNotice('success', trWeb('web_text.prefixe_de_la_boutique_mis_a_c462c1', 'Préfixe de la boutique mis à jour.'));
        } catch (error: any) {
            onNotice('error', error?.message || trWeb('web_text.impossible_de_modifier_le_prefixe_pour_4ce54f', 'Impossible de modifier le préfixe pour le moment.'));
        } finally { setSavingPrefix(false); }
    }

    async function disconnect() {
        if (!(await confirmDialog(`Retirer ${site.custom_domain} ? Votre site ne s'ouvrira plus sur ce domaine ; il reste en ligne à son adresse Stockman.`))) return;
        void run('disconnect', () => ecommerceApi.disconnectDomain(), () => 'Domaine retiré. Votre site reste en ligne à son adresse Stockman.', 'Impossible de retirer le domaine pour le moment.');
    }

    async function copy(value: string, label: string) {
        try {
            await navigator.clipboard.writeText(value);
            onNotice('success', trWeb('web_text.copie_93aeda', '{{v0}} copié.', { v0: (label) }));
        } catch {
            onNotice('error', trWeb('web_text.copie_impossible_dans_ce_navigateur_selectionnez_487121', 'Copie impossible dans ce navigateur : sélectionnez le texte puis copiez-le.'));
        }
    }

    function address(label: string, url: string) {
        return (
            <div className="rounded-2xl border border-white/10 bg-slate-950/70 p-4">
                <p className="text-[11px] font-black uppercase tracking-[0.2em] text-slate-500">{label}</p>
                <p className="mt-2 break-all text-sm font-black text-white">{url}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" className={smallButton} onClick={() => void copy(url, 'Lien')}><Copy size={14} aria-hidden="true" />{trWeb('web_text.copier_cdd28e', 'Copier')}</button>
                    <a href={url} target="_blank" rel="noreferrer" className={smallButton}><ExternalLink size={14} aria-hidden="true" />{trWeb('web_text.ouvrir_42c077', 'Ouvrir')}</a>
                </div>
            </div>
        );
    }

    const dnsInstructionsText = (() => {
        if (!records.length) return '';
        const domainName = site.custom_domain || siteHost;
        const lines = [
            trWeb('web_text.bonjour_voici_les_reglages_dns_a_e5b67d', 'Bonjour, voici les réglages DNS à ajouter pour connecter le nom de domaine {{v0}} à ma boutique Stockman :', { v0: (domainName) }),
            '',
            ...records.map((r, i) => `${i + 1}. Type : ${r.type} | Nom : ${r.name} | Valeur : ${r.value} (${recordPurpose(r, site)})`),
            '',
            trWeb('web_text.merci_de_supprimer_les_anciens_enregistrements_ae87c8', 'Merci de supprimer les anciens enregistrements A, AAAA ou CNAME sur ces mêmes noms si présents.'),
        ];
        return lines.join('\n');
    })();

    async function copyDnsInstructions() {
        if (!dnsInstructionsText) return;
        try {
            await navigator.clipboard.writeText(dnsInstructionsText);
            onNotice('success', trWeb('web_text.instructions_dns_copiees_vous_pouvez_les_db0291', 'Instructions DNS copiées : vous pouvez les envoyer à votre technicien.'));
        } catch {
            onNotice('error', trWeb('web_text.impossible_de_copier_les_instructions_75ca44', 'Impossible de copier les instructions.'));
        }
    }

    function shareDnsWhatsapp() {
        if (!dnsInstructionsText) return;
        window.open(`https://wa.me/?text=${encodeURIComponent(dnsInstructionsText)}`, '_blank', 'noopener,noreferrer');
    }

    const recordTable = (
        <div className="space-y-3">
            <div className="overflow-x-auto rounded-2xl border border-white/10">
                <table className="w-full min-w-[520px] text-left text-sm">
                    <thead className="bg-white/5 text-[11px] uppercase tracking-[0.16em] text-slate-400">
                        <tr>
                            <th scope="col" className="px-4 py-3 font-black">{trWeb('web_text.type_3deb74', 'Type')}</th>
                            <th scope="col" className="px-4 py-3 font-black">{trWeb('web_text.nom_7ff203', 'Nom')}</th>
                            <th scope="col" className="px-4 py-3 font-black">{trWeb('web_text.valeur_68f92b', 'Valeur')}</th>
                            <th scope="col" className="px-4 py-3"><span className="sr-only">{trWeb('web_text.copier_cdd28e', 'Copier')}</span></th>
                        </tr>
                    </thead>
                    <tbody>
                        {records.map((record) => (
                            <tr key={`${record.type}-${record.name}-${record.value}`} className="border-t border-white/10 align-top">
                                <td className="px-4 py-3 font-mono font-black text-primary">{record.type}</td>
                                <td className="px-4 py-3 font-mono text-white">{record.name}</td>
                                <td className="px-4 py-3">
                                    <span className="block break-all font-mono text-white">{record.value}</span>
                                    <span className="mt-1 block text-xs text-slate-400">{recordPurpose(record, site)}</span>
                                </td>
                                <td className="px-4 py-3 text-right">
                                    <button type="button" className={smallButton} onClick={() => void copy(record.value, 'Valeur')} aria-label={trWeb('web_text.copier_la_valeur_09c489', 'Copier la valeur {{v0}} {{v1}}', { v0: (record.type), v1: (record.name) })}>
                                        <Copy size={14} aria-hidden="true" />{trWeb('web_text.copier_cdd28e', 'Copier')} </button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <p className="text-xs leading-5 text-slate-400">
                {trWeb('web_text.supprimez_les_anciens_enregistrements_a_aaaa_bd4b19', 'Supprimez les anciens enregistrements A, AAAA ou CNAME sur ces mêmes noms. Certains fournisseurs demandent le nom complet (par exemple')} {siteHost}{trWeb('web_text.au_lieu_du_nom_court_b594f8', ') au lieu du nom court.')} </p>
        </div>
    );

    const detectedDashboard = providerDnsDashboardUrl(detectedProviderKey, detectedProviderLabel, site.custom_domain);
    const detectedTip = providerDnsTip(detectedProviderKey, detectedProviderLabel);
    const selectedProviderItem = DNS_PROVIDERS.find((item) => item.key === provider);
    const selectedDashboard = selectedProviderItem
        ? providerDnsDashboardUrl(selectedProviderItem.key, selectedProviderItem.label, site.custom_domain)
        : null;

    const prefixEditorBlock = canEdit ? (
        <form onSubmit={(event) => void savePrefix(event)} className="mt-4 space-y-3">
            <p className="text-sm font-black text-white">{trWeb('web_text.modifier_le_prefixe_de_votre_boutique_75210d', 'Modifier le préfixe de votre boutique')}</p>
            <p className="text-sm leading-6 text-slate-400">{trWeb('web_text.c_est_le_debut_de_votre_12b524', 'C\'est le début de votre adresse Stockman. L\'ancienne adresse redirigera vers la nouvelle pendant 90 jours. Un changement tous les 30 jours.')}</p>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                    <input
                        value={prefix}
                        onChange={(event) => setPrefix(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                        placeholder="ma-boutique"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        disabled={savingPrefix || prefixLocked}
                        aria-label={trWeb('web_text.prefixe_de_la_boutique_00f7c0', 'Préfixe de la boutique')}
                        className="min-w-0 flex-1 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none focus:border-primary/50 disabled:opacity-50"
                    />
                    <span className="text-sm text-slate-400">.stockman.pro</span>
                </div>
                <button type="submit" className={`${mainButton} bg-primary text-white hover:bg-primary/90`} disabled={!prefixChanged || savingPrefix || prefixLocked}>
                    {savingPrefix ? trWeb('web_text.enregistrement_9bf105', 'Enregistrement...') : trWeb('web_text.modifier_le_prefixe_3549ef', 'Modifier le préfixe')}
                </button>
            </div>
            <p className="text-xs leading-5 text-slate-400">
                {prefixLocked && nextChange
                    ? trWeb('web_text.vous_pourrez_modifier_le_prefixe_a_5c8358', 'Vous pourrez modifier le préfixe à partir du {{v0}}.', { v0: (nextChange.toLocaleDateString(getWebLocale())) })
                    : trWeb('web_text.nouvelle_adresse_https_stockman_pro_3c2d43', 'Nouvelle adresse : https://{{v0}}.stockman.pro', { v0: (prefix.trim() || 'ma-boutique') })}
            </p>
        </form>
    ) : null;

    const manualDnsBlock = (
        <div className="space-y-4">
            {detectedProviderLabel && !showAllProviders ? (
                <div className="space-y-3 rounded-2xl border border-emerald-400/30 bg-emerald-500/[0.08] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-bold text-emerald-300">
                            {trWeb('web_text.hebergeur_detecte_565be0', 'Hébergeur détecté :')} {detectedProviderLabel}
                        </span>
                        <button
                            type="button"
                            onClick={() => setShowAllProviders(true)}
                            className="text-xs font-bold text-primary hover:underline"
                        >
                            {trWeb('web_text.autre_hebergeur_7da482', 'Autre hébergeur ?')} </button>
                    </div>
                    {detectedTip && <p className="text-sm leading-6 text-slate-200">{detectedTip}</p>}
                    {detectedDashboard && (
                        <button
                            type="button"
                            className={`${mainButton} bg-primary text-white hover:bg-primary/90`}
                            onClick={() => window.open(detectedDashboard.url, '_blank', 'noopener,noreferrer')}
                        >
                            <ExternalLink size={16} aria-hidden="true" />Ouvrir ma zone DNS {detectedDashboard.label}
                        </button>
                    )}
                </div>
            ) : (
                <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-bold text-white">{trWeb('web_text.ou_faire_ces_reglages_6bcb5c', 'Où faire ces réglages ?')}</p>
                        {detectedProviderLabel && (
                            <button
                                type="button"
                                onClick={() => setShowAllProviders(false)}
                                className="text-xs font-bold text-primary hover:underline"
                            >
                                {trWeb('web_text.revenir_a_e89476', 'Revenir à')} {detectedProviderLabel}
                            </button>
                        )}
                    </div>
                    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={trWeb('web_text.fournisseur_du_domaine_592a45', 'Fournisseur du domaine')}>
                        {DNS_PROVIDERS.map((item) => (
                            <button
                                key={item.key}
                                type="button"
                                role="radio"
                                aria-checked={provider === item.key}
                                onClick={() => setProvider(provider === item.key ? null : item.key)}
                                className={`min-h-9 rounded-full border px-4 text-xs font-bold transition ${provider === item.key ? 'border-primary bg-primary/15 text-white' : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'}`}
                            >
                                {item.label}
                            </button>
                        ))}
                    </div>
                    {selectedProviderItem && <p className="text-sm leading-6 text-slate-300">{selectedProviderItem.tip}</p>}
                    {selectedDashboard && (
                        <button
                            type="button"
                            className={smallButton}
                            onClick={() => window.open(selectedDashboard.url, '_blank', 'noopener,noreferrer')}
                        >
                            <ExternalLink size={14} aria-hidden="true" />Ouvrir ma zone DNS {selectedDashboard.label}
                        </button>
                    )}
                </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-black text-white">{trWeb('web_text.enregistrements_a_creer_chez_votre_fournisseur_eccb9c', 'Enregistrements à créer chez votre fournisseur')}</p>
                {records.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                        <button type="button" className={smallButton} onClick={() => void copyDnsInstructions()}>
                            <Copy size={14} aria-hidden="true" />{trWeb('web_text.copier_pour_mon_technicien_112dbd', 'Copier pour mon technicien')} </button>
                        <button type="button" className={smallButton} onClick={shareDnsWhatsapp}>
                            <MessageCircle size={14} aria-hidden="true" />{trWeb('web_text.envoyer_par_whatsapp_3cc7d8', 'Envoyer par WhatsApp')} </button>
                    </div>
                )}
            </div>
            {recordTable}
        </div>
    );

    return (
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
            <div className="mb-4">
                <p className="text-sm font-black text-white">{trWeb('web_text.domaine_du_site_cacb15', 'Domaine du site')}</p>
                <p className="mt-1 text-sm leading-6 text-slate-400">{trWeb('web_text.votre_site_reste_toujours_accessible_a_6b9fbd', 'Votre site reste toujours accessible à son adresse Stockman. Vous pouvez aussi l\'ouvrir sur un nom de domaine que vous possédez.')}</p>
            </div>

            <div role="status" className={`flex gap-3 rounded-2xl border-l-4 border p-4 ${TONES[status.tone].box}`}>
                <span className="mt-0.5 shrink-0">{TONES[status.tone].icon}</span>
                <div>
                    <p className="text-sm font-black text-white">{status.title}</p>
                    {state !== 'not_connected' && site.custom_domain && (
                        <p className="mt-0.5 break-all font-mono text-sm font-black text-white">{site.custom_domain}</p>
                    )}
                    <p className="mt-1 text-sm leading-6 text-slate-300">{status.text}</p>
                    {redirect && <p className={`mt-1 text-sm leading-6 ${site.domain_redirect_ready ? 'text-slate-300' : 'text-amber-200'}`}>{redirect}</p>}
                </div>
            </div>

            {state === 'not_connected' && stockmanUrl && (
                <div className="mt-4">{address('Adresse Stockman', stockmanUrl)}</div>
            )}

            {state === 'not_connected' && prefixEditorBlock}

            {state === 'not_connected' && !domainEditable && readOnlyMessage && (
                <p className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-sm leading-6 text-slate-300">{readOnlyMessage}</p>
            )}

            {state === 'not_connected' && domainEditable && (
                <form onSubmit={(event) => void connect(event)} className="mt-5 space-y-4">
                    <p className="text-sm font-black text-white">{trWeb('web_text.connecter_votre_nom_de_domaine_01e07f', 'Connecter votre nom de domaine')}</p>
                    <ol className="grid gap-3 md:grid-cols-3">
                        {[trWeb('web_text.saisissez_le_domaine_que_vous_possedez_c18598', 'Saisissez le domaine que vous possédez.'), trWeb('web_text.ajoutez_chez_votre_fournisseur_les_enregistremen_080484', 'Ajoutez chez votre fournisseur les enregistrements que Stockman vous indique.'), trWeb('web_text.lancez_la_verification_le_site_passe_10f8f3', 'Lancez la vérification : le site passe sur votre domaine dès que tout est prêt.')].map((step, index) => (
                            <li key={step} className="flex gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-black text-primary">{index + 1}</span>
                                <span className="text-sm leading-6 text-slate-300">{step}</span>
                            </li>
                        ))}
                    </ol>
                    <div>
                        <label htmlFor="ecommerce-domain-input" className="text-sm font-bold text-white">{trWeb('web_text.votre_nom_de_domaine_25a9e7', 'Votre nom de domaine')}</label>
                        <div className="mt-2 flex flex-col gap-3 sm:flex-row">
                            <input
                                id="ecommerce-domain-input"
                                value={domain}
                                onChange={(event) => setDomain(event.target.value)}
                                placeholder={trWeb('web_text.votredomaine_com_ee198e', 'votredomaine.com')}
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellCheck={false}
                                disabled={busy !== null}
                                aria-describedby="ecommerce-domain-help"
                                aria-invalid={!!inputProblem}
                                className="min-w-0 flex-1 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none focus:border-primary/50"
                            />
                            <button type="submit" className={`${mainButton} bg-primary text-white hover:bg-primary/90`} disabled={busy !== null || !domain.trim()}>
                                <Link2 size={18} aria-hidden="true" />{busy === 'connect' ? trWeb('web_text.connexion_7adf84', 'Connexion...') : trWeb('web_text.connecter_ce_domaine_7fbb52', 'Connecter ce domaine')}
                            </button>
                        </div>
                        <p id="ecommerce-domain-help" className={`mt-2 text-xs leading-5 ${inputProblem ? 'text-amber-200' : 'text-slate-400'}`}>
                            {inputProblem || trWeb('web_text.sans_https_avec_un_domaine_comme_4244f0', 'Sans https://. Avec un domaine comme votredomaine.com, le site s\'ouvre sur www.votredomaine.com et votredomaine.com y redirige. Un sous-domaine (boutique.votredomaine.com) est aussi accepté.')}
                        </p>
                    </div>
                </form>
            )}

            {embedDomains.length > 0 && (
                <div className="mt-5 space-y-3 rounded-2xl border border-emerald-400/30 bg-emerald-500/[0.08] p-4">
                    <div className="flex items-start gap-3">
                        <ShoppingBag size={18} className="mt-0.5 shrink-0 text-emerald-300" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                            <p className="text-sm font-black text-white">Panier Stockman connecté à votre site</p>
                            <p className="mt-1 text-xs leading-5 text-slate-300">
                                Votre site actuel reste intact. Vos produits, stocks, promos, paiements et livraisons se gèrent toujours depuis Stockman.
                            </p>
                        </div>
                    </div>
                    <div className="space-y-2 border-t border-white/10 pt-3">
                        {embedDomains.map((embedHost) => (
                            <div key={embedHost} className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-mono text-sm font-bold text-white">{embedHost}</span>
                                <div className="flex flex-wrap gap-2">
                                    <button
                                        type="button"
                                        className={smallButton}
                                        onClick={() => { setEmbedTab('code'); setEmbedModalDomain(embedHost); }}
                                    >
                                        <Code2 size={14} aria-hidden="true" />Code & prompt IA
                                    </button>
                                    {domainEditable && (
                                        <button
                                            type="button"
                                            className={`${smallButton} text-rose-200 hover:bg-rose-500/15`}
                                            onClick={() => void removeEmbedSite(embedHost)}
                                        >
                                            <Trash2 size={14} aria-hidden="true" />Retirer
                                        </button>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {state === 'not_connected' && domainEditable && !productsAlreadyImportedFromSite && (
                <div className="mt-5 rounded-2xl border border-sky-400/30 bg-sky-500/[0.07] p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                        <p className="text-sm font-black text-white">{trWeb('web_text.vous_avez_deja_des_produits_sur_574a3c', 'Vous avez déjà des produits sur ce site ?')}</p>
                        <p className="mt-1 text-xs leading-5 text-slate-300">
                            {trWeb('web_text.importez_automatiquement_vos_produits_categories_ed46d4', 'Importez automatiquement vos produits, catégories, variantes, photos et collections dans votre stock Stockman avant ou pendant le transfert.')} </p>
                    </div>
                    <button
                        type="button"
                        className={`${mainButton} shrink-0 bg-sky-500/20 text-sky-200 border border-sky-400/40 hover:bg-sky-500/30`}
                        onClick={() => setShowWebsiteImport(true)}
                    >
                        <Globe size={16} aria-hidden="true" />
                        {trWeb('web_text.importer_les_produits_de_ce_site_e4f751', 'Importer les produits de ce site')} </button>
                </div>
            )}

            {state === 'not_connected' && domainEditable && (
                <DomainPurchasePanel onNotice={onNotice} ordersOnly={false} />
            )}

            {state === 'active' && site.custom_domain && (
                <div className="mt-4">{address('Votre domaine', `https://${site.custom_domain}`)}</div>
            )}

            {state !== 'not_connected' && state !== 'active' && (
                <div className="mt-5 space-y-4">
                    {autoConnectUrl ? (
                        <>
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/40 bg-primary/10 p-4">
                                <div>
                                    <p className="text-sm font-black text-white">{trWeb('web_text.configuration_automatique_disponible_93c30d', 'Configuration automatique disponible')}</p>
                                    <p className="mt-0.5 text-xs text-slate-300">{trWeb('web_text.votre_fournisseur_est_compatible_configurez_les_f6df3e', 'Votre fournisseur est compatible : configurez les DNS en 1 clic sans rien copier.')}</p>
                                </div>
                                <button
                                    type="button"
                                    className={`${mainButton} bg-primary text-white hover:bg-primary/90`}
                                    onClick={() => window.open(autoConnectUrl, '_blank', 'noopener,noreferrer')}
                                >
                                    <ExternalLink size={16} aria-hidden="true" />
                                    {detectedProviderLabel ? trWeb('web_text.connecter_automatiquement_avec_c747d1', 'Connecter automatiquement avec {{v0}}', { v0: (detectedProviderLabel) }) : trWeb('web_text.configurer_en_1_clic_638aa3', 'Configurer en 1 clic')}
                                </button>
                            </div>
                            <details open={showManualDns} onToggle={(e) => setShowManualDns((e.currentTarget as HTMLDetailsElement).open)} className="rounded-2xl border border-white/10 bg-white/[0.02]">
                                <summary className="flex min-h-11 cursor-pointer list-none items-center px-4 text-sm font-bold text-slate-300 hover:text-white [&::-webkit-details-marker]:hidden">
                                    Configurer manuellement
                                </summary>
                                <div className="border-t border-white/10 p-4">{manualDnsBlock}</div>
                            </details>
                        </>
                    ) : manualDnsBlock}
                </div>
            )}

            {state === 'active' && records.length > 0 && (
                <details className="mt-5 rounded-2xl border border-white/10 bg-white/[0.02]">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center px-4 text-sm font-bold text-white [&::-webkit-details-marker]:hidden">{trWeb('web_text.voir_les_enregistrements_dns_fc53ee', 'Voir les enregistrements DNS')}</summary>
                    <div className="border-t border-white/10 p-4">{recordTable}</div>
                </details>
            )}

            {state !== 'not_connected' && !domainEditable && readOnlyMessage && (
                <p className="mt-4 text-xs leading-5 text-slate-400">{readOnlyMessage}</p>
            )}

            {state !== 'not_connected' && domainEditable && (
                <div className="mt-5 flex flex-wrap items-center gap-3">
                    <button type="button" className={`${mainButton} bg-white/10 text-white hover:bg-white/15`} disabled={busy !== null} onClick={() => void run('check', () => ecommerceApi.checkDomain(), (value) => describeDomainState(value).title, 'Impossible de vérifier le domaine pour le moment.')}>
                        <RefreshCw size={18} aria-hidden="true" className={busy === 'check' ? 'animate-spin' : undefined} />{state === 'active' ? trWeb('web_text.verifier_a_nouveau_2528fb', 'Vérifier à nouveau') : trWeb('web_text.verifier_maintenant_ab887b', 'Vérifier maintenant')}
                    </button>
                    <button type="button" className={`${mainButton} text-rose-200 hover:bg-rose-500/10`} disabled={busy !== null} onClick={disconnect}>
                        <Trash2 size={18} aria-hidden="true" />{busy === 'disconnect' ? 'Retrait...' : trWeb('web_text.retirer_ce_domaine_58a6af', 'Retirer ce domaine')}
                    </button>
                    {checkedAt && <span className="text-xs text-slate-400">{checkedAt}</span>}
                </div>
            )}

            {state !== 'not_connected' && domainEditable && (
                <DomainPurchasePanel onNotice={onNotice} ordersOnly />
            )}

            {state !== 'not_connected' && (stockmanUrl || canEdit) && (
                <details className="mt-5 rounded-2xl border border-white/10 bg-white/[0.02]">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-bold text-slate-200 hover:text-white [&::-webkit-details-marker]:hidden">
                        <span>{trWeb('web_text.adresse_stockman_de_secours_6be818', 'Adresse Stockman de secours')}</span>
                        {stockmanUrl && <span className="truncate font-mono text-xs font-normal text-slate-400">{stockmanUrl}</span>}
                    </summary>
                    <div className="border-t border-white/10 p-4">
                        {stockmanUrl && address('Adresse Stockman', stockmanUrl)}
                        {prefixEditorBlock}
                    </div>
                </details>
            )}

            <DataMigrationModal
                isOpen={showWebsiteImport}
                initialMode="website"
                initialWebsiteUrl={
                    domain.trim()
                        ? (domain.trim().startsWith('http') ? domain.trim() : `https://${domain.trim()}`)
                        : (site.last_imported_website_url || '')
                }
                onClose={() => setShowWebsiteImport(false)}
                onImported={() => {
                    setWebsiteImportedLocally(true);
                    onNotice('success', trWeb('web_text.produits_importes_depuis_votre_site_dans_7b297e', 'Produits importés depuis votre site dans votre stock.'));
                }}
            />

            {domainChoiceTarget && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="domain-choice-title"
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
                    onClick={(e) => { if (e.target === e.currentTarget) setDomainChoiceTarget(null); }}
                >
                    <div className="w-full max-w-xl overflow-hidden rounded-3xl border border-white/15 bg-slate-900 shadow-2xl">
                        <div className="flex items-start justify-between gap-3 border-b border-white/10 p-5">
                            <div>
                                <h3 id="domain-choice-title" className="text-base font-black text-white">
                                    Comment utiliser {domainChoiceTarget} ?
                                </h3>
                                <p className="mt-1 text-xs text-slate-400">
                                    Choisissez l’option qui correspond à votre situation.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setDomainChoiceTarget(null)}
                                aria-label="Fermer"
                                className="rounded-xl p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <div className="space-y-4 p-5">
                            {/* Option 1 (en premier) : Modèles Stockman — Recommandée */}
                            <div className="space-y-3 rounded-2xl border-2 border-primary bg-primary/10 p-4">
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <Palette size={18} className="text-primary" aria-hidden="true" />
                                        <p className="text-sm font-black text-white">Choisir un modèle Stockman</p>
                                    </div>
                                    <span className="rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-black text-white">
                                        Recommandée
                                    </span>
                                </div>
                                <p className="text-xs leading-5 text-slate-200">
                                    Affichez votre boutique Studio Stockman sur <span className="font-mono font-bold text-white">{domainChoiceTarget}</span> avec vos produits, vos couleurs et votre logo. Vos e-mails restent intacts.
                                </p>
                                <div className="flex flex-wrap gap-2 pt-1">
                                    {onOpenAppearance && (
                                        <button
                                            type="button"
                                            className={`${mainButton} border border-primary/50 bg-white/5 text-white hover:bg-white/10`}
                                            onClick={() => {
                                                setDomainChoiceTarget(null);
                                                onOpenAppearance();
                                            }}
                                        >
                                            <Eye size={16} aria-hidden="true" />Voir les modèles
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        className={`${mainButton} flex-1 bg-primary text-white hover:bg-primary/90`}
                                        disabled={busy !== null}
                                        onClick={() => void confirmConnectStockmanModel(domainChoiceTarget)}
                                    >
                                        <Link2 size={16} aria-hidden="true" />Connecter à mon modèle Stockman
                                    </button>
                                </div>
                            </div>

                            {/* Option 2 : Garder mon site actuel */}
                            <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                                <div className="flex items-center gap-2">
                                    <ShoppingBag size={18} className="text-emerald-300" aria-hidden="true" />
                                    <p className="text-sm font-black text-white">Garder mon site actuel</p>
                                </div>
                                <p className="text-xs leading-5 text-slate-300">
                                    Votre site reste 100 % intact sur <span className="font-mono font-bold text-white">{domainChoiceTarget}</span> (aucune modification DNS). Connectez simplement le panier Stockman : {regionalEmbed.combinedSummary}.
                                </p>
                                <button
                                    type="button"
                                    className={`${mainButton} w-full border border-emerald-400/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25`}
                                    disabled={embedBusy}
                                    onClick={() => void confirmKeepCurrentSite(domainChoiceTarget)}
                                >
                                    <Code2 size={16} aria-hidden="true" />
                                    {embedBusy ? 'Préparation…' : 'Connecter le panier à mon site'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {embedModalDomain && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="embed-modal-title"
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
                    onClick={(e) => { if (e.target === e.currentTarget) setEmbedModalDomain(null); }}
                >
                    <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-white/15 bg-slate-900 shadow-2xl">
                        <div className="flex items-start justify-between gap-3 border-b border-white/10 p-5">
                            <div>
                                <h3 id="embed-modal-title" className="text-base font-black text-white">
                                    Connecter le panier à {embedModalDomain}
                                </h3>
                                <p className="mt-1 text-xs text-slate-400">
                                    Votre site reste intact · Tous vos réglages (produits, stock, prix, promos, paiements, livraisons) restent gérés dans Stockman.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setEmbedModalDomain(null)}
                                aria-label="Fermer"
                                className="rounded-xl p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <div className="grid grid-cols-3 gap-2 border-b border-white/10 bg-white/[0.02] p-3">
                            {([
                                { key: 'code', label: 'Code à coller' },
                                { key: 'ai', label: 'Prompt IA (vibecodé)' },
                                { key: 'dev', label: 'Développeur' },
                            ] as const).map((tab) => (
                                <button
                                    key={tab.key}
                                    type="button"
                                    onClick={() => setEmbedTab(tab.key)}
                                    className={`rounded-xl px-3 py-2 text-xs font-bold transition-colors ${embedTab === tab.key ? 'bg-primary text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'}`}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>

                        <div className="space-y-4 overflow-y-auto p-5">
                            {embedTab === 'code' && (
                                <>
                                    <div className="grid grid-cols-2 gap-2">
                                        {([
                                            { key: 'catalog', label: 'Catalogue complet' },
                                            { key: 'cart_only', label: 'Panier & boutons existants' },
                                        ] as const).map((item) => (
                                            <button
                                                key={item.key}
                                                type="button"
                                                onClick={() => setEmbedCodeMode(item.key)}
                                                className={`rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${embedCodeMode === item.key ? 'border-primary bg-primary/15 text-white' : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'}`}
                                            >
                                                {item.label}
                                            </button>
                                        ))}
                                    </div>
                                    <pre className="overflow-x-auto rounded-2xl border border-white/10 bg-slate-950 p-4 font-mono text-xs leading-6 text-slate-100">
                                        {buildEmbedCode(site, embedCodeMode)}
                                    </pre>
                                    <button
                                        type="button"
                                        className={`${mainButton} w-full bg-primary text-white hover:bg-primary/90`}
                                        onClick={() => void copy(buildEmbedCode(site, embedCodeMode), 'Code')}
                                    >
                                        <Copy size={16} aria-hidden="true" />Copier le code
                                    </button>
                                    <div className="space-y-1 rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 text-xs leading-5 text-slate-300">
                                        <p className="font-bold text-white">Où coller ce code ?</p>
                                        <p>• <strong>WordPress / Elementor</strong> : bloc « HTML personnalisé »</p>
                                        <p>• <strong>Wix</strong> : Ajouter → Intégrer du code → HTML personnalisé</p>
                                        <p>• <strong>Webflow / Squarespace / HTML</strong> : bloc Embed / Custom HTML</p>
                                    </div>
                                </>
                            )}

                            {embedTab === 'ai' && (
                                <>
                                    <p className="text-xs leading-5 text-slate-300">
                                        Site créé avec une IA (Lovable, Bolt, Cursor, v0, Replit, ChatGPT…) ? Copiez ce prompt et collez-le dans votre IA : elle branchera le panier Stockman sans toucher à votre design.
                                    </p>
                                    <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-white/10 bg-slate-950 p-4 font-mono text-xs leading-6 text-slate-100">
                                        {buildEmbedAiPrompt(site, embedModalDomain)}
                                    </pre>
                                    <button
                                        type="button"
                                        className={`${mainButton} w-full bg-primary text-white hover:bg-primary/90`}
                                        onClick={() => void copy(buildEmbedAiPrompt(site, embedModalDomain), 'Prompt IA')}
                                    >
                                        <Sparkles size={16} aria-hidden="true" />Copier le prompt IA
                                    </button>
                                </>
                            )}

                            {embedTab === 'dev' && (
                                <>
                                    <p className="text-xs leading-5 text-slate-300">
                                        Envoyez le code et les instructions techniques directement à votre développeur ou agence. Aucune modification DNS n’est nécessaire.
                                    </p>
                                    <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-white/10 bg-slate-950 p-4 font-mono text-xs leading-6 text-slate-100">
                                        {buildEmbedDevMessage(site, embedModalDomain)}
                                    </pre>
                                    <div className="flex flex-wrap gap-2">
                                        <button
                                            type="button"
                                            className={`${mainButton} flex-1 bg-emerald-600 text-white hover:bg-emerald-500`}
                                            onClick={() => shareEmbedDevWhatsapp(embedModalDomain)}
                                        >
                                            <MessageCircle size={16} aria-hidden="true" />Envoyer par WhatsApp
                                        </button>
                                        <button
                                            type="button"
                                            className={`${mainButton} flex-1 bg-white/10 text-white hover:bg-white/15`}
                                            onClick={() => void copy(buildEmbedDevMessage(site, embedModalDomain), 'Message développeur')}
                                        >
                                            <Copy size={16} aria-hidden="true" />Copier le message
                                        </button>
                                    </div>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
