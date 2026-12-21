'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Lock, RefreshCw, Unlock } from 'lucide-react';
import { admin as adminApi } from '../../services/api';
import Button from '../ui/Button';

type StudioModel = {
    id: string;
    name: string;
    description: string;
    enabled: boolean;
    plans: string[];
    tier: 'basic' | 'premium';
    category: string;
    commercial_model: string;
    price_status: string;
    price: null;
};

type StudioCatalog = {
    premium_sales_open: boolean;
    price_status: string;
    price: null;
    models: StudioModel[];
};

const PLANS = [
    ['starter', 'Starter'],
    ['pro', 'Pro'],
    ['enterprise', 'Enterprise'],
] as const;

export default function AdminStudioModelsPanel({ showToast }: { showToast: (message: string, type?: 'success' | 'error') => void }) {
    const [catalog, setCatalog] = useState<StudioCatalog | null>(null);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            setCatalog(await adminApi.getStudioModels());
        } catch (error: any) {
            showToast(error?.message || 'Catalogue Studio indisponible', 'error');
        } finally {
            setLoading(false);
        }
    }, [showToast]);

    useEffect(() => { void load(); }, [load]);

    const save = async (next: StudioCatalog) => {
        setSaving(true);
        try {
            const saved = await adminApi.setStudioModels({
                model_enabled: Object.fromEntries(next.models.map((model) => [model.id, model.enabled])),
                model_plans: Object.fromEntries(next.models.map((model) => [model.id, model.plans])),
                premium_sales_open: next.premium_sales_open,
            });
            setCatalog(saved);
            showToast('Catalogue Studio enregistré.');
        } catch (error: any) {
            showToast(error?.message || 'Catalogue Studio impossible à enregistrer', 'error');
            await load();
        } finally {
            setSaving(false);
        }
    };

    const updateModel = (modelId: string, patch: Partial<StudioModel>) => {
        if (!catalog) return;
        void save({
            ...catalog,
            models: catalog.models.map((model) => model.id === modelId ? { ...model, ...patch } : model),
        });
    };

    return (
        <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                    <p className="text-[10px] font-black uppercase tracking-widest text-primary">Studio Stockman</p>
                    <h3 className="mt-1 text-xl font-black text-white">Modèles basiques et premium</h3>
                    <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-400">
                        Les modèles basiques sont inclus. Les modèles premium par métier restent verrouillés,
                        avec aperçu avant achat, puis déblocage par achat et abonnement.
                        Prix premium à déterminer : aucun montant n’est affiché ni pré-rempli.
                    </p>
                </div>
                <Button variant="primary" size="md" onClick={() => void load()} disabled={loading || saving}>
                    <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Actualiser
                </Button>
            </div>

            {catalog && (
                <>
                    <label className="mt-5 flex min-h-11 items-center gap-3 rounded-2xl border border-amber-400/30 bg-amber-500/[0.06] px-4 py-3 text-sm font-bold text-amber-100">
                        <input
                            type="checkbox"
                            checked={catalog.premium_sales_open}
                            disabled={saving}
                            onChange={(event) => void save({ ...catalog, premium_sales_open: event.target.checked })}
                            className="h-5 w-5 accent-amber-400"
                        />
                        Vente premium ouverte
                        <span className="font-normal text-amber-200/80">
                            À ouvrir seulement après définition du prix et branchement du paiement.
                        </span>
                    </label>

                    {(['basic', 'premium'] as const).map((tier) => (
                        <div key={tier} className="mt-6">
                            <h4 className="text-xs font-black uppercase tracking-wider text-slate-300">
                                {tier === 'premium' ? 'Premium par métier · verrouillés sans droit' : 'Basiques · inclus'}
                            </h4>
                            <div className="mt-3 grid gap-3 lg:grid-cols-2">
                                {catalog.models.filter((model) => model.tier === tier).map((model) => (
                                    <article key={model.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <h5 className="font-black text-white">{model.name}</h5>
                                            <span className="inline-flex items-center gap-1 rounded-full bg-white/5 px-2 py-0.5 text-xs font-bold text-slate-200">
                                                {model.tier === 'premium' ? <Lock size={12} /> : <Unlock size={12} />}
                                                {model.tier === 'premium' ? 'Premium · prix à déterminer' : 'Inclus'}
                                            </span>
                                            {model.category !== 'general' && (
                                                <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-bold text-primary">{model.category}</span>
                                            )}
                                        </div>
                                        <p className="mt-1 text-sm leading-6 text-slate-400">{model.description}</p>
                                        <div className="mt-3 flex flex-wrap items-center gap-4">
                                            <label className="flex min-h-11 items-center gap-2 text-sm font-bold text-white">
                                                <input
                                                    type="checkbox"
                                                    checked={model.enabled}
                                                    disabled={saving || model.id === 'legacy-v1'}
                                                    onChange={(event) => updateModel(model.id, { enabled: event.target.checked })}
                                                    className="h-5 w-5 accent-emerald-400"
                                                />
                                                Visible dans le Studio
                                            </label>
                                            {PLANS.map(([plan, label]) => (
                                                <label key={plan} className="flex min-h-11 items-center gap-2 text-sm text-slate-200">
                                                    <input
                                                        type="checkbox"
                                                        checked={model.plans.includes(plan)}
                                                        disabled={saving || model.id === 'legacy-v1'}
                                                        onChange={(event) => updateModel(model.id, {
                                                            plans: event.target.checked
                                                                ? [...model.plans, plan]
                                                                : model.plans.filter((item) => item !== plan),
                                                        })}
                                                        className="h-5 w-5 accent-emerald-400"
                                                    />
                                                    {label}
                                                </label>
                                            ))}
                                        </div>
                                        {model.id === 'legacy-v1' && (
                                            <p className="mt-1 text-xs text-slate-500">Stockman Basic reste toujours disponible pour les sites existants.</p>
                                        )}
                                    </article>
                                ))}
                            </div>
                        </div>
                    ))}
                </>
            )}
        </section>
    );
}
