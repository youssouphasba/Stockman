'use client';

import { useFeedback } from '../ui/Feedback';
import Button from '../ui/Button';
import React, { useEffect, useState } from 'react';
import { RefreshCw, Truck } from 'lucide-react';
import { admin as adminApi, type BoxtalPlatformOffer, type BoxtalPlatformOffers } from '../../services/api';

type Props = { showToast: (message: string, type?: 'success' | 'error') => void };

const formatUpdatedAt = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short' }).format(date);
};

// Offres Boxtal au niveau plateforme (superadmin) : le commerçant ne peut
// choisir que les offres activées ici. Une offre coupée est verrouillée dans
// ses réglages et absente de sa vitrine, même s'il l'avait choisie ; son choix
// est conservé et ressert si l'offre est réactivée. Par défaut, seules les
// 7 offres de la v1 sont activées.
export default function AdminBoxtalOffersPanel({ showToast }: Props) {
    const { confirm: confirmDialog } = useFeedback();
    const [data, setData] = useState<BoxtalPlatformOffers | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [savingCode, setSavingCode] = useState<string | null>(null);

    const load = async () => {
        setLoading(true);
        setLoadError(null);
        try {
            setData(await adminApi.getBoxtalPlatformOffers());
        } catch (error: any) {
            setLoadError(error?.message || 'Impossible de charger les offres Boxtal.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        void load();
        // Chargé une seule fois : le panneau se recharge par son bouton.
    }, []);

    const toggle = async (offer: BoxtalPlatformOffer) => {
        const nextEnabled = !offer.enabled;
        if (!nextEnabled) {
            const confirmed = await confirmDialog({
                title: `Couper ${offer.label} ?`,
                message: `${offer.label} ne sera plus proposée aux clients des boutiques qui l’ont choisie, et elle sera verrouillée dans les réglages des commerçants.\n\nLeur choix est conservé : si vous réactivez l’offre, elle redeviendra proposée sans nouveau geste de leur part. Les commandes déjà passées avec cette offre pourront toujours être expédiées.`,
                confirmLabel: 'Couper cette offre',
                danger: true,
            });
            if (!confirmed) return;
        }
        setSavingCode(offer.code);
        try {
            const result = await adminApi.setBoxtalPlatformOffer(offer.code, nextEnabled);
            setData(result);
            showToast(nextEnabled
                ? `${offer.label} peut maintenant être choisie par les commerçants.`
                : `${offer.label} est coupée pour toutes les boutiques.`);
        } catch (error: any) {
            showToast(error?.message || `Impossible de modifier ${offer.label}.`, 'error');
        } finally {
            setSavingCode(null);
        }
    };

    if (loading && !data) {
        return <div className="glass-card p-10 text-center text-sm text-slate-400">Chargement des offres Boxtal…</div>;
    }

    if (!data) {
        return (
            <div className="glass-card p-6 border border-rose-500/30">
                <p className="flex items-center gap-2 text-sm font-black text-white"><Truck size={16} /> Offres de livraison Boxtal</p>
                <p className="mt-2 text-sm text-rose-300">{loadError || 'Impossible de charger les offres Boxtal.'}</p>
                <Button variant="secondary" size="sm" onClick={() => void load()} disabled={loading} className="mt-4 text-xs uppercase tracking-widest">
                    <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Réessayer
                </Button>
            </div>
        );
    }

    const carriers = [...new Set(data.offers.map((offer) => offer.carrier))];
    const enabledCount = data.offers.filter((offer) => offer.enabled).length;

    return (
        <div className="glass-card p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="max-w-2xl">
                    <h3 className="flex items-center gap-2 text-base font-black text-white uppercase tracking-tighter">
                        <Truck size={16} /> Offres de livraison Boxtal
                    </h3>
                    <p className="mt-1 text-xs text-slate-400">
                        Réglage de la plateforme : le commerçant ne peut choisir que les offres activées ici
                        ({enabledCount} sur {data.offers.length} actuellement). Une offre coupée est verrouillée
                        dans ses réglages et absente de sa vitrine, même s’il l’avait choisie ; son choix est
                        conservé et ressert si vous la réactivez.
                    </p>
                </div>
                <button onClick={() => void load()} disabled={loading} className="p-2 text-slate-400 hover:text-white transition-all disabled:opacity-50" aria-label="Recharger les offres Boxtal">
                    <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
                </button>
            </div>

            {loadError ? (
                <p className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">{loadError}</p>
            ) : null}

            {carriers.map((carrier) => (
                <div key={carrier} className="mt-5">
                    <p className="text-xs font-black uppercase tracking-widest text-slate-400">{carrier}</p>
                    <div className="mt-2 space-y-2">
                        {data.offers.filter((offer) => offer.carrier === carrier).map((offer) => {
                            const saving = savingCode === offer.code;
                            return (
                                <div key={offer.code} className="rounded-xl border border-white/10 bg-white/5 px-4 py-3">
                                    <div className="flex items-center justify-between gap-4">
                                        <div className="min-w-0">
                                            <p className="text-sm font-bold text-white">
                                                {offer.label}{' '}
                                                <span className={offer.enabled ? 'text-emerald-300' : 'text-rose-300'}>
                                                    : {offer.enabled ? 'activée' : 'coupée'}
                                                </span>
                                            </p>
                                            <p className="text-xs text-slate-500">
                                                {offer.mode === 'relay' ? 'Point relais' : 'À domicile'}
                                                {offer.default_enabled ? ' · activée par défaut' : ''}
                                                {' — '}
                                                {offer.enabled
                                                    ? 'choisissable par les commerçants.'
                                                    : 'verrouillée chez les commerçants, absente des vitrines.'}
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            role="switch"
                                            aria-checked={offer.enabled}
                                            aria-label={`${offer.label} : ${offer.enabled ? 'activée' : 'coupée'}`}
                                            disabled={savingCode !== null}
                                            onClick={() => void toggle(offer)}
                                            className={`relative h-7 w-14 shrink-0 rounded-full transition-all disabled:cursor-not-allowed ${offer.enabled ? 'bg-primary' : 'bg-slate-700'} ${saving ? 'opacity-50' : ''}`}
                                        >
                                            <span className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-white transition-transform ${offer.enabled ? 'translate-x-7' : 'translate-x-0'}`} />
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            ))}

            {data.offers.length === 0 ? (
                <p className="mt-5 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-slate-400">
                    Aucune offre Boxtal n’est renvoyée par le serveur.
                </p>
            ) : null}

            {data.updated_at || data.updated_by ? (
                <p className="mt-4 text-xs text-slate-500">
                    Dernière modification
                    {data.updated_at ? ` le ${formatUpdatedAt(data.updated_at)}` : ''}
                    {data.updated_by ? ` par ${data.updated_by}` : ''}.
                </p>
            ) : null}
        </div>
    );
}
