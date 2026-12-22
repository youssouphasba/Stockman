'use client';

import { useFeedback } from './ui/Feedback';
import { inputClass } from './ui/Field';
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Eye, History, LayoutTemplate, Lock, Palette, RefreshCw, RotateCcw, Save, Send, Shuffle, Sparkles, Trash2, X } from 'lucide-react';
import { ecommerce as ecommerceApi } from '../services/api';
import EcommerceMediaPicker from './EcommerceMediaPicker';
import EcommerceThemeEditor from './EcommerceThemeEditor';
import ThemeFieldInput from './ThemeFieldInput';
import ThemePresetPicker from './ThemePresetPicker';
import { isStructureEditable } from '../lib/themeStructure';
import {
    activeThemePreset,
    brandContrastWarning,
    createAppearanceController,
    describeAppearanceStatus,
    describeThemeChange,
    formatThemeDate,
    groupThemeFields,
    parseThemeError,
    studioCatalog,
    studioHighlights,
    type StudioTab,
    type AppearanceView,
    type ThemeChange,
    type ThemeField,
    type ThemeMediaItem,
    type ThemeModelSummary,
    type ThemeRevisionItem,
} from '../lib/ecommerceAppearance';

const secondaryButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white transition-colors hover:bg-white/10 disabled:opacity-50';
const primaryButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-primary px-5 text-sm font-black text-white transition-opacity hover:opacity-90 disabled:opacity-50';
const INITIAL_VIEW: AppearanceView = { status: 'loading', state: null, base: {}, values: {}, busy: null, error: null, conflict: false, notice: null };

const KIND_LABELS: Record<string, string> = { restore: 'Restauration', model: 'Changement de modèle', settings: 'Modification depuis les réglages', initial: "Version d'origine", draft: 'Brouillon' };

function revisionLabel(item: ThemeRevisionItem) {
    const date = formatThemeDate(item.created_at);
    const author = item.author ? ` par ${item.author}` : '';
    const model = item.model_name ? ` · ${item.model_name}` : '';
    return `${KIND_LABELS[item.kind] || 'Brouillon'}${date ? ` du ${date}` : ''}${author}${model}`;
}

export default function EcommerceAppearancePanel({
    readOnlyMessage = "L'apparence ne peut pas être modifiée depuis ce compte.",
    onPublished,
}: {
    readOnlyMessage?: string;
    onPublished?: () => void;
}) {
    const { confirm: confirmDialog } = useFeedback();
    const [view, setView] = useState<AppearanceView>(INITIAL_VIEW);
    const controller = useRef<ReturnType<typeof createAppearanceController> | null>(null);
    const [pendingChanges, setPendingChanges] = useState<ThemeChange[] | null>(null);
    const [history, setHistory] = useState<ThemeRevisionItem[] | null>(null);
    const [historyBusy, setHistoryBusy] = useState<string | null>(null);
    const [historyError, setHistoryError] = useState<string | null>(null);
    const [pickerField, setPickerField] = useState<ThemeField | null>(null);
    // Images importées pendant la session, affichées avant même l'enregistrement du brouillon.
    const [mediaCache, setMediaCache] = useState<Record<string, ThemeMediaItem>>({});
    const [editorOpen, setEditorOpen] = useState(false);
    const [modelsOpen, setModelsOpen] = useState(false);
    const [modelQuery, setModelQuery] = useState('');
    const [studioTab, setStudioTab] = useState<StudioTab>('premium');
    const [studioCategory, setStudioCategory] = useState<string | null>(null);
    const [selectedModelId, setSelectedModelId] = useState<string | null>(null);
    const [openCategories, setOpenCategories] = useState<Record<string, boolean>>({});
    const [aiPrompt, setAiPrompt] = useState('');
    const [aiExtractLogo, setAiExtractLogo] = useState(true);
    const [aiBusy, setAiBusy] = useState(false);
    const [aiError, setAiError] = useState<string | null>(null);
    const [aiNotice, setAiNotice] = useState<string | null>(null);
    const [aiQuota, setAiQuota] = useState<{ used: number; limit: number; remaining: number; month: string } | null>(null);

    useEffect(() => {
        const current = createAppearanceController(ecommerceApi, setView);
        controller.current = current;
        void current.load();
        return () => current.dispose();
    }, []);

    const state = view.state;
    const capabilities = state?.capabilities;
    const canEdit = !!capabilities && (capabilities.guided_edit || capabilities.structure_edit);
    const dirty = controller.current?.isDirty() || false;
    const hasDraft = !!state?.draft;
    const busy = view.busy !== null;
    const groups = state ? groupThemeFields(state.fields) : [];
    const contrastWarning = state ? brandContrastWarning(view.values) : null;
    const modelChanged = !!state?.draft && state.draft.document.model_id !== state.published.model_id;

    useEffect(() => {
        if (!canEdit) return;
        void ecommerceApi.getAiThemeQuota().then(setAiQuota).catch(() => null);
    }, [canEdit]);

    async function runAiThemeGeneration() {
        if (!state || !aiPrompt.trim() || aiBusy) return;
        setAiBusy(true);
        setAiError(null);
        setAiNotice(null);
        try {
            const res = await ecommerceApi.generateAiTheme({
                site_slug: state.site_slug,
                prompt: aiPrompt.trim(),
                extract_logo_colors: aiExtractLogo,
            });
            setAiQuota(res.quota);
            await controller.current?.load();
            setAiNotice(
                `Brouillon IA généré (modèle ${res.summary.model_id}, ambiance ${res.summary.color_scheme}). Ouvrez l'aperçu ou le Studio visuel pour vérifier avant de publier.`
            );
        } catch (err) {
            setAiError(parseThemeError(err, "Impossible de générer le brouillon avec l'IA.").message);
        } finally {
            setAiBusy(false);
        }
    }


    function modelThumbnail(model: ThemeModelSummary, large = false) {
        const visual = model.visual || {};
        const brand = visual.brand_color || '#047857';
        const secondary = visual.secondary_color || brand;
        const dark = visual.color_scheme === 'dark';
        const bg = dark ? '#111827' : visual.color_scheme === 'cream' ? '#FAF3E7' : visual.color_scheme === 'sand' ? '#F1E7D7' : '#FFFFFF';
        const ink = dark ? '#FFFFFF' : '#1F2937';
        const radius = visual.corner_style === 'square' ? 2 : 10;
        return (
            <div aria-hidden="true" style={{ backgroundColor: bg, borderRadius: radius }} className={`overflow-hidden ${large ? 'h-52' : 'h-32'}`}>
                <div className="flex items-center gap-1.5 px-3 pt-2.5">
                    <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: brand }} />
                    <span className="h-1.5 w-11 rounded-full" style={{ backgroundColor: ink, opacity: 0.85 }} />
                    <span className="flex-1" />
                    <span className="h-1.5 w-6 rounded-full" style={{ backgroundColor: ink, opacity: 0.4 }} />
                    <span className="h-1.5 w-6 rounded-full" style={{ backgroundColor: ink, opacity: 0.4 }} />
                </div>
                <div className="px-3 pt-3">
                    <p className={`${large ? 'text-3xl' : 'text-lg'} font-black leading-tight ${visual.font_pairing === 'condensed' ? 'uppercase tracking-tight' : ''}`} style={{ color: ink, fontFamily: visual.font_pairing === 'editorial' ? 'Georgia, serif' : undefined }}>
                        {model.name.replace(/^[^·]+· /, '')}
                    </p>
                    <span className="mt-2 inline-block px-2.5 py-1 text-[9px] font-extrabold text-white" style={{ backgroundColor: brand, borderRadius: radius }}>Découvrir</span>
                </div>
                <div className="mt-3 flex gap-1.5 px-3">
                    {[brand, secondary, brand].map((color, index) => (
                        <span key={index} className={`${large ? 'h-12' : 'h-8'} flex-1`} style={{ backgroundColor: color, borderRadius: radius, opacity: index === 1 ? 0.75 : 0.45 }} />
                    ))}
                </div>
            </div>
        );
    }

    function modelBadge(model: ThemeModelSummary) {
        if (state && model.id === state.model.id) return 'Modèle en cours';
        if (model.tier !== 'premium') return 'Inclus';
        const locked = model.locked === true || model.can_choose === false;
        if (locked && model.enterprise_only) return 'Enterprise';
        return locked && model.coming_soon ? 'Bientôt disponible' : 'Premium';
    }

    function modelCard(model: ThemeModelSummary) {
        const current = !!state && model.id === state.model.id;
        const locked = model.locked === true || model.can_choose === false;
        const selected = selectedModelId === model.id;
        return (
            <button key={model.id} type="button" aria-pressed={selected} onClick={() => setSelectedModelId(selected ? null : model.id)}
                className={`min-h-11 rounded-2xl border p-1.5 text-left transition hover:border-primary/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${selected || current ? 'border-2 border-primary bg-primary/10' : 'border-white/10 bg-white/5'}`}>
                {modelThumbnail(model)}
                <span className="mt-2 flex items-center gap-1.5 px-1">
                    <span className="min-w-0 flex-1 truncate text-sm font-black text-white">{model.name}</span>
                    {locked && <Lock size={13} className="shrink-0 text-slate-400" aria-hidden="true" />}
                </span>
                <span className={`block px-1 pb-1 text-xs font-bold ${current ? 'text-primary' : 'text-slate-400'}`}>{modelBadge(model)}</span>
            </button>
        );
    }

    function modelGrid(models: ThemeModelSummary[]) {
        return <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-5">{models.map(modelCard)}</div>;
    }

    // La fenêtre est ouverte pendant le clic pour ne pas être bloquée, puis dirigée vers l'aperçu.
    async function openPreview(load: () => Promise<string | null | undefined>) {
        const tab = window.open('about:blank', '_blank');
        const url = await load();
        if (!url) {
            tab?.close();
            return;
        }
        if (tab) {
            tab.opener = null;
            tab.location.replace(url);
        } else {
            window.location.assign(url);
        }
    }

    async function confirmPublication() {
        setPendingChanges(null);
        const published = await controller.current?.publish();
        if (published) {
            setHistory(null);
            onPublished?.();
        }
    }

    async function chooseModel(model: ThemeModelSummary) {
        const replaceNote = hasDraft || dirty ? '\n\nLe brouillon en cours et vos modifications non enregistrées seront remplacés.' : '';
        if (!(await confirmDialog(`Choisir le modèle ${model.name} ? Un brouillon est créé avec vos textes, votre logo et votre couleur. Le site public ne change qu'à la publication.${replaceNote}`))) return;
        setPendingChanges(null);
        await controller.current?.changeModel(model.id);
        setHistory(null);
    }

    async function discard() {
        if (!(await confirmDialog(hasDraft ? 'Abandonner le brouillon ? Le site public ne changera pas.' : 'Annuler les modifications non enregistrées ?'))) return;
        setPendingChanges(null);
        await controller.current?.discard();
        setHistory(null);
    }

    async function loadHistory() {
        setHistoryBusy('load');
        setHistoryError(null);
        try {
            const result = await ecommerceApi.listThemeRevisions();
            setHistory(result.revisions);
        } catch (error) {
            setHistoryError(parseThemeError(error, "Impossible de charger l'historique des versions.").message);
        } finally {
            setHistoryBusy(null);
        }
    }

    async function restore(item: ThemeRevisionItem) {
        if (!state) return;
        if (dirty && !(await confirmDialog('Vos modifications non enregistrées seront remplacées par cette version. Continuer ?'))) return;
        if (!(await confirmDialog('Restaurer cette version comme nouveau brouillon ? Le site public ne changera qu\'à la publication.'))) return;
        setHistoryBusy(item.revision_id);
        setHistoryError(null);
        try {
            const next = await ecommerceApi.restoreThemeRevision(item.revision_id, { site_slug: state.site_slug, lock_version: state.lock_version });
            controller.current?.applyServerState(next);
            await loadHistory();
        } catch (error) {
            setHistoryError(parseThemeError(error, 'Impossible de restaurer cette version.').message);
        } finally {
            setHistoryBusy(null);
        }
    }

    return (
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                <div>
                    <p className="flex items-center gap-2 text-sm font-black text-white"><Palette size={18} className="text-primary" />Apparence du site</p>
                    <p className="mt-1 text-sm leading-6 text-slate-400">
                        Choisissez un modèle, préparez vos changements en brouillon, vérifiez-les dans un aperçu privé, puis publiez-les. Le site public ne change qu'à la publication.
                    </p>
                </div>
                {state && (
                    <span className="inline-flex items-center gap-2 self-start rounded-full bg-white/5 px-3 py-1 text-xs font-bold text-white">
                        <span className={`h-2 w-2 rounded-full ${hasDraft ? 'bg-amber-400' : 'bg-emerald-400'}`} aria-hidden="true" />
                        {hasDraft ? 'Brouillon non publié' : 'Version publiée'}
                    </span>
                )}
            </div>

            {view.status === 'loading' && <p className="mt-4 text-sm text-slate-400">Chargement de l'apparence du site...</p>}

            {view.status === 'error' && (
                <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-rose-500/20 bg-rose-500/10 p-4 md:flex-row md:items-center md:justify-between">
                    <p role="alert" className="text-sm font-bold text-rose-300">{view.error?.message}</p>
                    <button type="button" className={secondaryButton} onClick={() => void controller.current?.load()}><RefreshCw size={16} />Réessayer</button>
                </div>
            )}

            {state && (
                <div className="mt-5 space-y-5">
                    <div className="flex flex-col gap-3 rounded-2xl border border-primary/30 bg-primary/10 p-4 md:flex-row md:items-center md:justify-between">
                        <div>
                            <p className="text-xs font-bold uppercase tracking-wider text-primary">
                                Modèle {hasDraft ? 'du brouillon' : 'publié'} : {state.model.name}
                            </p>
                            <p className="mt-1 text-sm leading-6 text-slate-300">
                                Personnalisez vos sections, couleurs, polices et aperçu mobile, tablette ou ordinateur dans le Studio visuel.
                            </p>
                        </div>
                        <div className="flex flex-wrap shrink-0 gap-2">
                            {capabilities?.change_model && state.models.length > 1 && (
                                <button
                                    type="button"
                                    className={secondaryButton}
                                    onClick={() => setModelsOpen((open) => !open)}
                                    aria-expanded={modelsOpen}
                                >
                                    <Shuffle size={16} />
                                    {modelsOpen ? 'Masquer les modèles' : `Studio Stockman (${state.models.length} modèles)`}
                                </button>
                            )}
                            {capabilities?.structure_edit && isStructureEditable(state.model.id) && (
                                <button
                                    type="button"
                                    className={primaryButton}
                                    disabled={busy || dirty}
                                    title={dirty ? "Enregistrez ou annulez d'abord vos modifications" : undefined}
                                    onClick={() => setEditorOpen(true)}
                                >
                                    <LayoutTemplate size={16} />
                                    Ouvrir le Studio visuel
                                </button>
                            )}
                        </div>
                    </div>

                    {capabilities?.change_model && state.models.length > 1 && modelsOpen && (() => {
                        const catalog = studioCatalog(state.models, { tab: studioTab, query: modelQuery, category: studioCategory, merchantCategory: state.merchant_category });
                        const selectedModel = state.models.find((model) => model.id === selectedModelId) || null;
                        const searching = !!modelQuery.trim();
                        const otherCategories = catalog.categories.filter((item) => searching || studioCategory || item.id !== state.merchant_category);
                        const allCategories = studioCatalog(state.models, { tab: 'premium', merchantCategory: state.merchant_category }).categories;
                        return (
                        <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4">
                            <p className="text-base font-black text-white">Studio Stockman</p>
                            <div className="mt-3 flex gap-2" role="tablist" aria-label="Modèles Studio">
                                {(['premium', 'basic'] as StudioTab[]).map((tab) => (
                                    <button key={tab} type="button" role="tab" aria-selected={studioTab === tab} onClick={() => { setStudioTab(tab); setStudioCategory(null); }}
                                        className={`min-h-11 flex-1 rounded-2xl border px-4 text-sm font-black transition sm:flex-none sm:px-8 ${studioTab === tab ? 'border-primary bg-primary/15 text-white' : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'}`}>
                                        {tab === 'premium' ? 'Premium' : 'Inclus'}
                                    </button>
                                ))}
                            </div>
                            <input type="search" value={modelQuery} onChange={(e) => setModelQuery(e.target.value)} placeholder="Rechercher un style ou un métier" className={`${inputClass} mt-3 w-full`} aria-label="Rechercher un modèle Studio" />
                            {studioTab === 'premium' && (
                                <div className="mt-3 flex gap-2 overflow-x-auto pb-1" aria-label="Filtrer par métier">
                                    <button type="button" aria-pressed={!studioCategory} onClick={() => setStudioCategory(null)} className={`min-h-11 shrink-0 rounded-full border px-4 text-sm font-bold ${!studioCategory ? 'border-primary bg-primary/15 text-white' : 'border-white/10 bg-white/5 text-slate-300'}`}>Tous les métiers</button>
                                    {allCategories.map((item) => (
                                        <button key={item.id} type="button" aria-pressed={studioCategory === item.id} onClick={() => setStudioCategory(studioCategory === item.id ? null : item.id)} className={`min-h-11 shrink-0 rounded-full border px-4 text-sm font-bold ${studioCategory === item.id ? 'border-primary bg-primary/15 text-white' : 'border-white/10 bg-white/5 text-slate-300'}`}>{item.label.split(' /')[0]}</button>
                                    ))}
                                </div>
                            )}
                            {selectedModel && (
                                <div className="mt-4 rounded-2xl border border-white/10 bg-white/5 p-3">
                                    {modelThumbnail(selectedModel, true)}
                                    <div className="mt-3 flex items-center gap-3">
                                        <p className="min-w-0 flex-1 truncate text-lg font-black text-white">{selectedModel.name}</p>
                                        <span className="text-xs font-bold text-slate-300">{modelBadge(selectedModel)}</span>
                                        <button type="button" aria-label="Fermer le détail" onClick={() => setSelectedModelId(null)} className="inline-flex h-11 w-11 items-center justify-center rounded-full text-slate-300 hover:bg-white/10"><X size={18} /></button>
                                    </div>
                                    <div className="mt-2 flex flex-wrap gap-1.5">
                                        {studioHighlights(selectedModel).map((highlight) => <span key={highlight} className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold text-slate-200">{highlight}</span>)}
                                        <span className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold text-slate-200">Couleurs libres : gardez les vôtres</span>
                                    </div>
                                    <div className="mt-3 flex flex-wrap gap-2">
                                        {capabilities.preview && selectedModel.can_preview !== false && (
                                            <button type="button" className={primaryButton} disabled={busy} onClick={() => void openPreview(() => controller.current?.previewModel(selectedModel.id) || Promise.resolve(null))}>
                                                <Eye size={16} />Aperçu avec mes produits
                                            </button>
                                        )}
                                        {selectedModel.id !== state.model.id && !(selectedModel.locked === true || selectedModel.can_choose === false) && (
                                            <button type="button" className={secondaryButton} disabled={busy} onClick={() => void chooseModel(selectedModel)}>
                                                <Shuffle size={16} />{view.busy === 'model' ? 'Préparation...' : 'Choisir ce modèle'}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            )}
                            {catalog.total === 0 && <p className="mt-4 text-sm text-slate-400">Aucun modèle ne correspond à votre recherche.</p>}
                            {studioTab === 'basic' && <div className="mt-4">{modelGrid(catalog.basics)}</div>}
                            {catalog.recommended.length > 0 && !searching && (
                                <div className="mt-5">
                                    <p className="mb-3 text-sm font-black text-white">Pour votre commerce</p>
                                    {modelGrid(catalog.recommended)}
                                </div>
                            )}
                            {otherCategories.map((item) => {
                                const open = searching || !!studioCategory || openCategories[item.id] === true;
                                return (
                                    <div key={item.id} className="mt-3">
                                        <button type="button" aria-expanded={open} onClick={() => setOpenCategories((current) => ({ ...current, [item.id]: !open }))} className="flex min-h-11 w-full items-center gap-2 text-left">
                                            <span className="flex-1 text-sm font-black text-white">{item.label}</span>
                                            <span className="text-xs font-bold text-slate-400">{item.models.length} styles</span>
                                            {open ? <ChevronUp size={18} className="text-slate-400" /> : <ChevronDown size={18} className="text-slate-400" />}
                                        </button>
                                        {open && modelGrid(item.models)}
                                    </div>
                                );
                            })}
                        </div>
                        );
                    })()}
                    {canEdit && (
                        <div className="rounded-2xl border border-amber-400/30 bg-amber-500/[0.06] p-4 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="flex items-center gap-2 text-sm font-black text-white">
                                    <Sparkles size={16} className="text-amber-300" />
                                    Relooker ma boutique avec l'IA
                                </p>
                                {aiQuota && (
                                    <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-xs font-bold text-slate-300">
                                        {aiQuota.remaining} / {aiQuota.limit} restants ce mois
                                    </span>
                                )}
                            </div>
                            <p className="text-xs leading-5 text-slate-300">
                                Décrivez votre style en une phrase : l'IA choisit le modèle, harmonise les couleurs, rédige les titres et prépare un brouillon prêt à prévisualiser.
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                                {[
                                    'Boutique mode chic, photos portrait, tons crème et élégants',
                                    'Cosmétiques naturels chaleureux, tons sable doux',
                                    'Épicerie / restaurant rapide, clair, catégories visibles',
                                    'High-Tech moderne sombre, style net et contrasté',
                                ].map((presetText) => (
                                    <button
                                        key={presetText}
                                        type="button"
                                        disabled={aiBusy || busy}
                                        onClick={() => setAiPrompt(presetText)}
                                        className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-50"
                                    >
                                        {presetText.split(',')[0]}
                                    </button>
                                ))}
                            </div>
                            <div className="flex flex-col gap-2 sm:flex-row">
                                <input
                                    type="text"
                                    value={aiPrompt}
                                    onChange={(e) => setAiPrompt(e.target.value)}
                                    placeholder="Ex. Boutique de vêtements à Dakar, style éditorial sobre et chic"
                                    disabled={aiBusy || busy}
                                    className={`${inputClass} flex-1`}
                                />
                                <button
                                    type="button"
                                    disabled={aiBusy || busy || aiPrompt.trim().length < 3 || (aiQuota !== null && aiQuota.remaining <= 0)}
                                    onClick={() => void runAiThemeGeneration()}
                                    className={primaryButton}
                                >
                                    <Sparkles size={16} />
                                    {aiBusy ? 'Génération...' : 'Générer un brouillon'}
                                </button>
                            </div>
                            <label className="inline-flex items-center gap-2 text-xs text-slate-300">
                                <input
                                    type="checkbox"
                                    checked={aiExtractLogo}
                                    onChange={(e) => setAiExtractLogo(e.target.checked)}
                                    disabled={aiBusy}
                                    className="h-4 w-4 rounded border-white/20 bg-white/10"
                                />
                                Reprendre automatiquement les couleurs de mon logo
                            </label>
                            {aiError && <p role="alert" className="text-xs font-bold text-rose-300">{aiError}</p>}
                            {aiNotice && <p role="status" className="text-xs font-bold text-emerald-300">{aiNotice}</p>}
                        </div>
                    )}

                    {!canEdit && <p className="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm leading-6 text-slate-300">{readOnlyMessage}</p>}

                    {state.published.issues.length > 0 && (
                        <p className="rounded-2xl border border-amber-500/20 bg-amber-500/10 p-4 text-sm leading-6 text-amber-200">
                            Une valeur publiée n'est pas compatible avec le format actuel : {state.published.issues[0].message}. Corrigez le champ concerné avant d'enregistrer.
                        </p>
                    )}
                    {contrastWarning && <p className="rounded-2xl border border-amber-500/20 bg-amber-500/10 p-4 text-sm leading-6 text-amber-200">{contrastWarning}</p>}

                    {canEdit && !!state.presets?.length && (
                        <section className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.02] p-4" aria-labelledby="appearance-presets-title">
                            <div>
                                <p id="appearance-presets-title" className="text-sm font-black text-white">Styles prêts à l'emploi</p>
                                <p className="mt-1 text-xs leading-5 text-slate-400">Un clic change l'ambiance, la typographie, la forme et les animations. Vos textes, vos images et votre couleur de marque restent les mêmes.</p>
                            </div>
                            <ThemePresetPicker
                                presets={state.presets}
                                fields={state.fields}
                                active={activeThemePreset(state.fields, view.values, state.presets)}
                                brandColor={view.values['global.brand_color']}
                                disabled={busy}
                                onApply={(preset) => controller.current?.applyPreset(preset.id)}
                            />
                        </section>
                    )}

                    {groups.map((group, index) => (
                        <details key={group.id} open={index === 0} className="group rounded-2xl border border-white/10 bg-white/[0.02]">
                            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 text-sm font-black text-white [&::-webkit-details-marker]:hidden">
                                {group.label}
                                <ChevronDown size={16} className="text-slate-400 transition group-open:rotate-180" aria-hidden="true" />
                            </summary>
                            <div className="grid gap-4 px-4 pb-4 md:grid-cols-2">
                                {group.fields.map((field) => (
                                    <div key={field.id} className={field.multiline || field.source === 'products' || field.source === 'product' || (field.type !== 'text' && field.type !== 'boolean' && field.type !== 'integer') ? 'flex flex-col gap-2 md:col-span-2' : 'flex flex-col gap-2'}>
                                        <span className="text-sm font-semibold text-white">{field.label}</span>
                                        {field.hint && <span className="text-xs leading-5 text-slate-500">{field.hint}</span>}
                                        <ThemeFieldInput
                                            field={field}
                                            value={view.values[field.id] || ''}
                                            disabled={!canEdit || busy}
                                            media={view.values[field.id] ? mediaCache[view.values[field.id]] || state.media?.[view.values[field.id]] : null}
                                            categories={state.categories}
                                            products={state.products}
                                            onChange={(value) => controller.current?.setValue(field.id, value)}
                                            onPick={() => setPickerField(field)}
                                        />
                                    </div>
                                ))}
                            </div>
                        </details>
                    ))}

                    {canEdit && <p className="text-xs font-bold text-slate-400" aria-live="polite">{describeAppearanceStatus(view)}</p>}

                    {view.error && view.status === 'ready' && (
                        <div className="flex flex-col gap-3 rounded-2xl border border-rose-500/20 bg-rose-500/10 p-4 md:flex-row md:items-center md:justify-between">
                            <p role="alert" className="text-sm font-bold text-rose-300">{view.error.message}</p>
                            {view.conflict && (
                                <button type="button" className={secondaryButton} disabled={busy} onClick={() => void controller.current?.reload()}>
                                    <RefreshCw size={16} />Recharger en gardant mes saisies
                                </button>
                            )}
                        </div>
                    )}
                    {view.notice && <p role="status" className="rounded-2xl bg-emerald-500/10 p-4 text-sm font-bold text-white">{view.notice}</p>}

                    {pendingChanges && (
                        <div className="rounded-2xl border border-primary/30 bg-primary/10 p-4">
                            <p className="text-sm font-black text-white">Publier ces changements ?</p>
                            {modelChanged && <p className="mt-2 text-sm font-bold text-white">Nouveau modèle : {state.model.name}.</p>}
                            <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto text-sm leading-6 text-slate-300">
                                {pendingChanges.map((change) => <li key={change.field.id}>{describeThemeChange(change)}</li>)}
                            </ul>
                            {!state.site_enabled && <p className="mt-2 text-xs leading-5 text-slate-400">Le site est désactivé : la publication n'active pas le site.</p>}
                            <div className="mt-4 flex flex-wrap gap-3">
                                <button type="button" className={primaryButton} disabled={busy} onClick={() => void confirmPublication()}>
                                    <Send size={16} />Confirmer la publication
                                </button>
                                <button type="button" className={secondaryButton} onClick={() => setPendingChanges(null)}>Annuler</button>
                            </div>
                        </div>
                    )}

                    {canEdit && !pendingChanges && (
                        <div className="flex flex-wrap gap-3">
                            <button type="button" className={secondaryButton} disabled={busy || !dirty} onClick={() => void controller.current?.saveDraft()}>
                                <Save size={16} />{view.busy === 'save' ? 'Enregistrement...' : 'Enregistrer le brouillon'}
                            </button>
                            {capabilities?.preview && (
                                <button type="button" className={secondaryButton} disabled={busy} onClick={() => void openPreview(() => controller.current?.preview() || Promise.resolve(null))}>
                                    <Eye size={16} />{view.busy === 'preview' ? "Préparation de l'aperçu..." : 'Prévisualiser'}
                                </button>
                            )}
                            {capabilities?.publish && (
                                <button type="button" className={primaryButton} disabled={busy || (!dirty && !hasDraft)} onClick={() => setPendingChanges(controller.current?.pendingChanges() || [])}>
                                    <Send size={16} />{view.busy === 'publish' ? 'Publication...' : 'Publier'}
                                </button>
                            )}
                            {(hasDraft || dirty) && (
                                <button type="button" className={secondaryButton} disabled={busy} onClick={() => void discard()}>
                                    <Trash2 size={16} />{hasDraft ? 'Abandonner le brouillon' : 'Annuler les modifications'}
                                </button>
                            )}
                        </div>
                    )}

                    {capabilities?.manage_history && (
                        <div className="border-t border-white/10 pt-4">
                            <button type="button" className={secondaryButton} disabled={historyBusy !== null} onClick={() => void loadHistory()}>
                                <History size={16} />{history ? "Actualiser l'historique" : "Afficher l'historique des versions"}
                            </button>
                            {historyError && <p role="alert" className="mt-3 text-sm font-bold text-rose-300">{historyError}</p>}
                            {history && history.length === 0 && <p className="mt-3 text-sm text-slate-400">Aucune version enregistrée pour le moment.</p>}
                            {history && history.length > 0 && (
                                <ul className="mt-3 divide-y divide-white/10 rounded-2xl border border-white/10">
                                    {history.map((item) => (
                                        <li key={item.revision_id} className="flex flex-col gap-2 p-3 md:flex-row md:items-center md:justify-between">
                                            <span className="text-sm text-slate-300">
                                                {revisionLabel(item)}
                                                {item.is_published && <span className="ml-2 rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-bold text-white">En ligne</span>}
                                                {item.is_draft && <span className="ml-2 rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-bold text-white">Brouillon en cours</span>}
                                            </span>
                                            {canEdit && !item.is_draft && (
                                                <button type="button" className={secondaryButton} disabled={historyBusy !== null || busy} onClick={() => void restore(item)}>
                                                    <RotateCcw size={16} />{historyBusy === item.revision_id ? 'Restauration...' : 'Restaurer comme brouillon'}
                                                </button>
                                            )}
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    )}
                </div>
            )}

            {editorOpen && state && (
                <EcommerceThemeEditor
                    initialState={state}
                    onClose={(changed) => {
                        setEditorOpen(false);
                        if (changed) {
                            setHistory(null);
                            void controller.current?.load();
                        }
                    }}
                />
            )}

            {pickerField && state && (
                <EcommerceMediaPicker
                    kind={pickerField.media_kind || 'image'}
                    siteSlug={state.site_slug}
                    title={pickerField.label}
                    selectedId={view.values[pickerField.id] || null}
                    canEdit={canEdit}
                    onSelect={(item) => {
                        setMediaCache((current) => ({ ...current, [item.media_id]: item }));
                        controller.current?.setValue(pickerField.id, item.media_id);
                        setPickerField(null);
                    }}
                    onClose={() => setPickerField(null)}
                />
            )}
        </div>
    );
}
