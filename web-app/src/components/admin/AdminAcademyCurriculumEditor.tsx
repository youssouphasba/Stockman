'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    AlertTriangle,
    ArrowDown,
    ArrowUp,
    BookOpen,
    CheckCircle2,
    Eye,
    EyeOff,
    FileQuestion,
    Layers,
    Plus,
    RefreshCw,
    RotateCcw,
    Save,
    Search,
    Settings2,
    Trash2,
} from 'lucide-react';
import { academy } from '@/services/api';

type EditorMode = 'modules' | 'exam' | 'track';
type ModuleSubTab = 'details' | 'lessons' | 'quiz';

type CalculatorMeta = {
    id: string;
    label: string;
};

type MissionMeta = {
    mission_id: string;
    label: string;
    level: number;
    default_target: number;
    default_unit_label: string;
    default_app_hint: string;
};

const STEP_KIND_OPTIONS = [
    { value: 'story', label: 'Situation réelle (story)' },
    { value: 'explain', label: 'Explication & méthode (explain)' },
    { value: 'calculator', label: 'Simulateur interactif (calculator)' },
    { value: 'check', label: 'Mini-exercice intégré (check)' },
    { value: 'practice', label: 'Action dans Stockman (practice)' },
];

const DEFAULT_BADGE_BY_KIND: Record<string, string> = {
    story: 'Situation réelle',
    explain: 'Méthode simple',
    calculator: 'Simulateur interactif',
    check: 'À vous de jouer',
    practice: 'Dans Stockman',
};

function makeId(prefix: string): string {
    return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

function deepClone<T>(obj: T): T {
    return JSON.parse(JSON.stringify(obj));
}

function linesToArray(text: string): string[] {
    return text.split('\n');
}

function arrayToLines(arr?: string[] | null): string {
    return Array.isArray(arr) ? arr.join('\n') : '';
}

function moveItem<T>(items: T[], index: number, direction: -1 | 1): T[] {
    const target = index + direction;
    if (target < 0 || target >= items.length) return items;
    const next = [...items];
    const [removed] = next.splice(index, 1);
    next.splice(target, 0, removed);
    return next;
}

interface Props {
    onCurriculumSaved?: () => Promise<void> | void;
}

export default function AdminAcademyCurriculumEditor({ onCurriculumSaved }: Props) {
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const [tracks, setTracks] = useState<any[]>([]);
    const [calculators, setCalculators] = useState<CalculatorMeta[]>([]);
    const [missionsCatalog, setMissionsCatalog] = useState<MissionMeta[]>([]);

    const [selectedTrackId, setSelectedTrackId] = useState<string>('fondamentaux_commerce');
    const [draftTrack, setDraftTrack] = useState<any | null>(null);
    const [dirty, setDirty] = useState(false);

    const [editorMode, setEditorMode] = useState<EditorMode>('modules');
    const [selectedModuleIdx, setSelectedModuleIdx] = useState(0);
    const [moduleSubTab, setModuleSubTab] = useState<ModuleSubTab>('details');
    const [selectedLessonIdx, setSelectedLessonIdx] = useState(0);

    const [examModuleFilter, setExamModuleFilter] = useState<string>('all');
    const [examSearch, setExamSearch] = useState('');

    const inputClass =
        'mt-1 w-full rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--foreground)] focus:border-emerald-500 focus:outline-none';
    const smallInputClass =
        'w-full rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] px-3 py-2 text-xs text-[var(--foreground)] focus:border-emerald-500 focus:outline-none';

    const loadCurriculum = useCallback(async (preferredTrackId?: string) => {
        setLoading(true);
        setError(null);
        try {
            const res = await academy.adminGetCurriculum();
            const fetchedTracks = Array.isArray(res?.tracks) ? res.tracks : [];
            setTracks(fetchedTracks);
            setCalculators(Array.isArray(res?.calculators) ? res.calculators : []);
            setMissionsCatalog(Array.isArray(res?.missions) ? res.missions : []);

            const targetId = preferredTrackId || selectedTrackId;
            const found = fetchedTracks.find((t: any) => t.track_id === targetId) || fetchedTracks[0] || null;
            if (found) {
                setSelectedTrackId(found.track_id);
                setDraftTrack(deepClone(found));
                setDirty(false);
                setSelectedModuleIdx(0);
                setSelectedLessonIdx(0);
            }
        } catch (err: any) {
            setError(err?.message || 'Impossible de charger le programme Stockman Academy.');
        } finally {
            setLoading(false);
        }
    }, [selectedTrackId]);

    useEffect(() => {
        void loadCurriculum();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    function handleSelectTrack(nextTrackId: string) {
        if (nextTrackId === selectedTrackId) return;
        if (
            dirty &&
            !window.confirm(
                'Vous avez des modifications non enregistrées sur ce niveau. Changer de niveau sans enregistrer ?',
            )
        ) {
            return;
        }
        const found = tracks.find((t) => t.track_id === nextTrackId);
        if (!found) return;
        setSelectedTrackId(nextTrackId);
        setDraftTrack(deepClone(found));
        setDirty(false);
        setSelectedModuleIdx(0);
        setSelectedLessonIdx(0);
        setExamModuleFilter('all');
        setNotice(null);
        setError(null);
    }

    function updateDraft(updater: (prev: any) => any) {
        setDraftTrack((prev: any) => (prev ? updater(prev) : prev));
        setDirty(true);
        setNotice(null);
    }

    async function handleSave() {
        if (!draftTrack) return;
        setSaving(true);
        setError(null);
        setNotice(null);
        try {
            const saved = await academy.adminSaveCurriculum(draftTrack.track_id, draftTrack);
            setTracks((prev) => prev.map((t) => (t.track_id === saved.track_id ? saved : t)));
            setDraftTrack(deepClone(saved));
            setDirty(false);
            setNotice(
                `Programme « ${saved.code} — ${saved.title} » enregistré et publié en direct.`,
            );
            if (onCurriculumSaved) {
                await onCurriculumSaved();
            }
        } catch (err: any) {
            setError(err?.message || "Erreur lors de l'enregistrement du programme.");
        } finally {
            setSaving(false);
        }
    }

    async function handleReset() {
        if (!draftTrack) return;
        if (
            !window.confirm(
                `Restaurer le programme d'origine du niveau ${draftTrack.code} ? Toutes les personnalisations enregistrées sur ce niveau seront supprimées.`,
            )
        ) {
            return;
        }
        setSaving(true);
        setError(null);
        setNotice(null);
        try {
            const restored = await academy.adminResetCurriculum(draftTrack.track_id);
            setTracks((prev) => prev.map((t) => (t.track_id === restored.track_id ? restored : t)));
            setDraftTrack(deepClone(restored));
            setDirty(false);
            setSelectedModuleIdx(0);
            setSelectedLessonIdx(0);
            setNotice(`Le programme « ${restored.code} » a été restauré à sa version d'origine.`);
            if (onCurriculumSaved) {
                await onCurriculumSaved();
            }
        } catch (err: any) {
            setError(err?.message || 'Impossible de restaurer le programme par défaut.');
        } finally {
            setSaving(false);
        }
    }

    const modules: any[] = draftTrack?.modules || [];
    const safeModuleIdx = Math.min(selectedModuleIdx, Math.max(0, modules.length - 1));
    const currentModule = modules[safeModuleIdx] || null;

    const lessons: any[] = currentModule?.lessons || [];
    const safeLessonIdx = Math.min(selectedLessonIdx, Math.max(0, lessons.length - 1));
    const currentLesson = lessons[safeLessonIdx] || null;

    function updateModule(index: number, updater: (mod: any) => any) {
        updateDraft((prev) => {
            const nextMods = [...(prev.modules || [])];
            if (!nextMods[index]) return prev;
            nextMods[index] = updater({ ...nextMods[index] });
            return { ...prev, modules: nextMods };
        });
    }

    function handleAddModule() {
        const orderNum = modules.length + 1;
        const newModId = makeId(`${(draftTrack?.code || 'n1').toLowerCase()}_mod`);
        const firstMission = missionsCatalog[0] || {
            mission_id: 'none',
            label: 'Aucune mission pratique obligatoire',
            default_target: 1,
            default_unit_label: 'étape validée',
            default_app_hint: "Aucune action requise dans l'application.",
        };
        const newLessonId = makeId(`${newModId}_l1`);
        const newModule = {
            module_id: newModId,
            order: orderNum,
            title: `Nouveau module ${orderNum}`,
            short_title: `Module ${orderNum}`,
            summary: 'Description courte de ce module.',
            estimated_minutes: 30,
            hidden: false,
            mission: {
                mission_id: firstMission.mission_id,
                title: firstMission.label,
                description: firstMission.default_app_hint,
                target: firstMission.default_target || 1,
                unit_label: firstMission.default_unit_label || 'étape validée',
                app_hint: firstMission.default_app_hint,
            },
            lessons: [
                {
                    lesson_id: newLessonId,
                    order: 1,
                    title: 'Première leçon',
                    duration_minutes: 5,
                    summary: 'Résumé de la leçon.',
                    objectives: ['Comprendre le point clé du module'],
                    video_url: null,
                    hidden: false,
                    steps: [
                        {
                            step_id: `${newLessonId}_s1`,
                            kind: 'explain',
                            badge: 'Méthode simple',
                            title: 'Idée principale',
                            paragraphs: ['Expliquez ici l’essentiel avec un exemple concret de boutique.'],
                            bullets: [],
                            highlight: '',
                            memo: [],
                        },
                    ],
                },
            ],
            quiz: [],
        };
        updateDraft((prev) => ({
            ...prev,
            modules: [...(prev.modules || []), newModule],
        }));
        setSelectedModuleIdx(modules.length);
        setSelectedLessonIdx(0);
        setModuleSubTab('details');
    }

    function handleDeleteModule(index: number) {
        const mod = modules[index];
        if (!mod) return;
        const visibleCount = modules.filter((m) => !m.hidden).length;
        if (!mod.hidden && visibleCount <= 1) {
            setError('Vous devez conserver au moins un module visible dans ce parcours.');
            return;
        }
        if (!window.confirm(`Supprimer définitivement le module « ${mod.title} » et ses leçons ?`)) {
            return;
        }
        updateDraft((prev) => {
            const remaining = (prev.modules || []).filter((_: any, i: number) => i !== index);
            const remainingExam = (prev.exam_bank || []).filter((q: any) => q.module_id !== mod.module_id);
            return { ...prev, modules: remaining, exam_bank: remainingExam };
        });
        setSelectedModuleIdx((prevIdx) => Math.max(0, Math.min(prevIdx, modules.length - 2)));
        setSelectedLessonIdx(0);
    }

    function handleToggleModuleHidden(index: number) {
        const mod = modules[index];
        if (!mod) return;
        const visibleCount = modules.filter((m) => !m.hidden).length;
        if (!mod.hidden && visibleCount <= 1) {
            setError('Au moins un module doit rester visible pour les apprenants.');
            return;
        }
        updateModule(index, (m) => ({ ...m, hidden: !m.hidden }));
    }

    function handleMoveModule(index: number, dir: -1 | 1) {
        const nextIdx = index + dir;
        if (nextIdx < 0 || nextIdx >= modules.length) return;
        updateDraft((prev) => ({
            ...prev,
            modules: moveItem(prev.modules || [], index, dir),
        }));
        if (safeModuleIdx === index) setSelectedModuleIdx(nextIdx);
        else if (safeModuleIdx === nextIdx) setSelectedModuleIdx(index);
    }

    function handleAddLesson() {
        if (!currentModule) return;
        const orderNum = lessons.length + 1;
        const lid = makeId(`${currentModule.module_id}_l${orderNum}`);
        const newLesson = {
            lesson_id: lid,
            order: orderNum,
            title: `Nouvelle leçon ${orderNum}`,
            duration_minutes: 5,
            summary: 'Ce que le commerçant saura faire après cette leçon.',
            objectives: ['Objectif pratique 1'],
            video_url: null,
            hidden: false,
            steps: [
                {
                    step_id: `${lid}_s1`,
                    kind: 'explain',
                    badge: 'Méthode simple',
                    title: 'À savoir absolument',
                    paragraphs: ['Rédigez le contenu clair et concret de cette étape.'],
                    bullets: [],
                    highlight: '',
                    memo: [],
                },
            ],
        };
        updateModule(safeModuleIdx, (m) => ({
            ...m,
            lessons: [...(m.lessons || []), newLesson],
        }));
        setSelectedLessonIdx(lessons.length);
    }

    function handleDeleteLesson(lessonIdx: number) {
        const lesson = lessons[lessonIdx];
        if (!lesson) return;
        if (!window.confirm(`Supprimer la leçon « ${lesson.title} » ?`)) return;
        updateModule(safeModuleIdx, (m) => ({
            ...m,
            lessons: (m.lessons || []).filter((_: any, i: number) => i !== lessonIdx),
        }));
        setSelectedLessonIdx((prev) => Math.max(0, Math.min(prev, lessons.length - 2)));
    }

    function updateLesson(lessonIdx: number, updater: (lesson: any) => any) {
        updateModule(safeModuleIdx, (m) => {
            const nextLessons = [...(m.lessons || [])];
            if (!nextLessons[lessonIdx]) return m;
            nextLessons[lessonIdx] = updater({ ...nextLessons[lessonIdx] });
            return { ...m, lessons: nextLessons };
        });
    }

    function handleAddStep() {
        if (!currentLesson) return;
        const steps = currentLesson.steps || [];
        const sid = makeId(`${currentLesson.lesson_id}_s${steps.length + 1}`);
        const newStep = {
            step_id: sid,
            kind: 'explain',
            badge: 'Méthode simple',
            title: `Étape ${steps.length + 1}`,
            paragraphs: ['Contenu de cette étape.'],
            bullets: [],
            highlight: '',
            memo: [],
        };
        updateLesson(safeLessonIdx, (l) => ({
            ...l,
            steps: [...(l.steps || []), newStep],
        }));
    }

    function handleChangeStepKind(stepIdx: number, nextKind: string) {
        updateLesson(safeLessonIdx, (l) => {
            const nextSteps = [...(l.steps || [])];
            const prev = nextSteps[stepIdx];
            if (!prev) return l;
            const updated: any = {
                ...prev,
                kind: nextKind,
                badge: prev.badge || DEFAULT_BADGE_BY_KIND[nextKind] || 'Étape',
            };
            if (nextKind === 'calculator') {
                updated.calculator_type = updated.calculator_type || calculators[0]?.id || 'margin_discount';
                updated.intro = updated.intro || 'Testez vos propres chiffres ci-dessous.';
            }
            if (nextKind === 'check') {
                updated.prompt = updated.prompt || 'Votre question rapide pour vérifier la compréhension :';
                updated.options =
                    Array.isArray(updated.options) && updated.options.length >= 2
                        ? updated.options
                        : ['Réponse A', 'Réponse B'];
                updated.correct_index =
                    typeof updated.correct_index === 'number' && updated.correct_index < updated.options.length
                        ? updated.correct_index
                        : 0;
                updated.feedback_correct = updated.feedback_correct || 'Exact !';
                updated.feedback_wrong = updated.feedback_wrong || 'Vérifiez bien ce point.';
            }
            nextSteps[stepIdx] = updated;
            return { ...l, steps: nextSteps };
        });
    }

    function handleAddQuizQuestion() {
        if (!currentModule) return;
        const newQuestion = {
            question_id: makeId(`qz_${currentModule.module_id}`),
            module_id: currentModule.module_id,
            prompt: 'Nouvelle question du module ?',
            options: ['Option A', 'Option B', 'Option C'],
            correct_index: 0,
            explanation: 'Explication courte de la bonne réponse.',
        };
        updateModule(safeModuleIdx, (m) => ({
            ...m,
            quiz: [...(m.quiz || []), newQuestion],
        }));
    }

    function handleAddExamQuestion() {
        if (!modules.length) return;
        const targetModId =
            examModuleFilter !== 'all' ? examModuleFilter : currentModule?.module_id || modules[0].module_id;
        const newEq = {
            question_id: makeId(`ex_${targetModId}`),
            module_id: targetModId,
            prompt: 'Nouvelle question d’examen final ?',
            options: ['Réponse A', 'Réponse B', 'Réponse C', 'Réponse D'],
            correct_index: 0,
            explanation: 'Justification pédagogique affichée lors de la correction.',
        };
        updateDraft((prev) => ({
            ...prev,
            exam_bank: [newEq, ...(prev.exam_bank || [])],
        }));
    }

    const examBank: any[] = draftTrack?.exam_bank || [];
    const filteredExamQuestions = useMemo(() => {
        const q = examSearch.trim().toLowerCase();
        return examBank
            .map((item, idx) => ({ item, idx }))
            .filter(({ item }) => {
                if (examModuleFilter !== 'all' && item.module_id !== examModuleFilter) return false;
                if (!q) return true;
                return (
                    String(item.prompt || '').toLowerCase().includes(q) ||
                    String(item.explanation || '').toLowerCase().includes(q)
                );
            });
    }, [examBank, examModuleFilter, examSearch]);

    if (loading) {
        return (
            <div className="glass-card flex items-center justify-center gap-3 p-10 text-sm text-[var(--text-secondary)]">
                <RefreshCw size={18} className="animate-spin text-emerald-500" />
                Chargement de l’éditeur de programme…
            </div>
        );
    }

    if (!draftTrack) {
        return (
            <div className="glass-card p-6 text-sm text-[var(--danger)]">
                Aucun parcours trouvé.
            </div>
        );
    }

    return (
        <div className="space-y-5">
            {/* Barre de sélection du niveau + actions Enregistrer / Réinitialiser */}
            <div className="glass-card flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="flex flex-wrap items-center gap-2">
                    {tracks.map((t) => {
                        const active = t.track_id === draftTrack.track_id;
                        return (
                            <button
                                key={t.track_id}
                                onClick={() => handleSelectTrack(t.track_id)}
                                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                                    active
                                        ? 'border-emerald-500 bg-emerald-500 text-slate-950'
                                        : 'border-[var(--glass-border)] bg-[var(--surface-soft)] text-[var(--foreground)] hover:border-emerald-500/40'
                                }`}
                            >
                                <span>{t.code}</span>
                                <span className="hidden sm:inline">· {t.title.slice(0, 26)}{t.title.length > 26 ? '…' : ''}</span>
                                {t.customized && (
                                    <span
                                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                                            active ? 'bg-slate-950/20 text-slate-950' : 'bg-amber-500/20 text-[var(--warning)]'
                                        }`}
                                    >
                                        Personnalisé
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {dirty && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-3 py-1 text-[11px] font-bold text-[var(--warning)]">
                            <AlertTriangle size={12} />
                            Modifications non enregistrées
                        </span>
                    )}
                    <button
                        disabled={saving || (!draftTrack.customized && !dirty)}
                        onClick={() => void handleReset()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] px-3 py-2 text-xs font-semibold text-[var(--foreground)] hover:bg-rose-500/10 disabled:opacity-40"
                    >
                        <RotateCcw size={13} />
                        Réinitialiser par défaut
                    </button>
                    <button
                        disabled={saving}
                        onClick={() => void handleSave()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                    >
                        <Save size={14} />
                        {saving ? 'Enregistrement…' : 'Enregistrer les modifications'}
                    </button>
                </div>
            </div>

            {error && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-medium text-[var(--danger)]">
                    {error}
                </div>
            )}
            {notice && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-[var(--success)]">
                    <CheckCircle2 size={15} />
                    {notice}
                </div>
            )}

            {/* Modes d'édition du parcours sélectionné */}
            <div className="flex flex-wrap gap-2">
                {[
                    { id: 'modules' as EditorMode, label: `Modules & Leçons (${modules.length})`, icon: Layers },
                    { id: 'exam' as EditorMode, label: `Banque d'examen (${examBank.length})`, icon: FileQuestion },
                    { id: 'track' as EditorMode, label: 'Infos du parcours', icon: Settings2 },
                ].map((m) => {
                    const Icon = m.icon;
                    const active = editorMode === m.id;
                    return (
                        <button
                            key={m.id}
                            onClick={() => setEditorMode(m.id)}
                            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                                active
                                    ? 'bg-emerald-500/20 text-[var(--success)] ring-1 ring-emerald-500/40'
                                    : 'bg-[var(--surface-soft)] text-[var(--text-secondary)] hover:text-[var(--foreground)]'
                            }`}
                        >
                            <Icon size={14} />
                            {m.label}
                        </button>
                    );
                })}
            </div>

            {/* ================= MODE 1 : MODULES & LEÇONS ================= */}
            {editorMode === 'modules' && (
                <div className="grid gap-5 lg:grid-cols-12">
                    {/* Colonne gauche : liste des modules */}
                    <div className="glass-card space-y-3 p-4 lg:col-span-4">
                        <div className="flex items-center justify-between">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                                Modules du niveau {draftTrack.code}
                            </h3>
                            <button
                                onClick={handleAddModule}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-emerald-400"
                            >
                                <Plus size={13} />
                                Ajouter
                            </button>
                        </div>

                        <div className="space-y-2">
                            {modules.map((mod, idx) => {
                                const selected = idx === safeModuleIdx;
                                const visibleLessonsCount = (mod.lessons || []).filter((l: any) => !l.hidden).length;
                                return (
                                    <div
                                        key={mod.module_id || idx}
                                        className={`rounded-xl border p-3 transition ${
                                            selected
                                                ? 'border-emerald-500 bg-emerald-500/10'
                                                : 'border-[var(--glass-border)] bg-[var(--surface-soft)]'
                                        } ${mod.hidden ? 'opacity-60' : ''}`}
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <button
                                                onClick={() => {
                                                    setSelectedModuleIdx(idx);
                                                    setSelectedLessonIdx(0);
                                                }}
                                                className="flex-1 text-left"
                                            >
                                                <div className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--success)]">
                                                    <span>Module {idx + 1}</span>
                                                    {mod.hidden && (
                                                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-[var(--warning)]">
                                                            Masqué
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="mt-0.5 text-xs font-bold text-[var(--foreground)]">
                                                    {mod.title}
                                                </div>
                                                <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                                                    {visibleLessonsCount} leçon(s) · {(mod.quiz || []).length} quiz
                                                </div>
                                            </button>
                                            <div className="flex flex-col gap-1">
                                                <button
                                                    title="Monter"
                                                    disabled={idx === 0}
                                                    onClick={() => handleMoveModule(idx, -1)}
                                                    className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface)] disabled:opacity-30"
                                                >
                                                    <ArrowUp size={12} />
                                                </button>
                                                <button
                                                    title="Descendre"
                                                    disabled={idx === modules.length - 1}
                                                    onClick={() => handleMoveModule(idx, 1)}
                                                    className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface)] disabled:opacity-30"
                                                >
                                                    <ArrowDown size={12} />
                                                </button>
                                            </div>
                                        </div>
                                        <div className="mt-2 flex items-center justify-end gap-2 border-t border-[var(--glass-border)] pt-2">
                                            <button
                                                onClick={() => handleToggleModuleHidden(idx)}
                                                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface)]"
                                            >
                                                {mod.hidden ? <Eye size={12} /> : <EyeOff size={12} />}
                                                {mod.hidden ? 'Afficher' : 'Masquer'}
                                            </button>
                                            <button
                                                onClick={() => handleDeleteModule(idx)}
                                                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[var(--danger)] hover:bg-rose-500/10"
                                            >
                                                <Trash2 size={12} />
                                                Supprimer
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Colonne droite : édition du module actif */}
                    <div className="glass-card space-y-5 p-5 lg:col-span-8">
                        {currentModule ? (
                            <>
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--glass-border)] pb-3">
                                    <div>
                                        <div className="text-[11px] font-bold uppercase text-[var(--success)]">
                                            Édition · Module {safeModuleIdx + 1} ({currentModule.module_id})
                                        </div>
                                        <h3 className="text-base font-extrabold text-[var(--foreground)]">
                                            {currentModule.title}
                                        </h3>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {[
                                            { id: 'details' as ModuleSubTab, label: 'Module & Mission' },
                                            { id: 'lessons' as ModuleSubTab, label: `Leçons (${lessons.length})` },
                                            { id: 'quiz' as ModuleSubTab, label: `Quiz (${(currentModule.quiz || []).length})` },
                                        ].map((st) => (
                                            <button
                                                key={st.id}
                                                onClick={() => setModuleSubTab(st.id)}
                                                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                                                    moduleSubTab === st.id
                                                        ? 'bg-emerald-500 text-slate-950'
                                                        : 'bg-[var(--surface-soft)] text-[var(--text-secondary)] hover:text-[var(--foreground)]'
                                                }`}
                                            >
                                                {st.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {/* Sous-onglet Module & Mission */}
                                {moduleSubTab === 'details' && (
                                    <div className="space-y-4">
                                        <div className="grid gap-4 sm:grid-cols-2">
                                            <div>
                                                <label className="text-xs font-bold text-[var(--text-secondary)]">
                                                    Titre du module
                                                </label>
                                                <input
                                                    type="text"
                                                    value={currentModule.title || ''}
                                                    onChange={(e) => updateModule(safeModuleIdx, (m) => ({ ...m, title: e.target.value }))}
                                                    className={inputClass}
                                                />
                                            </div>
                                            <div>
                                                <label className="text-xs font-bold text-[var(--text-secondary)]">
                                                    Titre court (menu & certificat)
                                                </label>
                                                <input
                                                    type="text"
                                                    value={currentModule.short_title || ''}
                                                    onChange={(e) =>
                                                        updateModule(safeModuleIdx, (m) => ({ ...m, short_title: e.target.value }))
                                                    }
                                                    className={inputClass}
                                                />
                                            </div>
                                        </div>

                                        <div className="grid gap-4 sm:grid-cols-3">
                                            <div className="sm:col-span-2">
                                                <label className="text-xs font-bold text-[var(--text-secondary)]">Résumé</label>
                                                <textarea
                                                    rows={2}
                                                    value={currentModule.summary || ''}
                                                    onChange={(e) =>
                                                        updateModule(safeModuleIdx, (m) => ({ ...m, summary: e.target.value }))
                                                    }
                                                    className={inputClass}
                                                />
                                            </div>
                                            <div>
                                                <label className="text-xs font-bold text-[var(--text-secondary)]">
                                                    Durée estimée (min)
                                                </label>
                                                <input
                                                    type="number"
                                                    min={5}
                                                    max={600}
                                                    value={currentModule.estimated_minutes || 30}
                                                    onChange={(e) =>
                                                        updateModule(safeModuleIdx, (m) => ({
                                                            ...m,
                                                            estimated_minutes: Number(e.target.value) || 30,
                                                        }))
                                                    }
                                                    className={inputClass}
                                                />
                                            </div>
                                        </div>

                                        <div className="space-y-3 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-4">
                                            <div className="text-xs font-bold uppercase tracking-wider text-[var(--success)]">
                                                Mission pratique Stockman liée au module
                                            </div>
                                            <div>
                                                <label className="text-xs font-bold text-[var(--text-secondary)]">
                                                    Règle de validation en base de données
                                                </label>
                                                <select
                                                    value={currentModule.mission?.mission_id || 'none'}
                                                    onChange={(e) => {
                                                        const mid = e.target.value;
                                                        const meta = missionsCatalog.find((x) => x.mission_id === mid);
                                                        updateModule(safeModuleIdx, (m) => ({
                                                            ...m,
                                                            mission: {
                                                                ...(m.mission || {}),
                                                                mission_id: mid,
                                                                title: meta?.label || m.mission?.title || '',
                                                                description: meta?.default_app_hint || m.mission?.description || '',
                                                                target: meta?.default_target ?? m.mission?.target ?? 1,
                                                                unit_label: meta?.default_unit_label || m.mission?.unit_label || '',
                                                                app_hint: meta?.default_app_hint || m.mission?.app_hint || '',
                                                            },
                                                        }));
                                                    }}
                                                    className={inputClass}
                                                >
                                                    {missionsCatalog.map((m) => (
                                                        <option key={m.mission_id} value={m.mission_id}>
                                                            {m.label}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                            <div className="grid gap-3 sm:grid-cols-2">
                                                <div>
                                                    <label className="text-xs font-bold text-[var(--text-secondary)]">
                                                        Intitulé affiché de la mission
                                                    </label>
                                                    <input
                                                        type="text"
                                                        value={currentModule.mission?.title || ''}
                                                        onChange={(e) =>
                                                            updateModule(safeModuleIdx, (m) => ({
                                                                ...m,
                                                                mission: { ...(m.mission || {}), title: e.target.value },
                                                            }))
                                                        }
                                                        className={inputClass}
                                                    />
                                                </div>
                                                <div>
                                                    <label className="text-xs font-bold text-[var(--text-secondary)]">
                                                        Libellé de l&apos;unité
                                                    </label>
                                                    <input
                                                        type="text"
                                                        value={currentModule.mission?.unit_label || ''}
                                                        onChange={(e) =>
                                                            updateModule(safeModuleIdx, (m) => ({
                                                                ...m,
                                                                mission: { ...(m.mission || {}), unit_label: e.target.value },
                                                            }))
                                                        }
                                                        className={inputClass}
                                                    />
                                                </div>
                                            </div>
                                            <div>
                                                <label className="text-xs font-bold text-[var(--text-secondary)]">
                                                    Description / conseil Stockman
                                                </label>
                                                <textarea
                                                    rows={2}
                                                    value={currentModule.mission?.description || ''}
                                                    onChange={(e) =>
                                                        updateModule(safeModuleIdx, (m) => ({
                                                            ...m,
                                                            mission: { ...(m.mission || {}), description: e.target.value },
                                                        }))
                                                    }
                                                    className={inputClass}
                                                />
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* Sous-onglet Leçons */}
                                {moduleSubTab === 'lessons' && (
                                    <div className="space-y-4">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex flex-wrap gap-2">
                                                {lessons.map((l, lIdx) => (
                                                    <button
                                                        key={l.lesson_id || lIdx}
                                                        onClick={() => setSelectedLessonIdx(lIdx)}
                                                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                                                            lIdx === safeLessonIdx
                                                                ? 'border-emerald-500 bg-emerald-500/20 text-[var(--success)]'
                                                                : 'border-[var(--glass-border)] bg-[var(--surface-soft)] text-[var(--text-secondary)]'
                                                        } ${l.hidden ? 'opacity-50' : ''}`}
                                                    >
                                                        <span>L{lIdx + 1}</span>
                                                        <span className="max-w-[140px] truncate">{l.title}</span>
                                                        {l.hidden && <EyeOff size={11} />}
                                                    </button>
                                                ))}
                                            </div>
                                            <button
                                                onClick={handleAddLesson}
                                                className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                                            >
                                                <Plus size={13} />
                                                Ajouter une leçon
                                            </button>
                                        </div>

                                        {currentLesson ? (
                                            <div className="space-y-4 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-4">
                                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--glass-border)] pb-3">
                                                    <div className="text-xs font-bold text-[var(--foreground)]">
                                                        Leçon {safeLessonIdx + 1} ·{' '}
                                                        <span className="text-[var(--text-muted)]">{currentLesson.lesson_id}</span>
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <button
                                                            disabled={safeLessonIdx === 0}
                                                            onClick={() => {
                                                                updateModule(safeModuleIdx, (m) => ({
                                                                    ...m,
                                                                    lessons: moveItem(m.lessons || [], safeLessonIdx, -1),
                                                                }));
                                                                setSelectedLessonIdx((i) => Math.max(0, i - 1));
                                                            }}
                                                            className="rounded-lg border border-[var(--glass-border)] px-2 py-1 text-[11px] font-semibold text-[var(--foreground)] disabled:opacity-30"
                                                        >
                                                            <ArrowUp size={12} />
                                                        </button>
                                                        <button
                                                            disabled={safeLessonIdx >= lessons.length - 1}
                                                            onClick={() => {
                                                                updateModule(safeModuleIdx, (m) => ({
                                                                    ...m,
                                                                    lessons: moveItem(m.lessons || [], safeLessonIdx, 1),
                                                                }));
                                                                setSelectedLessonIdx((i) => Math.min(lessons.length - 1, i + 1));
                                                            }}
                                                            className="rounded-lg border border-[var(--glass-border)] px-2 py-1 text-[11px] font-semibold text-[var(--foreground)] disabled:opacity-30"
                                                        >
                                                            <ArrowDown size={12} />
                                                        </button>
                                                        <button
                                                            onClick={() =>
                                                                updateLesson(safeLessonIdx, (l) => ({ ...l, hidden: !l.hidden }))
                                                            }
                                                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--glass-border)] px-2.5 py-1 text-[11px] font-semibold text-[var(--foreground)]"
                                                        >
                                                            {currentLesson.hidden ? <Eye size={12} /> : <EyeOff size={12} />}
                                                            {currentLesson.hidden ? 'Afficher' : 'Masquer'}
                                                        </button>
                                                        <button
                                                            onClick={() => handleDeleteLesson(safeLessonIdx)}
                                                            className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-[var(--danger)]"
                                                        >
                                                            <Trash2 size={12} />
                                                            Supprimer
                                                        </button>
                                                    </div>
                                                </div>

                                                <div className="grid gap-3 sm:grid-cols-3">
                                                    <div className="sm:col-span-2">
                                                        <label className="text-xs font-bold text-[var(--text-secondary)]">
                                                            Titre de la leçon
                                                        </label>
                                                        <input
                                                            type="text"
                                                            value={currentLesson.title || ''}
                                                            onChange={(e) =>
                                                                updateLesson(safeLessonIdx, (l) => ({ ...l, title: e.target.value }))
                                                            }
                                                            className={inputClass}
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="text-xs font-bold text-[var(--text-secondary)]">
                                                            Durée (min)
                                                        </label>
                                                        <input
                                                            type="number"
                                                            min={1}
                                                            max={180}
                                                            value={currentLesson.duration_minutes || 5}
                                                            onChange={(e) =>
                                                                updateLesson(safeLessonIdx, (l) => ({
                                                                    ...l,
                                                                    duration_minutes: Number(e.target.value) || 5,
                                                                }))
                                                            }
                                                            className={inputClass}
                                                        />
                                                    </div>
                                                </div>

                                                <div>
                                                    <label className="text-xs font-bold text-[var(--text-secondary)]">
                                                        Résumé de la leçon
                                                    </label>
                                                    <textarea
                                                        rows={2}
                                                        value={currentLesson.summary || ''}
                                                        onChange={(e) =>
                                                            updateLesson(safeLessonIdx, (l) => ({ ...l, summary: e.target.value }))
                                                        }
                                                        className={inputClass}
                                                    />
                                                </div>

                                                <div className="grid gap-3 sm:grid-cols-2">
                                                    <div>
                                                        <label className="text-xs font-bold text-[var(--text-secondary)]">
                                                            Objectifs (1 par ligne)
                                                        </label>
                                                        <textarea
                                                            rows={3}
                                                            value={arrayToLines(currentLesson.objectives)}
                                                            onChange={(e) =>
                                                                updateLesson(safeLessonIdx, (l) => ({
                                                                    ...l,
                                                                    objectives: linesToArray(e.target.value),
                                                                }))
                                                            }
                                                            className={inputClass}
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="text-xs font-bold text-[var(--text-secondary)]">
                                                            URL vidéo optionnelle
                                                        </label>
                                                        <input
                                                            type="text"
                                                            value={currentLesson.video_url || ''}
                                                            onChange={(e) =>
                                                                updateLesson(safeLessonIdx, (l) => ({
                                                                    ...l,
                                                                    video_url: e.target.value || null,
                                                                }))
                                                            }
                                                            placeholder="https://..."
                                                            className={inputClass}
                                                        />
                                                    </div>
                                                </div>

                                                {/* Éditeur des cartes / étapes de la leçon */}
                                                <div className="space-y-3 pt-2">
                                                    <div className="flex items-center justify-between">
                                                        <div className="text-xs font-bold uppercase tracking-wider text-[var(--success)]">
                                                            Cartes / étapes interactives ({(currentLesson.steps || []).length})
                                                        </div>
                                                        <button
                                                            onClick={handleAddStep}
                                                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-[var(--success)] hover:bg-emerald-500/30"
                                                        >
                                                            <Plus size={13} />
                                                            Ajouter une étape
                                                        </button>
                                                    </div>

                                                    {(currentLesson.steps || []).map((step: any, sIdx: number) => (
                                                        <div
                                                            key={step.step_id || sIdx}
                                                            className="space-y-3 rounded-xl border border-[var(--glass-border)] bg-[var(--surface)] p-4"
                                                        >
                                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                                <span className="text-xs font-extrabold text-[var(--foreground)]">
                                                                    Étape {sIdx + 1} · {step.kind}
                                                                </span>
                                                                <div className="flex items-center gap-1">
                                                                    <button
                                                                        disabled={sIdx === 0}
                                                                        onClick={() =>
                                                                            updateLesson(safeLessonIdx, (l) => ({
                                                                                ...l,
                                                                                steps: moveItem(l.steps || [], sIdx, -1),
                                                                            }))
                                                                        }
                                                                        className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-soft)] disabled:opacity-30"
                                                                    >
                                                                        <ArrowUp size={13} />
                                                                    </button>
                                                                    <button
                                                                        disabled={sIdx >= (currentLesson.steps || []).length - 1}
                                                                        onClick={() =>
                                                                            updateLesson(safeLessonIdx, (l) => ({
                                                                                ...l,
                                                                                steps: moveItem(l.steps || [], sIdx, 1),
                                                                            }))
                                                                        }
                                                                        className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-soft)] disabled:opacity-30"
                                                                    >
                                                                        <ArrowDown size={13} />
                                                                    </button>
                                                                    <button
                                                                        onClick={() =>
                                                                            updateLesson(safeLessonIdx, (l) => ({
                                                                                ...l,
                                                                                steps: (l.steps || []).filter(
                                                                                    (_: any, idx: number) => idx !== sIdx,
                                                                                ),
                                                                            }))
                                                                        }
                                                                        className="rounded p-1 text-[var(--danger)] hover:bg-rose-500/10"
                                                                    >
                                                                        <Trash2 size={13} />
                                                                    </button>
                                                                </div>
                                                            </div>

                                                            <div className="grid gap-3 sm:grid-cols-3">
                                                                <div>
                                                                    <label className="text-[11px] font-bold text-[var(--text-muted)]">
                                                                        Type d&apos;étape
                                                                    </label>
                                                                    <select
                                                                        value={step.kind || 'explain'}
                                                                        onChange={(e) => handleChangeStepKind(sIdx, e.target.value)}
                                                                        className={smallInputClass + ' mt-1'}
                                                                    >
                                                                        {STEP_KIND_OPTIONS.map((opt) => (
                                                                            <option key={opt.value} value={opt.value}>
                                                                                {opt.label}
                                                                            </option>
                                                                        ))}
                                                                    </select>
                                                                </div>
                                                                <div>
                                                                    <label className="text-[11px] font-bold text-[var(--text-muted)]">
                                                                        Badge affiché
                                                                    </label>
                                                                    <input
                                                                        type="text"
                                                                        value={step.badge || ''}
                                                                        onChange={(e) =>
                                                                            updateLesson(safeLessonIdx, (l) => {
                                                                                const next = [...l.steps];
                                                                                next[sIdx] = { ...next[sIdx], badge: e.target.value };
                                                                                return { ...l, steps: next };
                                                                            })
                                                                        }
                                                                        className={smallInputClass + ' mt-1'}
                                                                    />
                                                                </div>
                                                                <div>
                                                                    <label className="text-[11px] font-bold text-[var(--text-muted)]">
                                                                        Titre de l&apos;étape
                                                                    </label>
                                                                    <input
                                                                        type="text"
                                                                        value={step.title || ''}
                                                                        onChange={(e) =>
                                                                            updateLesson(safeLessonIdx, (l) => {
                                                                                const next = [...l.steps];
                                                                                next[sIdx] = { ...next[sIdx], title: e.target.value };
                                                                                return { ...l, steps: next };
                                                                            })
                                                                        }
                                                                        className={smallInputClass + ' mt-1'}
                                                                    />
                                                                </div>
                                                            </div>

                                                            <div className="grid gap-3 sm:grid-cols-2">
                                                                <div>
                                                                    <label className="text-[11px] font-bold text-[var(--text-muted)]">
                                                                        Paragraphes (1 par ligne)
                                                                    </label>
                                                                    <textarea
                                                                        rows={3}
                                                                        value={arrayToLines(step.paragraphs)}
                                                                        onChange={(e) =>
                                                                            updateLesson(safeLessonIdx, (l) => {
                                                                                const next = [...l.steps];
                                                                                next[sIdx] = {
                                                                                    ...next[sIdx],
                                                                                    paragraphs: linesToArray(e.target.value),
                                                                                };
                                                                                return { ...l, steps: next };
                                                                            })
                                                                        }
                                                                        className={smallInputClass + ' mt-1'}
                                                                    />
                                                                </div>
                                                                <div>
                                                                    <label className="text-[11px] font-bold text-[var(--text-muted)]">
                                                                        Points clés / puces (1 par ligne)
                                                                    </label>
                                                                    <textarea
                                                                        rows={3}
                                                                        value={arrayToLines(step.bullets)}
                                                                        onChange={(e) =>
                                                                            updateLesson(safeLessonIdx, (l) => {
                                                                                const next = [...l.steps];
                                                                                next[sIdx] = {
                                                                                    ...next[sIdx],
                                                                                    bullets: linesToArray(e.target.value),
                                                                                };
                                                                                return { ...l, steps: next };
                                                                            })
                                                                        }
                                                                        className={smallInputClass + ' mt-1'}
                                                                    />
                                                                </div>
                                                            </div>

                                                            <div className="grid gap-3 sm:grid-cols-2">
                                                                <div>
                                                                    <label className="text-[11px] font-bold text-[var(--text-muted)]">
                                                                        Encadré à retenir (highlight optionnel)
                                                                    </label>
                                                                    <input
                                                                        type="text"
                                                                        value={step.highlight || ''}
                                                                        onChange={(e) =>
                                                                            updateLesson(safeLessonIdx, (l) => {
                                                                                const next = [...l.steps];
                                                                                next[sIdx] = { ...next[sIdx], highlight: e.target.value };
                                                                                return { ...l, steps: next };
                                                                            })
                                                                        }
                                                                        className={smallInputClass + ' mt-1'}
                                                                    />
                                                                </div>
                                                                <div>
                                                                    <label className="text-[11px] font-bold text-[var(--text-muted)]">
                                                                        Mémo fin d&apos;étape (1 point par ligne)
                                                                    </label>
                                                                    <textarea
                                                                        rows={2}
                                                                        value={arrayToLines(step.memo)}
                                                                        onChange={(e) =>
                                                                            updateLesson(safeLessonIdx, (l) => {
                                                                                const next = [...l.steps];
                                                                                next[sIdx] = {
                                                                                    ...next[sIdx],
                                                                                    memo: linesToArray(e.target.value),
                                                                                };
                                                                                return { ...l, steps: next };
                                                                            })
                                                                        }
                                                                        className={smallInputClass + ' mt-1'}
                                                                    />
                                                                </div>
                                                            </div>

                                                            {/* Comparaison À éviter / Bien mieux optionnelle */}
                                                            <details className="rounded-lg border border-[var(--glass-border)] p-2.5">
                                                                <summary className="cursor-pointer text-[11px] font-bold text-[var(--text-secondary)]">
                                                                    Tableau comparatif optionnel (À éviter / Recommandé)
                                                                </summary>
                                                                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                                                                    <div className="space-y-1.5">
                                                                        <input
                                                                            type="text"
                                                                            placeholder="Libellé À éviter"
                                                                            value={step.comparison?.bad_label || ''}
                                                                            onChange={(e) =>
                                                                                updateLesson(safeLessonIdx, (l) => {
                                                                                    const next = [...l.steps];
                                                                                    next[sIdx] = {
                                                                                        ...next[sIdx],
                                                                                        comparison: {
                                                                                            bad_label: e.target.value,
                                                                                            bad_items: next[sIdx].comparison?.bad_items || [],
                                                                                            good_label:
                                                                                                next[sIdx].comparison?.good_label || 'Recommandé',
                                                                                            good_items: next[sIdx].comparison?.good_items || [],
                                                                                        },
                                                                                    };
                                                                                    return { ...l, steps: next };
                                                                                })
                                                                            }
                                                                            className={smallInputClass}
                                                                        />
                                                                        <textarea
                                                                            rows={2}
                                                                            placeholder="Exemples à éviter (1 par ligne)"
                                                                            value={arrayToLines(step.comparison?.bad_items)}
                                                                            onChange={(e) =>
                                                                                updateLesson(safeLessonIdx, (l) => {
                                                                                    const next = [...l.steps];
                                                                                    next[sIdx] = {
                                                                                        ...next[sIdx],
                                                                                        comparison: {
                                                                                            bad_label: next[sIdx].comparison?.bad_label || 'À éviter',
                                                                                            bad_items: linesToArray(e.target.value),
                                                                                            good_label:
                                                                                                next[sIdx].comparison?.good_label || 'Recommandé',
                                                                                            good_items: next[sIdx].comparison?.good_items || [],
                                                                                        },
                                                                                    };
                                                                                    return { ...l, steps: next };
                                                                                })
                                                                            }
                                                                            className={smallInputClass}
                                                                        />
                                                                    </div>
                                                                    <div className="space-y-1.5">
                                                                        <input
                                                                            type="text"
                                                                            placeholder="Libellé Recommandé"
                                                                            value={step.comparison?.good_label || ''}
                                                                            onChange={(e) =>
                                                                                updateLesson(safeLessonIdx, (l) => {
                                                                                    const next = [...l.steps];
                                                                                    next[sIdx] = {
                                                                                        ...next[sIdx],
                                                                                        comparison: {
                                                                                            bad_label: next[sIdx].comparison?.bad_label || 'À éviter',
                                                                                            bad_items: next[sIdx].comparison?.bad_items || [],
                                                                                            good_label: e.target.value,
                                                                                            good_items: next[sIdx].comparison?.good_items || [],
                                                                                        },
                                                                                    };
                                                                                    return { ...l, steps: next };
                                                                                })
                                                                            }
                                                                            className={smallInputClass}
                                                                        />
                                                                        <textarea
                                                                            rows={2}
                                                                            placeholder="Exemples recommandés (1 par ligne)"
                                                                            value={arrayToLines(step.comparison?.good_items)}
                                                                            onChange={(e) =>
                                                                                updateLesson(safeLessonIdx, (l) => {
                                                                                    const next = [...l.steps];
                                                                                    next[sIdx] = {
                                                                                        ...next[sIdx],
                                                                                        comparison: {
                                                                                            bad_label: next[sIdx].comparison?.bad_label || 'À éviter',
                                                                                            bad_items: next[sIdx].comparison?.bad_items || [],
                                                                                            good_label:
                                                                                                next[sIdx].comparison?.good_label || 'Recommandé',
                                                                                            good_items: linesToArray(e.target.value),
                                                                                        },
                                                                                    };
                                                                                    return { ...l, steps: next };
                                                                                })
                                                                            }
                                                                            className={smallInputClass}
                                                                        />
                                                                    </div>
                                                                </div>
                                                            </details>

                                                            {/* Configuration simulateur */}
                                                            {step.kind === 'calculator' && (
                                                                <div className="grid gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 sm:grid-cols-2">
                                                                    <div>
                                                                        <label className="text-[11px] font-bold text-[var(--success)]">
                                                                            Simulateur interactif
                                                                        </label>
                                                                        <select
                                                                            value={step.calculator_type || calculators[0]?.id || ''}
                                                                            onChange={(e) =>
                                                                                updateLesson(safeLessonIdx, (l) => {
                                                                                    const next = [...l.steps];
                                                                                    next[sIdx] = {
                                                                                        ...next[sIdx],
                                                                                        calculator_type: e.target.value,
                                                                                    };
                                                                                    return { ...l, steps: next };
                                                                                })
                                                                            }
                                                                            className={smallInputClass + ' mt-1'}
                                                                        >
                                                                            {calculators.map((c) => (
                                                                                <option key={c.id} value={c.id}>
                                                                                    {c.label}
                                                                                </option>
                                                                            ))}
                                                                        </select>
                                                                    </div>
                                                                    <div>
                                                                        <label className="text-[11px] font-bold text-[var(--success)]">
                                                                            Consigne d&apos;utilisation
                                                                        </label>
                                                                        <input
                                                                            type="text"
                                                                            value={step.intro || ''}
                                                                            onChange={(e) =>
                                                                                updateLesson(safeLessonIdx, (l) => {
                                                                                    const next = [...l.steps];
                                                                                    next[sIdx] = { ...next[sIdx], intro: e.target.value };
                                                                                    return { ...l, steps: next };
                                                                                })
                                                                            }
                                                                            className={smallInputClass + ' mt-1'}
                                                                        />
                                                                    </div>
                                                                </div>
                                                            )}

                                                            {/* Configuration mini-exercice */}
                                                            {step.kind === 'check' && (
                                                                <div className="space-y-3 rounded-lg border border-sky-500/30 bg-sky-500/5 p-3">
                                                                    <div>
                                                                        <label className="text-[11px] font-bold text-[var(--foreground)]">
                                                                            Question posée à l&apos;apprenant
                                                                        </label>
                                                                        <input
                                                                            type="text"
                                                                            value={step.prompt || ''}
                                                                            onChange={(e) =>
                                                                                updateLesson(safeLessonIdx, (l) => {
                                                                                    const next = [...l.steps];
                                                                                    next[sIdx] = { ...next[sIdx], prompt: e.target.value };
                                                                                    return { ...l, steps: next };
                                                                                })
                                                                            }
                                                                            className={smallInputClass + ' mt-1'}
                                                                        />
                                                                    </div>
                                                                    <div className="space-y-1.5">
                                                                        <div className="flex items-center justify-between">
                                                                            <span className="text-[11px] font-bold text-[var(--text-secondary)]">
                                                                                Choix de réponse (cochez la bonne réponse)
                                                                            </span>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() =>
                                                                                    updateLesson(safeLessonIdx, (l) => {
                                                                                        const next = [...l.steps];
                                                                                        const opts = [...(next[sIdx].options || [])];
                                                                                        opts.push(`Option ${opts.length + 1}`);
                                                                                        next[sIdx] = { ...next[sIdx], options: opts };
                                                                                        return { ...l, steps: next };
                                                                                    })
                                                                                }
                                                                                className="text-[11px] font-bold text-[var(--success)] hover:underline"
                                                                            >
                                                                                + Ajouter un choix
                                                                            </button>
                                                                        </div>
                                                                        {(step.options || []).map((opt: string, oIdx: number) => (
                                                                            <div key={oIdx} className="flex items-center gap-2">
                                                                                <input
                                                                                    type="radio"
                                                                                    name={`step_correct_${step.step_id || sIdx}`}
                                                                                    checked={Number(step.correct_index) === oIdx}
                                                                                    onChange={() =>
                                                                                        updateLesson(safeLessonIdx, (l) => {
                                                                                            const next = [...l.steps];
                                                                                            next[sIdx] = {
                                                                                                ...next[sIdx],
                                                                                                correct_index: oIdx,
                                                                                            };
                                                                                            return { ...l, steps: next };
                                                                                        })
                                                                                    }
                                                                                    className="h-4 w-4 accent-emerald-500"
                                                                                />
                                                                                <input
                                                                                    type="text"
                                                                                    value={opt}
                                                                                    onChange={(e) =>
                                                                                        updateLesson(safeLessonIdx, (l) => {
                                                                                            const next = [...l.steps];
                                                                                            const opts = [...(next[sIdx].options || [])];
                                                                                            opts[oIdx] = e.target.value;
                                                                                            next[sIdx] = { ...next[sIdx], options: opts };
                                                                                            return { ...l, steps: next };
                                                                                        })
                                                                                    }
                                                                                    className={smallInputClass}
                                                                                />
                                                                                {(step.options || []).length > 2 && (
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() =>
                                                                                            updateLesson(safeLessonIdx, (l) => {
                                                                                                const next = [...l.steps];
                                                                                                const opts = (next[sIdx].options || []).filter(
                                                                                                    (_: string, idx: number) => idx !== oIdx,
                                                                                                );
                                                                                                const nextCorrect = Math.min(
                                                                                                    Number(next[sIdx].correct_index) || 0,
                                                                                                    opts.length - 1,
                                                                                                );
                                                                                                next[sIdx] = {
                                                                                                    ...next[sIdx],
                                                                                                    options: opts,
                                                                                                    correct_index: nextCorrect,
                                                                                                };
                                                                                                return { ...l, steps: next };
                                                                                            })
                                                                                        }
                                                                                        className="text-[var(--danger)]"
                                                                                    >
                                                                                        <Trash2 size={13} />
                                                                                    </button>
                                                                                )}
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                    <div className="grid gap-2 sm:grid-cols-2">
                                                                        <input
                                                                            type="text"
                                                                            placeholder="Feedback si bonne réponse"
                                                                            value={step.feedback_correct || ''}
                                                                            onChange={(e) =>
                                                                                updateLesson(safeLessonIdx, (l) => {
                                                                                    const next = [...l.steps];
                                                                                    next[sIdx] = {
                                                                                        ...next[sIdx],
                                                                                        feedback_correct: e.target.value,
                                                                                    };
                                                                                    return { ...l, steps: next };
                                                                                })
                                                                            }
                                                                            className={smallInputClass}
                                                                        />
                                                                        <input
                                                                            type="text"
                                                                            placeholder="Feedback si erreur"
                                                                            value={step.feedback_wrong || ''}
                                                                            onChange={(e) =>
                                                                                updateLesson(safeLessonIdx, (l) => {
                                                                                    const next = [...l.steps];
                                                                                    next[sIdx] = {
                                                                                        ...next[sIdx],
                                                                                        feedback_wrong: e.target.value,
                                                                                    };
                                                                                    return { ...l, steps: next };
                                                                                })
                                                                            }
                                                                            className={smallInputClass}
                                                                        />
                                                                    </div>
                                                                </div>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="rounded-xl border border-dashed border-[var(--glass-border)] p-6 text-center text-xs text-[var(--text-muted)]">
                                                Aucune leçon dans ce module. Cliquez sur « Ajouter une leçon ».
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* Sous-onglet Quiz du module */}
                                {moduleSubTab === 'quiz' && (
                                    <div className="space-y-4">
                                        <div className="flex items-center justify-between">
                                            <p className="text-xs text-[var(--text-secondary)]">
                                                Quiz de validation à la fin du module (si vide, le quiz est automatiquement validé).
                                            </p>
                                            <button
                                                onClick={handleAddQuizQuestion}
                                                className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                                            >
                                                <Plus size={13} />
                                                Ajouter une question
                                            </button>
                                        </div>

                                        {(currentModule.quiz || []).map((q: any, qIdx: number) => (
                                            <QuestionCardEditor
                                                key={q.question_id || qIdx}
                                                index={qIdx}
                                                question={q}
                                                smallInputClass={smallInputClass}
                                                onChange={(updated) =>
                                                    updateModule(safeModuleIdx, (m) => {
                                                        const nextQuiz = [...(m.quiz || [])];
                                                        nextQuiz[qIdx] = updated;
                                                        return { ...m, quiz: nextQuiz };
                                                    })
                                                }
                                                onDelete={() =>
                                                    updateModule(safeModuleIdx, (m) => ({
                                                        ...m,
                                                        quiz: (m.quiz || []).filter((_: any, i: number) => i !== qIdx),
                                                    }))
                                                }
                                            />
                                        ))}
                                    </div>
                                )}
                            </>
                        ) : (
                            <div className="p-6 text-xs text-[var(--text-muted)]">Sélectionnez un module à gauche.</div>
                        )}
                    </div>
                </div>
            )}

            {/* ================= MODE 2 : BANQUE D'EXAMEN ================= */}
            {editorMode === 'exam' && (
                <div className="glass-card space-y-4 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                            <select
                                value={examModuleFilter}
                                onChange={(e) => setExamModuleFilter(e.target.value)}
                                className="rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] px-3 py-2 text-xs text-[var(--foreground)]"
                            >
                                <option value="all">Tous les modules ({examBank.length})</option>
                                {modules.map((m, idx) => (
                                    <option key={m.module_id} value={m.module_id}>
                                        Module {idx + 1} · {m.short_title}
                                    </option>
                                ))}
                            </select>
                            <div className="relative">
                                <Search size={13} className="absolute left-3 top-2.5 text-[var(--text-muted)]" />
                                <input
                                    type="text"
                                    value={examSearch}
                                    onChange={(e) => setExamSearch(e.target.value)}
                                    placeholder="Rechercher une question…"
                                    className="rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] py-2 pl-8 pr-3 text-xs text-[var(--foreground)]"
                                />
                            </div>
                        </div>

                        <button
                            onClick={handleAddExamQuestion}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                        >
                            <Plus size={14} />
                            Ajouter une question d&apos;examen
                        </button>
                    </div>

                    <div className="space-y-3">
                        {filteredExamQuestions.map(({ item, idx }) => (
                            <QuestionCardEditor
                                key={item.question_id || idx}
                                index={idx}
                                question={item}
                                modules={modules}
                                smallInputClass={smallInputClass}
                                onChange={(updated) =>
                                    updateDraft((prev) => {
                                        const nextBank = [...(prev.exam_bank || [])];
                                        nextBank[idx] = updated;
                                        return { ...prev, exam_bank: nextBank };
                                    })
                                }
                                onDelete={() =>
                                    updateDraft((prev) => ({
                                        ...prev,
                                        exam_bank: (prev.exam_bank || []).filter((_: any, i: number) => i !== idx),
                                    }))
                                }
                            />
                        ))}
                        {filteredExamQuestions.length === 0 && (
                            <div className="rounded-xl border border-dashed border-[var(--glass-border)] p-8 text-center text-xs text-[var(--text-muted)]">
                                Aucune question d&apos;examen ne correspond à ce filtre.
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* ================= MODE 3 : INFOS DU PARCOURS ================= */}
            {editorMode === 'track' && (
                <div className="glass-card space-y-4 p-6">
                    <div className="flex items-center gap-2 text-sm font-bold text-[var(--foreground)]">
                        <BookOpen size={16} className="text-[var(--success)]" />
                        Paramètres généraux du parcours {draftTrack.code}
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                            <label className="text-xs font-bold text-[var(--text-secondary)]">Titre du parcours</label>
                            <input
                                type="text"
                                value={draftTrack.title || ''}
                                onChange={(e) => updateDraft((prev) => ({ ...prev, title: e.target.value }))}
                                className={inputClass}
                            />
                        </div>
                        <div>
                            <label className="text-xs font-bold text-[var(--text-secondary)]">
                                Intitulé officiel sur le certificat
                            </label>
                            <input
                                type="text"
                                value={draftTrack.certificate_title || ''}
                                onChange={(e) => updateDraft((prev) => ({ ...prev, certificate_title: e.target.value }))}
                                className={inputClass}
                            />
                        </div>
                    </div>

                    <div>
                        <label className="text-xs font-bold text-[var(--text-secondary)]">Sous-titre</label>
                        <textarea
                            rows={2}
                            value={draftTrack.subtitle || ''}
                            onChange={(e) => updateDraft((prev) => ({ ...prev, subtitle: e.target.value }))}
                            className={inputClass}
                        />
                    </div>

                    <div className="grid gap-4 sm:grid-cols-4">
                        <div>
                            <label className="text-xs font-bold text-[var(--text-secondary)]">Durée estimée (h)</label>
                            <input
                                type="number"
                                min={1}
                                max={100}
                                value={draftTrack.estimated_hours || 4}
                                onChange={(e) =>
                                    updateDraft((prev) => ({ ...prev, estimated_hours: Number(e.target.value) || 4 }))
                                }
                                className={inputClass}
                            />
                        </div>
                        <div>
                            <label className="text-xs font-bold text-[var(--text-secondary)]">Seuil quiz module (%)</label>
                            <input
                                type="number"
                                min={50}
                                max={100}
                                value={draftTrack.module_quiz_passing_percent || 75}
                                onChange={(e) =>
                                    updateDraft((prev) => ({
                                        ...prev,
                                        module_quiz_passing_percent: Number(e.target.value) || 75,
                                    }))
                                }
                                className={inputClass}
                            />
                        </div>
                        <div>
                            <label className="text-xs font-bold text-[var(--text-secondary)]">Questions / module</label>
                            <input
                                type="number"
                                min={1}
                                max={20}
                                value={draftTrack.exam_questions_per_module || 5}
                                onChange={(e) =>
                                    updateDraft((prev) => ({
                                        ...prev,
                                        exam_questions_per_module: Number(e.target.value) || 5,
                                    }))
                                }
                                className={inputClass}
                            />
                        </div>
                        <div>
                            <label className="text-xs font-bold text-[var(--text-secondary)]">Durée examen (min)</label>
                            <input
                                type="number"
                                min={10}
                                max={120}
                                value={draftTrack.exam_duration_minutes || 30}
                                onChange={(e) =>
                                    updateDraft((prev) => ({
                                        ...prev,
                                        exam_duration_minutes: Number(e.target.value) || 30,
                                    }))
                                }
                                className={inputClass}
                            />
                        </div>
                    </div>

                    <div>
                        <label className="text-xs font-bold text-[var(--text-secondary)]">
                            Compétences certifiées (1 par ligne, affichées sur le certificat PDF)
                        </label>
                        <textarea
                            rows={6}
                            value={arrayToLines(draftTrack.competencies)}
                            onChange={(e) =>
                                updateDraft((prev) => ({ ...prev, competencies: linesToArray(e.target.value) }))
                            }
                            className={inputClass}
                        />
                    </div>
                </div>
            )}
        </div>
    );
}

function QuestionCardEditor({
    index,
    question,
    modules,
    smallInputClass,
    onChange,
    onDelete,
}: {
    index: number;
    question: any;
    modules?: any[];
    smallInputClass: string;
    onChange: (updated: any) => void;
    onDelete: () => void;
}) {
    const options: string[] = Array.isArray(question.options) ? question.options : [];
    const correctIndex = Number(question.correct_index || 0);

    return (
        <div className="space-y-3 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[var(--success)]">
                    Question #{index + 1} · <span className="text-[var(--text-muted)]">{question.question_id}</span>
                </span>
                <div className="flex items-center gap-2">
                    {modules && modules.length > 0 && (
                        <select
                            value={question.module_id || modules[0]?.module_id || ''}
                            onChange={(e) => onChange({ ...question, module_id: e.target.value })}
                            className="rounded-lg border border-[var(--glass-border)] bg-[var(--input-bg)] px-2.5 py-1 text-[11px] text-[var(--foreground)]"
                        >
                            {modules.map((m, mIdx) => (
                                <option key={m.module_id} value={m.module_id}>
                                    M{mIdx + 1} · {m.short_title}
                                </option>
                            ))}
                        </select>
                    )}
                    <button
                        type="button"
                        onClick={onDelete}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[var(--danger)] hover:bg-rose-500/10"
                    >
                        <Trash2 size={12} />
                        Supprimer
                    </button>
                </div>
            </div>

            <input
                type="text"
                value={question.prompt || ''}
                onChange={(e) => onChange({ ...question, prompt: e.target.value })}
                placeholder="Énoncé de la question"
                className={smallInputClass}
            />

            <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-[var(--text-muted)]">
                        Options (cochez la bonne réponse)
                    </span>
                    <button
                        type="button"
                        onClick={() => onChange({ ...question, options: [...options, `Option ${options.length + 1}`] })}
                        className="text-[11px] font-bold text-[var(--success)] hover:underline"
                    >
                        + Ajouter une option
                    </button>
                </div>
                {options.map((opt, oIdx) => (
                    <div key={oIdx} className="flex items-center gap-2">
                        <input
                            type="radio"
                            name={`q_correct_${question.question_id || index}`}
                            checked={correctIndex === oIdx}
                            onChange={() => onChange({ ...question, correct_index: oIdx })}
                            className="h-4 w-4 accent-emerald-500"
                        />
                        <input
                            type="text"
                            value={opt}
                            onChange={(e) => {
                                const next = [...options];
                                next[oIdx] = e.target.value;
                                onChange({ ...question, options: next });
                            }}
                            className={smallInputClass}
                        />
                        {options.length > 2 && (
                            <button
                                type="button"
                                onClick={() => {
                                    const nextOpts = options.filter((_, idx) => idx !== oIdx);
                                    const nextCorrect = Math.min(correctIndex, nextOpts.length - 1);
                                    onChange({ ...question, options: nextOpts, correct_index: nextCorrect });
                                }}
                                className="text-[var(--danger)]"
                            >
                                <Trash2 size={13} />
                            </button>
                        )}
                    </div>
                ))}
            </div>

            <input
                type="text"
                value={question.explanation || ''}
                onChange={(e) => onChange({ ...question, explanation: e.target.value })}
                placeholder="Explication pédagogique affichée après validation"
                className={smallInputClass}
            />
        </div>
    );
}
