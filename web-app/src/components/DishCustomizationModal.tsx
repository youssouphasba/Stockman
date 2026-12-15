'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { X, PlusCircle } from 'lucide-react';
import type { ProductComboComponent, ProductModifierGroup } from '../services/api';

export type SelectedModifierChoice = {
    group_id?: string;
    group_name: string;
    option_id?: string;
    option_name: string;
    price_delta: number;
    linked_product_id?: string | null;
    linked_quantity?: number | null;
};

export type SelectedComboChoice = {
    component_id?: string;
    label: string;
    product_id: string;
    product_name: string;
};

export type DishCustomizationResult = {
    unitPrice: number;
    selectedModifiers: SelectedModifierChoice[];
    comboChoices: SelectedComboChoice[];
    itemNotes?: string;
};

interface Props {
    isOpen: boolean;
    product: any | null;
    allProducts: any[];
    formatCurrency: (val: number) => string;
    onClose: () => void;
    onConfirm: (result: DishCustomizationResult) => void;
}

export default function DishCustomizationModal({
    isOpen,
    product,
    allProducts,
    formatCurrency,
    onClose,
    onConfirm,
}: Props) {
    const [selectedOptionsByGroup, setSelectedOptionsByGroup] = useState<Record<string, string[]>>({});
    const [selectedComboByComponent, setSelectedComboByComponent] = useState<Record<string, string>>({});
    const [note, setNote] = useState('');

    const modifierGroups: ProductModifierGroup[] = useMemo(
        () => (Array.isArray(product?.modifier_groups) ? product.modifier_groups : []),
        [product],
    );
    const comboComponents: ProductComboComponent[] = useMemo(
        () => (Array.isArray(product?.combo_components) ? product.combo_components : []),
        [product],
    );

    useEffect(() => {
        if (!isOpen || !product) return;
        const initMod: Record<string, string[]> = {};
        for (const group of modifierGroups) {
            initMod[group.id] = group.required && group.options?.length ? [group.options[0].id] : [];
        }
        setSelectedOptionsByGroup(initMod);

        const initCombo: Record<string, string> = {};
        for (const comp of comboComponents) {
            if (comp.required && comp.product_ids?.length) {
                initCombo[comp.id] = comp.product_ids[0];
            }
        }
        setSelectedComboByComponent(initCombo);
        setNote('');
    }, [isOpen, product, modifierGroups, comboComponents]);

    const toggleOption = (group: ProductModifierGroup, optionId: string) => {
        setSelectedOptionsByGroup((prev) => {
            const current = prev[group.id] || [];
            if (group.multi_select) {
                return {
                    ...prev,
                    [group.id]: current.includes(optionId)
                        ? current.filter((id) => id !== optionId)
                        : [...current, optionId],
                };
            }
            if (current.includes(optionId) && !group.required) {
                return { ...prev, [group.id]: [] };
            }
            return { ...prev, [group.id]: [optionId] };
        });
    };

    const selectedModifiers: SelectedModifierChoice[] = useMemo(() => {
        const out: SelectedModifierChoice[] = [];
        for (const group of modifierGroups) {
            const chosen = selectedOptionsByGroup[group.id] || [];
            for (const opt of group.options || []) {
                if (chosen.includes(opt.id)) {
                    out.push({
                        group_id: group.id,
                        group_name: group.name,
                        option_id: opt.id,
                        option_name: opt.name,
                        price_delta: Number(opt.price_delta || 0),
                        linked_product_id: opt.linked_product_id || null,
                        linked_quantity: opt.linked_product_id ? Number(opt.linked_quantity || 1) : null,
                    });
                }
            }
        }
        return out;
    }, [modifierGroups, selectedOptionsByGroup]);

    const comboChoices: SelectedComboChoice[] = useMemo(() => {
        const out: SelectedComboChoice[] = [];
        for (const comp of comboComponents) {
            const id = selectedComboByComponent[comp.id];
            if (!id) continue;
            const found = allProducts.find((p) => p.product_id === id);
            if (found) {
                out.push({
                    component_id: comp.id,
                    label: comp.label,
                    product_id: found.product_id,
                    product_name: found.name,
                });
            }
        }
        return out;
    }, [comboComponents, selectedComboByComponent, allProducts]);

    const missingRequired = useMemo(() => {
        for (const group of modifierGroups) {
            if (group.required && (selectedOptionsByGroup[group.id] || []).length === 0) return true;
        }
        for (const comp of comboComponents) {
            if (comp.required && !selectedComboByComponent[comp.id]) return true;
        }
        return false;
    }, [modifierGroups, comboComponents, selectedOptionsByGroup, selectedComboByComponent]);

    const unitPrice = useMemo(() => {
        const base = Number(product?.selling_price || 0);
        const delta = selectedModifiers.reduce((s, m) => s + Number(m.price_delta || 0), 0);
        return Math.max(0, Math.round((base + delta) * 100) / 100);
    }, [product, selectedModifiers]);

    if (!isOpen || !product) return null;

    const handleConfirm = () => {
        if (missingRequired) return;
        const summaryParts: string[] = [];
        if (comboChoices.length > 0) summaryParts.push(comboChoices.map((c) => c.product_name).join(' + '));
        if (selectedModifiers.length > 0) summaryParts.push(selectedModifiers.map((m) => m.option_name).join(', '));
        if (note.trim()) summaryParts.push(note.trim());
        onConfirm({
            unitPrice,
            selectedModifiers,
            comboChoices,
            itemNotes: summaryParts.length > 0 ? summaryParts.join(' · ') : undefined,
        });
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
            <div className="w-full max-w-lg rounded-3xl border border-white/10 bg-[#0F172A] p-6 text-white shadow-2xl space-y-4">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h3 className="text-lg font-black">{product.name}</h3>
                        <p className="text-primary font-black text-base mt-0.5">{formatCurrency(unitPrice)}</p>
                    </div>
                    <button type="button" onClick={onClose} className="rounded-xl border border-white/10 p-2 text-slate-400 hover:text-white">
                        <X size={18} />
                    </button>
                </div>

                <div className="max-h-[55vh] overflow-y-auto space-y-4 pr-1 custom-scrollbar">
                    {comboComponents.map((comp) => {
                        const opts = (comp.product_ids || [])
                            .map((id) => allProducts.find((p) => p.product_id === id))
                            .filter(Boolean);
                        if (opts.length === 0) return null;
                        return (
                            <div key={comp.id} className="space-y-2">
                                <p className="text-xs font-black uppercase tracking-wider text-slate-300">
                                    {comp.label} {comp.required && <span className="text-rose-400">*</span>}
                                </p>
                                <div className="flex flex-wrap gap-2">
                                    {opts.map((opt) => {
                                        const active = selectedComboByComponent[comp.id] === opt.product_id;
                                        return (
                                            <button
                                                key={opt.product_id}
                                                type="button"
                                                onClick={() => setSelectedComboByComponent((prev) => ({ ...prev, [comp.id]: opt.product_id }))}
                                                className={`px-3 py-1.5 rounded-full text-xs font-bold border transition ${
                                                    active ? 'border-primary bg-primary/20 text-primary' : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/25'
                                                }`}
                                            >
                                                {opt.name}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })}

                    {modifierGroups.map((group) => (
                        <div key={group.id} className="space-y-2">
                            <p className="text-xs font-black uppercase tracking-wider text-slate-300">
                                {group.name} {group.required && <span className="text-rose-400">*</span>}
                            </p>
                            <div className="flex flex-wrap gap-2">
                                {(group.options || []).map((opt) => {
                                    const active = (selectedOptionsByGroup[group.id] || []).includes(opt.id);
                                    const delta = Number(opt.price_delta || 0);
                                    return (
                                        <button
                                            key={opt.id}
                                            type="button"
                                            onClick={() => toggleOption(group, opt.id)}
                                            className={`px-3 py-1.5 rounded-full text-xs font-bold border transition ${
                                                active ? 'border-primary bg-primary/20 text-primary' : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/25'
                                            }`}
                                        >
                                            {opt.name}{delta > 0 ? ` (+${formatCurrency(delta)})` : ''}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    ))}

                    <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-400">Note cuisine (facultatif)</label>
                        <input
                            type="text"
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder="Ex. : sans oignons, bien cuit, sauce à part..."
                            className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-primary/50"
                        />
                    </div>
                </div>

                <button
                    type="button"
                    onClick={handleConfirm}
                    disabled={missingRequired}
                    className="w-full py-3 rounded-2xl bg-primary text-white font-black text-sm flex items-center justify-center gap-2 hover:bg-primary/90 disabled:opacity-40"
                >
                    <PlusCircle size={18} />
                    Ajouter · {formatCurrency(unitPrice)}
                </button>
            </div>
        </div>
    );
}
