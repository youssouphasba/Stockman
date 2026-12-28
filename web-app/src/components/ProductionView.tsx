
'use client';

import { useFeedback } from './ui/Feedback';
import Field, { inputClass as input } from './ui/Field';
import React, { useState, useEffect, useCallback } from 'react';
import {
    Factory, Plus, ChefHat, ClipboardList, ShoppingBag, Leaf,
    Play, CheckCircle2, XCircle, Trash2, Settings2, Flame,
    Calendar, DollarSign, AlertTriangle, Loader2, Pencil
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { production, products as productsApi, Recipe, ProductionOrder, ProductionDashboard } from '../services/api';
import { useDateFormatter } from '../hooks/useDateFormatter';
import { trWeb } from '../lib/webText';

type SubTab = 'recipes' | 'orders' | 'shop' | 'materials';

function Modal({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
    return (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60" onClick={onClose}>
            <div
                className="w-full max-w-lg bg-surface-raised rounded-t-2xl p-4 md:p-6 max-h-[85vh] overflow-y-auto custom-scrollbar"
                onClick={e => e.stopPropagation()}
            >
                {children}
            </div>
        </div>
    );
}

const btn = (color: string) => `flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all ${color}`;

export default function ProductionView({ onNavigate }: { onNavigate?: (page: string) => void }) {
    const { confirm: confirmDialog, notify } = useFeedback();
    const { t } = useTranslation();
    const { formatCurrency } = useDateFormatter();
    const [activeTab, setActiveTab] = useState<SubTab>('recipes');
    const [loading, setLoading] = useState(true);
    const [recipesList, setRecipesList] = useState<Recipe[]>([]);
    const [ordersList, setOrdersList] = useState<ProductionOrder[]>([]);
    const [dashboard, setDashboard] = useState<ProductionDashboard | null>(null);
    const [rawMaterials, setRawMaterials] = useState<any[]>([]);
    const [shopProducts, setShopProducts] = useState<any[]>([]);

    // Modals
    const [showNewRecipe, setShowNewRecipe] = useState(false);
    const [showProduceModal, setShowProduceModal] = useState(false);
    const [showCompleteModal, setShowCompleteModal] = useState(false);
    const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
    const [selectedOrder, setSelectedOrder] = useState<ProductionOrder | null>(null);

    // Recipe form (create & edit)
    const [editingRecipeId, setEditingRecipeId] = useState<string | null>(null);
    const [recipeName, setRecipeName] = useState('');
    const [recipeCategory, setRecipeCategory] = useState('');
    const [outputQty, setOutputQty] = useState('1');
    const [outputUnit, setOutputUnit] = useState('portion');
    const [prepTime, setPrepTime] = useState('0');
    const [instructions, setInstructions] = useState('');
    const [recipeIngredients, setRecipeIngredients] = useState<Array<{ product_id: string; name?: string; quantity: number; unit: string }>>([]);
    const [allCatalogProducts, setAllCatalogProducts] = useState<any[]>([]);

    // Produce form
    const [batchMultiplier, setBatchMultiplier] = useState('1');
    const [produceNotes, setProduceNotes] = useState('');

    // Complete form
    const [actualOutput, setActualOutput] = useState('');
    const [wasteQty, setWasteQty] = useState('0');

    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const loadData = useCallback(async () => {
        try {
            const [r, o, d] = await Promise.all([
                production.recipes.list(),
                production.orders.list(),
                production.dashboard(),
            ]);
            setRecipesList(r);
            setOrdersList(o);
            setDashboard(d);
            const resp = await productsApi.list(undefined, 0, 200);
            const all = resp.items || resp;
            setAllCatalogProducts(Array.isArray(all) ? all : []);
            setRawMaterials((Array.isArray(all) ? all : []).filter((p: any) => p.product_type === 'raw_material'));
            setShopProducts((Array.isArray(all) ? all : []).filter((p: any) => !p.product_type || p.product_type === 'standard'));
        } catch (e) {
            console.error(e);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { loadData(); }, [loadData]);

    // ─── Recipe CRUD ───
    const openCreateRecipeModal = () => {
        setEditingRecipeId(null);
        setRecipeName('');
        setRecipeCategory('');
        setOutputQty('1');
        setOutputUnit('portion');
        setPrepTime('0');
        setInstructions('');
        setRecipeIngredients([]);
        setError(null);
        setShowNewRecipe(true);
    };

    const openEditRecipeModal = (recipe: Recipe) => {
        setEditingRecipeId(recipe.recipe_id);
        setRecipeName(recipe.name || '');
        setRecipeCategory(recipe.category || '');
        setOutputQty(String(recipe.output_quantity ?? 1));
        setOutputUnit(recipe.output_unit || 'portion');
        setPrepTime(String(recipe.prep_time_min ?? 0));
        setInstructions(recipe.instructions || '');
        setRecipeIngredients(
            (recipe.ingredients || []).map((ing) => ({
                product_id: ing.product_id,
                name: ing.name,
                quantity: Number(ing.quantity || 1),
                unit: ing.unit || 'g',
            }))
        );
        setError(null);
        setShowNewRecipe(true);
    };

    const handleSaveRecipe = async () => {
        if (!recipeName.trim() || submitting) return;
        setSubmitting(true);
        setError(null);
        const cleanedIngredients = recipeIngredients
            .filter((ing) => ing.product_id && Number(ing.quantity) > 0)
            .map((ing) => {
                const prod = allCatalogProducts.find((p: any) => p.product_id === ing.product_id);
                return {
                    product_id: ing.product_id,
                    name: prod?.name || ing.name || ing.product_id,
                    quantity: Number(ing.quantity),
                    unit: ing.unit || prod?.unit || 'g',
                };
            });
        const payload = {
            name: recipeName.trim(),
            category: recipeCategory || undefined,
            output_quantity: parseFloat(outputQty) || 1,
            output_unit: outputUnit,
            prep_time_min: parseInt(prepTime) || 0,
            instructions: instructions || undefined,
            ingredients: cleanedIngredients,
        };
        try {
            if (editingRecipeId) {
                await production.recipes.update(editingRecipeId, payload);
            } else {
                await production.recipes.create(payload);
            }
            setShowNewRecipe(false);
            setEditingRecipeId(null);
            loadData();
        } catch (e: any) {
            setError(e?.message || t('common.error'));
        } finally {
            setSubmitting(false);
        }
    };

    const handleDeleteRecipe = async (recipe: Recipe) => {
        if (!(await confirmDialog(`Supprimer la recette "${recipe.name}" ?`))) return;
        try {
            await production.recipes.delete(recipe.recipe_id);
            loadData();
        } catch (e: any) {
            notify(e?.message || t('common.error'), 'error');
        }
    };

    // ─── Order Actions ───
    const handleProduce = async () => {
        if (!selectedRecipe || submitting) return;
        setSubmitting(true);
        setError(null);
        try {
            await production.orders.create(selectedRecipe.recipe_id, parseFloat(batchMultiplier) || 1, produceNotes || undefined);
            setShowProduceModal(false);
            setBatchMultiplier('1'); setProduceNotes(''); setSelectedRecipe(null);
            loadData();
        } catch (e: any) {
            setError(e?.message || t('common.error'));
        } finally {
            setSubmitting(false);
        }
    };

    const handleStartOrder = async (order: ProductionOrder) => {
        try {
            await production.orders.start(order.order_id);
            loadData();
        } catch (e: any) {
            notify(e?.message || t('common.error'), 'error');
        }
    };

    const handleCompleteOrder = async () => {
        if (!selectedOrder || submitting) return;
        setSubmitting(true);
        setError(null);
        try {
            const output = parseFloat(actualOutput) || selectedOrder.planned_output;
            const waste = parseFloat(wasteQty) || 0;
            await production.orders.complete(selectedOrder.order_id, output, waste);
            setShowCompleteModal(false);
            setSelectedOrder(null); setActualOutput(''); setWasteQty('0');
            loadData();
        } catch (e: any) {
            setError(e?.message || t('common.error'));
        } finally {
            setSubmitting(false);
        }
    };

    const handleCancelOrder = async (order: ProductionOrder) => {
        if (!(await confirmDialog('Annuler cet ordre ? Les matières premières seront remises en stock.'))) return;
        try {
            await production.orders.cancel(order.order_id);
            loadData();
        } catch (e: any) {
            notify(e?.message || t('common.error'), 'error');
        }
    };

    const marginColor = (pct: number) => pct > 50 ? 'text-emerald-400' : pct > 20 ? 'text-amber-400' : 'text-red-400';

    const statusCfg: Record<string, { color: string; labelKey: string }> = {
        planned: { color: 'bg-blue-500/20 text-blue-400', labelKey: 'production.status_planned' },
        in_progress: { color: 'bg-amber-500/20 text-amber-400', labelKey: 'production.status_in_progress' },
        completed: { color: 'bg-emerald-500/20 text-emerald-400', labelKey: 'production.status_completed' },
        cancelled: { color: 'bg-red-500/20 text-red-400', labelKey: 'production.status_cancelled' },
    };

    const tabs: { key: SubTab; label: string; Icon: any }[] = [
        { key: 'recipes', label: t('production.tab_recipes', 'Recettes'), Icon: ChefHat },
        { key: 'orders', label: t('production.tab_orders', 'Ordres'), Icon: ClipboardList },
        { key: 'shop', label: t('production.tab_shop', 'Menu / Carte'), Icon: ShoppingBag },
        { key: 'materials', label: t('production.tab_materials', 'Ingrédients'), Icon: Leaf },
    ];

    if (loading) {
        return (
            <div className="flex-1 flex items-center justify-center">
                <Loader2 className="animate-spin text-secondary" size={40} />
            </div>
        );
    }

    return (
        <div className="flex-1 flex flex-col h-full bg-background p-6 overflow-y-auto">
            {/* Header */}
            <div className="flex justify-between items-center mb-6">
                <h1 className="text-2xl font-black text-white flex items-center gap-3">
                    <div className="p-2 rounded-xl bg-secondary/20 text-secondary"><Factory size={24} /></div>
                    {t('production.title', 'Production')}
                </h1>
                {activeTab === 'recipes' && (
                    <button onClick={openCreateRecipeModal} className={btn('bg-secondary hover:bg-secondary/80 text-white shadow-lg shadow-secondary/20')}>
                        <Plus size={18} /> {t('production.new_recipe', 'Nouvelle fiche technique')}
                    </button>
                )}
                {activeTab === 'shop' && onNavigate && (
                    <button onClick={() => onNavigate('inventory')} className={btn('bg-secondary hover:bg-secondary/80 text-white shadow-lg shadow-secondary/20')}>
                        <Plus size={18} /> {t('production.add_dish', 'Ajouter un plat')}
                    </button>
                )}
                {activeTab === 'materials' && onNavigate && (
                    <button onClick={() => onNavigate('inventory')} className={btn('bg-secondary hover:bg-secondary/80 text-white shadow-lg shadow-secondary/20')}>
                        <Plus size={18} /> {t('production.add_ingredient', 'Ajouter un ingrédient')}
                    </button>
                )}
            </div>

            {/* KPI Row */}
            {dashboard && (
                <div className="grid grid-cols-4 gap-4 mb-6">
                    {[
                        { label: t('production.today', "Aujourd'hui"), value: dashboard.today_productions, Icon: Flame, color: 'text-amber-400 bg-amber-500/10' },
                        { label: t('production.month', 'Ce mois'), value: dashboard.month_productions, Icon: Calendar, color: 'text-blue-400 bg-blue-500/10' },
                        { label: t('production.cost', 'Coût mois'), value: formatCurrency(dashboard.month_cost), Icon: DollarSign, color: 'text-emerald-400 bg-emerald-500/10' },
                        { label: t('production.waste', 'Pertes'), value: `${dashboard.waste_percent}%`, Icon: AlertTriangle, color: 'text-red-400 bg-red-500/10' },
                    ].map(({ label, value, Icon, color }) => (
                        <div key={label} className="glass-card p-4 flex items-center gap-3 border border-white/5">
                            <div className={`p-3 rounded-xl ${color.split(' ')[1]}`}>
                                <Icon size={20} className={color.split(' ')[0]} />
                            </div>
                            <div>
                                <p className="text-xs text-slate-400">{label}</p>
                                <p className="text-xl font-black text-white">{value}</p>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Sub-tabs */}
            <div className="flex gap-1 p-1 bg-white/5 rounded-xl w-fit mb-6 border border-white/5">
                {tabs.map(({ key, label, Icon }) => (
                    <button key={key} onClick={() => setActiveTab(key)}
                        className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition-all ${activeTab === key ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-white'}`}>
                        <Icon size={15} /> {label}
                    </button>
                ))}
            </div>

            {/* ─── Recipes Tab ─── */}
            {activeTab === 'recipes' && (
                recipesList.length === 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center py-20 text-slate-500">
                        <ChefHat size={56} className="mb-4 opacity-30" />
                        <p className="text-lg font-bold">{t('production.no_recipes', 'Aucune recette')}</p>
                        <p className="text-sm mt-1">{t('production.no_recipes_desc', 'Créez votre première recette.')}</p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                        {recipesList.map(recipe => (
                            <div key={recipe.recipe_id} className="glass-card p-5 border border-white/5 flex flex-col gap-3">
                                <div className="flex justify-between items-start">
                                    <div>
                                        <p className="font-bold text-white">{recipe.name}</p>
                                        {recipe.category && (
                                            <span className="text-xs px-2 py-0.5 rounded-md bg-secondary/20 text-secondary mt-1 inline-block">{recipe.category}</span>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-1">
                                        <button onClick={() => openEditRecipeModal(recipe)} title={trWeb('web_text.modifier_la_fiche_technique_f9c5b4', 'Modifier la fiche technique')} className="p-1.5 rounded-lg text-slate-400 hover:text-primary hover:bg-primary/10 transition-all">
                                            <Pencil size={15} />
                                        </button>
                                        <button onClick={() => handleDeleteRecipe(recipe)} className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition-all">
                                            <Trash2 size={15} />
                                        </button>
                                    </div>
                                </div>

                                {recipe.ingredients.length > 0 && (
                                    <p className="text-xs text-slate-400 line-clamp-2">
                                        {recipe.ingredients.map(i => `${i.name || i.product_id} ${i.quantity}${i.unit}`).join(' · ')}
                                    </p>
                                )}

                                <div className="grid grid-cols-3 gap-2 text-center">
                                    <div>
                                        <p className="text-xs text-slate-500">{trWeb('web_text.cout_4a4aa3', 'Coût')}</p>
                                        <p className="text-sm font-bold text-white">{Math.round(recipe.total_cost).toLocaleString()}</p>
                                    </div>
                                    <div>
                                        <p className="text-xs text-slate-500">{trWeb('web_text.sortie_fbd00e', 'Sortie')}</p>
                                        <p className="text-sm font-bold text-white">{recipe.output_quantity} {recipe.output_unit}</p>
                                    </div>
                                    <div>
                                        <p className="text-xs text-slate-500">{trWeb('web_text.marge_d9ef1a', 'Marge')}</p>
                                        <p className={`text-sm font-bold ${marginColor(recipe.margin_percent)}`}>{recipe.margin_percent}%</p>
                                    </div>
                                </div>

                                {recipe.prep_time_min > 0 && (
                                    <p className="text-xs text-slate-500">⏱ {recipe.prep_time_min} min</p>
                                )}

                                <button
                                    onClick={() => { setSelectedRecipe(recipe); setBatchMultiplier('1'); setShowProduceModal(true); }}
                                    className="w-full py-2 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 font-bold rounded-xl transition-all border border-emerald-500/20 flex items-center justify-center gap-2"
                                >
                                    <Play size={15} /> {t('production.produce', 'Produire')}
                                </button>
                            </div>
                        ))}
                    </div>
                )
            )}

            {/* ─── Orders Tab ─── */}
            {activeTab === 'orders' && (
                ordersList.length === 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center py-20 text-slate-500">
                        <ClipboardList size={56} className="mb-4 opacity-30" />
                        <p className="text-lg font-bold">{t('production.no_orders', 'Aucun ordre de production')}</p>
                        <p className="text-sm mt-1">{t('production.no_orders_desc', "Lancez une production depuis l'onglet Recettes.")}</p>
                    </div>
                ) : (
                    <div className="space-y-3">
                        {ordersList.map(order => {
                            const sc = statusCfg[order.status] || statusCfg.planned;
                            return (
                                <div key={order.order_id} className="glass-card p-4 border border-white/5 flex items-center gap-4">
                                    <div className="flex-1">
                                        <div className="flex items-center gap-3 mb-1">
                                            <p className="font-bold text-white">{order.recipe_name}</p>
                                            <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase ${sc.color}`}>{t(sc.labelKey)}</span>
                                        </div>
                                        <p className="text-xs text-slate-400">
                                            ×{order.batch_multiplier} → {order.planned_output} {order.output_unit} {trWeb('web_text.cout_364cef', '· Coût:')} {Math.round(order.total_material_cost).toLocaleString()}
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        {order.status === 'planned' && (
                                            <>
                                                <button onClick={() => handleStartOrder(order)} className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 transition-all" title={trWeb('web_text.demarrer_f40d16', 'Démarrer')}>
                                                    <Play size={16} />
                                                </button>
                                                <button onClick={() => handleCancelOrder(order)} className="p-2 rounded-lg bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-all" title={trWeb('web_text.annuler_49ba32', 'Annuler')}>
                                                    <XCircle size={16} />
                                                </button>
                                            </>
                                        )}
                                        {order.status === 'in_progress' && (
                                            <>
                                                <button onClick={() => { setSelectedOrder(order); setActualOutput(String(order.planned_output)); setShowCompleteModal(true); }}
                                                    className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 transition-all" title={trWeb('web_text.terminer_6bf1bd', 'Terminer')}>
                                                    <CheckCircle2 size={16} />
                                                </button>
                                                <button onClick={() => handleCancelOrder(order)} className="p-2 rounded-lg bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-all" title={trWeb('web_text.annuler_49ba32', 'Annuler')}>
                                                    <XCircle size={16} />
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )
            )}

            {/* ─── Shop Tab ─── */}
            {activeTab === 'shop' && (
                <div className="space-y-2">
                    <p className="text-xs text-slate-500 mb-3">{t('production.shop_desc', 'Plats et produits du menu')}</p>
                    {shopProducts.length === 0 ? (
                        <div className="text-center py-16 text-slate-500"><ShoppingBag size={48} className="mx-auto mb-3 opacity-30" /><p>{t('production.no_shop', 'Aucun plat dans le menu')}</p></div>
                    ) : (
                        shopProducts.slice(0, 50).map((p: any) => (
                            <div key={p.product_id} className="glass-card px-4 py-3 border border-white/5 flex items-center justify-between">
                                <div>
                                    <p className="font-semibold text-white text-sm">{p.name}</p>
                                    <p className="text-xs text-slate-400">{formatCurrency(p.selling_price)} · Stock: {p.quantity} {p.unit || ''}</p>
                                </div>
                                <span className={`px-2 py-1 rounded-lg text-xs font-bold ${p.quantity <= 0 ? 'bg-red-500/20 text-red-400' : p.quantity <= (p.min_stock || 5) ? 'bg-amber-500/20 text-amber-400' : 'bg-emerald-500/20 text-emerald-400'}`}>
                                    {p.quantity}
                                </span>
                            </div>
                        ))
                    )}
                </div>
            )}

            {/* ─── Materials Tab ─── */}
            {activeTab === 'materials' && (
                <div className="space-y-2">
                    <p className="text-xs text-slate-500 mb-3">{t('production.materials_desc', 'Ingrédients et matières premières')}</p>
                    {rawMaterials.length === 0 ? (
                        <div className="text-center py-16 text-slate-500"><Leaf size={48} className="mx-auto mb-3 opacity-30" /><p>{t('production.no_materials', 'Aucun ingrédient enregistré')}</p></div>
                    ) : (
                        rawMaterials.map((p: any) => (
                            <div key={p.product_id} className="glass-card px-4 py-3 border border-white/5 flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                    <div className="p-2 rounded-lg bg-emerald-500/10"><Leaf size={14} className="text-emerald-400" /></div>
                                    <div>
                                        <p className="font-semibold text-white text-sm">{p.name}</p>
                                        <p className="text-xs text-slate-400">{formatCurrency(p.purchase_price)}/{p.unit || trWeb('web_text.unite_d48fa2', 'unité')} · Stock: {p.quantity}</p>
                                    </div>
                                </div>
                                <span className={`px-2 py-1 rounded-lg text-xs font-bold ${p.quantity <= 0 ? 'bg-red-500/20 text-red-400' : p.quantity <= (p.min_stock || 5) ? 'bg-amber-500/20 text-amber-400' : 'bg-emerald-500/20 text-emerald-400'}`}>
                                    {p.quantity}
                                </span>
                            </div>
                        ))
                    )}
                </div>
            )}

            {/* Create / Edit Recipe Modal */}
            {showNewRecipe && (
                <Modal onClose={() => setShowNewRecipe(false)}>
                    <div className="flex justify-between items-center mb-5">
                        <h2 className="text-lg font-black text-white">
                            {editingRecipeId ? trWeb('web_text.modifier_la_fiche_technique_f9c5b4', 'Modifier la fiche technique') : t('production.new_recipe', 'Nouvelle fiche technique')}
                        </h2>
                        <button onClick={() => setShowNewRecipe(false)} className="text-slate-400 hover:text-white"><XCircle size={22} /></button>
                    </div>
                    {error && <p className="mb-3 text-sm text-red-400 bg-red-500/10 rounded-xl px-3 py-2">{error}</p>}
                    <Field className="mb-4" label={t('production.recipe_name', 'Nom de la fiche technique')}>
                        <input className={input} value={recipeName} onChange={e => setRecipeName(e.target.value)} placeholder={trWeb('web_text.ex_thieboudienne_baguette_tradition_69645e', 'Ex. : Thiéboudienne, Baguette tradition')} />
                    </Field>
                    <Field className="mb-4" label={t('production.category', 'Catégorie')}>
                        <input className={input} value={recipeCategory} onChange={e => setRecipeCategory(e.target.value)} placeholder="Ex. : Plats, Grillades, Pains" />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                        <Field className="mb-4" label={t('production.output_qty', 'Qté produite')}>
                            <input className={input} type="number" value={outputQty} onChange={e => setOutputQty(e.target.value)} />
                        </Field>
                        <Field className="mb-4" label={t('production.output_unit', 'Unité')}>
                            <input className={input} value={outputUnit} onChange={e => setOutputUnit(e.target.value)} placeholder="portion" />
                        </Field>
                    </div>
                    <Field className="mb-4" label={t('production.prep_time', 'Temps préparation (min)')}>
                        <input className={input} type="number" value={prepTime} onChange={e => setPrepTime(e.target.value)} />
                    </Field>

                    {/* Ingredients Editor */}
                    <div className="mb-4 space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                                {trWeb('web_text.ingredients_c1419d', 'Ingrédients (')}{recipeIngredients.length})
                            </span>
                            <button
                                type="button"
                                onClick={() => {
                                    const firstProd = rawMaterials[0] || allCatalogProducts[0];
                                    setRecipeIngredients((prev) => [
                                        ...prev,
                                        {
                                            product_id: firstProd?.product_id || '',
                                            name: firstProd?.name || '',
                                            quantity: 1,
                                            unit: firstProd?.unit || 'g',
                                        },
                                    ]);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-primary/20 px-2.5 py-1 text-xs font-bold text-primary hover:bg-primary/30"
                            >
                                <Plus size={13} /> {trWeb('web_text.ajouter_un_ingredient_9873d6', 'Ajouter un ingrédient')} </button>
                        </div>
                        {recipeIngredients.length === 0 ? (
                            <p className="text-xs text-slate-500">{trWeb('web_text.ajoutez_les_ingredients_pour_calculer_le_eb8b64', 'Ajoutez les ingrédients pour calculer le coût matière et la marge réelle.')}</p>
                        ) : (
                            <div className="space-y-2">
                                {recipeIngredients.map((ing, idx) => (
                                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                                        <select
                                            value={ing.product_id}
                                            onChange={(e) => {
                                                const prod = allCatalogProducts.find((p: any) => p.product_id === e.target.value);
                                                setRecipeIngredients((prev) => prev.map((row, i) => i === idx ? {
                                                    ...row,
                                                    product_id: e.target.value,
                                                    name: prod?.name || row.name,
                                                    unit: prod?.unit || row.unit,
                                                } : row));
                                            }}
                                            className="col-span-6 rounded-lg border border-white/10 bg-[#1a2030] px-2 py-1.5 text-xs text-white outline-none"
                                        >
                                            <option value="">{trWeb('web_text.choisir_un_ingredient_af82d5', 'Choisir un ingrédient…')}</option>
                                            {allCatalogProducts.map((p: any) => (
                                                <option key={p.product_id} value={p.product_id}>
                                                    {p.name}{p.product_type === 'raw_material' ? trWeb('web_text.ingredient_efafb9', '(Ingrédient)') : ''}
                                                </option>
                                            ))}
                                        </select>
                                        <input
                                            type="number"
                                            step="any"
                                            min={0}
                                            value={ing.quantity}
                                            onChange={(e) => setRecipeIngredients((prev) => prev.map((row, i) => i === idx ? { ...row, quantity: Number(e.target.value) || 0 } : row))}
                                            className="col-span-3 rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-xs text-white outline-none"
                                            placeholder={trWeb('web_text.qte_a47721', 'Qté')}
                                        />
                                        <input
                                            type="text"
                                            value={ing.unit}
                                            onChange={(e) => setRecipeIngredients((prev) => prev.map((row, i) => i === idx ? { ...row, unit: e.target.value } : row))}
                                            className="col-span-2 rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-xs text-white outline-none"
                                            placeholder={trWeb('web_text.unite_388fd9', 'Unité')}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setRecipeIngredients((prev) => prev.filter((_, i) => i !== idx))}
                                            className="col-span-1 flex justify-center text-slate-400 hover:text-rose-400"
                                        >
                                            <Trash2 size={14} />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    <Field className="mb-4" label={t('production.instructions', 'Instructions (optionnel)')}>
                        <textarea className={`${input} h-20 resize-none`} value={instructions} onChange={e => setInstructions(e.target.value)} placeholder={trWeb('web_text.etapes_de_preparation_8463f2', 'Étapes de préparation...')} />
                    </Field>
                    <button onClick={handleSaveRecipe} disabled={submitting || !recipeName.trim()}
                        className="w-full py-3 bg-secondary hover:bg-secondary/80 disabled:opacity-50 text-white font-bold rounded-xl transition-all">
                        {submitting ? '...' : editingRecipeId ? trWeb('web_text.enregistrer_la_fiche_technique_be4f16', 'Enregistrer la fiche technique') : trWeb('web_text.creer_la_fiche_technique_10f184', 'Créer la fiche technique')}
                    </button>
                </Modal>
            )}

            {/* Produce Modal */}
            {showProduceModal && selectedRecipe && (
                <Modal onClose={() => setShowProduceModal(false)}>
                    <div className="flex justify-between items-center mb-5">
                        <h2 className="text-lg font-black text-white">{t('production.produce', 'Produire')} : {selectedRecipe.name}</h2>
                        <button onClick={() => setShowProduceModal(false)} className="text-slate-400 hover:text-white"><XCircle size={22} /></button>
                    </div>
                    {error && <p className="mb-3 text-sm text-red-400 bg-red-500/10 rounded-xl px-3 py-2">{error}</p>}
                    <Field className="mb-4" label={t('production.multiplier', 'Multiplicateur de lot')}>
                        <input className={input} type="number" min="1" value={batchMultiplier} onChange={e => setBatchMultiplier(e.target.value)} />
                    </Field>
                    <p className="text-xs text-slate-400 italic mb-3">
                        → {(selectedRecipe.output_quantity * (parseFloat(batchMultiplier) || 1)).toFixed(0)} {selectedRecipe.output_unit} produites
                    </p>
                    <Field className="mb-4" label={t('production.notes', 'Notes (optionnel)')}>
                        <input className={input} value={produceNotes} onChange={e => setProduceNotes(e.target.value)} placeholder="Notes..." />
                    </Field>
                    <button onClick={handleProduce} disabled={submitting}
                        className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold rounded-xl transition-all flex items-center justify-center gap-2 mt-2">
                        <Play size={18} /> {t('production.create_order', 'Lancer la production')}
                    </button>
                </Modal>
            )}

            {/* Complete Modal */}
            {showCompleteModal && selectedOrder && (
                <Modal onClose={() => setShowCompleteModal(false)}>
                    <div className="flex justify-between items-center mb-5">
                        <h2 className="text-lg font-black text-white">{t('production.complete', 'Terminer')} : {selectedOrder.recipe_name}</h2>
                        <button onClick={() => setShowCompleteModal(false)} className="text-slate-400 hover:text-white"><XCircle size={22} /></button>
                    </div>
                    {error && <p className="mb-3 text-sm text-red-400 bg-red-500/10 rounded-xl px-3 py-2">{error}</p>}
                    <Field className="mb-4" label={t('production.actual_output', 'Quantité réelle produite')}>
                        <input className={input} type="number" value={actualOutput} onChange={e => setActualOutput(e.target.value)} />
                    </Field>
                    <Field className="mb-4" label={t('production.waste', 'Pertes (quantité)')}>
                        <input className={input} type="number" value={wasteQty} onChange={e => setWasteQty(e.target.value)} placeholder="0" />
                    </Field>
                    <button onClick={handleCompleteOrder} disabled={submitting}
                        className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold rounded-xl transition-all flex items-center justify-center gap-2 mt-2">
                        <CheckCircle2 size={18} /> {t('production.mark_complete', 'Marquer comme terminé')}
                    </button>
                </Modal>
            )}
        </div>
    );
}
