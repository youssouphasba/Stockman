'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';
import type { ProductComboComponent, ProductModifierGroup } from '../services/api';
import { trWeb } from '../lib/webText';
import { useTranslation } from 'react-i18next';

interface Props {
    modifierGroups: ProductModifierGroup[];
    comboComponents: ProductComboComponent[];
    catalogProducts: any[];
    onChangeModifiers: (groups: ProductModifierGroup[]) => void;
    onChangeCombos: (components: ProductComboComponent[]) => void;
}

export default function DishOptionsEditor({
    modifierGroups,
    comboComponents,
    catalogProducts,
    onChangeModifiers,
    onChangeCombos,
}: Props) {
    useTranslation();
    const [expanded, setExpanded] = useState(modifierGroups.length > 0 || comboComponents.length > 0);
    const [newGroupName, setNewGroupName] = useState('');
    const [optionDrafts, setOptionDrafts] = useState<
        Record<string, { name: string; price: string; linkedProductId?: string; linkedQty?: string }>
    >({});
    const [newComboLabel, setNewComboLabel] = useState('');

    const addGroup = () => {
        if (!newGroupName.trim()) return;
        onChangeModifiers([
            ...modifierGroups,
            {
                id: `grp_${Date.now()}`,
                name: newGroupName.trim(),
                required: false,
                multi_select: true,
                options: [],
            },
        ]);
        setNewGroupName('');
    };

    const addOption = (groupId: string) => {
        const draft = optionDrafts[groupId];
        if (!draft?.name?.trim()) return;
        const delta = Math.max(0, Number.parseFloat((draft.price || '0').replace(',', '.')) || 0);
        const linkedId = draft.linkedProductId || null;
        const parsedQty = Number.parseFloat((draft.linkedQty || '1').replace(',', '.'));
        const linkedQty = linkedId ? (Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1) : null;
        onChangeModifiers(
            modifierGroups.map((g) =>
                g.id === groupId
                    ? {
                        ...g,
                        options: [
                            ...(g.options || []),
                            {
                                id: `opt_${Date.now()}`,
                                name: draft.name.trim(),
                                price_delta: delta,
                                linked_product_id: linkedId,
                                linked_quantity: linkedQty,
                            },
                        ],
                    }
                    : g
            )
        );
        setOptionDrafts((prev) => ({
            ...prev,
            [groupId]: { name: '', price: '', linkedProductId: '', linkedQty: '1' },
        }));
    };

    const addCombo = () => {
        if (!newComboLabel.trim()) return;
        onChangeCombos([
            ...comboComponents,
            { id: `cmp_${Date.now()}`, label: newComboLabel.trim(), required: true, product_ids: [] },
        ]);
        setNewComboLabel('');
    };

    const toggleComboProduct = (compId: string, productId: string) => {
        onChangeCombos(
            comboComponents.map((c) => {
                if (c.id !== compId) return c;
                const exists = c.product_ids.includes(productId);
                return {
                    ...c,
                    product_ids: exists ? c.product_ids.filter((id) => id !== productId) : [...c.product_ids, productId],
                };
            })
        );
    };

    return (
        <div className="pt-4 border-t border-white/10 space-y-3">
            <button
                type="button"
                onClick={() => setExpanded((e) => !e)}
                className="w-full flex items-center justify-between text-left"
            >
                <div>
                    <h3 className="text-sm font-black uppercase tracking-widest text-slate-300">
                        {trWeb('web_text.options_supplements_formule_2597e0', 'Options, suppléments & formule (')}{modifierGroups.length + comboComponents.length})
                    </h3>
                    <p className="text-xs text-slate-500">{trWeb('web_text.sauces_cuissons_supplements_payants_ou_boisson_1b65b6', 'Sauces, cuissons, suppléments payants ou boisson de formule (fast-food / restaurant)')}</p>
                </div>
                {expanded ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
            </button>

            {expanded && (
                <div className="space-y-4 bg-white/[0.02] border border-white/10 rounded-2xl p-4">
                    <div className="space-y-3">
                        <p className="text-xs font-bold uppercase text-slate-400">{trWeb('web_text.options_supplements_ab3670', 'Options & Suppléments')}</p>
                        {modifierGroups.map((group) => {
                            const draft = optionDrafts[group.id] || { name: '', price: '' };
                            return (
                                <div key={group.id} className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-2">
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                        <span className="text-sm font-bold text-white">{group.name}</span>
                                        <div className="flex items-center gap-3">
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    onChangeModifiers(
                                                        modifierGroups.map((g) =>
                                                            g.id === group.id ? { ...g, multi_select: !(g.multi_select !== false) } : g
                                                        )
                                                    )
                                                }
                                                className={`text-[11px] font-bold ${group.multi_select !== false ? 'text-sky-400' : 'text-primary'}`}
                                            >
                                                {group.multi_select !== false ? 'Choix multiple' : 'Choix unique'}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onChangeModifiers(modifierGroups.map((g) => g.id === group.id ? { ...g, required: !g.required } : g))}
                                                className={`text-[11px] font-bold ${group.required ? 'text-amber-400' : 'text-slate-400'}`}
                                            >
                                                {group.required ? 'Obligatoire' : 'Facultatif'}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onChangeModifiers(modifierGroups.filter((g) => g.id !== group.id))}
                                                className="text-rose-400 hover:text-rose-300"
                                            >
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {(group.options || []).map((opt) => {
                                            const linkedProd = opt.linked_product_id
                                                ? catalogProducts.find((p) => p.product_id === opt.linked_product_id)
                                                : null;
                                            return (
                                                <button
                                                    key={opt.id}
                                                    type="button"
                                                    onClick={() => onChangeModifiers(modifierGroups.map((g) => g.id === group.id ? { ...g, options: g.options.filter((o) => o.id !== opt.id) } : g))}
                                                    className="px-2.5 py-1 rounded-full bg-white/10 text-xs text-white hover:bg-rose-500/20"
                                                >
                                                    {opt.name}
                                                    {opt.price_delta > 0 ? ` (+${opt.price_delta})` : ''}
                                                    {linkedProd ? ` · ${linkedProd.name} ×${opt.linked_quantity ?? 1}` : ''}
                                                    {' ×'}
                                                </button>
                                            );
                                        })}
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        <input
                                            type="text"
                                            value={draft.name}
                                            onChange={(e) => setOptionDrafts((prev) => ({ ...prev, [group.id]: { ...draft, name: e.target.value } }))}
                                            placeholder={trWeb('web_text.ex_fromage_sauce_algerienne_41f8d6', 'Ex. : Fromage, Sauce algérienne...')}
                                            className="flex-1 min-w-[140px] bg-black/20 border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white outline-none"
                                        />
                                        <input
                                            type="number"
                                            value={draft.price}
                                            onChange={(e) => setOptionDrafts((prev) => ({ ...prev, [group.id]: { ...draft, price: e.target.value } }))}
                                            placeholder="+ Prix"
                                            className="w-24 bg-black/20 border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white outline-none"
                                        />
                                        <select
                                            value={draft.linkedProductId || ''}
                                            onChange={(e) =>
                                                setOptionDrafts((prev) => ({
                                                    ...prev,
                                                    [group.id]: { ...draft, linkedProductId: e.target.value, linkedQty: draft.linkedQty || '1' },
                                                }))
                                            }
                                            className="max-w-[180px] bg-black/20 border border-white/10 rounded-lg px-2 py-1.5 text-xs text-white outline-none"
                                        >
                                            <option value="">{trWeb('web_text.aucun_stock_lie_fc6311', 'Aucun stock lié')}</option>
                                            {catalogProducts.slice(0, 60).map((prod) => (
                                                <option key={prod.product_id} value={prod.product_id}>
                                                    {prod.name}
                                                </option>
                                            ))}
                                        </select>
                                        {Boolean(draft.linkedProductId) && (
                                            <input
                                                type="number"
                                                min="0.1"
                                                step="0.1"
                                                value={draft.linkedQty || '1'}
                                                onChange={(e) =>
                                                    setOptionDrafts((prev) => ({ ...prev, [group.id]: { ...draft, linkedQty: e.target.value } }))
                                                }
                                                placeholder={trWeb('web_text.qte_a47721', 'Qté')}
                                                title={trWeb('web_text.quantite_destockee_4861bf', 'Quantité déstockée')}
                                                className="w-20 bg-black/20 border border-white/10 rounded-lg px-2 py-1.5 text-xs text-white outline-none"
                                            />
                                        )}
                                        <button type="button" onClick={() => addOption(group.id)} className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold">
                                            <Plus size={14} />
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                        <div className="flex gap-2">
                            <input
                                type="text"
                                value={newGroupName}
                                onChange={(e) => setNewGroupName(e.target.value)}
                                placeholder={trWeb('web_text.nouveau_groupe_ex_sauces_supplements_20b509', 'Nouveau groupe (ex. : Sauces, Suppléments)')}
                                className="flex-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-xs text-white outline-none"
                            />
                            <button type="button" onClick={addGroup} className="px-3 py-2 rounded-lg border border-primary/40 bg-primary/15 text-primary text-xs font-bold">
                                + Groupe
                            </button>
                        </div>
                    </div>

                    <div className="space-y-3 pt-2 border-t border-white/10">
                        <p className="text-xs font-bold uppercase text-slate-400">{trWeb('web_text.formule_menu_destocke_la_boisson_ou_8cd8d0', 'Formule / Menu (déstocke la boisson ou accompagnement)')}</p>
                        {comboComponents.map((comp) => (
                            <div key={comp.id} className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-2">
                                <div className="flex items-center justify-between">
                                    <span className="text-sm font-bold text-white">{comp.label}</span>
                                    <button
                                        type="button"
                                        onClick={() => onChangeCombos(comboComponents.filter((c) => c.id !== comp.id))}
                                        className="text-rose-400 hover:text-rose-300"
                                    >
                                        <Trash2 size={14} />
                                    </button>
                                </div>
                                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                                    {catalogProducts.slice(0, 40).map((prod) => {
                                        const selected = comp.product_ids.includes(prod.product_id);
                                        return (
                                            <button
                                                key={prod.product_id}
                                                type="button"
                                                onClick={() => toggleComboProduct(comp.id, prod.product_id)}
                                                className={`px-2.5 py-1 rounded-full text-xs border transition ${
                                                    selected ? 'border-primary bg-primary/20 text-primary font-bold' : 'border-white/10 text-slate-400 hover:text-white'
                                                }`}
                                            >
                                                {prod.name}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        ))}
                        <div className="flex gap-2">
                            <input
                                type="text"
                                value={newComboLabel}
                                onChange={(e) => setNewComboLabel(e.target.value)}
                                placeholder={trWeb('web_text.ex_boisson_au_choix_accompagnement_46c0ce', 'Ex. : Boisson au choix, Accompagnement...')}
                                className="flex-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-xs text-white outline-none"
                            />
                            <button type="button" onClick={addCombo} className="px-3 py-2 rounded-lg border border-sky-400/40 bg-sky-500/15 text-sky-300 text-xs font-bold">
                                + Choix formule
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
