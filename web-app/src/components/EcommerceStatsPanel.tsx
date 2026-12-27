'use client';

// Statistiques E-com du commerçant, en sections et colonnes. Données réelles
// du serveur uniquement. Définitions en clair :
// - Chiffre des commandes : total des commandes reçues, hors annulées et
//   refusées ; le panier moyen est calculé sur la même base.
// - CA livré : ventes des commandes livrées ; il peut être à 0 alors que des
//   commandes sont reçues mais pas encore livrées.
import React, { useCallback, useEffect, useState } from 'react';
import { ecommerce as ecommerceApi, EcommerceStats } from '../services/api';
import { trWeb, getWebLocale } from '../lib/webText';
import { useTranslation } from 'react-i18next';

function Card({ label, value, definition }: { label: string; value: string; definition: string }) {
    return (
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
            <p className="text-xs font-bold uppercase tracking-widest text-slate-500">{label}</p>
            <p className="mt-2 text-2xl font-black text-white">{value}</p>
            <p className="mt-1 text-xs leading-5 text-slate-400">{definition}</p>
        </div>
    );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <section aria-label={title} className="space-y-3">
            <h3 className="text-base font-black text-white">{title}</h3>
            {children}
        </section>
    );
}

export default function EcommerceStatsPanel({ onOpenOrders, onOpenSettings }: {
    onOpenOrders?: () => void;
    onOpenSettings?: () => void;
}) {
    useTranslation();
    const [days, setDays] = useState(30);
    const [stats, setStats] = useState<EcommerceStats | null>(null);
    const [report, setReport] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);

    const load = useCallback(async () => {
        setLoading(true);
        setError(false);
        try {
            const [result, marketing] = await Promise.all([
                ecommerceApi.getStats(days),
                ecommerceApi.getMarketingAnalytics(days).catch(() => null),
            ]);
            setStats(result);
            setReport(marketing);
        } catch {
            setStats(null);
            setError(true);
        } finally {
            setLoading(false);
        }
    }, [days]);

    useEffect(() => { void load(); }, [load]);

    const currency = stats?.site?.currency || 'XOF';
    // Inconnu n'est pas zéro : une donnée absente s'affiche « — », jamais 0.
    const money = (value?: number | null) => {
        if (value == null) return '—';
        try {
            return new Intl.NumberFormat(getWebLocale(), {
                style: 'currency', currency,
                maximumFractionDigits: currency === 'XOF' ? 0 : 2,
            }).format(value);
        } catch {
            return `${new Intl.NumberFormat(getWebLocale()).format(value)} ${currency}`;
        }
    };
    const num = (value?: number | null) => value == null ? '—' : Number(value).toLocaleString(getWebLocale());
    const pct = (value?: number | null) => value == null ? '—'
        : `${Number(value).toLocaleString(getWebLocale(), { maximumFractionDigits: 2 })} %`;

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap gap-2" role="group" aria-label={trWeb('web_text.periode_de2110', 'Période')}>
                {[7, 30, 90].map((value) => (
                    <button key={value} type="button" aria-pressed={days === value} onClick={() => setDays(value)}
                        className={`min-h-[44px] rounded-full border px-4 text-sm font-bold ${days === value
                            ? 'border-primary bg-primary text-white'
                            : 'border-white/10 text-slate-300 hover:text-white'}`}>
                        {value} {trWeb('web_text.jours_6abe3d', 'jours')} </button>
                ))}
            </div>

            {loading && <p className="rounded-2xl border border-white/10 bg-white/[0.04] p-8 text-center text-sm font-bold text-slate-300">{trWeb('web_text.chargement_des_statistiques_a64db4', 'Chargement des statistiques…')}</p>}
            {!loading && error && (
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-6 text-sm text-slate-300">
                    <p>{trWeb('web_text.statistiques_indisponibles_pour_le_moment_945bf9', 'Statistiques indisponibles pour le moment.')}</p>
                    <button type="button" onClick={() => void load()} className="mt-3 rounded-xl bg-primary px-4 py-2 font-black text-white">{trWeb('web_text.reessayer_895d41', 'Réessayer')}</button>
                </div>
            )}

            {!loading && stats && <>
                <Section title="Vue d’ensemble">
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        <Card label={trWeb('web_text.commandes_recues_5f23e0', 'Commandes reçues')} value={num(stats.kept_orders_30d ?? stats.orders_30d)} definition={trWeb('web_text.sur_jours_hors_annulees_et_refusees_6523a1', 'Sur {{v0}} jours, hors annulées et refusées.', { v0: (days) })} />
                        <Card label={trWeb('web_text.chiffre_des_commandes_4faea6', 'Chiffre des commandes')} value={money(stats.ordered_amount_30d)} definition="Total des commandes reçues, pas encore forcément livrées." />
                        <Card label={trWeb('web_text.panier_moyen_e9ce57', 'Panier moyen')} value={money(stats.average_order_30d)} definition={stats.average_order_30d == null ? trWeb('web_text.pas_encore_de_commande_sur_la_28399a', 'Pas encore de commande sur la période.') : trWeb('web_text.chiffre_des_commandes_divise_par_les_d43eef', 'Chiffre des commandes divisé par les commandes reçues.')} />
                        <Card label="Conversion" value={pct(stats.conversion_rate_30d)} definition={stats.conversion_rate_30d == null ? trWeb('web_text.pas_encore_de_visite_mesuree_sur_72546e', 'Pas encore de visite mesurée sur la période.') : trWeb('web_text.commandes_recues_pour_100_visites_de_0ee941', 'Commandes reçues pour 100 visites de la boutique.')} />
                        <Card label={trWeb('web_text.ca_livre_ecc183', 'CA livré')} value={money(stats.revenue_30d)} definition="Ventes des commandes livrées. À 0 si rien n’est encore livré." />
                        <Card label={trWeb('web_text.encaisse_370069', 'Encaissé')} value={money(stats.collected_30d)} definition="Argent déjà reçu sur les ventes en ligne." />
                    </div>
                </Section>

                <Section title={trWeb('web_text.a_traiter_db4de4', 'À traiter')}>
                    <div className="grid gap-3 lg:grid-cols-3">
                        {([
                            [trWeb('web_text.commandes_en_attente_d424a2', 'Commandes en attente'), stats.pending_orders, onOpenOrders],
                            [trWeb('web_text.paniers_abandonnes_af372d', 'Paniers abandonnés'), stats.abandoned_carts_open_period ?? report?.abandoned?.open ?? null, onOpenSettings],
                            [trWeb('web_text.avis_en_attente_de_validation_991882', 'Avis en attente de validation'), stats.reviews_pending ?? null, onOpenSettings],
                        ] as const).map(([label, count, action]) => (
                            <button key={label} type="button" onClick={action}
                                className="flex min-h-[56px] items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-left hover:border-primary">
                                <span className="flex-1 font-bold text-white">{label}</span>
                                <span className="text-xl font-black text-primary">{num(count)}</span>
                            </button>
                        ))}
                    </div>
                    {(stats.cancelled_orders_30d ?? 0) > 0 && (
                        <p className="text-xs text-slate-400">{num(stats.cancelled_orders_30d)} {trWeb('web_text.commande_s_annulee_s_ou_refusee_5be9e8', 'commande(s) annulée(s) ou refusée(s) sur la période, exclues des montants.')}</p>
                    )}
                </Section>

                <Section title="Trafic">
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        <Card label={trWeb('web_text.visites_c3cee1', 'Visites')} value={num(stats.visits_30d)} definition={trWeb('web_text.ouvertures_de_la_boutique_sur_jours_806b93', 'Ouvertures de la boutique sur {{v0}} jours.', { v0: (days) })} />
                        <Card label="Visiteurs uniques" value={num(stats.unique_visitors_30d)} definition="Personnes différentes venues sur la boutique." />
                        <Card label="Fiches vues" value={num(stats.product_views_period)} definition="Pages produit ouvertes par les visiteurs." />
                        <Card label={trWeb('web_text.ajouts_au_panier_e720d1', 'Ajouts au panier')} value={num(stats.add_to_cart_30d)} definition="Produits mis au panier, sans commande forcément." />
                        <Card label={trWeb('web_text.commandes_commencees_94e092', 'Commandes commencées')} value={num(stats.checkout_started_period)} definition="Passages à la caisse commencés." />
                        <Card label={trWeb('web_text.panier_vers_commande_46c0b9', 'Panier vers commande')} value={pct(stats.cart_to_order_rate_30d)} definition="Commandes reçues pour 100 ajouts au panier." />
                    </div>
                </Section>

                <div className="grid gap-6 lg:grid-cols-2">
                    <Section title={trWeb('web_text.produits_les_plus_commandes_aa79b2', 'Produits les plus commandés')}>
                        {stats.top_ordered_products.length ? stats.top_ordered_products.map((item) => (
                            <div key={item.product_id} className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.04] px-3 py-2 text-sm">
                                <span className="truncate text-slate-200">{item.name}</span>
                                <span className="text-slate-400">{num(item.quantity)} vendu(s)</span>
                                <span className="font-black text-white">{money(item.amount)}</span>
                            </div>
                        )) : <p className="text-sm text-slate-400">{trWeb('web_text.aucun_produit_commande_sur_la_periode_619457', 'Aucun produit commandé sur la période.')}</p>}
                        <p className="text-xs text-slate-400">
                            {num(stats.visible_products)} {trWeb('web_text.produit_s_visible_s_sur_298bcb', 'produit(s) visible(s) sur')} {num(stats.catalog_products)} au catalogue
                            {stats.out_of_stock_products ? trWeb('web_text.en_rupture_873f99', '· {{v0}} en rupture', { v0: (num(stats.out_of_stock_products)) }) : ''}.
                        </p>
                    </Section>
                    <Section title={trWeb('web_text.le_plus_souvent_mis_au_panier_837fcb', 'Le plus souvent mis au panier')}>
                        {stats.top_cart_products.length ? stats.top_cart_products.map((item) => (
                            <div key={item.product_id} className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.04] px-3 py-2 text-sm">
                                <span className="truncate text-slate-200">{item.name}</span>
                                <span className="font-black text-white">{num(item.quantity)} au panier</span>
                            </div>
                        )) : <p className="text-sm text-slate-400">{trWeb('web_text.aucun_ajout_au_panier_sur_la_f0f634', 'Aucun ajout au panier sur la période.')}</p>}
                    </Section>
                </div>

                {report && (
                    <Section title={trWeb('web_text.clients_et_sources_e68c19', 'Clients et sources')}>
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                            <Card label={trWeb('web_text.nouveaux_clients_d19aa7', 'Nouveaux clients')} value={report.customers?.new == null ? trWeb('web_text.inconnu_f3cfc6', 'Inconnu') : num(report.customers.new)} definition="Première commande sur la période." />
                            <Card label={trWeb('web_text.clients_recurrents_e37793', 'Clients récurrents')} value={report.customers?.recurring == null ? trWeb('web_text.inconnu_f3cfc6', 'Inconnu') : num(report.customers.recurring)} definition="Déjà commandé avant ou plusieurs fois." />
                            <Card label={trWeb('web_text.paniers_recuperes_1c879a', 'Paniers récupérés')} value={num(report.abandoned?.recovered)} definition="Paniers abandonnés devenus des commandes." />
                            <Card label={trWeb('web_text.relances_envoyees_09d5ca', 'Relances envoyées')} value={num(report.abandoned?.reminders_sent)} definition="Relances de panier envoyées avec consentement." />
                        </div>
                        <div className="grid gap-4 lg:grid-cols-2">
                            <div>
                                {(report.sources || []).map((item: any) => (
                                    <p key={item.source} className="mt-1 text-sm text-slate-300">Provenance : {item.source} · {num(item.orders)} commande(s)</p>
                                ))}
                            </div>
                            <div>
                                {(report.campaigns || []).map((item: any) => (
                                    <p key={item.campaign} className="mt-1 text-sm text-slate-300">Campagne : {item.campaign} · {num(item.orders)} commande(s)</p>
                                ))}
                            </div>
                        </div>
                    </Section>
                )}
            </>}
        </div>
    );
}
