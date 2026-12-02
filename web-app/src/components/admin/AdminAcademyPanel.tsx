'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Award,
    BookOpen,
    CheckCircle2,
    Download,
    ExternalLink,
    GraduationCap,
    KeyRound,
    Power,
    RefreshCw,
    RotateCcw,
    Save,
    Search,
    Settings2,
    ShieldOff,
    Users,
} from 'lucide-react';
import { academy } from '@/services/api';
import AdminAcademyCurriculumEditor from '@/components/admin/AdminAcademyCurriculumEditor';

type SubTab = 'settings' | 'curriculum' | 'learners' | 'certificates' | 'codes';

type TrackSettingsConfig = {
    enabled: boolean;
    enabled_plans: string[];
    exam_enabled: boolean;
    exam_access_mode: string;
    passing_score_percent: number;
    exam_duration_minutes: number;
};

const DEFAULT_TRACK_META = [
    { track_id: 'fondamentaux_commerce', level: 1, code: 'N1', label: 'Niveau 1 (N1) · Fondamentaux' },
    { track_id: 'pilotage_enterprise', level: 2, code: 'N2', label: 'Niveau 2 (N2) · Pilotage & Marges' },
    { track_id: 'expansion_enterprise', level: 3, code: 'N3', label: 'Niveau 3 (N3) · Expansion & E-com' },
];

const DEFAULT_TRACK_SETTINGS: Record<string, TrackSettingsConfig> = {
    fondamentaux_commerce: {
        enabled: true,
        enabled_plans: ['starter', 'pro', 'enterprise'],
        exam_enabled: true,
        exam_access_mode: 'free',
        passing_score_percent: 80,
        exam_duration_minutes: 30,
    },
    pilotage_enterprise: {
        enabled: true,
        enabled_plans: ['enterprise'],
        exam_enabled: true,
        exam_access_mode: 'free',
        passing_score_percent: 80,
        exam_duration_minutes: 35,
    },
    expansion_enterprise: {
        enabled: true,
        enabled_plans: ['enterprise'],
        exam_enabled: true,
        exam_access_mode: 'free',
        passing_score_percent: 80,
        exam_duration_minutes: 35,
    },
};

const PLAN_LABELS: Record<string, string> = {
    starter: 'Starter (mobile + /academy)',
    pro: 'Pro (mobile + /academy)',
    enterprise: 'Enterprise (mobile + web)',
};

export default function AdminAcademyPanel() {
    const [subTab, setSubTab] = useState<SubTab>('settings');
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [data, setData] = useState<any | null>(null);
    const [busyCode, setBusyCode] = useState<string | null>(null);

    // Formulaire réglages (global + par niveau N1/N2/N3)
    const [enabled, setEnabled] = useState(false);
    const [signatory, setSignatory] = useState('Fondateur de Stockman');
    const [partnerName, setPartnerName] = useState('');
    const [partnerSignatory, setPartnerSignatory] = useState('');
    const [selectedSettingsTrackId, setSelectedSettingsTrackId] = useState('fondamentaux_commerce');
    const [trackSettings, setTrackSettings] = useState<Record<string, TrackSettingsConfig>>(DEFAULT_TRACK_SETTINGS);

    // Filtres suivi & certificats
    const [trackFilter, setTrackFilter] = useState<string>('');
    const [learnerSearch, setLearnerSearch] = useState('');
    const [certSearch, setCertSearch] = useState('');
    const [certStatusFilter, setCertStatusFilter] = useState<'all' | 'valid' | 'revoked'>('all');
    const [certTrackFilter, setCertTrackFilter] = useState<string>('all');

    // Formulaire nouveau code d'accès
    const [newCode, setNewCode] = useState('');
    const [newCodeLabel, setNewCodeLabel] = useState('');
    const [newCodeMaxUses, setNewCodeMaxUses] = useState(50);
    const [newCodePartner, setNewCodePartner] = useState('');
    const [newCodePartnerSignatory, setNewCodePartnerSignatory] = useState('');
    const [newCodeAllowedTracks, setNewCodeAllowedTracks] = useState<string[]>([
        'fondamentaux_commerce',
        'pilotage_enterprise',
        'expansion_enterprise',
    ]);

    const syncSettingsForm = useCallback((s: any) => {
        if (!s) return;
        setEnabled(Boolean(s.enabled));
        setSignatory(s.signatory || 'Fondateur de Stockman');
        setPartnerName(s.partner_name || '');
        setPartnerSignatory(s.partner_signatory || '');

        const incomingTs = s.track_settings || {};
        const nextTs: Record<string, TrackSettingsConfig> = {};
        for (const meta of DEFAULT_TRACK_META) {
            const tid = meta.track_id;
            const def = DEFAULT_TRACK_SETTINGS[tid];
            const src = incomingTs[tid];
            if (src && typeof src === 'object') {
                nextTs[tid] = {
                    enabled: Boolean(src.enabled ?? def.enabled),
                    enabled_plans: Array.isArray(src.enabled_plans) ? src.enabled_plans : def.enabled_plans,
                    exam_enabled: Boolean(src.exam_enabled ?? def.exam_enabled),
                    exam_access_mode: src.exam_access_mode || def.exam_access_mode,
                    passing_score_percent: Number(src.passing_score_percent || def.passing_score_percent),
                    exam_duration_minutes: Number(src.exam_duration_minutes || def.exam_duration_minutes),
                };
            } else {
                nextTs[tid] = {
                    enabled: def.enabled,
                    enabled_plans:
                        tid === 'fondamentaux_commerce' && Array.isArray(s.enabled_plans)
                            ? s.enabled_plans
                            : def.enabled_plans,
                    exam_enabled: Boolean(s.exam_enabled ?? def.exam_enabled),
                    exam_access_mode: s.exam_access_mode || def.exam_access_mode,
                    passing_score_percent: Number(s.passing_score_percent || def.passing_score_percent),
                    exam_duration_minutes:
                        tid === 'fondamentaux_commerce'
                            ? Number(s.exam_duration_minutes || def.exam_duration_minutes)
                            : def.exam_duration_minutes,
                };
            }
        }
        setTrackSettings(nextTs);
    }, []);

    const loadSummary = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await academy.adminSummary(200, trackFilter || undefined);
            setData(res);
            syncSettingsForm(res?.settings);
        } catch (err: any) {
            setError(err?.message || 'Impossible de charger les données Stockman Academy.');
        } finally {
            setLoading(false);
        }
    }, [syncSettingsForm, trackFilter]);

    useEffect(() => {
        void loadSummary();
    }, [loadSummary]);

    async function handleQuickToggleEnabled() {
        const nextVal = !enabled;
        setSaving(true);
        setError(null);
        setNotice(null);
        try {
            const updated = await academy.adminUpdateSettings({ enabled: nextVal });
            syncSettingsForm(updated);
            setNotice(
                nextVal
                    ? 'Stockman Academy est maintenant activée pour les plans sélectionnés.'
                    : 'Stockman Academy a été désactivée pour les commerçants (les certificats déjà délivrés restent vérifiables).',
            );
            await loadSummary();
        } catch (err: any) {
            setError(err?.message || 'Impossible de modifier l’activation.');
        } finally {
            setSaving(false);
        }
    }

    async function handleSaveSettings() {
        setSaving(true);
        setError(null);
        setNotice(null);
        try {
            const n1 = trackSettings.fondamentaux_commerce || DEFAULT_TRACK_SETTINGS.fondamentaux_commerce;
            const updated = await academy.adminUpdateSettings({
                enabled,
                enabled_plans: n1.enabled_plans,
                exam_enabled: n1.exam_enabled,
                exam_access_mode: n1.exam_access_mode,
                signatory: signatory.trim(),
                passing_score_percent: n1.passing_score_percent,
                exam_duration_minutes: n1.exam_duration_minutes,
                partner_name: partnerName.trim() || null,
                partner_signatory: partnerSignatory.trim() || null,
                track_settings: trackSettings,
            });
            syncSettingsForm(updated);
            setNotice('Paramètres globaux et réglages N1 / N2 / N3 enregistrés.');
            await loadSummary();
        } catch (err: any) {
            setError(err?.message || 'Impossible d’enregistrer les paramètres.');
        } finally {
            setSaving(false);
        }
    }

    function updateActiveTrackConfig(patch: Partial<TrackSettingsConfig>) {
        setTrackSettings((prev) => {
            const currentCfg = prev[selectedSettingsTrackId] || DEFAULT_TRACK_SETTINGS[selectedSettingsTrackId];
            return {
                ...prev,
                [selectedSettingsTrackId]: {
                    ...currentCfg,
                    ...patch,
                },
            };
        });
    }

    function toggleTrackPlan(plan: string) {
        const currentCfg = trackSettings[selectedSettingsTrackId] || DEFAULT_TRACK_SETTINGS[selectedSettingsTrackId];
        const nextPlans = currentCfg.enabled_plans.includes(plan)
            ? currentCfg.enabled_plans.filter((p) => p !== plan)
            : [...currentCfg.enabled_plans, plan];
        updateActiveTrackConfig({ enabled_plans: nextPlans });
    }

    function toggleNewCodeTrack(trackId: string) {
        setNewCodeAllowedTracks((prev) =>
            prev.includes(trackId) ? prev.filter((id) => id !== trackId) : [...prev, trackId],
        );
    }

    async function handleCreateCode(e: React.FormEvent) {
        e.preventDefault();
        setSaving(true);
        setError(null);
        setNotice(null);
        try {
            const scopedTracks =
                newCodeAllowedTracks.length === 0 || newCodeAllowedTracks.length === DEFAULT_TRACK_META.length
                    ? []
                    : newCodeAllowedTracks;
            const created = await academy.adminCreateCode({
                code: newCode.trim() || undefined,
                label: newCodeLabel.trim() || 'Cohorte Stockman Academy',
                max_uses: Number(newCodeMaxUses) || 0,
                partner_name: newCodePartner.trim() || undefined,
                partner_signatory: newCodePartnerSignatory.trim() || undefined,
                allowed_tracks: scopedTracks,
            });
            setNewCode('');
            setNewCodeLabel('');
            setNewCodePartner('');
            setNewCodePartnerSignatory('');
            setNotice(`Code d'accès créé : ${created.code}`);
            await loadSummary();
        } catch (err: any) {
            setError(err?.message || 'Impossible de créer le code.');
        } finally {
            setSaving(false);
        }
    }

    async function handleToggleCode(codeObj: any) {
        setBusyCode(codeObj.code);
        try {
            await academy.adminToggleCode(codeObj.code, !codeObj.active);
            await loadSummary();
        } catch (err: any) {
            setError(err?.message || 'Impossible de mettre à jour ce code.');
        } finally {
            setBusyCode(null);
        }
    }

    async function handleToggleCertStatus(cert: any) {
        const nextStatus = cert.status === 'valid' ? 'revoked' : 'valid';
        const reason =
            nextStatus === 'revoked'
                ? window.prompt('Motif de révocation (affiché sur la page de vérification publique) :', 'Révoqué par l’administrateur')
                : undefined;
        if (nextStatus === 'revoked' && reason === null) return;
        setBusyCode(cert.certificate_code);
        try {
            await academy.adminUpdateCertificate(cert.certificate_code, nextStatus, reason || undefined);
            await loadSummary();
        } catch (err: any) {
            setError(err?.message || 'Mise à jour du certificat impossible.');
        } finally {
            setBusyCode(null);
        }
    }

    const stats = data?.stats;
    const moduleFunnel = data?.module_funnel || [];
    const learners = data?.learners || [];
    const certs = data?.certificates || [];
    const accessCodes = data?.access_codes || [];

    const filteredLearners = useMemo(() => {
        const q = learnerSearch.trim().toLowerCase();
        if (!q) return learners;
        return learners.filter(
            (l: any) =>
                String(l.name || '').toLowerCase().includes(q) ||
                String(l.email || '').toLowerCase().includes(q) ||
                String(l.plan || '').toLowerCase().includes(q),
        );
    }, [learners, learnerSearch]);

    const filteredCerts = useMemo(() => {
        const q = certSearch.trim().toLowerCase();
        return certs.filter((c: any) => {
            if (certStatusFilter !== 'all' && c.status !== certStatusFilter) return false;
            if (certTrackFilter !== 'all' && (c.track_id || 'fondamentaux_commerce') !== certTrackFilter) return false;
            if (!q) return true;
            return (
                String(c.certificate_code || '').toLowerCase().includes(q) ||
                String(c.recipient_name || '').toLowerCase().includes(q) ||
                String(c.user_email || '').toLowerCase().includes(q)
            );
        });
    }, [certs, certSearch, certStatusFilter, certTrackFilter]);

    const trackMetaList = useMemo(() => {
        const apiTracks = Array.isArray(data?.tracks) ? data.tracks : [];
        if (apiTracks.length > 0) {
            return apiTracks.map((t: any) => ({
                track_id: t.track_id,
                level: t.level,
                code: t.code,
                label: `Niveau ${t.level} (${t.code})`,
                title: t.title,
            }));
        }
        return DEFAULT_TRACK_META.map((m) => ({
            ...m,
            label: `Niveau ${m.level} (${m.code})`,
            title: m.label,
        }));
    }, [data?.tracks]);

    const activeTrackCfg =
        trackSettings[selectedSettingsTrackId] || DEFAULT_TRACK_SETTINGS[selectedSettingsTrackId] || DEFAULT_TRACK_SETTINGS.fondamentaux_commerce;
    const activeTrackMeta =
        trackMetaList.find((t: any) => t.track_id === selectedSettingsTrackId) || trackMetaList[0];

    return (
        <div className="space-y-6">
            {/* En-tête + Interrupteur d'activation rapide */}
            <div className="glass-card flex flex-wrap items-center justify-between gap-4 p-5">
                <div className="flex items-center gap-3">
                    <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${enabled ? 'bg-emerald-500/20 text-emerald-400' : 'bg-amber-500/20 text-amber-300'}`}>
                        <GraduationCap size={22} />
                    </div>
                    <div>
                        <div className="flex items-center gap-2">
                            <h2 className="text-lg font-bold text-white">Stockman Academy</h2>
                            <span
                                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                                    enabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                                }`}
                            >
                                {enabled ? 'Activée' : 'Désactivée (aperçu admin)'}
                            </span>
                        </div>
                        <p className="text-xs text-slate-400">
                            Activez, configurez et suivez la formation certifiante sur mobile (Starter/Pro/Enterprise) et web.
                        </p>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        disabled={saving || loading}
                        onClick={() => void handleQuickToggleEnabled()}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
                            enabled
                                ? 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30'
                                : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                        }`}
                    >
                        <Power size={14} />
                        {enabled ? 'Désactiver pour les commerçants' : 'Activer Stockman Academy'}
                    </button>
                    <a
                        href="/academy"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
                    >
                        <ExternalLink size={14} />
                        Prévisualiser /academy
                    </a>
                    <button
                        onClick={() => void loadSummary()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
                    >
                        <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                    </button>
                </div>
            </div>

            {error && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
                    {error}
                </div>
            )}
            {notice && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
                    {notice}
                </div>
            )}

            {/* KPIs globaux */}
            {stats && (
                <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
                    <div className="glass-card p-4">
                        <div className="text-[11px] text-slate-400">Apprenants actifs</div>
                        <div className="mt-1 text-2xl font-extrabold text-white">{stats.active_learners}</div>
                        <div className="mt-1 text-[10px] text-slate-400">
                            S: {stats.plan_breakdown?.starter ?? 0} · P: {stats.plan_breakdown?.pro ?? 0} · E: {stats.plan_breakdown?.enterprise ?? 0}
                        </div>
                    </div>
                    <div className="glass-card p-4">
                        <div className="text-[11px] text-slate-400">Examens soumis</div>
                        <div className="mt-1 text-2xl font-extrabold text-white">{stats.exams_submitted}</div>
                    </div>
                    <div className="glass-card p-4">
                        <div className="text-[11px] text-slate-400">Taux de réussite</div>
                        <div className="mt-1 text-2xl font-extrabold text-emerald-400">{stats.pass_rate_percent}%</div>
                    </div>
                    <div className="glass-card p-4">
                        <div className="text-[11px] text-slate-400">Certificats valides</div>
                        <div className="mt-1 text-2xl font-extrabold text-emerald-400">{stats.certificates_valid}</div>
                    </div>
                    <div className="glass-card p-4">
                        <div className="text-[11px] text-slate-400">Certificats révoqués</div>
                        <div className="mt-1 text-2xl font-extrabold text-rose-400">{stats.certificates_revoked}</div>
                    </div>
                </div>
            )}

            {/* Sous-onglets */}
            <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
                {[
                    { id: 'settings' as SubTab, label: 'Activation & Réglages', icon: Settings2 },
                    { id: 'curriculum' as SubTab, label: 'Programme & Leçons', icon: BookOpen },
                    { id: 'learners' as SubTab, label: `Suivi & Apprenants (${learners.length})`, icon: Users },
                    { id: 'certificates' as SubTab, label: `Certificats (${certs.length})`, icon: Award },
                    { id: 'codes' as SubTab, label: `Codes & Cohortes (${accessCodes.length})`, icon: KeyRound },
                ].map((tab) => {
                    const Icon = tab.icon;
                    const active = subTab === tab.id;
                    return (
                        <button
                            key={tab.id}
                            onClick={() => setSubTab(tab.id)}
                            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                                active ? 'bg-emerald-500 text-slate-950' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                            }`}
                        >
                            <Icon size={14} />
                            {tab.label}
                        </button>
                    );
                })}
            </div>

            {/* ================= SOUS-ONGLET 1 : ACTIVATION & RÉGLAGES ================= */}
            {subTab === 'settings' && (
                <div className="grid gap-6 lg:grid-cols-12">
                    {/* Colonne gauche : activation globale & certificats PDF */}
                    <div className="glass-card space-y-5 p-6 lg:col-span-5">
                        <h3 className="text-sm font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                            Paramètres globaux &amp; signature PDF
                        </h3>

                        <label className="flex items-center justify-between gap-4 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-4">
                            <div>
                                <div className="text-sm font-bold text-[var(--foreground)]">Activer Stockman Academy</div>
                                <div className="text-xs text-[var(--text-muted)]">
                                    Rend la formation visible sur l&apos;app mobile, les pages de connexion et /academy.
                                </div>
                            </div>
                            <input
                                type="checkbox"
                                checked={enabled}
                                onChange={(e) => setEnabled(e.target.checked)}
                                className="h-5 w-5 accent-emerald-500"
                            />
                        </label>

                        <div>
                            <label className="block text-xs font-bold text-[var(--text-secondary)]">
                                Signataire officiel sur le certificat PDF
                            </label>
                            <input
                                type="text"
                                value={signatory}
                                onChange={(e) => setSignatory(e.target.value)}
                                className="mt-1.5 w-full rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)]"
                                placeholder="Fondateur de Stockman"
                            />
                        </div>

                        <div className="space-y-3 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-4">
                            <div className="text-xs font-bold text-[var(--text-secondary)]">
                                Co-certification partenaire globale (optionnel)
                            </div>
                            <input
                                type="text"
                                value={partnerName}
                                onChange={(e) => setPartnerName(e.target.value)}
                                className="w-full rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] px-3 py-2 text-xs text-[var(--foreground)]"
                                placeholder="Nom de l'école, chambre de commerce ou partenaire"
                            />
                            <input
                                type="text"
                                value={partnerSignatory}
                                onChange={(e) => setPartnerSignatory(e.target.value)}
                                className="w-full rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] px-3 py-2 text-xs text-[var(--foreground)]"
                                placeholder="Signataire partenaire (ex. Direction des Études)"
                            />
                        </div>

                        <button
                            disabled={saving}
                            onClick={() => void handleSaveSettings()}
                            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                        >
                            <Save size={15} />
                            {saving ? 'Enregistrement…' : 'Enregistrer les paramètres'}
                        </button>
                    </div>

                    {/* Colonne droite : réglages complets identiques pour N1, N2 et N3 */}
                    <div className="glass-card space-y-5 p-6 lg:col-span-7">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                                Réglages par niveau (N1 / N2 / N3)
                            </h3>
                            <span className="text-[11px] text-[var(--text-muted)]">
                                Chaque niveau dispose exactement des mêmes options
                            </span>
                        </div>

                        <div className="flex flex-wrap gap-2">
                            {trackMetaList.map((tm: any) => {
                                const cfg = trackSettings[tm.track_id] || DEFAULT_TRACK_SETTINGS[tm.track_id];
                                const active = selectedSettingsTrackId === tm.track_id;
                                return (
                                    <button
                                        key={tm.track_id}
                                        type="button"
                                        onClick={() => setSelectedSettingsTrackId(tm.track_id)}
                                        className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                                            active
                                                ? 'border-emerald-500 bg-emerald-500 text-slate-950'
                                                : 'border-[var(--glass-border)] bg-[var(--surface-soft)] text-[var(--foreground)] hover:border-emerald-500/40'
                                        }`}
                                    >
                                        <span>{tm.label}</span>
                                        <span
                                            className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                                                cfg?.enabled
                                                    ? active
                                                        ? 'bg-slate-950/20 text-slate-950'
                                                        : 'bg-emerald-500/20 text-[var(--success)]'
                                                    : active
                                                    ? 'bg-rose-900/25 text-slate-950'
                                                    : 'bg-rose-500/20 text-[var(--danger)]'
                                            }`}
                                        >
                                            {cfg?.enabled ? 'Actif' : 'Pause'}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>

                        <div className="space-y-4 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-4">
                            <div className="border-b border-[var(--glass-border)] pb-2">
                                <div className="text-xs font-extrabold text-[var(--foreground)]">
                                    {activeTrackMeta?.label} — {activeTrackMeta?.title}
                                </div>
                            </div>

                            <label className="flex items-center justify-between gap-4 rounded-xl border border-[var(--glass-border)] bg-[var(--surface)] p-3.5">
                                <div>
                                    <div className="text-xs font-bold text-[var(--foreground)]">
                                        Activer {activeTrackMeta?.label}
                                    </div>
                                    <div className="text-[11px] text-[var(--text-muted)]">
                                        Permet aux apprenants d&apos;accéder aux modules de ce niveau.
                                    </div>
                                </div>
                                <input
                                    type="checkbox"
                                    checked={Boolean(activeTrackCfg.enabled)}
                                    onChange={(e) => updateActiveTrackConfig({ enabled: e.target.checked })}
                                    className="h-5 w-5 accent-emerald-500"
                                />
                            </label>

                            <div className="space-y-2">
                                <div className="text-xs font-bold text-[var(--text-secondary)]">
                                    Plans autorisés à accéder au {activeTrackMeta?.label}
                                </div>
                                <div className="grid gap-2 sm:grid-cols-3">
                                    {(['starter', 'pro', 'enterprise'] as const).map((plan) => (
                                        <label
                                            key={plan}
                                            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--glass-border)] bg-[var(--surface)] px-3 py-2.5 text-xs text-[var(--foreground)]"
                                        >
                                            <span>{PLAN_LABELS[plan]}</span>
                                            <input
                                                type="checkbox"
                                                checked={activeTrackCfg.enabled_plans.includes(plan)}
                                                onChange={() => toggleTrackPlan(plan)}
                                                className="h-4 w-4 shrink-0 accent-emerald-500"
                                            />
                                        </label>
                                    ))}
                                </div>
                            </div>

                            <label className="flex items-center justify-between gap-4 rounded-xl border border-[var(--glass-border)] bg-[var(--surface)] p-3.5">
                                <div>
                                    <div className="text-xs font-bold text-[var(--foreground)]">
                                        Examen final ouvert ({activeTrackMeta?.code})
                                    </div>
                                    <div className="text-[11px] text-[var(--text-muted)]">
                                        Ouvrez les cours tout en gardant l&apos;examen en pause si besoin.
                                    </div>
                                </div>
                                <input
                                    type="checkbox"
                                    checked={Boolean(activeTrackCfg.exam_enabled)}
                                    onChange={(e) => updateActiveTrackConfig({ exam_enabled: e.target.checked })}
                                    className="h-5 w-5 accent-emerald-500"
                                />
                            </label>

                            <div>
                                <label className="block text-xs font-bold text-[var(--text-secondary)]">
                                    Mode d&apos;accès à l&apos;examen final ({activeTrackMeta?.code})
                                </label>
                                <select
                                    value={activeTrackCfg.exam_access_mode}
                                    onChange={(e) => updateActiveTrackConfig({ exam_access_mode: e.target.value })}
                                    className="mt-1.5 w-full rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] px-3 py-2.5 text-xs text-[var(--foreground)]"
                                >
                                    <option value="free">Gratuit pour tous les plans activés sur ce niveau</option>
                                    <option value="enterprise_only">Inclus Enterprise uniquement (ou code d&apos;accès)</option>
                                    <option value="invite_code">Code d&apos;accès / cohorte obligatoire</option>
                                </select>
                            </div>

                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-bold text-[var(--text-secondary)]">
                                        Seuil de réussite ({activeTrackMeta?.code}, %)
                                    </label>
                                    <input
                                        type="number"
                                        min={50}
                                        max={100}
                                        value={activeTrackCfg.passing_score_percent}
                                        onChange={(e) =>
                                            updateActiveTrackConfig({ passing_score_percent: Number(e.target.value) || 80 })
                                        }
                                        className="mt-1.5 w-full rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)]"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-[var(--text-secondary)]">
                                        Durée examen ({activeTrackMeta?.code}, min)
                                    </label>
                                    <input
                                        type="number"
                                        min={10}
                                        max={120}
                                        value={activeTrackCfg.exam_duration_minutes}
                                        onChange={(e) =>
                                            updateActiveTrackConfig({ exam_duration_minutes: Number(e.target.value) || 30 })
                                        }
                                        className="mt-1.5 w-full rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)]"
                                    />
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ================= SOUS-ONGLET 2 : SUIVI & APPRENANTS ================= */}
            {subTab === 'learners' && (
                <div className="space-y-6">
                    {/* Sélecteur de parcours (Tous / N1 / N2) */}
                    {(data?.tracks || []).length > 1 && (
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                onClick={() => setTrackFilter('')}
                                className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                                    trackFilter === ''
                                        ? 'bg-emerald-600 text-white'
                                        : 'border border-[var(--glass-border)] bg-[var(--surface-soft)] text-[var(--foreground)]'
                                }`}
                            >
                                Tous les niveaux
                            </button>
                            {data.tracks.map((t: any) => (
                                <button
                                    key={t.track_id}
                                    onClick={() => setTrackFilter(t.track_id)}
                                    className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                                        trackFilter === t.track_id
                                            ? 'bg-emerald-600 text-white'
                                            : 'border border-[var(--glass-border)] bg-[var(--surface-soft)] text-[var(--foreground)]'
                                    }`}
                                >
                                    Niveau {t.level} ({t.code}) · {t.modules_count} modules
                                </button>
                            ))}
                        </div>
                    )}

                    {/* Entonnoir par module */}
                    {moduleFunnel.length > 0 && (() => {
                        const selectedTrackObj = (data?.tracks || []).find(
                            (t: any) => t.track_id === data?.selected_track_id,
                        );
                        const trackLevel = selectedTrackObj?.level ?? 1;
                        return (
                            <div className="glass-card p-5">
                                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                                    Progression par module (Niveau {trackLevel} · M1 → M{moduleFunnel.length})
                                </h3>
                                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                    {moduleFunnel.map((m: any) => (
                                        <div key={m.module_id} className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3.5">
                                            <div className="text-[10px] font-bold text-[var(--success)]">MODULE {m.order}</div>
                                            <div className="mt-0.5 text-xs font-bold text-[var(--foreground)]">{m.title}</div>
                                            <div className="mt-2 text-[11px] text-[var(--text-secondary)]">
                                                Leçons finies : <strong>{m.lessons_completed_learners}</strong>
                                            </div>
                                            <div className="text-[11px] text-[var(--text-muted)]">
                                                Quiz validés : <strong>{m.quiz_passed_learners}</strong>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        );
                    })()}

                    {/* Liste des apprenants */}
                    <div className="glass-card overflow-hidden">
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--glass-border)] px-5 py-3.5">
                            <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                                Apprenants ({filteredLearners.length})
                            </span>
                            <div className="relative">
                                <Search size={14} className="absolute left-3 top-2.5 text-[var(--text-muted)]" />
                                <input
                                    type="text"
                                    value={learnerSearch}
                                    onChange={(e) => setLearnerSearch(e.target.value)}
                                    placeholder="Filtrer par nom, e-mail ou plan…"
                                    className="rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] py-1.5 pl-8 pr-3 text-xs text-[var(--foreground)]"
                                />
                            </div>
                        </div>

                        {filteredLearners.length === 0 ? (
                            <div className="p-10 text-center text-sm text-[var(--text-muted)]">
                                Aucun apprenant n&apos;a encore commencé Stockman Academy.
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs">
                                    <thead className="border-b border-[var(--glass-border)] bg-[var(--surface-soft)] text-[11px] uppercase text-[var(--text-muted)]">
                                        <tr>
                                            <th className="px-4 py-3">Commerçant</th>
                                            <th className="px-4 py-3">Niveau</th>
                                            <th className="px-4 py-3">Plan</th>
                                            <th className="px-4 py-3">Leçons</th>
                                            <th className="px-4 py-3">Quiz</th>
                                            <th className="px-4 py-3">Code</th>
                                            <th className="px-4 py-3">Statut</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[var(--glass-border)]">
                                        {filteredLearners.map((l: any) => (
                                            <tr key={`${l.user_id}_${l.track_id || 'n1'}`} className="hover:bg-[var(--surface-soft)]">
                                                <td className="px-4 py-3">
                                                    <div className="font-semibold text-[var(--foreground)]">{l.name}</div>
                                                    <div className="text-[11px] text-[var(--text-muted)]">{l.email}</div>
                                                </td>
                                                <td className="px-4 py-3 font-bold text-[var(--success)]">
                                                    {l.track_code || 'N1'}
                                                </td>
                                                <td className="px-4 py-3 uppercase text-[var(--text-secondary)]">{l.plan}</td>
                                                <td className="px-4 py-3 text-[var(--foreground)]">
                                                    {l.lessons_completed}/{l.lessons_total}
                                                </td>
                                                <td className="px-4 py-3 text-[var(--foreground)]">
                                                    {l.quizzes_passed}/{l.quizzes_total}
                                                </td>
                                                <td className="px-4 py-3 font-mono text-[11px] text-[var(--text-muted)]">
                                                    {l.redeemed_access_code || '—'}
                                                </td>
                                                <td className="px-4 py-3">
                                                    {l.certified ? (
                                                        <a
                                                            href={`/certificat/${l.certificate_code}`}
                                                            target="_blank"
                                                            rel="noreferrer"
                                                            className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-bold text-[var(--success)] hover:underline"
                                                        >
                                                            <CheckCircle2 size={12} />
                                                            Certifié
                                                        </a>
                                                    ) : (
                                                        <span className="rounded-full bg-[var(--surface-soft)] px-2.5 py-0.5 text-[var(--text-secondary)]">
                                                            En cours
                                                        </span>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* ================= SOUS-ONGLET 3 : CERTIFICATS ================= */}
            {subTab === 'certificates' && (
                <div className="glass-card overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--glass-border)] px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                            {(['all', 'valid', 'revoked'] as const).map((st) => (
                                <button
                                    key={st}
                                    onClick={() => setCertStatusFilter(st)}
                                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                                        certStatusFilter === st
                                            ? 'bg-emerald-500 text-slate-950'
                                            : 'bg-[var(--surface-soft)] text-[var(--text-secondary)]'
                                    }`}
                                >
                                    {st === 'all' ? 'Tous' : st === 'valid' ? 'Valides' : 'Révoqués'}
                                </button>
                            ))}
                            <select
                                value={certTrackFilter}
                                onChange={(e) => setCertTrackFilter(e.target.value)}
                                className="rounded-lg border border-[var(--glass-border)] bg-[var(--input-bg)] px-2.5 py-1 text-[11px] font-bold text-[var(--foreground)]"
                            >
                                <option value="all">Tous les niveaux</option>
                                {trackMetaList.map((tm: any) => (
                                    <option key={tm.track_id} value={tm.track_id}>
                                        {tm.label}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="relative">
                            <Search size={14} className="absolute left-3 top-2.5 text-[var(--text-muted)]" />
                            <input
                                type="text"
                                value={certSearch}
                                onChange={(e) => setCertSearch(e.target.value)}
                                placeholder="Rechercher un certificat…"
                                className="rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] py-1.5 pl-8 pr-3 text-xs text-[var(--foreground)]"
                            />
                        </div>
                    </div>

                    {filteredCerts.length === 0 ? (
                        <div className="p-10 text-center text-sm text-[var(--text-muted)]">
                            Aucun certificat trouvé.
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                                <thead className="border-b border-[var(--glass-border)] bg-[var(--surface-soft)] text-[11px] uppercase text-[var(--text-muted)]">
                                    <tr>
                                        <th className="px-4 py-3">Code</th>
                                        <th className="px-4 py-3">Niveau</th>
                                        <th className="px-4 py-3">Titulaire</th>
                                        <th className="px-4 py-3">Plan</th>
                                        <th className="px-4 py-3">Score</th>
                                        <th className="px-4 py-3">Statut</th>
                                        <th className="px-4 py-3 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--glass-border)]">
                                    {filteredCerts.map((cert: any) => (
                                        <tr key={cert.certificate_code} className="hover:bg-[var(--surface-soft)]">
                                            <td className="px-4 py-3 font-mono font-bold text-[var(--foreground)]">{cert.certificate_code}</td>
                                            <td className="px-4 py-3 font-bold text-[var(--success)]">
                                                N{cert.level || 1}
                                            </td>
                                            <td className="px-4 py-3">
                                                <div className="font-semibold text-[var(--foreground)]">{cert.recipient_name}</div>
                                                <div className="text-[11px] text-[var(--text-muted)]">
                                                    {cert.user_email || '—'}{cert.store_name ? ` · ${cert.store_name}` : ''}
                                                </div>
                                            </td>
                                            <td className="px-4 py-3 uppercase text-slate-300">{cert.plan_at_issue || '—'}</td>
                                            <td className="px-4 py-3 text-slate-200">
                                                {cert.score_percent != null ? `${cert.score_percent}%` : '—'}
                                                {cert.mention ? ` (${cert.mention})` : ''}
                                            </td>
                                            <td className="px-4 py-3">
                                                {cert.status === 'valid' ? (
                                                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-bold text-emerald-300">
                                                        <CheckCircle2 size={12} />
                                                        Valide
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 px-2.5 py-0.5 font-bold text-rose-300">
                                                        <ShieldOff size={12} />
                                                        Révoqué
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 text-right">
                                                <div className="inline-flex items-center gap-2">
                                                    <a
                                                        href={`/certificat/${cert.certificate_code}`}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                        className="rounded-lg bg-white/10 p-1.5 text-slate-200 hover:bg-white/20"
                                                        title="Page de vérification"
                                                    >
                                                        <ExternalLink size={14} />
                                                    </a>
                                                    {cert.status === 'valid' && (
                                                        <a
                                                            href={academy.certificatePdfUrl(cert.certificate_code)}
                                                            target="_blank"
                                                            rel="noreferrer"
                                                            className="rounded-lg bg-white/10 p-1.5 text-slate-200 hover:bg-white/20"
                                                            title="Télécharger PDF"
                                                        >
                                                            <Download size={14} />
                                                        </a>
                                                    )}
                                                    <button
                                                        disabled={busyCode === cert.certificate_code}
                                                        onClick={() => void handleToggleCertStatus(cert)}
                                                        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                                                            cert.status === 'valid'
                                                                ? 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30'
                                                                : 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                                                        }`}
                                                    >
                                                        {cert.status === 'valid' ? (
                                                            'Révoquer'
                                                        ) : (
                                                            <span className="inline-flex items-center gap-1">
                                                                <RotateCcw size={12} />
                                                                Réactiver
                                                            </span>
                                                        )}
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            )}

            {/* ================= SOUS-ONGLET 4 : CODES & COHORTES ================= */}
            {subTab === 'codes' && (
                <div className="grid gap-6 lg:grid-cols-3">
                    <form onSubmit={handleCreateCode} className="glass-card space-y-4 p-5">
                        <h3 className="text-sm font-bold text-white">Créer un code d&apos;accès / cohorte</h3>
                        <div>
                            <label className="block text-xs text-slate-400">Code (optionnel, généré sinon)</label>
                            <input
                                type="text"
                                value={newCode}
                                onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                                placeholder="Ex. PILOTE2026"
                                className="mt-1 w-full rounded-xl border border-white/10 bg-[var(--input-bg)] px-3 py-2 font-mono text-xs text-white"
                            />
                        </div>
                        <div>
                            <label className="block text-xs text-slate-400">Libellé</label>
                            <input
                                type="text"
                                value={newCodeLabel}
                                onChange={(e) => setNewCodeLabel(e.target.value)}
                                placeholder="Ex. Cohorte pilote Dakar"
                                className="mt-1 w-full rounded-xl border border-white/10 bg-[var(--input-bg)] px-3 py-2 text-xs text-white"
                            />
                        </div>
                        <div>
                            <label className="block text-xs text-slate-400">Limite d&apos;utilisations (0 = illimité)</label>
                            <input
                                type="number"
                                min={0}
                                value={newCodeMaxUses}
                                onChange={(e) => setNewCodeMaxUses(Number(e.target.value))}
                                className="mt-1 w-full rounded-xl border border-white/10 bg-[var(--input-bg)] px-3 py-2 text-xs text-white"
                            />
                        </div>
                        <div>
                            <label className="block text-xs text-[var(--text-secondary)]">Partenaire associé (optionnel)</label>
                            <input
                                type="text"
                                value={newCodePartner}
                                onChange={(e) => setNewCodePartner(e.target.value)}
                                placeholder="Ex. Chambre de Commerce"
                                className="mt-1 w-full rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] px-3 py-2 text-xs text-[var(--foreground)]"
                            />
                        </div>
                        <div>
                            <label className="block text-xs text-[var(--text-secondary)]">Signataire partenaire (optionnel)</label>
                            <input
                                type="text"
                                value={newCodePartnerSignatory}
                                onChange={(e) => setNewCodePartnerSignatory(e.target.value)}
                                placeholder="Ex. Direction des Programmes"
                                className="mt-1 w-full rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] px-3 py-2 text-xs text-[var(--foreground)]"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <label className="block text-xs text-[var(--text-secondary)]">Niveaux débloqués par ce code</label>
                            <div className="flex flex-wrap gap-2">
                                {trackMetaList.map((tm: any) => (
                                    <label
                                        key={tm.track_id}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--glass-border)] bg-[var(--surface-soft)] px-2.5 py-1.5 text-xs font-bold text-[var(--foreground)]"
                                    >
                                        <input
                                            type="checkbox"
                                            checked={newCodeAllowedTracks.includes(tm.track_id)}
                                            onChange={() => toggleNewCodeTrack(tm.track_id)}
                                            className="h-3.5 w-3.5 accent-emerald-500"
                                        />
                                        <span>{tm.code}</span>
                                    </label>
                                ))}
                            </div>
                        </div>
                        <button
                            type="submit"
                            disabled={saving}
                            className="w-full rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                        >
                            Créer le code
                        </button>
                    </form>

                    <div className="glass-card overflow-hidden lg:col-span-2">
                        <div className="border-b border-[var(--glass-border)] px-5 py-3.5 text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                            Codes créés ({accessCodes.length})
                        </div>
                        {accessCodes.length === 0 ? (
                            <div className="p-10 text-center text-sm text-[var(--text-muted)]">
                                Aucun code d&apos;accès créé pour le moment.
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs">
                                    <thead className="border-b border-[var(--glass-border)] bg-[var(--surface-soft)] text-[11px] uppercase text-[var(--text-muted)]">
                                        <tr>
                                            <th className="px-4 py-3">Code</th>
                                            <th className="px-4 py-3">Libellé / Partenaire</th>
                                            <th className="px-4 py-3">Niveaux</th>
                                            <th className="px-4 py-3">Utilisations</th>
                                            <th className="px-4 py-3">Statut</th>
                                            <th className="px-4 py-3 text-right">Action</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[var(--glass-border)]">
                                        {accessCodes.map((c: any) => {
                                            const scoped: string[] = Array.isArray(c.allowed_tracks) ? c.allowed_tracks : [];
                                            const scopedLabel =
                                                scoped.length === 0
                                                    ? 'Tous (N1-N3)'
                                                    : scoped
                                                          .map(
                                                              (tid) =>
                                                                  trackMetaList.find((tm: any) => tm.track_id === tid)?.code ||
                                                                  tid,
                                                          )
                                                          .join(', ');
                                            return (
                                                <tr key={c.code} className="hover:bg-[var(--surface-soft)]">
                                                    <td className="px-4 py-3 font-mono font-bold text-[var(--foreground)]">{c.code}</td>
                                                    <td className="px-4 py-3">
                                                        <div className="text-[var(--foreground)]">{c.label}</div>
                                                        {c.partner_name && (
                                                            <div className="text-[11px] text-[var(--success)]">
                                                                {c.partner_name}
                                                                {c.partner_signatory ? ` · ${c.partner_signatory}` : ''}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="px-4 py-3 font-semibold text-[var(--text-secondary)]">
                                                        {scopedLabel}
                                                    </td>
                                                    <td className="px-4 py-3 text-[var(--text-secondary)]">
                                                        {c.used_count} / {c.max_uses > 0 ? c.max_uses : '∞'}
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        <span
                                                            className={`rounded-full px-2.5 py-0.5 font-bold ${
                                                                c.active
                                                                    ? 'bg-emerald-500/20 text-[var(--success)]'
                                                                    : 'bg-[var(--surface-soft)] text-[var(--text-muted)]'
                                                            }`}
                                                        >
                                                            {c.active ? 'Actif' : 'Inactif'}
                                                        </span>
                                                    </td>
                                                    <td className="px-4 py-3 text-right">
                                                        <button
                                                            disabled={busyCode === c.code}
                                                            onClick={() => void handleToggleCode(c)}
                                                            className="rounded-lg bg-[var(--surface-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--foreground)] hover:opacity-80"
                                                        >
                                                            {c.active ? 'Désactiver' : 'Réactiver'}
                                                        </button>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* ================= SOUS-ONGLET 2 : ÉDITEUR PROGRAMME & LEÇONS ================= */}
            {subTab === 'curriculum' && <AdminAcademyCurriculumEditor onCurriculumSaved={loadSummary} />}
        </div>
    );
}
