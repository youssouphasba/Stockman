'use client';

import { useFeedback } from './ui/Feedback';
import Button from './ui/Button';
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowUpRight, Check, CheckCircle, Info, RefreshCw, Settings, ShieldAlert, Sparkles, Trash2 } from 'lucide-react';
import { alerts as alertsApi, ai as aiApi, alertRules as alertRulesApi, auth } from '../services/api';
import type { AlertRule, NotificationChannel, NotificationContactMap, NotificationSeverity, User as AppUser } from '../services/api';
import Modal from './Modal';
import ScreenGuide, { GuideStep } from './ScreenGuide';
import { hasPlatformModule } from '../utils/access';
import { trWeb } from '../lib/webText';

// Les anciennes alertes « produits dormants » ont été enregistrées avec une clé de traduction pour titre.
const ALERT_TITLE_KEY = /^[a-z_]+(\.[a-z_]+)+$/;
const alertTitle = (title: string, translate: (key: string) => string) => (ALERT_TITLE_KEY.test(title || '') ? translate(title) : title);

type RuleScope = 'account' | 'store';
type RuleTemplate = {
    type: string;
    label: string;
    description: string;
    hasThreshold: boolean;
    defaultThreshold?: number;
    defaultRecipients: (keyof NotificationContactMap)[];
    defaultChannels: NotificationChannel[];
    defaultSeverity: NotificationSeverity | null;
};

const RULE_TEMPLATES: RuleTemplate[] = [
    { type: 'low_stock', get label() { return trWeb('web_text.stock_bas_d65c28', 'Stock bas'); }, get description() { return trWeb('web_text.alerte_quand_un_produit_passe_sous_bba483', 'Alerte quand un produit passe sous son stock minimum.'); }, hasThreshold: true, defaultThreshold: 20, defaultRecipients: ['default', 'stock'], defaultChannels: ['in_app', 'push'], defaultSeverity: 'warning' },
    { type: 'out_of_stock', get label() { return trWeb('web_text.rupture_de_stock_7703fc', 'Rupture de stock'); }, get description() { return trWeb('web_text.alerte_immediate_lorsqu_un_produit_tombe_4a2166', 'Alerte immediate lorsqu un produit tombe a zero.'); }, hasThreshold: false, defaultRecipients: ['default', 'stock'], defaultChannels: ['in_app', 'push', 'email'], defaultSeverity: 'critical' },
    { type: 'overstock', get label() { return trWeb('web_text.surstock_67168c', 'Surstock'); }, get description() { return trWeb('web_text.signale_les_produits_surstockes_pour_mieux_41839a', 'Signale les produits surstockes pour mieux piloter les achats.'); }, hasThreshold: true, defaultThreshold: 80, defaultRecipients: ['stock'], defaultChannels: ['in_app'], defaultSeverity: 'info' },
    { type: 'slow_moving', get label() { return trWeb('web_text.produits_dormants_af0274', 'Produits dormants'); }, get description() { return trWeb('web_text.alerte_sur_les_references_qui_ne_fc58bc', 'Alerte sur les references qui ne tournent plus.'); }, hasThreshold: false, defaultRecipients: ['stock'], defaultChannels: ['in_app', 'email'], defaultSeverity: 'info' },
    { type: 'late_delivery', get label() { return trWeb('web_text.retards_fournisseurs_853185', 'Retards fournisseurs'); }, get description() { return trWeb('web_text.previent_quand_une_commande_n_est_5293ef', 'Previent quand une commande n est pas livree a la date attendue.'); }, hasThreshold: false, defaultRecipients: ['default', 'procurement'], defaultChannels: ['in_app', 'push', 'email'], defaultSeverity: 'warning' },
];
const CONTACT_GROUPS: { key: keyof NotificationContactMap; label: string }[] = [
    { key: 'default', get label() { return trWeb('web_text.par_defaut_fd74ae', 'Par defaut'); } }, { key: 'stock', get label() { return trWeb('web_text.stock_bcecf4', 'Stock'); } }, { key: 'procurement', get label() { return trWeb('web_text.appro_0b4943', 'Appro'); } },
    { key: 'finance', get label() { return trWeb('web_text.finance_1b48d3', 'Finance'); } }, { key: 'crm', get label() { return trWeb('web_text.crm_2a13d0', 'CRM'); } }, { key: 'operations', label: 'Operations' }, { key: 'billing', get label() { return trWeb('web_text.facturation_04716c', 'Facturation'); } },
];
const SEVERITIES: { value: NotificationSeverity; label: string }[] = [
    { value: 'info', get label() { return trWeb('web_text.info_4b631f', 'Info'); } }, { value: 'warning', get label() { return trWeb('web_text.alerte_672e2f', 'Alerte'); } }, { value: 'critical', get label() { return trWeb('web_text.critique_6256de', 'Critique'); } },
];
const CHANNELS: { value: NotificationChannel; label: string }[] = [{ value: 'push', get label() { return trWeb('web_text.push_8f7f57', 'Push'); } }, { value: 'email', get label() { return trWeb('web_text.email_84add5', 'Email'); } }];

function ruleKey(type: string, scope: RuleScope, storeId?: string | null) {
    return `${scope}:${storeId || 'global'}:${type}`;
}

function draftRule(template: RuleTemplate, scope: RuleScope, storeId?: string | null): AlertRule {
    const now = new Date().toISOString();
    return {
        rule_id: `draft:${ruleKey(template.type, scope, storeId)}`,
        user_id: '',
        type: template.type,
        scope,
        store_id: scope === 'store' ? storeId || null : null,
        enabled: false,
        threshold_percentage: template.hasThreshold ? (template.defaultThreshold ?? 20) : null,
        notification_channels: ['in_app', ...template.defaultChannels.filter((c) => c !== 'in_app')],
        recipient_keys: template.defaultRecipients,
        recipient_emails: [],
        minimum_severity: template.defaultSeverity,
        created_at: now,
        updated_at: now,
    };
}

export default function Alerts() {
    const { notify } = useFeedback();
    const { t, i18n } = useTranslation();
    const [alerts, setAlerts] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
    const [anomalies, setAnomalies] = useState<any[]>([]);
    const [anomalyLoading, setAnomalyLoading] = useState(false);
    const [showAnomalies, setShowAnomalies] = useState(false);
    const [isRulesModalOpen, setIsRulesModalOpen] = useState(false);
    const [rules, setRules] = useState<AlertRule[]>([]);
    const [rulesLoading, setRulesLoading] = useState(false);
    const [activeRuleScope, setActiveRuleScope] = useState<RuleScope>('account');
    const [ruleDrafts, setRuleDrafts] = useState<Record<string, AlertRule>>({});
    const [savingRuleKey, setSavingRuleKey] = useState<string | null>(null);

    useEffect(() => {
        loadAlerts();
        auth.me().then(setCurrentUser).catch(() => null);
        aiApi.detectAnomalies(i18n.language).then((result) => {
            const detected = Array.isArray(result?.anomalies) ? result.anomalies : [];
            if (detected.length > 0) {
                setAnomalies(detected);
                setShowAnomalies(true);
            }
        }).catch(() => {});
    }, [i18n.language]);

    async function loadAlerts() {
        if (!refreshing) setLoading(true);
        try {
            const res = await alertsApi.list();
            setAlerts(Array.isArray(res?.items) ? res.items : (Array.isArray(res) ? res : []));
        } catch (err) {
            console.error('Alerts load error', err);
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }

    async function handleDetectAnomalies() {
        setAnomalyLoading(true);
        try {
            const result = await aiApi.detectAnomalies(i18n.language);
            setAnomalies(Array.isArray(result?.anomalies) ? result.anomalies : []);
            setShowAnomalies(true);
        } catch (err) {
            console.error('Anomaly detection error', err);
        } finally {
            setAnomalyLoading(false);
        }
    }

    async function loadRules() {
        setIsRulesModalOpen(true);
        setRulesLoading(true);
        try {
            const [result, user] = await Promise.all([alertRulesApi.list(), auth.me().catch(() => currentUser)]);
            setRules(Array.isArray(result) ? result : []);
            if (user) setCurrentUser(user);
        } catch (err) {
            console.error('Rules load error', err);
        } finally {
            setRulesLoading(false);
        }
    }

    async function handleMarkRead(id: string) {
        try {
            await alertsApi.markRead(id);
            setAlerts((current) => current.map((alert) => (alert.alert_id === id ? { ...alert, is_read: true } : alert)));
        } catch (err) {
            console.error('Mark read error', err);
        }
    }

    async function handleDismiss(id: string) {
        try {
            await alertsApi.dismiss(id);
            setAlerts((current) => current.filter((alert) => alert.alert_id !== id));
        } catch (err) {
            console.error('Dismiss error', err);
        }
    }

    function updateDraft(baseRule: AlertRule, updater: (rule: AlertRule) => AlertRule) {
        const key = ruleKey(baseRule.type, baseRule.scope, baseRule.store_id);
        setRuleDrafts((current) => ({ ...current, [key]: updater(current[key] || baseRule) }));
    }

    function resetDraft(baseRule: AlertRule) {
        const key = ruleKey(baseRule.type, baseRule.scope, baseRule.store_id);
        setRuleDrafts((current) => {
            const next = { ...current };
            delete next[key];
            return next;
        });
    }

    async function persistRule(rule: AlertRule) {
        const key = ruleKey(rule.type, rule.scope, rule.store_id);
        setSavingRuleKey(key);
        try {
            const payload = {
                type: rule.type,
                scope: rule.scope,
                store_id: rule.scope === 'store' ? (rule.store_id || currentUser?.active_store_id || undefined) : undefined,
                enabled: rule.enabled,
                threshold_percentage: rule.threshold_percentage ?? undefined,
                notification_channels: Array.from(new Set(['in_app', ...(rule.notification_channels || []).filter((c) => c !== 'in_app')])) as NotificationChannel[],
                recipient_keys: rule.recipient_keys || ['default'],
                recipient_emails: rule.recipient_emails || [],
                minimum_severity: rule.minimum_severity || undefined,
            };
            if (rule.scope === 'store' && !payload.store_id) {
                throw new Error(trWeb('web_text.aucune_boutique_active_selectionnee_pour_cette_bdd671', 'Aucune boutique active selectionnee pour cette regle.'));
            }
            const saved = rule.rule_id.startsWith('draft:')
                ? await alertRulesApi.create(payload)
                : await alertRulesApi.update(rule.rule_id, payload);
            setRules((current) => {
                const other = current.filter((item) => ruleKey(item.type, item.scope, item.store_id) !== key);
                return [...other, saved];
            });
            resetDraft(rule);
        } catch (err) {
            console.error('Rule save error', err);
            notify(err instanceof Error ? err.message : trWeb('web_text.impossible_de_sauvegarder_cette_regle_afa17e', 'Impossible de sauvegarder cette regle.'), 'error');
        } finally {
            setSavingRuleKey(null);
        }
    }

    const visibleRules = useMemo(() => {
        const activeStoreId = currentUser?.active_store_id || null;
        // La règle de retard fournisseur disparaît quand le module Fournisseurs est coupé.
        return RULE_TEMPLATES.filter((template) => template.type !== 'late_delivery' || hasPlatformModule(currentUser, 'suppliers')).map((template) => {
            const persisted = rules.find((rule) => (
                rule.type === template.type
                && rule.scope === activeRuleScope
                && (activeRuleScope === 'account' || rule.store_id === activeStoreId)
            ));
            const base = persisted || draftRule(template, activeRuleScope, activeRuleScope === 'store' ? activeStoreId : null);
            return ruleDrafts[ruleKey(base.type, base.scope, base.store_id)] || base;
        });
    }, [activeRuleScope, currentUser, ruleDrafts, rules]);

    function getTypeStyles(type: string) {
        switch (type) {
            case 'critical':
                return { color: 'text-rose-400', bg: 'bg-rose-500/10', icon: <ShieldAlert size={20} /> };
            case 'warning':
                return { color: 'text-amber-400', bg: 'bg-amber-500/10', icon: <AlertTriangle size={20} /> };
            default:
                return { color: 'text-primary', bg: 'bg-primary/10', icon: <Info size={20} /> };
        }
    }

    if (loading && alerts.length === 0) {
        return (
            <div className="flex-1 p-8 flex items-center justify-center bg-background">
                <div className="w-12 h-12 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
            </div>
        );
    }

    const unreadCount = alerts.filter((alert) => !alert.is_read).length;

    const alertsSteps: GuideStep[] = [
        {
            title: t('guide.alerts.role_title', "Rôle du centre d'alertes"),
            content: t('guide.alerts.role_content', "Cet écran centralise toutes les alertes automatiques générées par Stockman : ruptures de stock, stocks faibles, anomalies IA, livraisons en retard, etc. C'est votre tableau de bord de vigilance opérationnelle."),
        },
        {
            title: t('guide.alerts.ai_title', "Détection d'anomalies IA"),
            content: t('guide.alerts.ai_content', "La carte 'Détecter des anomalies IA' lance une analyse intelligente de vos données."),
            details: [
                { label: t('guide.alerts.btn_detect', "Bouton Détecter"), description: t('guide.alerts.btn_detect_desc', "L'IA analyse vos ventes, stocks et mouvements pour détecter des incohérences : écarts suspects, ventes inhabituelles, stocks qui ne correspondent pas aux mouvements enregistrés."), type: 'button' as const },
                { label: t('guide.alerts.anomaly_card', "Carte d'anomalie"), description: t('guide.alerts.anomaly_card_desc', "Affiche le titre, la description et la sévérité (critique en rouge, avertissement en orange, info en bleu). Chaque anomalie suggère une action corrective."), type: 'card' as const },
            ],
        },
        {
            title: t('guide.alerts.list_title', "Liste des alertes actives"),
            content: t('guide.alerts.list_content', "Toutes les alertes non résolues apparaissent ici, classées par date."),
            details: [
                { label: t('guide.alerts.alert_unread', "Alerte non lue"), description: t('guide.alerts.alert_unread_desc', "Les alertes non lues ont le titre en gras. Un badge rouge en haut du menu latéral indique le nombre total d'alertes non lues."), type: 'info' as const },
                { label: t('guide.alerts.btn_read', "Bouton ✓ (marquer lu)"), description: t('guide.alerts.btn_read_desc', "Marque l'alerte comme traitée sans la supprimer. Elle reste consultable dans l'historique."), type: 'button' as const },
                { label: t('guide.alerts.btn_dismiss', "Bouton 🗑️ (ignorer)"), description: t('guide.alerts.btn_dismiss_desc', "Supprime définitivement l'alerte. À utiliser uniquement si l'alerte est un faux positif."), type: 'button' as const },
                { label: t('guide.alerts.severity', "Niveaux de sévérité"), description: t('guide.alerts.severity_desc', "Critique (rouge) : action urgente requise. Avertissement (orange) : à traiter bientôt. Info (bleu) : informatif, pas d'urgence."), type: 'info' as const },
            ],
        },
        {
            title: t('guide.alerts.rules_title', "Configuration des règles (⚙️)"),
            content: t('guide.alerts.rules_content', "Cliquez sur l'icône engrenage pour configurer les règles qui déclenchent les alertes."),
            details: [
                { label: t('guide.alerts.rule_scope', "Portée"), description: t('guide.alerts.rule_scope_desc', "Choisissez si la règle s'applique à tout votre compte ou uniquement à la boutique active."), type: 'filter' as const },
                { label: t('guide.alerts.rule_toggle', "Activer / désactiver une règle"), description: t('guide.alerts.rule_toggle_desc', "Chaque règle peut être activée ou désactivée indépendamment (ex : désactivez les alertes de stock faible pendant un inventaire)."), type: 'button' as const },
                { label: t('guide.alerts.rule_threshold', "Seuil"), description: t('guide.alerts.rule_threshold_desc', "Pour les alertes de stock, définissez à quel niveau de quantité l'alerte se déclenche."), type: 'info' as const },
                { label: t('guide.alerts.rule_channels', "Canaux de notification"), description: t('guide.alerts.rule_channels_desc', "In-app (toujours actif) + Push mobile + Email. Activez les canaux souhaités par règle."), type: 'info' as const },
                { label: t('guide.alerts.rule_recipients', "Destinataires"), description: t('guide.alerts.rule_recipients_desc', "Choisissez quels groupes de votre équipe reçoivent cette alerte : stock, comptabilité, CRM, opérations…"), type: 'info' as const },
            ],
        },
    ];

    return (
        <div className="flex-1 p-4 md:p-6 lg:p-8 overflow-y-auto custom-scrollbar">
            <ScreenGuide steps={alertsSteps} guideKey="alerts_tour" />
            <header className="flex justify-between items-center mb-10">
                <div>
                    <h1 className="text-3xl font-bold text-white mb-2">{t('alerts.title') || trWeb('web_text.centre_de_notifications_4f4854', 'Centre de notifications')}</h1>
                    <p className="text-slate-400">
                        {unreadCount > 0 ? `${unreadCount} alerte${unreadCount > 1 ? 's' : ''} a traiter.` : (t('alerts.subtitle_empty') || trWeb('web_text.restez_informe_sur_l_etat_de_03a792', 'Restez informe sur l etat de votre activite.'))}
                    </p>
                </div>
                <div className="flex items-center gap-3">
                    <button onClick={loadRules} className="p-3 rounded-xl bg-white/5 border border-white/10 text-slate-400 hover:text-white transition-all" title={trWeb('web_text.configurer_les_regles_38006a', 'Configurer les regles')}>
                        <Settings size={20} />
                    </button>
                    <button
                        onClick={() => { setRefreshing(true); loadAlerts(); }}
                        disabled={refreshing}
                        className={`p-3 rounded-xl bg-white/5 border border-white/10 text-slate-400 hover:text-white transition-all ${refreshing ? 'animate-spin' : ''}`}
                    >
                        <RefreshCw size={20} />
                    </button>
                </div>
            </header>

            <button onClick={handleDetectAnomalies} disabled={anomalyLoading} className="w-full mb-8 glass-card p-6 flex items-center gap-6 group hover:border-primary/50 transition-all text-left relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-primary/5 blur-3xl -mr-16 -mt-16 group-hover:bg-primary/10 transition-all" />
                <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center text-primary group-hover:scale-110 transition-all border border-primary/20">
                    {anomalyLoading ? <RefreshCw className="animate-spin" size={24} /> : <Sparkles size={24} />}
                </div>
                <div className="flex-1">
                    <h3 className="text-white font-bold text-lg">{t('alerts.detect_anomalies') || trWeb('web_text.detecter_des_anomalies_ia_b976a3', 'Detecter des anomalies IA')}</h3>
                    <p className="text-slate-400 text-sm">{anomalyLoading ? trWeb('web_text.analyse_de_vos_donnees_en_cours_2ee90a', 'Analyse de vos donnees en cours...') : trWeb('web_text.stockman_synthese_les_signaux_faibles_et_ba59f3', 'Stockman synthese les signaux faibles et les ecarts inhabituels.')}</p>
                </div>
                <ArrowUpRight className="text-slate-600 group-hover:text-primary transition-colors" size={24} />
            </button>

            {showAnomalies && anomalies.length > 0 && (
                <div className="mb-10 space-y-4">
                    <div className="flex items-center gap-2 text-primary text-xs font-black uppercase tracking-widest pl-1">
                        <Sparkles size={14} /> Synthese IA
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {anomalies.map((anomaly, index) => (
                            <div key={`${anomaly.title}-${index}`} className={`glass-card p-4 border-l-4 ${anomaly.severity === 'critical' ? 'border-l-rose-500 bg-rose-500/5' : anomaly.severity === 'warning' ? 'border-l-amber-500 bg-amber-500/5' : 'border-l-primary bg-primary/5'}`}>
                                <h4 className="text-white font-bold text-sm mb-1">{anomaly.title}</h4>
                                <p className="text-slate-400 text-xs leading-relaxed">{anomaly.description}</p>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            <div className="max-w-4xl flex flex-col gap-4">
                {alerts.length === 0 ? (
                    <div className="glass-card p-20 text-center text-slate-500 flex flex-col items-center gap-4">
                        <CheckCircle size={48} className="text-emerald-500/20" />
                        <p className="text-xl">{trWeb('web_text.tout_est_a_jour_a89753', 'Tout est a jour')}</p>
                    </div>
                ) : alerts.map((alert) => {
                    const styles = getTypeStyles(alert.severity);
                    return (
                        <div key={alert.alert_id} className={`glass-card p-6 flex items-start gap-6 relative transition-all border-l-4 ${!alert.is_read ? 'border-l-primary' : 'border-l-transparent'} hover:bg-white/5 shadow-xl`}>
                            <div className={`p-3 rounded-2xl ${styles.bg} ${styles.color} border border-white/5`}>{styles.icon}</div>
                            <div className="flex-1 flex flex-col gap-1">
                                <div className="flex justify-between items-start gap-4">
                                    <div>
                                        <h4 className={`font-bold text-xl ${!alert.is_read ? 'text-white' : 'text-slate-400'}`}>{alertTitle(alert.title, (key) => String(t(key)))}</h4>
                                        {alert.store_id && <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500 mt-1">Boutique concernee</p>}
                                    </div>
                                    <span className="text-xs text-slate-500 font-mono">{new Date(alert.created_at).toLocaleDateString()}</span>
                                </div>
                                <p className="text-slate-400 text-sm leading-relaxed">{alert.message}</p>
                            </div>
                            <div className="flex flex-col gap-2">
                                {!alert.is_read && (
                                    <button onClick={() => handleMarkRead(alert.alert_id)} className="p-2 rounded-lg bg-white/5 text-slate-400 hover:text-emerald-400 hover:bg-emerald-400/10 transition-all border border-white/5" title={trWeb('web_text.marquer_comme_lu_5922e4', 'Marquer comme lu')}>
                                        <Check size={18} />
                                    </button>
                                )}
                                <button onClick={() => handleDismiss(alert.alert_id)} className="p-2 rounded-lg bg-white/5 text-slate-400 hover:text-rose-400 hover:bg-rose-400/10 transition-all border border-white/5" title={trWeb('web_text.ignorer_b0d64e', 'Ignorer')}>
                                    <Trash2 size={18} />
                                </button>
                            </div>
                        </div>
                    );
                })}
            </div>

            <Modal isOpen={isRulesModalOpen} onClose={() => setIsRulesModalOpen(false)} title="Regles d alertes">
                <div className="space-y-5">
                    <div className="flex flex-wrap items-center gap-3">
                        <button onClick={() => setActiveRuleScope('account')} className={`rounded-xl px-4 py-2 text-sm font-semibold transition-all ${activeRuleScope === 'account' ? 'bg-primary text-slate-950' : 'bg-white/5 text-slate-300 border border-white/10'}`}>
                            Niveau compte
                        </button>
                        <button onClick={() => setActiveRuleScope('store')} className={`rounded-xl px-4 py-2 text-sm font-semibold transition-all ${activeRuleScope === 'store' ? 'bg-primary text-slate-950' : 'bg-white/5 text-slate-300 border border-white/10'}`}>
                            {trWeb('web_text.boutique_active_e513a5', 'Boutique active')} </button>
                        <div className="text-xs text-slate-500">
                            {activeRuleScope === 'account'
                                ? trWeb('web_text.les_regles_compte_s_appliquent_a_d65378', 'Les regles compte s appliquent a toute l entreprise.')
                                : trWeb('web_text.les_regles_boutique_s_appliquent_a_7af402', 'Les regles boutique s appliquent a {{v0}}.', { v0: (currentUser?.store_name || 'la boutique active') })}
                        </div>
                    </div>

                    {rulesLoading ? (
                        <div className="py-10 flex justify-center"><RefreshCw className="animate-spin text-primary" /></div>
                    ) : activeRuleScope === 'store' && !currentUser?.active_store_id ? (
                        <div className="rounded-2xl border border-amber-500/20 bg-amber-500/10 p-5 text-sm text-amber-100">
                            {trWeb('web_text.selectionnez_d_abord_une_boutique_active_b6760c', 'Selectionnez d abord une boutique active pour creer des regles locales.')} </div>
                    ) : visibleRules.map((rule) => {
                        const template = RULE_TEMPLATES.find((item) => item.type === rule.type)!;
                        const key = ruleKey(rule.type, rule.scope, rule.store_id);
                        const hasUnsavedChanges = Boolean(ruleDrafts[key]);
                        return (
                            <div key={key} className="rounded-2xl border border-white/10 bg-white/5 p-5 space-y-4">
                                <div className="flex items-start justify-between gap-4">
                                    <div>
                                        <h4 className="text-white font-bold text-base">{template.label}</h4>
                                        <p className="text-sm text-slate-400 mt-1">{template.description}</p>
                                    </div>
                                    <button
                                        onClick={() => updateDraft(rule, (current) => ({ ...current, enabled: !current.enabled }))}
                                        className={`rounded-full px-3 py-1.5 text-xs font-bold uppercase tracking-[0.18em] transition-all ${rule.enabled ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-slate-800 text-slate-400 border border-white/10'}`}
                                    >
                                        {rule.enabled ? 'Activee' : 'Inactive'}
                                    </button>
                                </div>

                                {template.hasThreshold && (
                                    <div className="space-y-2">
                                        <label className="text-xs font-bold uppercase tracking-[0.18em] text-slate-500">Seuil (%)</label>
                                        <input
                                            type="number"
                                            min={1}
                                            max={100}
                                            value={rule.threshold_percentage ?? ''}
                                            onChange={(event) => updateDraft(rule, (current) => ({ ...current, threshold_percentage: Number(event.target.value || 0) }))}
                                            className="w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-primary/40"
                                        />
                                    </div>
                                )}

                                <div className="space-y-2">
                                    <label className="text-xs font-bold uppercase tracking-[0.18em] text-slate-500">{trWeb('web_text.canaux_27cb44', 'Canaux')}</label>
                                    <div className="flex flex-wrap gap-2">
                                        <span className="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">{trWeb('web_text.in_app_db5a68', 'In-app')}</span>
                                        {CHANNELS.map((channel) => {
                                            const enabled = rule.notification_channels.includes(channel.value);
                                            return (
                                                <button
                                                    key={channel.value}
                                                    onClick={() => updateDraft(rule, (current) => ({
                                                        ...current,
                                                        notification_channels: enabled
                                                            ? current.notification_channels.filter((item) => item !== channel.value)
                                                            : [...current.notification_channels, channel.value],
                                                    }))}
                                                    className={`rounded-full px-3 py-1 text-xs font-semibold transition-all ${enabled ? 'bg-primary/20 text-primary border border-primary/30' : 'bg-white/5 text-slate-400 border border-white/10'}`}
                                                >
                                                    {channel.label}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                <div className="space-y-2">
                                    <label className="text-xs font-bold uppercase tracking-[0.18em] text-slate-500">{trWeb('web_text.destinataires_51610a', 'Destinataires')}</label>
                                    <div className="flex flex-wrap gap-2">
                                        {CONTACT_GROUPS.map((group) => {
                                            const enabled = rule.recipient_keys.includes(group.key);
                                            return (
                                                <button
                                                    key={group.key}
                                                    onClick={() => updateDraft(rule, (current) => ({
                                                        ...current,
                                                        recipient_keys: enabled
                                                            ? current.recipient_keys.filter((item) => item !== group.key)
                                                            : [...current.recipient_keys, group.key],
                                                    }))}
                                                    className={`rounded-full px-3 py-1 text-xs font-semibold transition-all ${enabled ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-white/5 text-slate-400 border border-white/10'}`}
                                                >
                                                    {group.label}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                <div className="space-y-2">
                                    <label className="text-xs font-bold uppercase tracking-[0.18em] text-slate-500">Emails additionnels</label>
                                    <input
                                        type="text"
                                        value={rule.recipient_emails.join(', ')}
                                        onChange={(event) => updateDraft(rule, (current) => ({
                                            ...current,
                                            recipient_emails: event.target.value.split(',').map((value) => value.trim()).filter(Boolean),
                                        }))}
                                        placeholder={trWeb('web_text.stock_entreprise_com_direction_entreprise_com_b3eca7', 'stock@entreprise.com, direction@entreprise.com')}
                                        className="w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-primary/40"
                                    />
                                </div>

                                <div className="space-y-2">
                                    <label className="text-xs font-bold uppercase tracking-[0.18em] text-slate-500">Severite minimale</label>
                                    <div className="flex flex-wrap gap-2">
                                        {SEVERITIES.map((severity) => {
                                            const enabled = rule.minimum_severity === severity.value;
                                            return (
                                                <button
                                                    key={severity.value}
                                                    onClick={() => updateDraft(rule, (current) => ({ ...current, minimum_severity: enabled ? null : severity.value }))}
                                                    className={`rounded-full px-3 py-1 text-xs font-semibold transition-all ${enabled ? 'bg-amber-500/20 text-amber-200 border border-amber-500/30' : 'bg-white/5 text-slate-400 border border-white/10'}`}
                                                >
                                                    {severity.label}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                <div className="flex items-center justify-between gap-3 pt-2">
                                    <div className="text-xs text-slate-500">{hasUnsavedChanges ? t('alert_rule_text.unsaved') : t('alert_rule_text.synced')}</div>
                                    <div className="flex items-center gap-2">
                                        {hasUnsavedChanges && (
                                            <button onClick={() => resetDraft(rule)} className="rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-white/5 transition-all">
                                                {trWeb('web_text.annuler_49ba32', 'Annuler')} </button>
                                        )}
                                        <Button variant="primary" size="sm"
                                            onClick={() => persistRule(rule)}
                                            disabled={savingRuleKey === key}
                                            className="text-xs"
                                        >
                                            {savingRuleKey === key ? trWeb('web_text.enregistrement_9bf105', 'Enregistrement...') : (rule.rule_id.startsWith('draft:') ? trWeb('web_text.creer_la_regle_94e6f9', 'Creer la regle') : trWeb('web_text.enregistrer_f7c8bc', 'Enregistrer'))}
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </Modal>
        </div>
    );
}
