'use client';

// Achat de domaine : recherche, prix transparent (coût registrar + frais de
// service séparés), renouvellement affiché, état bientôt disponible tant que
// l'admin n'a pas ouvert la vente pour le pays du commerçant.
import React, { useEffect, useState } from 'react';
import { ecommerce as ecommerceApi, type DomainOwnerContact, type DomainPurchaseOrder, type DomainPurchaseResult, type DomainPurchaseStatus } from '../services/api';
import { getActiveLocale } from '../services/i18n';

const eur = (value: number | null | undefined) =>
    value == null ? '—' : new Intl.NumberFormat(getActiveLocale(), { style: 'currency', currency: 'EUR' }).format(value);

export default function DomainPurchasePanel({ onNotice }: {
    onNotice: (tone: 'success' | 'error', message: string) => void;
}) {
    const [status, setStatus] = useState<DomainPurchaseStatus | null>(null);
    const [name, setName] = useState('');
    const [results, setResults] = useState<DomainPurchaseResult[]>([]);
    const [orders, setOrders] = useState<DomainPurchaseOrder[]>([]);
    const [cgv, setCgv] = useState('');
    const [busy, setBusy] = useState(false);
    const [pendingDomain, setPendingDomain] = useState<string | null>(null);
    const [contact, setContact] = useState<DomainOwnerContact>({
        firstName: '', lastName: '', bodyName: '', email: '', phone: '', address1: '', zipCode: '', city: '', country: 'FR',
    });

    useEffect(() => {
        if (typeof window !== 'undefined') {
            try {
                const savedDomain = sessionStorage.getItem('stockman_pending_domain');
                if (savedDomain) {
                    setName(savedDomain);
                    sessionStorage.removeItem('stockman_pending_domain');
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
        }).catch(() => setStatus(null));
        ecommerceApi.domainPurchaseOrders().then((data) => { setOrders(data.orders); setCgv(data.cgv_clause); }).catch(() => undefined);
    }, []);

    async function search(event: React.FormEvent) {
        event.preventDefault();
        if (!name.trim() || busy) return;
        setBusy(true);
        try {
            const data = await ecommerceApi.searchDomainPurchase(name.trim());
            setResults(data.results);
            if (!data.results.length) onNotice('error', "La recherche de domaine n'est pas encore ouverte pour votre pays.");
        } catch (error: any) {
            onNotice('error', error?.message || 'Recherche impossible pour le moment.');
        } finally { setBusy(false); }
    }

    async function buy(domain: string, validationRequired?: boolean) {
        if (busy) return;
        if (!validationRequired && pendingDomain !== domain) {
            setPendingDomain(domain);
            return;
        }
        if (!validationRequired) {
            const missing = (['firstName', 'lastName', 'email', 'phone', 'address1', 'zipCode', 'city'] as const)
                .filter((field) => !String(contact[field] || '').trim());
            if (missing.length > 0) {
                onNotice('error', 'Complétez toutes les coordonnées du titulaire (prénom, nom, e-mail, téléphone, adresse, code postal, ville) avant de payer.');
                return;
            }
        }
        setBusy(true);
        try {
            const order = await ecommerceApi.purchaseDomain(domain, validationRequired ? undefined : contact);
            if (order.checkout_url) {
                window.location.href = order.checkout_url;
                return;
            }
            setPendingDomain(null);
            onNotice('success', order.message || 'Demande envoyée en validation, aucun paiement prélevé.');
            const data = await ecommerceApi.domainPurchaseOrders();
            setOrders(data.orders);
        } catch (error: any) {
            onNotice('error', error?.message || "L'achat n'a pas pu démarrer. Aucun montant n'a été prélevé.");
        } finally { setBusy(false); }
    }

    return (
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            <p className="text-sm font-black text-white">Pas encore de domaine ? Achetez le vôtre ici</p>
            {!status?.enabled ? (
                <p className="mt-1 text-xs leading-5 text-slate-400">
                    Bientôt disponible : recherche, prix transparent (coût du registrar et frais de service séparés),
                    domaine à votre nom, branchement et HTTPS automatiques. En attendant, votre adresse Stockman gratuite reste active.
                </p>
            ) : (
                <>
                    <p className="mt-1 text-xs leading-5 text-slate-400">
                        Domaine à votre nom, branchement et HTTPS automatiques. Le prix de renouvellement est affiché dès l'achat.
                    </p>
                    <form onSubmit={(event) => void search(event)} className="mt-3 flex flex-col gap-3 sm:flex-row">
                        <input value={name} onChange={(event) => setName(event.target.value)}
                            placeholder="maboutique" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                            aria-label="Nom de domaine souhaité"
                            className="min-w-0 flex-1 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none focus:border-primary/50" />
                        <button type="submit" disabled={busy || !name.trim()}
                            className="inline-flex min-h-11 items-center justify-center rounded-2xl bg-primary px-5 text-sm font-black text-white disabled:opacity-50">
                            {busy ? 'Recherche...' : 'Chercher mon domaine'}
                        </button>
                    </form>
                    <div className="mt-3 space-y-2">
                        {results.map((result) => (
                            <div key={result.domain} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/60 p-3">
                                <div>
                                    <p className="text-sm font-black text-white">{result.domain}</p>
                                    {result.available && result.quote ? (
                                        <p className="mt-1 text-xs leading-5 text-slate-400">
                                            Coût registrar {eur(result.quote.registrar_cost)} + frais de service {eur(result.quote.service_fee)}
                                            {' '}= <span className="font-black text-white">{eur(result.quote.total)} / an</span>
                                            {result.quote.renewal_total != null && <> · renouvellement {eur(result.quote.renewal_total)} / an</>}
                                            {result.validation_required && <> · justificatif demandé, aucun paiement avant accord</>}
                                        </p>
                                    ) : (
                                        <p className="mt-1 text-xs text-slate-400">Déjà pris</p>
                                    )}
                                </div>
                                {result.available && (
                                    <button type="button" disabled={busy} onClick={() => void buy(result.domain, result.validation_required)}
                                        className="inline-flex min-h-10 items-center rounded-xl bg-primary px-4 text-xs font-black text-white disabled:opacity-50">
                                        {result.validation_required ? 'Demander la validation' : pendingDomain === result.domain ? 'Confirmer ci-dessous' : 'Acheter'}
                                    </button>
                                )}
                            </div>
                        ))}
                    </div>
                    {pendingDomain && (
                        <div className="mt-3 space-y-3 rounded-2xl border border-primary/30 bg-slate-950/70 p-4">
                            <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-black text-white">Coordonnées du titulaire pour {pendingDomain}</p>
                                <button type="button" onClick={() => setPendingDomain(null)} className="text-xs font-bold text-slate-400 hover:text-white">Annuler</button>
                            </div>
                            <p className="text-[11px] text-slate-400">Exigées par le registre (ICANN / AFNIC) pour enregistrer le domaine à votre nom.</p>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <input value={contact.firstName} onChange={(e) => setContact({ ...contact, firstName: e.target.value })} placeholder="Prénom *" className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                <input value={contact.lastName} onChange={(e) => setContact({ ...contact, lastName: e.target.value })} placeholder="Nom *" className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                <input value={contact.bodyName || ''} onChange={(e) => setContact({ ...contact, bodyName: e.target.value })} placeholder="Entreprise (optionnel)" className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                <input value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} placeholder="E-mail *" type="email" className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                <input value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} placeholder="Téléphone *" className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                <input value={contact.address1} onChange={(e) => setContact({ ...contact, address1: e.target.value })} placeholder="Adresse postale *" className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                <input value={contact.zipCode} onChange={(e) => setContact({ ...contact, zipCode: e.target.value })} placeholder="Code postal *" className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                                <input value={contact.city} onChange={(e) => setContact({ ...contact, city: e.target.value })} placeholder="Ville *" className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none focus:border-primary/50" />
                            </div>
                            <button type="button" disabled={busy} onClick={() => void buy(pendingDomain, false)}
                                className="inline-flex min-h-10 items-center rounded-xl bg-primary px-5 text-xs font-black text-white disabled:opacity-50">
                                {busy ? 'Ouverture du paiement...' : `Payer et enregistrer ${pendingDomain}`}
                            </button>
                        </div>
                    )}
                </>
            )}
            {orders.length > 0 && (
                <div className="mt-4 space-y-2">
                    <p className="text-sm font-black text-white">Vos domaines achetés</p>
                    {orders.map((order) => (
                        <div key={order.order_id} className="rounded-2xl border border-white/10 bg-slate-950/60 p-3 text-xs leading-5 text-slate-300">
                            <span className="font-black text-white">{order.domain}</span> · {order.status}
                            {order.expires_at && <> · expire le {new Date(order.expires_at).toLocaleDateString('fr-FR')}</>}
                            {!!order.reminders_due?.length && <> · renouvellement à prévoir</>}
                            {order.invoice?.number && <> · facture {order.invoice.number} : {eur(order.invoice.total)}</>}
                        </div>
                    ))}
                </div>
            )}
            {cgv && (
                <details className="mt-3">
                    <summary className="cursor-pointer text-xs font-bold text-slate-300">Conditions d'achat de domaine</summary>
                    <p className="mt-2 text-xs leading-5 text-slate-400">{cgv}</p>
                </details>
            )}
        </div>
    );
}
