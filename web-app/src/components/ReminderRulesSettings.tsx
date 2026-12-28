'use client';

import React, { useState } from 'react';
import { trWeb } from '../lib/webText';
import { useTranslation } from 'react-i18next';

export type ReminderRule = { enabled: boolean; threshold?: number };

export type ReminderRuleSettings = {
    inventory_check: ReminderRule;
    dormant_products: ReminderRule;
    late_deliveries: ReminderRule;
    replenishment: ReminderRule;
    pending_invitations: ReminderRule;
    debt_recovery: ReminderRule;
    client_reactivation: ReminderRule;
    birthdays: ReminderRule;
    monthly_report: ReminderRule;
    expense_spike: ReminderRule;
};

type RuleConfig = {
    key: keyof ReminderRuleSettings;
    label: string;
    description: string;
    icon: string;
    unit?: string;
    color: string;
};

const SUPPLIER_RULE_KEYS: (keyof ReminderRuleSettings)[] = [
    'late_deliveries',
    'replenishment',
    'pending_invitations',
];

function formatCurrencyUnit(currency?: string): string {
    const code = (currency || 'XOF').toUpperCase();
    if (code === 'XOF' || code === 'XAF') return trWeb('web_text.fcfa_990674', 'FCFA');
    if (code === 'EUR') return '€';
    if (code === 'USD') return '$';
    if (code === 'GBP') return '£';
    return code;
}

const RULE_CONFIGS: RuleConfig[] = [
    { key: 'inventory_check', get label() { return trWeb('web_text.verification_d_inventaire_960164', 'Vérification d\'inventaire'); }, get description() { return trWeb('web_text.rappel_si_aucun_inventaire_effectue_depuis_f45796', 'Rappel si aucun inventaire effectué depuis N jours'); }, icon: '📋', unit: 'jours', color: '#F59E0B' },
    { key: 'dormant_products', get label() { return trWeb('web_text.produits_dormants_af0274', 'Produits dormants'); }, get description() { return trWeb('web_text.alerter_pour_les_produits_sans_mouvement_1c2354', 'Alerter pour les produits sans mouvement depuis N jours'); }, icon: '🌙', unit: 'jours', color: '#F59E0B' },
    { key: 'late_deliveries', get label() { return trWeb('web_text.livraisons_en_retard_7fa027', 'Livraisons en retard'); }, get description() { return trWeb('web_text.signaler_les_commandes_en_retard_de_9f12cc', 'Signaler les commandes en retard de plus de N jours'); }, icon: '⚠️', unit: 'jours', color: '#EF4444' },
    { key: 'replenishment', get label() { return trWeb('web_text.reapprovisionnement_77e72f', 'Réapprovisionnement'); }, get description() { return trWeb('web_text.suggerer_automatiquement_les_produits_a_reapprov_4ed7d6', 'Suggérer automatiquement les produits à réapprovisionner'); }, icon: '🛒', color: '#3B82F6' },
    { key: 'pending_invitations', get label() { return trWeb('web_text.invitations_en_attente_901d74', 'Invitations en attente'); }, get description() { return trWeb('web_text.relancer_apres_n_jours_sans_reponse_991b6e', 'Relancer après N jours sans réponse'); }, icon: '📨', unit: 'jours', color: '#3B82F6' },
    { key: 'debt_recovery', get label() { return trWeb('web_text.recouvrement_de_dettes_9d6b7f', 'Recouvrement de dettes'); }, get description() { return trWeb('web_text.alerter_quand_les_dettes_clients_depassent_909326', 'Alerter quand les dettes clients dépassent ce montant'); }, icon: '💰', unit: '__CURRENCY__', color: '#8B5CF6' },
    { key: 'client_reactivation', get label() { return trWeb('web_text.reactivation_clients_057ac4', 'Réactivation clients'); }, get description() { return trWeb('web_text.identifier_les_clients_inactifs_depuis_n_fec5b2', 'Identifier les clients inactifs depuis N jours'); }, icon: '👤', unit: 'jours', color: '#8B5CF6' },
    { key: 'birthdays', get label() { return trWeb('web_text.anniversaires_clients_fc53e5', 'Anniversaires clients'); }, get description() { return trWeb('web_text.rappel_n_jours_avant_l_anniversaire_063ef4', 'Rappel N jours avant l\'anniversaire du client'); }, icon: '🎁', unit: 'jours', color: '#8B5CF6' },
    { key: 'monthly_report', label: 'Rapport mensuel', get description() { return trWeb('web_text.envoyer_le_bilan_n_jours_avant_0da50e', 'Envoyer le bilan N jours avant la fin du mois'); }, icon: '📄', unit: 'jours', color: '#10B981' },
    { key: 'expense_spike', get label() { return trWeb('web_text.pic_de_depenses_6d6fd8', 'Pic de dépenses'); }, get description() { return trWeb('web_text.alerter_si_les_depenses_augmentent_de_fb061e', 'Alerter si les dépenses augmentent de plus de N %'); }, icon: '📈', unit: '%', color: '#10B981' },
];

const DEFAULT_RULES: ReminderRuleSettings = {
    inventory_check: { enabled: true, threshold: 30 },
    dormant_products: { enabled: true, threshold: 60 },
    late_deliveries: { enabled: true, threshold: 7 },
    replenishment: { enabled: true },
    pending_invitations: { enabled: true, threshold: 3 },
    debt_recovery: { enabled: true, threshold: 50000 },
    client_reactivation: { enabled: true, threshold: 30 },
    birthdays: { enabled: true, threshold: 7 },
    monthly_report: { enabled: true, threshold: 3 },
    expense_spike: { enabled: true, threshold: 50 },
};

interface Props {
    rules: ReminderRuleSettings;
    onUpdate: (rules: ReminderRuleSettings) => void;
    currency?: string;
    suppliersEnabled?: boolean;
}

export default function ReminderRulesSettings({
    rules,
    onUpdate,
    currency,
    suppliersEnabled = true,
}: Props) {
    useTranslation();
    const [editingKey, setEditingKey] = useState<string | null>(null);
    const [editValue, setEditValue] = useState('');
    const currencyUnit = formatCurrencyUnit(currency);

    function toggleRule(key: keyof ReminderRuleSettings) {
        const current = rules[key] ?? DEFAULT_RULES[key];
        onUpdate({ ...rules, [key]: { ...current, enabled: !current.enabled } });
    }

    function startEditing(key: string, currentVal: number) {
        setEditingKey(key);
        setEditValue(String(currentVal));
    }

    function commitEdit(key: keyof ReminderRuleSettings) {
        const num = parseInt(editValue, 10);
        if (!isNaN(num) && num > 0) {
            const current = rules[key] ?? DEFAULT_RULES[key];
            onUpdate({ ...rules, [key]: { ...current, threshold: num } });
        }
        setEditingKey(null);
    }

    const visibleConfigs = RULE_CONFIGS.filter(
        (config) => suppliersEnabled || !SUPPLIER_RULE_KEYS.includes(config.key),
    );

    return (
        <div className="space-y-3">
            {visibleConfigs.map(config => {
                const rule = rules[config.key] ?? DEFAULT_RULES[config.key];
                const isEditing = editingKey === config.key;
                const displayUnit = config.unit === '__CURRENCY__' ? currencyUnit : config.unit;

                return (
                    <div
                        key={config.key}
                        className={`flex items-center gap-4 p-4 rounded-xl bg-white/5 border border-white/10 transition-opacity ${rule.enabled ? 'opacity-100' : 'opacity-60'}`}
                    >
                        <div
                            className="w-10 h-10 rounded-xl flex items-center justify-center text-lg shrink-0"
                            style={{ backgroundColor: config.color + '20' }}
                        >
                            {config.icon}
                        </div>

                        <div className="flex-1 min-w-0">
                            <p className="text-white font-bold text-sm">{config.label}</p>
                            <p className="text-slate-400 text-xs mt-0.5">{config.description}</p>

                            {displayUnit && rule.enabled && (
                                <div className="flex items-center gap-2 mt-2">
                                    {isEditing ? (
                                        <input
                                            type="number"
                                            min={1}
                                            value={editValue}
                                            onChange={e => setEditValue(e.target.value)}
                                            onBlur={() => commitEdit(config.key)}
                                            onKeyDown={e => e.key === 'Enter' && commitEdit(config.key)}
                                            className="w-24 bg-white/10 border border-primary/50 rounded-lg px-2 py-1 text-white text-sm font-bold outline-none text-center"
                                            autoFocus
                                        />
                                    ) : (
                                        <button
                                            type="button"
                                            aria-label={trWeb('web_text.modifier_le_seuil_pour_ef6a7b', 'Modifier le seuil pour {{v0}}', { v0: (config.label) })}
                                            onClick={() => startEditing(config.key, rule.threshold ?? 0)}
                                            className="px-3 py-1 rounded-lg text-sm font-black text-primary hover:bg-primary/15 transition-colors"
                                            style={{ backgroundColor: config.color + '18' }}
                                        >
                                            {rule.threshold ?? 0}
                                        </button>
                                    )}
                                    <span className="text-slate-400 text-xs font-medium">{displayUnit}</span>
                                </div>
                            )}
                        </div>

                        <button
                            type="button"
                            role="switch"
                            aria-checked={rule.enabled}
                            aria-label={config.label}
                            onClick={() => toggleRule(config.key)}
                            className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${rule.enabled ? 'bg-primary' : 'bg-white/15'}`}
                        >
                            <span
                                className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${rule.enabled ? 'translate-x-7' : 'translate-x-1'}`}
                            />
                        </button>
                    </div>
                );
            })}
        </div>
    );
}
