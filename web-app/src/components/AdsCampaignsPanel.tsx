'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, Pause, Play, RefreshCw, Rocket, Share2, Sparkles, Trash2 } from 'lucide-react';
import { ecommerce as ecommerceApi } from '../services/api';
import { useFeedback } from './ui/Feedback';
import { useTranslation } from 'react-i18next';

type Props = {
    canEdit: boolean;
    onNotice: (tone: 'success' | 'error', message: string) => void;
    onOpenConnections?: (provider?: string) => void;
};

const inputClass = 'w-full rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-sm text-white outline-none focus:border-primary';

export default function AdsCampaignsPanel({ canEdit, onNotice, onOpenConnections }: Props) {
    useTranslation();
    const { confirm: confirmDialog } = useFeedback();
    const [data, setData] = useState<any>(null);
    const [busy, setBusy] = useState(false);
    const [aiBusy, setAiBusy] = useState(false);
    const [syncBusy, setSyncBusy] = useState(false);
    const [actionId, setActionId] = useState<string | null>(null);
    const [showComposer, setShowComposer] = useState(true);
    const [form, setForm] = useState({
        provider: 'facebook',
        objective: 'whatsapp_messages',
        product_id: '',
        name: '',
        headline: '',
        primary_text: '',
        budget_amount: '',
        budget_type: 'daily',
        duration_days: '7',
        start_date: '',
        target_countries: '',
        target_city: '',
    });

    const load = useCallback(async () => {
        try {
            const result = await ecommerceApi.getAdsCampaigns();
            setData(result);
            if ((result.drafts || []).length > 0) {
                setShowComposer((prev) => prev);
            }
            setForm((current) => {
                const firstProd = result.products?.[0];
                const nextProdId = current.product_id || firstProd?.product_id || '';
                const matchedProd = (result.products || []).find((p: any) => p.product_id === nextProdId) || firstProd;
                return {
                    ...current,
                    product_id: nextProdId,
                    headline: current.headline || (matchedProd?.name ? String(matchedProd.name).slice(0, 80) : ''),
                    target_countries: current.target_countries || result.options?.country_code || 'FR',
                };
            });
        } catch (error: any) {
            onNotice('error', error?.message || 'Publicités indisponibles pour le moment.');
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => { void load(); }, [load]);

    const providers = useMemo(() => data?.options?.providers || [], [data]);
    const provider = useMemo(
        () => providers.find((item: any) => item.provider === form.provider) || providers[0],
        [providers, form.provider],
    );
    const selectedProduct = useMemo(
        () => (data?.products || []).find((item: any) => item.product_id === form.product_id) || data?.products?.[0] || null,
        [data, form.product_id],
    );

    if (!data) {
        return <p className="py-6 text-center text-sm text-slate-400">Chargement de votre espace publicitaire…</p>;
    }

    const isWhatsApp = form.provider === 'whatsapp';
    const isApiChannel = !isWhatsApp;
    const canPublishDirect = Boolean(isApiChannel && provider?.api_creation?.can_create_api);
    const providerName = provider?.label_fr || 'la plateforme';
    const budgetValue = Number(form.budget_amount.replace(',', '.')) || 0;
    const durationValue = Number(form.duration_days) || 0;
    const totalBudget = form.budget_type === 'daily' ? budgetValue * durationValue : budgetValue;
    const hasPublishedExternal = (data.drafts || []).some(
        (d: any) => Boolean(d.external_campaign_id || d.meta_campaign_id || d.tiktok_campaign_id || d.google_campaign_id),
    );

    const patch = (values: Partial<typeof form>) => setForm((current) => ({ ...current, ...values }));

    const handleProductChange = (productId: string) => {
        const prod = (data.products || []).find((p: any) => p.product_id === productId);
        patch({
            product_id: productId,
            headline: prod?.name ? String(prod.name).slice(0, 80) : form.headline,
        });
    };

    const handleGenerateAiCopy = async () => {
        if (!form.product_id || aiBusy) return;
        setAiBusy(true);
        try {
            const res = await ecommerceApi.generateAdsCopy({
                product_id: form.product_id,
                provider: form.provider,
                objective: form.objective,
            });
            patch({
                headline: res.headline || form.headline,
                primary_text: res.primary_text || form.primary_text,
            });
            onNotice('success', 'Texte publicitaire généré à partir de votre produit.');
        } catch (error: any) {
            onNotice('error', error?.message || 'Impossible de générer le texte publicitaire.');
        } finally {
            setAiBusy(false);
        }
    };

    const saveAndOptionallyPublish = async (mode: 'draft' | 'publish_active' | 'publish_paused') => {
        if (!form.product_id) {
            onNotice('error', 'Choisissez un produit publié de votre boutique.');
            return;
        }
        if (!isWhatsApp && !form.budget_amount.trim()) {
            onNotice('error', 'Indiquez votre budget pour cette campagne.');
            return;
        }
        if (!isWhatsApp && !form.duration_days.trim()) {
            onNotice('error', 'Choisissez la durée de diffusion.');
            return;
        }
        setBusy(true);
        try {
            const created = await ecommerceApi.createAdsCampaignDraft({
                provider: form.provider,
                objective: form.objective,
                product_id: form.product_id,
                name: form.name.trim() || null,
                headline: form.headline.trim() || null,
                primary_text: form.primary_text.trim() || null,
                budget_amount: isWhatsApp ? 0 : Number(form.budget_amount.replace(',', '.')),
                budget_type: isWhatsApp ? 'total' : form.budget_type,
                duration_days: isWhatsApp ? 1 : Number(form.duration_days),
                start_date: form.start_date || null,
                target_countries: form.target_countries.split(/[,\s]+/).filter(Boolean),
                target_city: form.target_city.trim() || null,
            });

            if (mode === 'publish_active' || mode === 'publish_paused') {
                const activateNow = mode === 'publish_active';
                await ecommerceApi.publishMetaCampaign(created.draft_id, activateNow);
                onNotice(
                    'success',
                    activateNow
                        ? `Publicité lancée en direct sur ${providerName}.`
                        : `Campagne créée en pause sur ${providerName}.`,
                );
            } else if (isWhatsApp && created.open_url) {
                window.open(created.open_url, '_blank', 'noopener,noreferrer');
                onNotice('success', 'Lien produit prêt à partager sur WhatsApp.');
            } else {
                onNotice('success', 'Campagne enregistrée.');
            }
            await load();
        } catch (error: any) {
            onNotice('error', error?.message || 'Impossible de créer la campagne.');
        } finally {
            setBusy(false);
        }
    };

    const toggleCampaignStatus = async (draft: any) => {
        const isPublished = Boolean(draft.external_campaign_id || draft.meta_campaign_id || draft.tiktok_campaign_id || draft.google_campaign_id);
        if (!isPublished || actionId) return;
        const nextStatus = draft.status === 'active' ? 'PAUSED' : 'ACTIVE';
        setActionId(draft.draft_id);
        try {
            await ecommerceApi.setMetaCampaignStatus(draft.draft_id, nextStatus);
            onNotice(
                'success',
                nextStatus === 'ACTIVE'
                    ? `Campagne relancée sur ${draft.provider_label_fr}.`
                    : `Campagne mise en pause sur ${draft.provider_label_fr}.`,
            );
            await load();
        } catch (error: any) {
            onNotice('error', error?.message || 'Impossible de modifier le statut de la campagne.');
        } finally {
            setActionId(null);
        }
    };

    const publishExisting = async (draft: any, activateNow: boolean) => {
        if (actionId) return;
        setActionId(draft.draft_id);
        try {
            await ecommerceApi.publishMetaCampaign(draft.draft_id, activateNow);
            onNotice(
                'success',
                activateNow
                    ? `Campagne publiée et activée sur ${draft.provider_label_fr}.`
                    : `Campagne envoyée en pause sur ${draft.provider_label_fr}.`,
            );
            await load();
        } catch (error: any) {
            onNotice('error', error?.message || `Publication sur ${draft.provider_label_fr} impossible.`);
        } finally {
            setActionId(null);
        }
    };

    const removeCampaign = async (draft: any) => {
        const isPublished = Boolean(draft.external_campaign_id || draft.meta_campaign_id || draft.tiktok_campaign_id || draft.google_campaign_id);
        if (!(await confirmDialog(`Supprimer « ${draft.name} » ?${isPublished ? ` Elle sera d’abord mise en pause sur ${draft.provider_label_fr}.` : ''}`))) return;
        setActionId(draft.draft_id);
        try {
            await ecommerceApi.deleteAdsCampaignDraft(draft.draft_id);
            onNotice('success', 'Campagne supprimée.');
            await load();
        } catch (error: any) {
            onNotice('error', error?.message || 'Suppression impossible.');
        } finally {
            setActionId(null);
        }
    };

    const syncInsights = async () => {
        if (syncBusy) return;
        setSyncBusy(true);
        try {
            const res = await ecommerceApi.syncMetaCampaignInsights();
            setData((prev: any) => (prev ? { ...prev, drafts: res.drafts } : prev));
            onNotice('success', `Performances actualisées (${res.synced} campagne(s)).`);
        } catch (error: any) {
            onNotice('error', error?.message || 'Actualisation des performances impossible.');
        } finally {
            setSyncBusy(false);
        }
    };

    const shopCurrency = data.options?.currency || data.drafts?.[0]?.currency || '';
    const suggestedCountries: Array<{ code: string; label_fr: string }> =
        (data.options?.suggested_countries && data.options.suggested_countries.length > 0)
            ? data.options.suggested_countries
            : [{ code: data.options?.country_code || 'FR', label_fr: data.options?.country_code || 'France' }];
    const availableCountries: Array<{ code: string; label_fr: string }> =
        data.options?.available_countries || suggestedCountries;
    const selectedCountryCodes = form.target_countries.split(/[,\s]+/).filter(Boolean);
    const displayedCountries = [
        ...suggestedCountries,
        ...selectedCountryCodes
            .filter((code) => !suggestedCountries.some((c) => c.code === code))
            .map((code) => availableCountries.find((c) => c.code === code) || { code, label_fr: code }),
    ];
    const addableCountries = availableCountries.filter((c) => !selectedCountryCodes.includes(c.code));
    const exampleCity = data.options?.example_city || 'Paris';
    const budgetPlaceholder = data.options?.budget_placeholder || 'Ex. 15';

    const toggleCountry = (code: string) => {
        const exists = selectedCountryCodes.includes(code);
        patch({
            target_countries: exists
                ? selectedCountryCodes.filter((c) => c !== code).join(',')
                : [...selectedCountryCodes, code].join(','),
        });
    };

    return (
        <section aria-label="Création et suivi de publicités" className="space-y-5">
            {/* En-tête de statut de connexion publicitaire */}
            {isApiChannel && (
                <div className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${
                    canPublishDirect
                        ? 'border-emerald-400/30 bg-emerald-500/[0.08]'
                        : 'border-sky-400/30 bg-sky-500/[0.07]'
                }`}>
                    <div className="min-w-0 flex-1">
                        <p className="text-sm font-black text-white">
                            {canPublishDirect
                                ? `${providerName} connecté · Lancement direct actif`
                                : `Connectez ${providerName} pour publier et piloter en 1 clic`}
                        </p>
                        <p className="mt-0.5 text-xs leading-5 text-slate-300">
                            {canPublishDirect
                                ? `Vos publicités ${providerName} sont créées directement sur votre compte publicitaire et facturées par ${providerName}.`
                                : (provider?.api_creation?.reasons_fr?.[0] || `Connectez votre compte ${providerName} dans Comptes & Pixels.`)}
                        </p>
                    </div>
                    {!canPublishDirect && onOpenConnections && (
                        <button
                            type="button"
                            onClick={() => onOpenConnections(provider?.connection_provider || 'meta')}
                            className="shrink-0 rounded-xl bg-primary px-3.5 py-2 text-xs font-black text-white hover:bg-primary/90"
                        >
                            Comptes & Pixels
                        </button>
                    )}
                </div>
            )}

            {/* Créateur de campagne */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <h4 className="text-sm font-black text-white">Nouvelle publicité</h4>
                        <p className="mt-0.5 text-xs text-slate-400">
                            Choisissez un produit en stock, rédigez l’annonce et lancez la diffusion.
                        </p>
                    </div>
                    {(data.drafts || []).length > 0 && (
                        <button
                            type="button"
                            onClick={() => setShowComposer((v) => !v)}
                            className="text-xs font-bold text-primary hover:underline"
                        >
                            {showComposer ? 'Réduire' : 'Déplier'}
                        </button>
                    )}
                </div>

                {showComposer && (
                    <div className="mt-4 space-y-4">
                        {/* 1. Canal */}
                        <div>
                            <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">1. Canal de diffusion</p>
                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                                {providers.map((item: any) => {
                                    const selected = form.provider === item.provider;
                                    const unavailable = item.availability?.status === 'unavailable';
                                    return (
                                        <button
                                            key={item.provider}
                                            type="button"
                                            aria-pressed={selected}
                                            disabled={!canEdit || unavailable}
                                            onClick={() => patch({ provider: item.provider, objective: item.objectives?.[0]?.id || '' })}
                                            className={`rounded-xl border p-3 text-left transition-colors disabled:opacity-40 ${
                                                selected
                                                    ? 'border-primary bg-primary/15 text-white'
                                                    : 'border-white/10 bg-white/[0.02] text-slate-200 hover:bg-white/[0.06]'
                                            }`}
                                        >
                                            <div className="flex items-center justify-between gap-1">
                                                <span className="text-xs font-black">{item.label_fr}</span>
                                                {item.provider !== 'whatsapp' && item.api_creation?.can_create_api && (
                                                    <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">Direct</span>
                                                )}
                                            </div>
                                            <span className="mt-1 line-clamp-2 block text-[11px] leading-4 text-slate-400">
                                                {unavailable ? 'Indisponible dans votre pays' : item.consequence_fr}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        {/* 2. Produit & Objectif */}
                        <div className="grid gap-3 sm:grid-cols-2">
                            <label className="text-xs font-bold text-slate-300">
                                2. Produit à mettre en avant
                                <select
                                    value={form.product_id}
                                    disabled={!canEdit}
                                    className={`${inputClass} mt-1.5`}
                                    onChange={(e) => handleProductChange(e.target.value)}
                                >
                                    {(data.products || []).length === 0 && <option value="">Aucun produit publié</option>}
                                    {(data.products || []).map((item: any) => (
                                        <option key={item.product_id} value={item.product_id}>
                                            {item.name} — {item.selling_price} {shopCurrency}{item.available ? '' : ' (rupture)'}
                                        </option>
                                    ))}
                                </select>
                            </label>

                            <label className="text-xs font-bold text-slate-300">
                                3. Objectif
                                <select
                                    value={form.objective}
                                    disabled={!canEdit}
                                    className={`${inputClass} mt-1.5`}
                                    onChange={(e) => patch({ objective: e.target.value })}
                                >
                                    {(provider?.objectives || []).map((item: any) => (
                                        <option key={item.id} value={item.id}>{item.fr}</option>
                                    ))}
                                </select>
                            </label>
                        </div>

                        {/* 3. Contenu de l'annonce + IA + Aperçu */}
                        <div className="grid gap-4 rounded-2xl border border-white/10 bg-slate-950/50 p-4 lg:grid-cols-[1.2fr_0.8fr]">
                            <div className="space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="text-xs font-bold uppercase tracking-wider text-slate-400">4. Texte de l’annonce</p>
                                    <button
                                        type="button"
                                        disabled={!canEdit || !form.product_id || aiBusy}
                                        onClick={() => void handleGenerateAiCopy()}
                                        className="inline-flex items-center gap-1.5 rounded-xl border border-primary/40 bg-primary/15 px-3 py-1.5 text-xs font-bold text-primary hover:bg-primary/25 disabled:opacity-50"
                                    >
                                        <Sparkles size={13} />
                                        {aiBusy ? 'Rédaction…' : 'Rédiger avec l’IA'}
                                    </button>
                                </div>
                                <label className="block text-xs text-slate-300">
                                    Accroche (titre)
                                    <input
                                        value={form.headline}
                                        disabled={!canEdit}
                                        maxLength={120}
                                        placeholder={selectedProduct?.name || 'Titre court et accrocheur'}
                                        onChange={(e) => patch({ headline: e.target.value })}
                                        className={`${inputClass} mt-1`}
                                    />
                                </label>
                                <label className="block text-xs text-slate-300">
                                    Texte principal
                                    <textarea
                                        rows={3}
                                        value={form.primary_text}
                                        disabled={!canEdit}
                                        maxLength={1000}
                                        placeholder="Présentez votre produit et donnez envie de commander…"
                                        onChange={(e) => patch({ primary_text: e.target.value })}
                                        className={`${inputClass} mt-1 resize-none`}
                                    />
                                </label>
                            </div>

                            {/* Aperçu carte sponsorisée */}
                            <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
                                <div className="space-y-2.5">
                                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                                        <span className="font-bold text-white">{provider?.label_fr} · Sponsorisé</span>
                                        <span>Aperçu</span>
                                    </div>
                                    <p className="line-clamp-3 whitespace-pre-line text-xs leading-5 text-slate-200">
                                        {form.primary_text.trim() || (selectedProduct ? `Découvrez ${selectedProduct.name}. Commandez dès maintenant.` : 'Votre texte publicitaire apparaîtra ici.')}
                                    </p>
                                    {selectedProduct?.image ? (
                                        <img
                                            src={selectedProduct.image}
                                            alt={selectedProduct.name}
                                            className="aspect-[16/10] w-full rounded-xl object-cover bg-slate-900"
                                        />
                                    ) : (
                                        <div className="flex aspect-[16/10] w-full items-center justify-center rounded-xl bg-slate-900 text-xs text-slate-500">
                                            Photo du produit
                                        </div>
                                    )}
                                </div>
                                <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/10 pt-2.5">
                                    <p className="truncate text-xs font-black text-white">
                                        {form.headline.trim() || selectedProduct?.name || 'Titre du produit'}
                                    </p>
                                    <span className="shrink-0 rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-bold text-white">
                                        {form.objective === 'whatsapp_messages' ? 'WhatsApp' : 'Acheter'}
                                    </span>
                                </div>
                            </div>
                        </div>

                        {/* 4. Budget, durée et ciblage */}
                        {!isWhatsApp && (
                            <div className="grid gap-3 sm:grid-cols-3">
                                <label className="text-xs font-bold text-slate-300">
                                    5. Budget ({shopCurrency || provider?.label_fr}) *
                                    <input
                                        value={form.budget_amount}
                                        disabled={!canEdit}
                                        inputMode="decimal"
                                        placeholder={budgetPlaceholder}
                                        onChange={(e) => patch({ budget_amount: e.target.value })}
                                        className={`${inputClass} mt-1.5`}
                                    />
                                </label>
                                <label className="text-xs font-bold text-slate-300">
                                    Type de budget
                                    <select
                                        value={form.budget_type}
                                        disabled={!canEdit}
                                        onChange={(e) => patch({ budget_type: e.target.value })}
                                        className={`${inputClass} mt-1.5`}
                                    >
                                        <option value="daily">Par jour</option>
                                        <option value="total">Budget total</option>
                                    </select>
                                </label>
                                <div className="text-xs font-bold text-slate-300">
                                    Durée
                                    <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                                        {[3, 7, 14, 30].map((days) => (
                                            <button
                                                key={days}
                                                type="button"
                                                disabled={!canEdit}
                                                onClick={() => patch({ duration_days: String(days) })}
                                                className={`rounded-xl border py-2 text-xs font-bold ${
                                                    form.duration_days === String(days)
                                                        ? 'border-primary bg-primary text-white'
                                                        : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                                                }`}
                                            >
                                                {days} j
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        )}

                        {!isWhatsApp && totalBudget > 0 && durationValue > 0 && (
                            <p className="text-xs text-slate-300">
                                Budget estimé sur {durationValue} jour(s) : <strong className="text-white">{totalBudget.toLocaleString()} {shopCurrency}</strong> (facturé directement par {provider?.label_fr}, 0 % de frais Stockman).
                            </p>
                        )}

                        <div className="grid gap-3 sm:grid-cols-2">
                            <div className="text-xs font-bold text-slate-300">
                                Pays ciblés *
                                <div className="mt-1.5 flex flex-wrap gap-2">
                                    {displayedCountries.map((country) => {
                                        const selected = selectedCountryCodes.includes(country.code);
                                        return (
                                            <button
                                                key={country.code}
                                                type="button"
                                                disabled={!canEdit}
                                                onClick={() => toggleCountry(country.code)}
                                                className={`rounded-xl border px-3 py-2 text-xs font-bold ${
                                                    selected
                                                        ? 'border-primary bg-primary/20 text-white'
                                                        : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                                                }`}
                                            >
                                                {country.label_fr}
                                            </button>
                                        );
                                    })}
                                    {canEdit && addableCountries.length > 0 && (
                                        <select
                                            value=""
                                            aria-label="Ajouter un autre pays"
                                            onChange={(e) => {
                                                if (e.target.value) toggleCountry(e.target.value);
                                            }}
                                            className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-bold text-slate-200 outline-none focus:border-primary"
                                        >
                                            <option value="">+ Autre pays…</option>
                                            {addableCountries.map((c) => (
                                                <option key={c.code} value={c.code}>{c.label_fr} ({c.code})</option>
                                            ))}
                                        </select>
                                    )}
                                </div>
                            </div>
                            <label className="text-xs font-bold text-slate-300">
                                Ville (facultatif)
                                <input
                                    value={form.target_city}
                                    disabled={!canEdit}
                                    placeholder={`Ex. ${exampleCity}…`}
                                    onChange={(e) => patch({ target_city: e.target.value })}
                                    className={`${inputClass} mt-1.5`}
                                />
                            </label>
                        </div>

                        {/* Boutons d'action */}
                        <div className="flex flex-wrap items-center gap-2.5 pt-2">
                            {canPublishDirect ? (
                                <>
                                    <button
                                        type="button"
                                        disabled={!canEdit || busy || !form.product_id}
                                        onClick={() => void saveAndOptionallyPublish('publish_active')}
                                        className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-primary px-5 py-2.5 text-sm font-black text-white hover:bg-primary/90 disabled:opacity-50"
                                    >
                                        <Rocket size={16} />
                                        {busy ? `Publication sur ${providerName}…` : `Lancer la publicité sur ${providerName}`}
                                    </button>
                                    <button
                                        type="button"
                                        disabled={!canEdit || busy || !form.product_id}
                                        onClick={() => void saveAndOptionallyPublish('publish_paused')}
                                        className="inline-flex min-h-11 items-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-bold text-white hover:bg-white/10 disabled:opacity-50"
                                    >
                                        Créer en pause sur {providerName}
                                    </button>
                                </>
                            ) : isWhatsApp ? (
                                <button
                                    type="button"
                                    disabled={!canEdit || busy || !form.product_id}
                                    onClick={() => void saveAndOptionallyPublish('draft')}
                                    className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-emerald-600 px-5 py-2.5 text-sm font-black text-white hover:bg-emerald-500 disabled:opacity-50"
                                >
                                    <Share2 size={16} />
                                    {busy ? 'Préparation…' : 'Partager l’annonce sur WhatsApp'}
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    disabled={!canEdit || busy || !form.product_id}
                                    onClick={() => void saveAndOptionallyPublish('draft')}
                                    className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-primary px-5 py-2.5 text-sm font-black text-white hover:bg-primary/90 disabled:opacity-50"
                                >
                                    {busy ? 'Enregistrement…' : `Enregistrer la campagne ${provider?.label_fr}`}
                                </button>
                            )}
                        </div>
                    </div>
                )}
            </div>

            {/* Liste des campagnes */}
            {(data.drafts || []).length > 0 && (
                <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-black text-white">Mes campagnes ({data.drafts.length})</h4>
                        {hasPublishedExternal && (
                            <button
                                type="button"
                                disabled={syncBusy}
                                onClick={() => void syncInsights()}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/10 disabled:opacity-50"
                            >
                                <RefreshCw size={13} className={syncBusy ? 'animate-spin' : ''} />
                                Actualiser les performances
                            </button>
                        )}
                    </div>

                    <div className="space-y-3">
                        {(data.drafts || []).map((draft: any) => {
                            const isRowBusy = actionId === draft.draft_id;
                            const isPublishedExternal = Boolean(
                                draft.external_campaign_id || draft.meta_campaign_id || draft.tiktok_campaign_id || draft.google_campaign_id,
                            );
                            const canPublishDraftNow = !isPublishedExternal && draft.provider !== 'whatsapp' && draft.api_creation?.can_create_api;
                            const insights = draft.platform_insights || draft.meta_insights;
                            const badge = draft.status === 'active'
                                ? { label: 'Active', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30' }
                                : draft.status === 'paused'
                                    ? { label: 'En pause', cls: 'bg-amber-500/20 text-amber-200 border-amber-400/30' }
                                    : { label: 'Prête', cls: 'bg-white/10 text-slate-300 border-white/15' };

                            return (
                                <div key={draft.draft_id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                                    <div className="flex flex-wrap items-start justify-between gap-2">
                                        <div className="min-w-0 flex-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <p className="truncate text-sm font-black text-white">{draft.name}</p>
                                                <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badge.cls}`}>
                                                    {badge.label}
                                                </span>
                                                <span className="text-xs font-semibold text-slate-400">
                                                    {draft.provider_label_fr}
                                                </span>
                                            </div>
                                            <p className="mt-1 text-xs text-slate-300">
                                                {draft.product_name}
                                                {draft.provider !== 'whatsapp' && (
                                                    <> · {draft.budget_amount} {draft.currency}{draft.budget_type === 'daily' ? '/jour' : ' total'} · {draft.duration_days} j ({(draft.target_countries || []).join(', ')}{draft.target_city ? ` · ${draft.target_city}` : ''})</>
                                                )}
                                            </p>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-2">
                                            {isPublishedExternal && canEdit && (
                                                <button
                                                    type="button"
                                                    disabled={isRowBusy}
                                                    onClick={() => void toggleCampaignStatus(draft)}
                                                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/10 disabled:opacity-50"
                                                >
                                                    {draft.status === 'active' ? <Pause size={13} /> : <Play size={13} />}
                                                    {draft.status === 'active' ? 'Pause' : 'Relancer'}
                                                </button>
                                            )}
                                            {canPublishDraftNow && canEdit && (
                                                <button
                                                    type="button"
                                                    disabled={isRowBusy}
                                                    onClick={() => void publishExisting(draft, true)}
                                                    className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-black text-white hover:bg-primary/90 disabled:opacity-50"
                                                >
                                                    <Rocket size={13} />Publier sur {draft.provider_label_fr}
                                                </button>
                                            )}
                                            {draft.open_url && (
                                                <a
                                                    href={draft.open_url}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10"
                                                >
                                                    <ExternalLink size={13} />Ouvrir
                                                </a>
                                            )}
                                            {canEdit && (
                                                <button
                                                    type="button"
                                                    disabled={isRowBusy}
                                                    onClick={() => void removeCampaign(draft)}
                                                    aria-label="Supprimer la campagne"
                                                    className="rounded-xl p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-50"
                                                >
                                                    <Trash2 size={15} />
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    {insights && (
                                        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/10 pt-3 sm:grid-cols-4">
                                            <div className="rounded-xl bg-slate-950/60 px-3 py-2">
                                                <p className="text-[10px] font-bold uppercase text-slate-400">Dépensé</p>
                                                <p className="text-sm font-black text-white">{insights.spend} {draft.currency}</p>
                                            </div>
                                            <div className="rounded-xl bg-slate-950/60 px-3 py-2">
                                                <p className="text-[10px] font-bold uppercase text-slate-400">Impressions</p>
                                                <p className="text-sm font-black text-white">{Number(insights.impressions || 0).toLocaleString()}</p>
                                            </div>
                                            <div className="rounded-xl bg-slate-950/60 px-3 py-2">
                                                <p className="text-[10px] font-bold uppercase text-slate-400">Clics</p>
                                                <p className="text-sm font-black text-white">{Number(insights.clicks || 0).toLocaleString()}</p>
                                            </div>
                                            <div className="rounded-xl bg-slate-950/60 px-3 py-2">
                                                <p className="text-[10px] font-bold uppercase text-slate-400">Coût / clic</p>
                                                <p className="text-sm font-black text-white">{Number(insights.cpc || 0).toFixed(2)} {draft.currency}</p>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </section>
    );
}
