'use client';

// Achat de domaine : recherche, prix transparent (coût registrar + frais de
// service séparés), renouvellement affiché, état bientôt disponible tant que
// l'admin n'a pas ouvert la vente pour le pays du commerçant.
import React, { useEffect, useState } from 'react';
import { ecommerce as ecommerceApi, type DomainPurchaseOrder, type DomainPurchaseResult, type DomainPurchaseStatus } from '../services/api';

const eur = (value: number | null | undefined) =>
    value == null ? '—' : new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(value);

export default function DomainPurchasePanel({ onNotice }: {
    onNotice: (tone: 'success' | 'error', message: string) => void;
}) {
    const [status, setStatus] = useState<DomainPurchaseStatus | null>(null);
    const [name, setName] = useState(() => (typeof window !== 'undefined' ? window.sessionStorage.getItem('stockman_pending_domain_purchase') || '' : ''));
    const [results, setResults] = useState<DomainPurchaseResult[]>([]);
    const [orders, setOrders] = useState<DomainPurchaseOrder[]>([]);
    const [cgv, setCgv] = useState('');
    const [busy, setBusy] = useState(false);
    const [pendingCart, setPendingCart] = useState<string[]>([]);

    useEffect(() => {
        const pending = window.sessionStorage.getItem('stockman_pending_domain_purchase');
        if (pending) {
            window.sessionStorage.removeItem('stockman_pending_domain_purchase');
            setPendingCart(pending.split(',').filter(Boolean));
            const base = pending.split(',')[0].replace(/\.(com\.sn|com|fr|sn)$/, '');
            setName(base);
            ecommerceApi.searchDomainPurchase(base).then((data) => setResults(data.results)).catch(() => undefined);
        }
        ecommerceApi.domainPurchaseStatus().then(setStatus).catch(() => setStatus(null));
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

    async function buy(domain: string) {
        if (busy) return;
        setBusy(true);
        try {
            const order = await ecommerceApi.purchaseDomain(domain);
            if (order.checkout_url) {
                window.location.href = order.checkout_url;
                return;
            }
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
                    {pendingCart.length > 0 && <p className="mt-2 text-xs font-bold text-amber-200">Votre panier depuis la landing : {pendingCart.join(', ')}. Achetez chaque domaine ci-dessous, le paiement confirme l'enregistrement à votre nom.</p>}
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
                                    <button type="button" disabled={busy} onClick={() => void buy(result.domain)}
                                        className="inline-flex min-h-10 items-center rounded-xl bg-primary px-4 text-xs font-black text-white disabled:opacity-50">
                                        {result.validation_required ? 'Demander la validation' : 'Acheter'}
                                    </button>
                                )}
                            </div>
                        ))}
                    </div>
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
            <div className="mt-4 rounded-2xl border border-white/10 bg-slate-950/60 p-3">
                <p className="text-sm font-black text-white">Transférer un domaine</p>
                <p className="mt-1 text-xs leading-5 text-slate-400">Entrant : amenez un domaine acheté ailleurs chez Stockman. Sortant : partez librement, code EPP fourni sur demande. Aucun code n'est stocké ici.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" disabled={busy || !name.trim()} onClick={() => void (async () => { try { const r = await ecommerceApi.requestDomainTransfer(name.includes('.') ? name.trim() : `${name.trim()}.com`, 'in'); onNotice('success', r.message || 'Demande reçue.'); } catch (e: any) { onNotice('error', e?.message || 'Demande impossible.'); } })()} className="inline-flex min-h-10 items-center rounded-xl bg-white/10 px-4 text-xs font-black text-white disabled:opacity-50">Transfert entrant</button>
                    <button type="button" disabled={busy || !name.trim()} onClick={() => void (async () => { try { const r = await ecommerceApi.requestDomainTransfer(name.includes('.') ? name.trim() : `${name.trim()}.com`, 'out'); onNotice('success', r.message || 'Demande reçue.'); } catch (e: any) { onNotice('error', e?.message || 'Demande impossible.'); } })()} className="inline-flex min-h-10 items-center rounded-xl bg-white/10 px-4 text-xs font-black text-white disabled:opacity-50">Transfert sortant</button>
                </div>
            </div>
            {cgv && (
                <details className="mt-3">
                    <summary className="cursor-pointer text-xs font-bold text-slate-300">Conditions d'achat de domaine</summary>
                    <p className="mt-2 text-xs leading-5 text-slate-400">{cgv}</p>
                </details>
            )}
        </div>
    );
}
