'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import { admin as adminApi } from '../../services/api';
import Button from '../ui/Button';

type Props = {
    showToast: (message: string, type?: 'success' | 'error') => void;
    onOpenUser: (user: any) => void;
};

const BLOCKAGE_LABELS: Record<string, string> = {
    unverified: 'Non vérifiés',
    verified_no_product: 'Vérifiés, aucun produit',
    products_no_sale: 'Produits, aucune vente',
    under_5_products: 'Vente faite, moins de 5 produits',
};

const FUNNEL_LABELS: [string, string][] = [
    ['signups', 'Inscriptions'],
    ['verified', 'Vérifiés'],
    ['first_product', 'Premier produit'],
    ['five_products', '5 produits'],
    ['ten_products', '10 produits'],
    ['first_sale', 'Première vente'],
];

const DELAY_LABELS: Record<string, string> = {
    signup_to_verification: 'Inscription → vérification',
    signup_to_first_product: 'Inscription → 1er produit',
    signup_to_5_products: 'Inscription → 5 produits',
    signup_to_10_products: 'Inscription → 10 produits',
    signup_to_first_sale: 'Inscription → 1re vente',
    verification_to_first_sale: 'Vérification → 1re vente',
};

function valueOrUnknown(value: any) {
    return value === null || value === undefined ? 'Inconnu' : value;
}

function percent(value: any) {
    return value === null || value === undefined ? '—' : `${value} %`;
}

function hours(value: any) {
    if (value === null || value === undefined) return '—';
    if (value < 48) return `${value} h`;
    return `${Math.round((value / 24) * 10) / 10} j`;
}

function date(value: any) {
    if (!value) return '—';
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? '—' : parsed.toLocaleString('fr-FR');
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
            <h3 className="text-sm font-black uppercase tracking-widest text-white">{title}</h3>
            <div className="mt-4">{children}</div>
        </section>
    );
}

export default function AdminActivationStatsPanel({ showToast, onOpenUser }: Props) {
    const [data, setData] = useState<any>(null);
    const [loading, setLoading] = useState(false);
    const [days, setDays] = useState(90);
    const [country, setCountry] = useState('');
    const [plan, setPlan] = useState('');
    const [surface, setSurface] = useState('');
    const [blockage, setBlockage] = useState('verified_no_product');
    const [contacting, setContacting] = useState<string | null>(null);
    const showToastRef = useRef(showToast);
    showToastRef.current = showToast;

    const load = useCallback(async () => {
        setLoading(true);
        try {
            setData(await adminApi.getActivationStats({ days, country, plan, surface }));
        } catch (error: any) {
            showToastRef.current(error?.message || 'Suivi d’activation indisponible', 'error');
        } finally {
            setLoading(false);
        }
    }, [days, country, plan, surface]);

    useEffect(() => { void load(); }, [load]);

    const options = data?.filter_options || {};
    const blockageItems = data?.blockages?.[blockage]?.items || [];
    const incidents = data?.supervision?.incidents?.items || [];
    const platform = data?.supervision?.platform || {};
    const maxFunnel = useMemo(
        () => Math.max(1, ...FUNNEL_LABELS.map(([key]) => data?.funnel?.[key]?.count || 0)),
        [data],
    );

    const markContacted = async (item: any) => {
        setContacting(item.user_id);
        try {
            await adminApi.markActivationContacted(item.user_id, blockage);
            showToast('Contact noté dans le suivi.');
            await load();
        } catch (error: any) {
            showToast(error?.message || 'Impossible de noter le contact', 'error');
        } finally {
            setContacting(null);
        }
    };

    const relaunchGuide = async (item: any) => {
        try {
            await adminApi.relaunchOnboardingGuide(item.user_id);
            showToast('Guide relancé pour ce commerçant.');
        } catch (error: any) {
            showToast(error?.message || 'Guide impossible à relancer', 'error');
        }
    };

    const toggleAdsConnection = async (provider: string, enabled: boolean) => {
        try {
            await adminApi.setAdsConnectionsPolicy({
                ...(data?.marketing?.ads_connection_policy || {}), [provider]: enabled,
            });
            showToast(enabled ? 'Connexion un clic ouverte pour cette plateforme.'
                : 'Connexion un clic coupée pour cette plateforme.');
            await load();
        } catch (error: any) {
            showToast(error?.message || 'Interrupteur de connexion impossible à modifier (superadmin uniquement).', 'error');
        }
    };

    const toggleMarketingChannel = async (channel: string, enabled: boolean) => {
        try {
            await adminApi.setMarketingChannels({ ...(data?.marketing?.platform_channels || {}), [channel]: enabled });
            showToast(enabled ? 'Canal marketing ouvert sur la plateforme.' : 'Canal marketing coupé sur la plateforme.');
            await load();
        } catch (error: any) {
            showToast(error?.message || 'Interrupteur marketing impossible à modifier (superadmin uniquement).', 'error');
        }
    };

    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                    <p className="text-[10px] font-black uppercase tracking-widest text-primary">Activation et supervision</p>
                    <h2 className="mt-1 text-3xl font-black text-white">Suivi &amp; stats</h2>
                    <p className="mt-1 text-sm text-slate-400">
                        Qui avance, qui bloque, quelles relances produisent des produits et des ventes.
                    </p>
                </div>
                <Button variant="primary" size="md" onClick={() => void load()} disabled={loading}>
                    <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Actualiser
                </Button>
            </div>

            <div className="grid gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 md:grid-cols-4">
                {[
                    ['Période', days, setDays, [7, 30, 90, 180, 365].map((item) => [item, `${item} jours`])],
                    ['Pays', country, setCountry, [['', 'Tous'], ...(options.country || []).map((item: string) => [item, item])]],
                    ['Forfait', plan, setPlan, [['', 'Tous'], ...(options.plan || []).map((item: string) => [item, item])]],
                    ['Surface', surface, setSurface, [['', 'Toutes'], ...(options.surface || []).map((item: string) => [item, item])]],
                ].map(([label, value, setter, choices]: any) => (
                    <label key={label} className="text-xs font-bold uppercase tracking-widest text-slate-400">
                        {label}
                        <select
                            value={value}
                            onChange={(event) => setter(label === 'Période' ? Number(event.target.value) : event.target.value)}
                            className="mt-2 w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-sm normal-case tracking-normal text-white"
                        >
                            {choices.map(([choiceValue, choiceLabel]: any) => (
                                <option key={String(choiceValue)} value={choiceValue}>{choiceLabel}</option>
                            ))}
                        </select>
                    </label>
                ))}
            </div>

            {loading && !data && <div className="py-20 text-center text-sm text-slate-500">Chargement…</div>}
            {data && (
                <>
                    <div className="grid gap-4 lg:grid-cols-3">
                        <Card title="Première vente sous 7 jours">
                            <div className="text-5xl font-black text-white">{percent(data.north_star?.rate)}</div>
                            <p className="mt-2 text-sm text-slate-300">Pourcentage des comptes vérifiés depuis au moins 7 jours ayant fait leur première vente sous 7 jours.</p>
                            <p className="mt-1 text-xs text-slate-500">
                                {data.north_star?.first_sale_7d || 0} sur {data.north_star?.verified_mature || 0} comptes vérifiés depuis au moins 7 jours.
                            </p>
                            <div className="mt-4 space-y-1 text-xs text-slate-400">
                                {(data.north_star?.weekly || []).slice(-8).map((row: any) => (
                                    <div key={row.week_start} className="flex justify-between gap-3">
                                        <span>Semaine du {row.week_start}</span>
                                        <strong className="text-white">{percent(row.rate)} ({row.first_sale_7d}/{row.verified_mature})</strong>
                                    </div>
                                ))}
                            </div>
                        </Card>
                        <Card title="Parcours de la cohorte">
                            <div className="space-y-3">
                                {FUNNEL_LABELS.map(([key, label]) => {
                                    const row = data.funnel?.[key] || {};
                                    return (
                                        <div key={key}>
                                            <div className="flex justify-between text-xs text-slate-300">
                                                <span>{label}</span>
                                                <strong className="text-white">{row.count || 0} · {percent(row.rate_from_signup)}</strong>
                                            </div>
                                            <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/10">
                                                <div className="h-full rounded-full bg-primary" style={{ width: `${((row.count || 0) / maxFunnel) * 100}%` }} />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </Card>
                        <Card title="Délais médians">
                            <div className="space-y-2 text-sm">
                                {Object.entries(DELAY_LABELS).map(([key, label]) => (
                                    <div key={key} className="flex justify-between gap-3 text-slate-300">
                                        <span>{label}</span><strong className="text-white">{hours(data.median_delays_hours?.[key])}</strong>
                                    </div>
                                ))}
                            </div>
                        </Card>
                    </div>

                    <Card title="Inscriptions suspectes">
                        <div className="flex flex-wrap items-center gap-3 text-sm text-slate-300">
                            <strong className="text-3xl text-white">{data.signup_risk?.suspicious || 0}</strong>
                            <span>comptes à risque moyen ou élevé sur la période. Un motif isolé ne bloque pas un commerçant.</span>
                        </div>
                        {!!data.signup_risk?.reasons?.length && (
                            <div className="mt-3 flex flex-wrap gap-2">
                                {data.signup_risk.reasons.map((reason: any) => (
                                    <span key={reason.code} className="rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-xs font-bold text-amber-200">{reason.label} · {reason.count}</span>
                                ))}
                            </div>
                        )}
                    </Card>

                    <Card title="Listes de blocage actionnables">
                        <div className="flex flex-wrap gap-2">
                            {Object.entries(BLOCKAGE_LABELS).map(([key, label]) => (
                                <button
                                    key={key}
                                    onClick={() => setBlockage(key)}
                                    className={`rounded-full border px-3 py-2 text-xs font-bold ${blockage === key ? 'border-primary bg-primary text-white' : 'border-white/10 bg-white/5 text-slate-300'}`}
                                >
                                    {label} · {data.blockages?.[key]?.total || 0}
                                </button>
                            ))}
                        </div>
                        <div className="mt-4 overflow-x-auto">
                            <table className="w-full min-w-[900px] text-left text-sm">
                                <thead className="text-xs uppercase tracking-widest text-slate-500">
                                    <tr><th className="py-2">Commerçant</th><th>Profil</th><th>Âge</th><th>Produits / ventes</th><th>Relances</th><th>Dernier contact</th><th>Actions</th></tr>
                                </thead>
                                <tbody>
                                    {blockageItems.map((item: any) => (
                                        <tr key={item.user_id} className="border-t border-white/5 text-slate-300">
                                            <td className="py-3 pr-3">
                                                <button className="font-bold text-white hover:text-primary" onClick={() => onOpenUser(item)}>{item.name}</button>
                                                <div className="text-xs text-slate-500">{item.email || item.phone || item.user_id}</div>
                                                {item.signup_risk?.level && item.signup_risk.level !== 'low' && (
                                                    <div className="mt-1 inline-block rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[11px] font-bold text-amber-200" title={(item.signup_risk.reason_labels || []).join(' · ')}>
                                                        Risque {item.signup_risk.level === 'high' ? 'élevé' : 'moyen'} · {item.signup_risk.score}/100
                                                    </div>
                                                )}
                                            </td>
                                            <td>{item.country} · {item.plan} · {item.surface}</td>
                                            <td>{item.age_days} j</td>
                                            <td>{item.product_count} / {item.sale_count}</td>
                                            <td className="text-xs">{(item.relances || []).slice(0, 3).map((relance: any) => `${relance.channel} ${relance.scenario}`).join(' · ') || 'Aucune'}</td>
                                            <td className="text-xs">{date(item.last_contacted_at)}{item.last_contact_by ? ` · ${item.last_contact_by}` : ''}</td>
                                            <td>
                                                <div className="flex flex-wrap gap-2">
                                                    <button className="rounded-lg border border-white/10 px-2 py-1 text-xs font-bold text-white" onClick={() => onOpenUser(item)}>Fiche</button>
                                                    <button className="rounded-lg border border-white/10 px-2 py-1 text-xs font-bold text-white" disabled={contacting === item.user_id} onClick={() => void markContacted(item)}>Contacté</button>
                                                    <button className="rounded-lg border border-white/10 px-2 py-1 text-xs font-bold text-white" onClick={() => void relaunchGuide(item)}>Relancer guide</button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                    {!blockageItems.length && <tr><td colSpan={7} className="py-8 text-center text-slate-500">Aucun commerçant dans cette liste.</td></tr>}
                                </tbody>
                            </table>
                        </div>
                    </Card>

                    <Card title="Efficacité des relances — résultats sous 7 jours">
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[1150px] text-left text-sm">
                                <thead className="text-xs uppercase tracking-widest text-slate-500">
                                    <tr><th className="py-2">Canal / scénario</th><th>Envoyés</th><th>Échecs</th><th>Livrés</th><th>Lus</th><th>Clics</th><th>Réponses</th><th>STOP</th><th>Produits</th><th>5 produits</th><th>1re vente</th><th>Coût estimé</th></tr>
                                </thead>
                                <tbody>
                                    {(data.relances?.rows || []).map((row: any) => (
                                        <tr key={`${row.channel}-${row.scenario}-${row.milestone}`} className="border-t border-white/5 text-slate-300">
                                            <td className="py-3 pr-3"><strong className="text-white">{row.channel}</strong><div className="text-xs text-slate-500">{row.scenario} {row.milestone}</div></td>
                                            <td>{row.sent}</td><td>{row.failed}</td><td>{valueOrUnknown(row.delivered)}</td><td>{valueOrUnknown(row.read)}</td>
                                            <td>{row.clicked_users}</td><td>{valueOrUnknown(row.replied_users)}</td><td>{valueOrUnknown(row.stop_users)}</td>
                                            <td>{row.product_users_7d}</td><td>{row.five_product_users_7d}</td><td>{row.first_sale_users_7d}</td>
                                            <td className="text-xs">
                                                {Object.entries(row.estimated_costs || {}).map(([currency, amount]) => `${amount} ${currency}`).join(' · ') || 'Inconnu'}
                                                {row.cost_unknown_count ? <div className="text-slate-500">{row.cost_unknown_count} tarif(s) inconnu(s)</div> : null}
                                            </td>
                                        </tr>
                                    ))}
                                    {!data.relances?.rows?.length && <tr><td colSpan={12} className="py-8 text-center text-slate-500">Aucune relance sur cette cohorte.</td></tr>}
                                </tbody>
                            </table>
                        </div>
                        <ul className="mt-4 list-disc space-y-1 pl-5 text-xs text-slate-500">
                            {(data.relances?.notes || []).map((note: string) => <li key={note}>{note}</li>)}
                        </ul>
                    </Card>

                    <div className="grid gap-4 lg:grid-cols-3">
                        <Card title="WhatsApp">
                            <dl className="space-y-2 text-sm text-slate-300">
                                <div className="flex justify-between"><dt>Interrupteur</dt><dd className="font-bold text-white">{platform.whatsapp?.enabled ? 'Ouvert' : 'Fermé'}</dd></div>
                                <div className="flex justify-between"><dt>Configuré</dt><dd className="font-bold text-white">{platform.whatsapp?.configured ? 'Oui' : 'Non'}</dd></div>
                                <div className="flex justify-between"><dt>Numéro</dt><dd className="font-bold text-white">{platform.whatsapp?.display_number || '—'}</dd></div>
                                <div className="flex justify-between"><dt>Qualité Meta</dt><dd className="font-bold text-white">{valueOrUnknown(platform.whatsapp?.meta?.quality_rating)}</dd></div>
                                <div className="flex justify-between"><dt>Limite Meta</dt><dd className="font-bold text-white">{valueOrUnknown(platform.whatsapp?.meta?.messaging_limit_tier)}</dd></div>
                                <div className="flex justify-between"><dt>Échecs enregistrés</dt><dd className="font-bold text-white">{platform.whatsapp?.failures || 0}</dd></div>
                            </dl>
                            {platform.whatsapp?.meta?.reason && <p className="mt-3 text-xs text-amber-300">{platform.whatsapp.meta.reason}</p>}
                            <div className="mt-4 space-y-1 text-xs text-slate-400">
                                {(platform.whatsapp?.templates || []).map((template: any) => (
                                    <div key={template.name} className="flex justify-between gap-3"><span>{template.name}</span><strong className="text-white">{template.meta_status || 'Statut Meta inconnu'}</strong></div>
                                ))}
                            </div>
                        </Card>
                        <Card title="Stripe Connect">
                            <dl className="space-y-2 text-sm text-slate-300">
                                <div className="flex justify-between"><dt>Interrupteur global</dt><dd className="font-bold text-white">{platform.stripe?.global_enabled ? 'Ouvert' : 'Fermé'}</dd></div>
                                <div className="flex justify-between"><dt>Clé réelle / test</dt><dd className="font-bold text-white">{platform.stripe?.live_key_configured ? 'Réelle oui' : 'Réelle non'} · {platform.stripe?.test_key_configured ? 'test oui' : 'test non'}</dd></div>
                                <div className="flex justify-between"><dt>Boutiques connectées</dt><dd className="font-bold text-white">{platform.stripe?.connected_shops || 0}</dd></div>
                                <div className="flex justify-between"><dt>Encaissement actif</dt><dd className="font-bold text-white">{platform.stripe?.charges_enabled || 0}</dd></div>
                                <div className="flex justify-between"><dt>Action requise</dt><dd className="font-bold text-white">{platform.stripe?.action_required || 0}</dd></div>
                                <div className="flex justify-between"><dt>Dernier webhook</dt><dd className="font-bold text-white">{date(platform.stripe?.last_webhook_at)}</dd></div>
                            </dl>
                            <div className="mt-4 max-h-56 space-y-2 overflow-y-auto text-xs text-slate-400">
                                {(platform.stripe?.shops || []).map((shop: any) => (
                                    <button key={`${shop.account_id}-${shop.livemode}`} className="block w-full text-left hover:text-white" onClick={() => shop.owner_user_id && onOpenUser({ user_id: shop.owner_user_id, name: shop.shop_name })}>
                                        <strong className="text-white">{shop.shop_name || shop.account_id}</strong> · {shop.livemode ? 'réel' : 'test'} · {shop.card_payments_status || shop.onboarding_status || 'état inconnu'}
                                    </button>
                                ))}
                            </div>
                        </Card>
                        <Card title="Boxtal">
                            <dl className="space-y-2 text-sm text-slate-300">
                                <div className="flex justify-between"><dt>Interrupteur global</dt><dd className="font-bold text-white">{platform.boxtal?.global_enabled ? 'Ouvert' : 'Fermé'}</dd></div>
                                <div className="flex justify-between"><dt>Boutiques connectées</dt><dd className="font-bold text-white">{platform.boxtal?.connected_shops || 0}</dd></div>
                                <div className="flex justify-between"><dt>Proposée aux clients</dt><dd className="font-bold text-white">{platform.boxtal?.enabled_shops || 0}</dd></div>
                                <div className="flex justify-between"><dt>Webhook enregistré</dt><dd className="font-bold text-white">{platform.boxtal?.webhook_registered_shops || 0}</dd></div>
                                <div className="flex justify-between"><dt>Dernier événement connu</dt><dd className="font-bold text-white">{date(platform.boxtal?.last_event_at)}</dd></div>
                            </dl>
                            <p className="mt-3 text-xs text-slate-500">{platform.boxtal?.webhook_note}</p>
                            <div className="mt-4 max-h-56 space-y-2 overflow-y-auto text-xs text-slate-400">
                                {(platform.boxtal?.shops || []).map((shop: any) => (
                                    <button key={shop.account_id} className="block w-full text-left hover:text-white" onClick={() => shop.owner_user_id && onOpenUser({ user_id: shop.owner_user_id, name: shop.shop_name })}>
                                        <strong className="text-white">{shop.shop_name || shop.account_id}</strong> · {shop.environment || 'non connectée'} · {shop.offers_count || 0} offre(s)
                                    </button>
                                ))}
                            </div>
                        </Card>
                    </div>

                    <Card title="Connexions IA (MCP/API)">
                        <dl className="grid gap-2 text-sm text-slate-300 sm:grid-cols-2 lg:grid-cols-4">
                            <div className="flex justify-between gap-3"><dt>Interrupteur plateforme</dt><dd className="font-bold text-white">{data.ai_connector?.enabled ? 'Ouvert' : 'Fermé'}</dd></div>
                            <div className="flex justify-between gap-3"><dt>Connexions actives</dt><dd className="font-bold text-white">{data.ai_connector?.connections_active || 0}</dd></div>
                            <div className="flex justify-between gap-3"><dt>Appels (30 jours)</dt><dd className="font-bold text-white">{data.ai_connector?.calls_30d || 0}</dd></div>
                            <div className="flex justify-between gap-3"><dt>Écritures (30 jours)</dt><dd className="font-bold text-white">{data.ai_connector?.writes_30d || 0}</dd></div>
                            <div className="flex justify-between gap-3"><dt>Refus (30 jours)</dt><dd className="font-bold text-white">{data.ai_connector?.denied_30d || 0}</dd></div>
                            <div className="flex justify-between gap-3"><dt>Erreurs (30 jours)</dt><dd className="font-bold text-white">{data.ai_connector?.errors_30d || 0}</dd></div>
                        </dl>
                        <p className="mt-3 text-xs text-slate-500">
                            Agrégats seulement, sans donnée de commerçant. L’interrupteur se règle dans Modules,
                            section Connexions IA.
                        </p>
                    </Card>

                    <Card title="Marketing des boutiques — segments et actions">
                        <p className="text-sm text-slate-300">{data.marketing?.privacy_fr} Disponibilités par pays vérifiées le 18 décembre 2026.</p>
                        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            {[
                                ['shops_online', 'Boutiques en ligne'], ['without_pixel', 'Sans pixel du commerçant'],
                                ['without_published_product', 'Sans produit publié'], ['traffic_without_sale', 'Trafic sans commande'],
                                ['abandoned_open', 'Paniers abandonnés en attente'], ['feed_incidents', 'Flux catalogue à corriger'],
                            ].map(([key, label]) => (
                                <div key={key} className="rounded-xl border border-white/10 p-3">
                                    <p className="text-xs uppercase tracking-wide text-slate-400">{label}</p>
                                    <p className="mt-1 text-2xl font-black text-white">{data.marketing?.segments?.[key] ?? 'Inconnu'}</p>
                                </div>
                            ))}
                        </div>
                        <ul className="mt-4 space-y-1 text-sm text-slate-300">
                            {(data.marketing?.actions || []).map((action: any) => (
                                <li key={action.segment}><strong className="text-white">{action.count}</strong> — {action.action_fr}</li>
                            ))}
                        </ul>
                        <div className="mt-4 flex flex-wrap gap-2">
                            {Object.entries(data.marketing?.platform_channels || {}).map(([channel, enabled]: any) => (
                                <button key={channel} onClick={() => void toggleMarketingChannel(channel, !enabled)}
                                    className={`rounded-full border px-3 py-2 text-xs font-bold ${enabled ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200' : 'border-white/10 bg-white/5 text-slate-400'}`}>
                                    {channel} : {enabled ? 'ouvert' : 'coupé'}
                                </button>
                            ))}
                        </div>
                        <p className="mt-2 text-xs text-slate-500">Interrupteurs plateforme (superadmin) : un canal coupé disparaît des boutiques et des réglages commerçants.</p>
                        <h4 className="mt-5 text-xs font-black uppercase tracking-widest text-white">Connexions publicitaires en un clic</h4>
                        <p className="mt-1 text-xs text-slate-500">
                            Fermées par défaut. Ouvrir seulement après validation de l&apos;application Stockman
                            par la plateforme et pose des variables serveur. Agrégats seulement.
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                            {Object.entries(data.marketing?.ads_connection_policy || {}).map(([provider, enabled]: any) => (
                                <button key={provider} onClick={() => void toggleAdsConnection(provider, !enabled)}
                                    className={`rounded-full border px-3 py-2 text-xs font-bold ${enabled ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200' : 'border-white/10 bg-white/5 text-slate-400'}`}>
                                    {provider} un clic : {enabled ? 'ouvert' : 'coupé'}
                                    {' · '}{data.marketing?.ads_connection_configured?.[provider] ? 'configuré' : 'non configuré'}
                                    {' · '}{data.marketing?.ads_connections?.[provider]?.connected || 0} connecté(s)
                                </button>
                            ))}
                        </div>
                    </Card>

                    <Card title={`Incidents à traiter · ${data.supervision?.incidents?.total || 0}`}>
                        <div className="space-y-2">
                            {incidents.map((incident: any, index: number) => (
                                <button
                                    key={`${incident.kind}-${incident.ref || index}-${incident.at || ''}`}
                                    className="flex w-full items-start gap-3 rounded-xl border border-white/5 bg-white/[0.02] p-3 text-left hover:border-white/15"
                                    onClick={() => incident.owner_user_id && onOpenUser({ user_id: incident.owner_user_id, name: incident.shop_name })}
                                >
                                    <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-300" />
                                    <span className="min-w-0 flex-1">
                                        <span className="block text-sm font-bold text-white">{incident.title}{incident.shop_name ? ` · ${incident.shop_name}` : ''}</span>
                                        <span className="block truncate text-xs text-slate-500">{incident.ref || ''} {incident.detail || ''}</span>
                                    </span>
                                    <span className="shrink-0 text-xs text-slate-500">{date(incident.at)}</span>
                                </button>
                            ))}
                            {!incidents.length && (
                                <div className="flex items-center gap-2 text-sm text-emerald-300"><CheckCircle2 size={18} /> Aucun incident enregistré.</div>
                            )}
                        </div>
                    </Card>
                </>
            )}
        </div>
    );
}
