'use client';

// Achat de domaine sans friction : reprise auto depuis la landing, recherche en
// direct, récapitulatif titulaire 1-clic, suivi temps réel en 4 étapes.
import React, { useCallback, useEffect, useState } from 'react';
import { ecommerce as ecommerceApi, type DomainOwnerContact, type DomainPurchaseOrder, type DomainPurchaseResult, type DomainPurchaseStatus } from '../services/api';
import { getActiveLocale } from '../services/i18n';
import { trWeb } from '../lib/webText';
import { useTranslation } from 'react-i18next';

const ZERO_DECIMAL_CURRENCIES = new Set(['XOF', 'XAF', 'GNF', 'JPY', 'KRW', 'RWF', 'UGX', 'VND', 'MGA', 'BIF', 'DJF', 'KMF', 'PYG', 'VUV']);

const formatDomainMoney = (value: number | null | undefined, currency?: string | null) => {
    if (value == null) return '—';
    const cur = (currency || 'EUR').toUpperCase();
    const locale = getActiveLocale();
    if (cur === 'XOF' || cur === 'XAF') {
        return `${Math.round(value).toLocaleString(locale)} FCFA`;
    }
    try {
        return new Intl.NumberFormat(locale, {
            style: 'currency',
            currency: cur,
            maximumFractionDigits: ZERO_DECIMAL_CURRENCIES.has(cur) ? 0 : 2,
        }).format(value);
    } catch {
        return `${ZERO_DECIMAL_CURRENCIES.has(cur) ? Math.round(value).toLocaleString(locale) : value.toFixed(2)} ${cur}`;
    }
};

const ORDER_STATUS_META: Record<string, { label: string; tone: string; step: number }> = {
    pending_payment: { get label() { return trWeb('web_text.paiement_en_cours_918fbc', 'Paiement en cours…'); }, tone: 'text-amber-300 bg-amber-500/15 border-amber-500/30', step: 1 },
    registering: { label: 'Enregistrement & configuration DNS…', tone: 'text-sky-300 bg-sky-500/15 border-sky-500/30', step: 2 },
    registered: { get label() { return trWeb('web_text.enregistre_en_ligne_19b4b7', 'Enregistré · En ligne'); }, tone: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30', step: 4 },
    validation_pending: { get label() { return trWeb('web_text.en_attente_de_validation_sn_8c4923', 'En attente de validation .sn'); }, tone: 'text-amber-300 bg-amber-500/15 border-amber-500/30', step: 2 },
    validation_rejected: { get label() { return trWeb('web_text.validation_sn_refusee_0f8fe6', 'Validation .sn refusée'); }, tone: 'text-rose-300 bg-rose-500/15 border-rose-500/30', step: 0 },
    refunded: { get label() { return trWeb('web_text.echec_rembourse_automatiquement_db75de', 'Échec · Remboursé automatiquement'); }, tone: 'text-rose-300 bg-rose-500/15 border-rose-500/30', step: 0 },
    payment_failed: { get label() { return trWeb('web_text.paiement_non_finalise_c047fe', 'Paiement non finalisé'); }, tone: 'text-slate-300 bg-white/10 border-white/15', step: 0 },
};

const parsePendingCart = (raw: string): string[] => Array.from(new Set(
    raw.split(',').map((d) => d.trim().toLowerCase()).filter((d) =>
        /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(d)
        && !d.endsWith('.stockman.pro')),
)).slice(0, 10);

const REQUIRED_CONTACT_FIELDS = ['firstName', 'lastName', 'email', 'phone', 'address1', 'zipCode', 'city'] as const;

export default function DomainPurchasePanel({ onNotice, ordersOnly = false }: {
    onNotice: (tone: 'success' | 'error', message: string) => void;
    ordersOnly?: boolean;
}) {
    useTranslation();
    const [status, setStatus] = useState<DomainPurchaseStatus | null>(null);
    const [name, setName] = useState('');
    const [results, setResults] = useState<DomainPurchaseResult[]>([]);
    const [orders, setOrders] = useState<DomainPurchaseOrder[]>([]);
    const [cgv, setCgv] = useState('');
    const [busy, setBusy] = useState(false);
    const [pendingDomain, setPendingDomain] = useState<string | null>(null);
    const [pendingCart, setPendingCart] = useState<string[]>([]);
    const [transferName, setTransferName] = useState('');
    const [transferBusy, setTransferBusy] = useState(false);
    const [editingContact, setEditingContact] = useState(false);
    const [contact, setContact] = useState<DomainOwnerContact>({
        firstName: '', lastName: '', bodyName: '', email: '', phone: '', address1: '', zipCode: '', city: '', country: 'FR',
    });

    const isContactComplete = REQUIRED_CONTACT_FIELDS.every((f) => String(contact[f] || '').trim().length > 0);

    const runSearch = useCallback(async (query: string) => {
        const trimmed = query.trim();
        if (!trimmed) return;
        setBusy(true);
        try {
            const data = await ecommerceApi.searchDomainPurchase(trimmed);
            setResults(data.results);
            if (!data.results.length) onNotice('error', trWeb('web_text.la_recherche_de_domaine_n_est_ab91b7', 'La recherche de domaine n\'est pas encore ouverte pour votre pays.'));
        } catch (error: any) {
            onNotice('error', error?.message || trWeb('web_text.recherche_impossible_pour_le_moment_b43546', 'Recherche impossible pour le moment.'));
        } finally { setBusy(false); }
    }, [onNotice]);

    useEffect(() => {
        let pendingFromLanding = '';
        if (typeof window !== 'undefined') {
            try {
                const rawPending = (sessionStorage.getItem('stockman_pending_domain') || '').trim();
                if (rawPending) {
                    const cart = parsePendingCart(rawPending);
                    if (cart.length) {
                        // Le panier reste en session : après le paiement d'un
                        // domaine (redirection Stripe), les autres sont repris ici.
                        sessionStorage.setItem('stockman_pending_domain', cart.join(','));
                        setPendingCart(cart);
                        pendingFromLanding = cart[0];
                        setName(cart[0]);
                    } else {
                        sessionStorage.removeItem('stockman_pending_domain');
                    }
                }
            } catch {
                // Ignore storage errors
            }
        }
        ecommerceApi.domainPurchaseStatus().then((data) => {
            setStatus(data);
            if (data.default_contact) {
                setContact((prev) => ({ ...prev, ...data.default_contact, country: data.default_contact?.country || data.country || prev.country }));
            }
            if (pendingFromLanding && data.enabled) {
                void runSearch(pendingFromLanding);
            }
        }).catch(() => setStatus(null));
        ecommerceApi.domainPurchaseOrders().then((data) => { setOrders(data.orders); setCgv(data.cgv_clause); }).catch(() => undefined);
    }, [runSearch]);

    // Rafraîchissement automatique tant qu'une commande est en cours de paiement ou d'enregistrement Netim.
    const hasInFlightOrder = orders.some((o) => o.status === 'pending_payment' || o.status === 'registering');
    useEffect(() => {
        if (!hasInFlightOrder) return undefined;
        const timer = window.setInterval(() => {
            ecommerceApi.domainPurchaseOrders()
                .then((data) => setOrders(data.orders))
                .catch(() => undefined);
        }, 4000);
        return () => window.clearInterval(timer);
    }, [hasInFlightOrder]);

    async function search(event: React.FormEvent) {
        event.preventDefault();
        if (!name.trim() || busy) return;
        await runSearch(name);
    }

    async function buy(domain: string, validationRequired?: boolean) {
        if (busy) return;
        if (!validationRequired && pendingDomain !== domain) {
            setPendingDomain(domain);
            setEditingContact(!isContactComplete);
            return;
        }
        if (!validationRequired && !isContactComplete) {
            setEditingContact(true);
            onNotice('error', trWeb('web_text.completez_toutes_les_coordonnees_du_titulaire_d224f0', 'Complétez toutes les coordonnées du titulaire (prénom, nom, e-mail, téléphone, adresse, code postal, ville) avant de payer.'));
            return;
        }
        setBusy(true);
        try {
            const order = await ecommerceApi.purchaseDomain(domain, validationRequired ? undefined : contact);
            setPendingCart((cart) => {
                const remaining = cart.filter((d) => d !== domain);
                try {
                    if (remaining.length) sessionStorage.setItem('stockman_pending_domain', remaining.join(','));
                    else sessionStorage.removeItem('stockman_pending_domain');
                } catch { /* ignore */ }
                return remaining;
            });
            if (order.checkout_url) {
                window.location.href = order.checkout_url;
                return;
            }
            setPendingDomain(null);
            onNotice('success', order.message || trWeb('web_text.demande_envoyee_en_validation_aucun_paiement_2fd321', 'Demande envoyée en validation, aucun paiement prélevé.'));
            const data = await ecommerceApi.domainPurchaseOrders();
            setOrders(data.orders);
        } catch (error: any) {
            onNotice('error', error?.message || trWeb('web_text.l_achat_n_a_pas_pu_1e47f6', 'L\'achat n\'a pas pu démarrer. Aucun montant n\'a été prélevé.'));
        } finally { setBusy(false); }
    }

    async function requestTransfer(domain: string, direction: 'in' | 'out') {
        const clean = domain.trim().toLowerCase();
        if (!clean || transferBusy) return;
        setTransferBusy(true);
        try {
            const result = await ecommerceApi.requestDomainTransfer(clean, direction);
            onNotice('success', result.message || trWeb('web_text.demande_de_transfert_recue_964efa', 'Demande de transfert reçue.'));
            if (direction === 'in') setTransferName('');
        } catch (error: any) {
            onNotice('error', error?.message || trWeb('web_text.demande_de_transfert_impossible_pour_le_af43c5', 'Demande de transfert impossible pour le moment.'));
        } finally { setTransferBusy(false); }
    }

    if (ordersOnly && orders.length === 0) return null;

    return (
        <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            {!ordersOnly && (
                <>
                    <p className="text-sm font-black text-white">{trWeb('web_text.pas_encore_de_domaine_achetez_le_1961a1', 'Pas encore de domaine ? Achetez le vôtre ici')}</p>
                    {!status?.enabled ? (
                        <p className="mt-1 text-xs leading-5 text-slate-400">
                            {trWeb('web_text.bientot_disponible_recherche_en_direct_prix_6080a4', 'Bientôt disponible : recherche en direct, prix transparent (coût du registrar et frais de service séparés), domaine à votre nom, branchement et HTTPS automatiques. En attendant, votre adresse Stockman gratuite reste active.')} </p>
                    ) : (
                        <>
                            <p className="mt-1 text-xs leading-5 text-slate-400">
                                {trWeb('web_text.domaine_enregistre_a_votre_nom_dns_19fabb', 'Domaine enregistré à votre nom, DNS et HTTPS configurés automatiquement en 1 clic. Prix de renouvellement affiché dès l\'achat.')} </p>
                            {pendingCart.length > 0 && (
                                <p className="mt-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-200">
                                    {trWeb('web_text.votre_panier_depuis_la_landing_21590b', 'Votre panier depuis la landing :')} {pendingCart.join(', ')}{trWeb('web_text.achetez_chaque_domaine_ci_dessous_le_d8a548', '. Achetez chaque domaine ci-dessous, le paiement confirme l\'enregistrement à votre nom.')} </p>
                            )}
                            <form onSubmit={(event) => void search(event)} className="mt-3 flex flex-col gap-3 sm:flex-row">
                                <input value={name} onChange={(event) => setName(event.target.value)}
                                    placeholder="maboutique" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                                    aria-label={trWeb('web_text.nom_de_domaine_souhaite_7f7791', 'Nom de domaine souhaité')}
                                    className="min-w-0 flex-1 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none focus:border-primary/50" />
                                <button type="submit" disabled={busy || !name.trim()}
                                    className="inline-flex min-h-11 items-center justify-center rounded-2xl bg-primary px-5 text-sm font-black text-white disabled:opacity-50">
                                    {busy ? trWeb('web_text.recherche_9786ec', 'Recherche...') : trWeb('web_text.chercher_mon_domaine_539690', 'Chercher mon domaine')}
                                </button>
                            </form>
                            <div className="mt-3 space-y-2">
                                {results.map((result) => (
                                    <div key={result.domain}
                                        className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 border-l-4 bg-slate-950/60 p-3 ${result.available ? 'border-l-emerald-500' : 'border-l-rose-500/80 opacity-80'}`}>
                                        <div>
                                            <p className="text-sm font-black text-white">{result.domain}{pendingCart.includes(result.domain) && <span className="ml-2 rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-200">{trWeb('web_text.dans_votre_panier_d65b73', 'Dans votre panier')}</span>}</p>
                                            {result.available && result.quote ? (
                                                <p className="mt-1 text-xs leading-5 text-slate-400">
                                                    {trWeb('web_text.cout_registrar_6db47d', 'Coût registrar')} {formatDomainMoney(result.quote.registrar_cost, result.quote.currency)} {trWeb('web_text.frais_de_service_a072fa', '+ frais de service')} {formatDomainMoney(result.quote.service_fee, result.quote.currency)}
                                                    {' '}= <span className="font-black text-white">{formatDomainMoney(result.quote.total, result.quote.currency)} / an</span>
                                                    {result.quote.renewal_total != null && <> · renouvellement {formatDomainMoney(result.quote.renewal_total, result.quote.currency)} / an</>}
                                                    {result.validation_required && <> {trWeb('web_text.justificatif_demande_aucun_paiement_avant_accord_2e6b20', '· justificatif demandé, aucun paiement avant accord')}</>}
                                                </p>
                                            ) : (
                                                <p className="mt-1 text-xs text-rose-300">{trWeb('web_text.ce_domaine_n_est_plus_disponible_a24175', 'Ce domaine n\'est plus disponible.')}</p>
                                            )}
                                        </div>
                                        {result.available && (
                                            <button type="button" disabled={busy} onClick={() => void buy(result.domain, result.validation_required)}
                                                className="inline-flex min-h-10 items-center rounded-xl bg-primary px-4 text-xs font-black text-white disabled:opacity-50">
                                                {result.validation_required ? trWeb('web_text.demander_la_validation_8bb480', 'Demander la validation') : pendingDomain === result.domain ? 'Confirmer ci-dessous' : trWeb('web_text.acheter_53fdf2', 'Acheter')}
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>
                            {pendingDomain && (
                                <div className="mt-3 space-y-3 rounded-2xl border border-primary/30 bg-slate-950/70 p-4">
                                    <div className="flex items-center justify-between gap-2">
                                        <p className="text-xs font-black text-white">{trWeb('web_text.titulaire_du_domaine_9d55df', 'Titulaire du domaine')} {pendingDomain}</p>
                                        <div className="flex items-center gap-3">
                                            {isContactComplete && !editingContact && (
                                                <button type="button" onClick={() => setEditingContact(true)} className="text-xs font-bold text-primary hover:underline">{trWeb('web_text.modifier_f260e7', 'Modifier')}</button>
                                            )}
                                            <button type="button" onClick={() => setPendingDomain(null)} className="text-xs font-bold text-slate-400 hover:text-white">{trWeb('web_text.annuler_49ba32', 'Annuler')}</button>
                                        </div>
                                    </div>
                                    {isContactComplete && !editingContact ? (
                                        <p className="text-xs text-slate-300">
                                            {contact.firstName} {contact.lastName}{contact.bodyName ? ` (${contact.bodyName})` : ''} · {contact.email} · {contact.phone} · {contact.address1}, {contact.zipCode} {contact.city}
                                        </p>
                                    ) : (
                                        <>
                                            <p className="text-[11px] text-slate-400">{trWeb('web_text.exigees_par_le_registre_icann_afnic_1fa483', 'Exigées par le registre (ICANN / AFNIC) pour enregistrer le domaine à votre nom. Enregistrées sur votre compte pour ne plus les ressaisir.')}</p>
                                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                                <input value={contact.firstName} onChange={(e) => setContact({ ...contact, firstName: e.target.value })} placeholder={trWeb('web_text.prenom_72fe35', 'Prénom *')} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                                <input value={contact.lastName} onChange={(e) => setContact({ ...contact, lastName: e.target.value })} placeholder={trWeb('web_text.nom_463a69', 'Nom *')} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                                <input value={contact.bodyName || ''} onChange={(e) => setContact({ ...contact, bodyName: e.target.value })} placeholder="Entreprise (optionnel)" className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                                <input value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} placeholder="E-mail *" type="email" className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                                <input value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} placeholder={trWeb('web_text.telephone_f846c6', 'Téléphone *')} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                                <input value={contact.address1} onChange={(e) => setContact({ ...contact, address1: e.target.value })} placeholder="Adresse postale *" className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                                <input value={contact.zipCode} onChange={(e) => setContact({ ...contact, zipCode: e.target.value })} placeholder="Code postal *" className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                                <input value={contact.city} onChange={(e) => setContact({ ...contact, city: e.target.value })} placeholder="Ville *" className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                            </div>
                                        </>
                                    )}
                                    <button type="button" disabled={busy} onClick={() => void buy(pendingDomain, false)}
                                        className="inline-flex min-h-10 items-center rounded-xl bg-primary px-5 text-xs font-black text-white disabled:opacity-50">
                                        {busy ? trWeb('web_text.ouverture_du_paiement_e586cb', 'Ouverture du paiement...') : trWeb('web_text.payer_et_enregistrer_8994a0', 'Payer et enregistrer {{v0}}', { v0: (pendingDomain) })}
                                    </button>
                                </div>
                            )}
                        </>
                    )}
                </>
            )}
            {orders.length > 0 && (
                <div className={ordersOnly ? 'space-y-2' : 'mt-4 space-y-2'}>
                    <p className="text-sm font-black text-white">{trWeb('web_text.vos_domaines_achetes_5bbc65', 'Vos domaines achetés')}</p>
                    {orders.map((order) => {
                        const meta = ORDER_STATUS_META[order.status] || { label: order.status, tone: 'text-slate-300 bg-white/10 border-white/15', step: 0 };
                        return (
                            <div key={order.order_id} className="rounded-2xl border border-white/10 bg-slate-950/60 p-3 text-xs leading-5 text-slate-300">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-black text-white">{order.domain}</span>
                                        <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${meta.tone}`}>
                                            {meta.label}
                                        </span>
                                    </div>
                                    {order.status === 'registered' && (
                                        <a href={`https://${order.domain}`} target="_blank" rel="noopener noreferrer"
                                            className="font-bold text-primary hover:underline">
                                            {trWeb('web_text.ouvrir_le_site_ec4f11', 'Ouvrir le site →')} </a>
                                    )}
                                    {order.status === 'registered' && order.domain && (
                                        <button type="button" disabled={transferBusy}
                                            onClick={() => void requestTransfer(order.domain as string, 'out')}
                                            className="font-bold text-slate-300 hover:text-white disabled:opacity-50">
                                            {trWeb('web_text.transferer_vers_un_autre_registrar_e3dffa', 'Transférer vers un autre registrar')} </button>
                                    )}
                                </div>
                                {meta.step > 0 && meta.step < 4 && (
                                    <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-400">
                                        <span className={meta.step >= 1 ? 'font-bold text-emerald-400' : ''}>1. Paiement</span>
                                        <span>→</span>
                                        <span className={meta.step >= 2 ? 'font-bold text-sky-400' : ''}>2. Enregistrement</span>
                                        <span>→</span>
                                        <span className={meta.step >= 3 ? 'font-bold text-sky-400' : ''}>3. DNS & HTTPS</span>
                                        <span>→</span>
                                        <span>{trWeb('web_text.4_en_ligne_aa1468', '4. En ligne')}</span>
                                    </div>
                                )}
                                <p className="mt-1 text-slate-400">
                                    {order.expires_at && <>{trWeb('web_text.expire_le_3efe13', 'Expire le')} {new Date(order.expires_at).toLocaleDateString(getActiveLocale())}</>}
                                    {!!order.reminders_due?.length && <> {trWeb('web_text.renouvellement_a_prevoir_44d093', '· renouvellement à prévoir')}</>}
                                    {order.invoice?.number && <> · facture {order.invoice.number} : {formatDomainMoney(order.invoice.total, order.quote?.currency)}</>}
                                </p>
                            </div>
                        );
                    })}
                </div>
            )}
            {!ordersOnly && status?.enabled && (
                <div className="mt-4 rounded-2xl border border-white/10 bg-slate-950/60 p-3">
                    <p className="text-sm font-black text-white">{trWeb('web_text.transferer_un_domaine_vers_stockman_f962e0', 'Transférer un domaine vers Stockman')}</p>
                    <p className="mt-1 text-xs leading-5 text-slate-400">
                        {trWeb('web_text.vous_possedez_deja_un_domaine_chez_96d59e', 'Vous possédez déjà un domaine chez un autre registrar ? Demandez son transfert ici : nous vous guiderons pour le code de transfert, prix affiché avant tout paiement, aucun code stocké ici.')} </p>
                    <form onSubmit={(event) => { event.preventDefault(); void requestTransfer(transferName, 'in'); }}
                        className="mt-3 flex flex-col gap-3 sm:flex-row">
                        <input value={transferName} onChange={(event) => setTransferName(event.target.value)}
                            placeholder="maboutique.com" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                            aria-label={trWeb('web_text.domaine_a_transferer_vers_stockman_113994', 'Domaine à transférer vers Stockman')}
                            className="min-w-0 flex-1 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none focus:border-primary/50" />
                        <button type="submit" disabled={transferBusy || !transferName.trim()}
                            className="inline-flex min-h-11 items-center justify-center rounded-2xl bg-white/10 px-5 text-sm font-black text-white disabled:opacity-50">
                            {transferBusy ? 'Envoi...' : trWeb('web_text.demander_le_transfert_674bf5', 'Demander le transfert')}
                        </button>
                    </form>
                </div>
            )}
            {cgv && <p className="mt-3 text-[11px] leading-4 text-slate-400">{cgv}</p>}
        </div>
    );
}
