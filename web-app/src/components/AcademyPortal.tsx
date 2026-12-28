'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
    Award,
    BookOpen,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Clock,
    Download,
    ExternalLink,
    GraduationCap,
    Lock,
    RefreshCw,
    Share2,
    ShieldCheck,
    Sparkles,
    Target,
} from 'lucide-react';
import { academy, getToken } from '@/services/api';
import { useTranslation } from 'react-i18next';
import { ac, isRtlLanguage } from '@/lib/i18nText';
import AcademyLessonPlayer from './AcademyLessonPlayer';

type ViewMode =
    | { type: 'overview' }
    | { type: 'module'; moduleId: string }
    | { type: 'lesson'; moduleId: string; lessonId: string }
    | { type: 'quiz'; moduleId: string }
    | { type: 'exam'; attemptId: string; expiresAt: string; questions: any[]; passingScore: number }
    | { type: 'exam_result'; result: any };

function formatTimer(seconds: number): string {
    const safe = Math.max(0, seconds);
    const m = Math.floor(safe / 60);
    const s = safe % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function AcademyPortal() {
    const { i18n } = useTranslation();
    const language = i18n.language;
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [isAuthenticated, setIsAuthenticated] = useState(false);
    const [publicData, setPublicData] = useState<any | null>(null);
    const [dashboard, setDashboard] = useState<any | null>(null);
    const [view, setView] = useState<ViewMode>({ type: 'overview' });

    const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
    const [quizResult, setQuizResult] = useState<any | null>(null);

    const [examAnswers, setExamAnswers] = useState<Record<string, number>>({});
    const [examIdx, setExamIdx] = useState(0);
    const [remainingSec, setRemainingSec] = useState(0);
    const [recipientName, setRecipientName] = useState('');
    const [storeName, setStoreName] = useState('');
    const [showStoreName, setShowStoreName] = useState(true);
    const [selectedTrackId, setSelectedTrackId] = useState<string>('fondamentaux_commerce');
    const [copiedCode, setCopiedCode] = useState<string | null>(null);
    const [accessCodeInput, setAccessCodeInput] = useState('');
    const [disabledReason, setDisabledReason] = useState<string | null>(null);

    const loadData = useCallback(async (trackIdOverride?: string) => {
        const targetTrack = trackIdOverride || selectedTrackId;
        setLoading(true);
        setError(null);
        setDisabledReason(null);
        const token = getToken();
        if (token) {
            try {
                const dash = await academy.dashboard(targetTrack);
                setDashboard(dash);
                setIsAuthenticated(true);
                setRecipientName((prev) => prev || dash.learner?.name || '');
                setStoreName((prev) => prev || dash.learner?.store_name || '');
                setLoading(false);
                return;
            } catch (err: any) {
                if (err?.status === 403) {
                    setDisabledReason(err?.message || ac('portal.not_activated'));
                    setIsAuthenticated(false);
                    setDashboard(null);
                    setLoading(false);
                    return;
                }
                setIsAuthenticated(false);
                setDashboard(null);
            }
        }
        try {
            const pub = await academy.publicOverview();
            if (!pub?.enabled) {
                setDisabledReason(ac('portal.coming_soon_note'));
                setPublicData(null);
            } else {
                setPublicData(pub);
            }
        } catch (err: any) {
            setError(err?.message || ac('portal.cannot_load'));
        } finally {
            setLoading(false);
        }
    }, [selectedTrackId]);

    useEffect(() => {
        void loadData();
    }, [loadData]);

    function handleSelectTrack(nextTrackId: string) {
        if (nextTrackId === selectedTrackId) return;
        setSelectedTrackId(nextTrackId);
        setView({ type: 'overview' });
        setQuizResult(null);
        setError(null);
        if (isAuthenticated) {
            void loadData(nextTrackId);
        }
    }

    useEffect(() => {
        if (view.type !== 'exam') return;
        const targetMs = new Date(view.expiresAt).getTime();
        const tick = () => setRemainingSec(Math.max(0, Math.floor((targetMs - Date.now()) / 1000)));
        tick();
        const id = setInterval(tick, 1000);
        return () => clearInterval(id);
    }, [view]);

    const currentModule = useMemo(() => {
        if (!dashboard) return null;
        if (view.type === 'module' || view.type === 'lesson' || view.type === 'quiz') {
            return dashboard.modules.find((m: any) => m.module_id === view.moduleId) || null;
        }
        return null;
    }, [dashboard, view]);

    const currentLesson = useMemo(() => {
        if (!currentModule || view.type !== 'lesson') return null;
        return currentModule.lessons.find((l: any) => l.lesson_id === view.lessonId) || null;
    }, [currentModule, view]);

    async function handleCompleteLesson(lessonId: string, moduleId: string) {
        setSubmitting(true);
        setError(null);
        try {
            await academy.completeLesson(lessonId);
            const refreshed = await academy.dashboard(selectedTrackId);
            setDashboard(refreshed);
            const mod = refreshed.modules.find((m: any) => m.module_id === moduleId);
            if (mod) {
                const idx = mod.lessons.findIndex((l: any) => l.lesson_id === lessonId);
                if (idx >= 0 && idx + 1 < mod.lessons.length) {
                    setView({ type: 'lesson', moduleId, lessonId: mod.lessons[idx + 1].lesson_id });
                    return;
                }
            }
            setView({ type: 'module', moduleId });
        } catch (err: any) {
            setError(err?.message || ac('portal.cannot_validate_lesson'));
        } finally {
            setSubmitting(false);
        }
    }

    async function handleSubmitQuiz(moduleId: string, totalQuestions: number) {
        if (Object.keys(quizAnswers).length < totalQuestions) {
            setError(ac('portal.answer_all_questions'));
            return;
        }
        setSubmitting(true);
        setError(null);
        try {
            const res = await academy.submitModuleQuiz(moduleId, quizAnswers);
            setQuizResult(res);
            await loadData();
        } catch (err: any) {
            setError(err?.message || ac('portal.cannot_grade_quiz'));
        } finally {
            setSubmitting(false);
        }
    }

    async function handleStartExam() {
        if (!dashboard) return;
        setSubmitting(true);
        setError(null);
        try {
            const session = await academy.startExam(dashboard.track.track_id);
            setExamAnswers({});
            setExamIdx(0);
            setView({
                type: 'exam',
                attemptId: session.attempt_id,
                expiresAt: session.expires_at,
                questions: session.questions,
                passingScore: session.passing_score_percent,
            });
        } catch (err: any) {
            setError(err?.message || ac('portal.cannot_start_exam'));
        } finally {
            setSubmitting(false);
        }
    }

    async function handleSubmitExam(attemptId: string) {
        setSubmitting(true);
        setError(null);
        try {
            const result = await academy.submitExam(attemptId, {
                answers: examAnswers,
                recipient_name: recipientName.trim() || undefined,
                store_name: storeName.trim() || undefined,
                show_store_name: showStoreName,
            });
            await loadData();
            setView({ type: 'exam_result', result });
        } catch (err: any) {
            setError(err?.message || ac('portal.cannot_submit_exam'));
        } finally {
            setSubmitting(false);
        }
    }

    async function copyVerifyLink(cert: any) {
        try {
            await navigator.clipboard.writeText(cert.verify_url);
            setCopiedCode(cert.certificate_code);
            setTimeout(() => setCopiedCode(null), 2500);
        } catch {
            /* ignore */
        }
    }

    return (
        <div lang={language} dir={isRtlLanguage(language) ? 'rtl' : 'ltr'} className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
            {/* Barre supérieure adaptée aux thèmes clair et sombre */}
            <header className="sticky top-0 z-30 border-b border-[var(--glass-border)] bg-[var(--surface)]/95 backdrop-blur">
                <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:px-6 sm:py-4">
                    <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-[var(--success)] sm:h-10 sm:w-10">
                            <GraduationCap size={20} />
                        </div>
                        <div className="min-w-0">
                            <h1 className="truncate text-sm font-bold tracking-tight text-[var(--foreground)] sm:text-base">
                                Stockman Academy
                            </h1>
                            <p className="hidden text-xs text-[var(--text-muted)] sm:block">
                                {ac('portal.certified_training')}
                            </p>
                        </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                        <Link
                            href="/"
                            className="rounded-lg border border-[var(--glass-border)] bg-[var(--surface-soft)] px-2.5 py-2 text-xs font-semibold text-[var(--foreground)] transition hover:opacity-85 sm:px-3"
                        >
                            Stockman
                        </Link>
                        {isAuthenticated && (
                            <button
                                onClick={() => void loadData()}
                                title={ac('portal.refresh')}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--glass-border)] bg-[var(--surface-soft)] px-2.5 py-2 text-xs font-semibold text-[var(--foreground)] transition hover:opacity-85 sm:px-3"
                            >
                                <RefreshCw size={14} />
                                <span className="hidden sm:inline">{ac('portal.refresh')}</span>
                            </button>
                        )}
                    </div>
                </div>
            </header>

            <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
                {error && (
                    <div className="mb-6 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm font-medium text-[var(--danger)]">
                        {error}
                    </div>
                )}

                {loading ? (
                    <div className="flex flex-col items-center justify-center py-24 text-[var(--text-muted)]">
                        <RefreshCw size={28} className="mb-3 animate-spin text-[var(--success)]" />
                        <p className="text-sm">{ac('portal.loading')}</p>
                    </div>
                ) : disabledReason ? (
                    <div className="glass-card mx-auto max-w-xl p-10 text-center">
                        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-[var(--success)]">
                            <GraduationCap size={28} />
                        </div>
                        <h2 className="mt-5 text-2xl font-extrabold text-[var(--foreground)]">{ac('portal.coming_soon')}</h2>
                        <p className="mt-2 text-sm text-[var(--text-secondary)]">{disabledReason}</p>
                        <Link
                            href="/"
                            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-500"
                        >
                            {ac('portal.back_to_stockman')}
                        </Link>
                    </div>
                ) : !isAuthenticated && publicData ? (
                    /* ================= PORTAIL PUBLIC ================= */
                    <div className="space-y-8">
                        {(publicData.tracks || []).length > 1 && (
                            <div className="grid gap-3 sm:grid-cols-3">
                                {publicData.tracks.map((t: any) => {
                                    const active = t.track_id === selectedTrackId;
                                    return (
                                        <button
                                            key={t.track_id}
                                            onClick={() => setSelectedTrackId(t.track_id)}
                                            className={`glass-card flex items-center justify-between gap-3 p-4 text-left transition ${
                                                active
                                                    ? 'border-emerald-500 bg-emerald-500/10'
                                                    : 'hover:border-emerald-500/40'
                                            }`}
                                        >
                                            <div>
                                                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--success)]">
                                                    {ac('portal.level_plan', { level: t.level, plan: t.required_plan === 'enterprise' ? ac('portal.plan_enterprise') : ac('portal.starter_pro_enterprise') })}
                                                </div>
                                                <div className="mt-0.5 text-sm font-bold text-[var(--foreground)]">{t.title}</div>
                                                <div className="mt-1 text-xs text-[var(--text-muted)]">
                                                    {ac('portal.modules_lessons_hours', { modules: t.total_modules, lessons: t.total_lessons, hours: t.estimated_hours })}
                                                </div>
                                            </div>
                                            <ChevronRight size={16} className="shrink-0 text-[var(--text-muted)]" />
                                        </button>
                                    );
                                })}
                            </div>
                        )}

                        {(() => {
                            const track =
                                (publicData.tracks || []).find((t: any) => t.track_id === selectedTrackId) ||
                                publicData.tracks?.[0];
                            if (!track) return null;
                            return (
                                <>
                                    <section className="glass-card border-emerald-500/30 p-6 sm:p-10">
                                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold text-[var(--success)]">
                                            <Award size={14} />
                                            {ac('portal.level_upper_value', { level: track.level })}{' '}
                                            {track.required_plan === 'enterprise'
                                                ? ac('portal.included_enterprise')
                                                : ac('portal.accessible_starter')}
                                        </span>
                                        <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-[var(--foreground)] sm:text-4xl">
                                            {track.title}
                                        </h2>
                                        <p className="mt-3 max-w-3xl text-base text-[var(--text-secondary)]">{track.subtitle}</p>

                                        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
                                            <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-4">
                                                <div className="text-2xl font-extrabold text-[var(--foreground)]">{track.total_modules}</div>
                                                <div className="text-xs text-[var(--text-muted)]">{ac('portal.practical_modules')}</div>
                                            </div>
                                            <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-4">
                                                <div className="text-2xl font-extrabold text-[var(--foreground)]">{track.total_lessons}</div>
                                                <div className="text-xs text-[var(--text-muted)]">{ac('portal.illustrated_lessons')}</div>
                                            </div>
                                            <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-4">
                                                <div className="text-2xl font-extrabold text-[var(--foreground)]">{track.estimated_hours} h</div>
                                                <div className="text-xs text-[var(--text-muted)]">{ac('portal.at_your_pace')}</div>
                                            </div>
                                            <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-4">
                                                <div className="text-2xl font-extrabold text-[var(--success)]">QR + PDF</div>
                                                <div className="text-xs text-[var(--text-muted)]">{ac('portal.verifiable_certificate')}</div>
                                            </div>
                                        </div>

                                        <div className="mt-8 flex flex-wrap gap-3">
                                            <Link
                                                href="/"
                                                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-emerald-500"
                                            >
                                                {ac('portal.sign_in_to_start')}
                                                <ChevronRight size={16} />
                                            </Link>
                                        </div>
                                    </section>

                                    <section className="space-y-4">
                                        <h3 className="text-lg font-bold text-[var(--foreground)]">
                                            {ac('portal.detailed_program', { modules: track.total_modules, missions: track.total_modules })}
                                        </h3>
                                        <div className="grid gap-4 md:grid-cols-2">
                                            {track.modules.map((mod: any) => (
                                                <div key={mod.module_id} className="glass-card p-5">
                                                    <div className="text-xs font-bold text-[var(--success)]">{ac('portal.module_minutes', { order: mod.order, minutes: mod.estimated_minutes })}</div>
                                                    <h4 className="mt-1 text-base font-bold text-[var(--foreground)]">{mod.title}</h4>
                                                    <p className="mt-1 text-sm text-[var(--text-secondary)]">{mod.summary}</p>
                                                    <ul className="mt-3 space-y-1.5 text-xs text-[var(--text-secondary)]">
                                                        {mod.lesson_titles.map((lt: string, i: number) => (
                                                            <li key={i} className="flex items-start gap-2">
                                                                <BookOpen size={14} className="mt-0.5 shrink-0 text-[var(--success)]" />
                                                                <span>{lt}</span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                    <div className="mt-4 rounded-lg border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3 text-xs text-[var(--foreground)]">
                                                        <span className="font-bold text-[var(--warning)]">{ac('portal.real_mission')}</span> {mod.mission.title}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </section>

                                    <section className="glass-card border-amber-500/35 p-6">
                                        <div className="text-xs font-bold uppercase tracking-wider text-[var(--warning)]">
                                            {ac('portal.evolution_enterprise')}
                                        </div>
                                        <h3 className="mt-1 text-xl font-bold text-[var(--foreground)]">
                                            {publicData.enterprise_gateway?.next_track?.title}
                                        </h3>
                                        <p className="mt-2 max-w-3xl text-sm text-[var(--text-secondary)]">
                                            {publicData.enterprise_gateway?.next_track?.summary}
                                        </p>
                                    </section>
                                </>
                            );
                        })()}
                    </div>
                ) : dashboard ? (
                    /* ================= ESPACE APPRENANT CONNECTÉ ================= */
                    <div className="space-y-6">
                        {view.type !== 'overview' && (
                            <button
                                onClick={() => {
                                    setQuizResult(null);
                                    if (view.type === 'lesson' || view.type === 'quiz') {
                                        setView({ type: 'module', moduleId: view.moduleId });
                                    } else {
                                        setView({ type: 'overview' });
                                    }
                                }}
                                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text-secondary)] transition hover:text-[var(--foreground)]"
                            >
                                <ChevronLeft size={16} />
                                {ac('portal.back')}
                            </button>
                        )}

                        {view.type === 'overview' && (
                            <>
                                {dashboard.admin_preview && (
                                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-3 text-xs font-semibold text-[var(--foreground)]">
                                        {ac('portal.admin_preview_note')}
                                    </div>
                                )}

                                {/* Sélecteur de parcours (Niveau 1 / Niveau 2 / Niveau 3) */}
                                {(dashboard.available_tracks || []).length > 1 && (
                                    <div className="grid gap-3 sm:grid-cols-3">
                                        {dashboard.available_tracks.map((t: any) => {
                                            const active = t.track_id === dashboard.track.track_id;
                                            return (
                                                <button
                                                    key={t.track_id}
                                                    onClick={() => handleSelectTrack(t.track_id)}
                                                    className={`glass-card flex items-start justify-between gap-3 p-4 text-left transition ${
                                                        active
                                                            ? 'border-emerald-500 bg-emerald-500/10'
                                                            : 'hover:border-emerald-500/40'
                                                    }`}
                                                >
                                                    <div className="min-w-0">
                                                        <div className="flex flex-wrap items-center gap-2">
                                                            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--success)]">
                                                                {ac('portal.level_code', { level: t.level, code: t.code })}
                                                            </span>
                                                            {t.certified && (
                                                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-[var(--success)]">
                                                                    <CheckCircle2 size={11} />
                                                                    {ac('portal.certified')}
                                                                </span>
                                                            )}
                                                            {!t.unlocked && (
                                                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-[var(--warning)]">
                                                                    <Lock size={11} />
                                                                    Enterprise
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="mt-1 line-clamp-1 text-sm font-bold text-[var(--foreground)]">
                                                            {t.title}
                                                        </div>
                                                        <div className="mt-1 text-xs text-[var(--text-muted)]">
                                                            {ac('portal.lessons_modules_hours', { done: t.lessons_completed, total: t.total_lessons, modules: t.total_modules, hours: t.estimated_hours })}
                                                        </div>
                                                    </div>
                                                    <ChevronRight size={16} className="mt-1 shrink-0 text-[var(--text-muted)]" />
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}

                                {/* Bandeau de verrouillage si Starter/Pro consulte un parcours Enterprise */}
                                {dashboard.track_locked && (
                                    <div className="glass-card border-amber-500/45 bg-amber-500/10 p-5 space-y-3">
                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            <div className="flex items-start gap-2.5">
                                                <Lock size={18} className="mt-0.5 shrink-0 text-[var(--warning)]" />
                                                <div>
                                                    <div className="text-sm font-bold text-[var(--foreground)]">
                                                        {ac('portal.level_path_enterprise', { level: dashboard.track.level })}
                                                    </div>
                                                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                                                        {dashboard.track_lock_reason}
                                                    </p>
                                                </div>
                                            </div>
                                            <Link
                                                href="/pricing"
                                                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
                                            >
                                                {ac('portal.switch_enterprise')}
                                                <ChevronRight size={14} />
                                            </Link>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 pt-1">
                                            <input
                                                type="text"
                                                value={accessCodeInput}
                                                onChange={(e) => setAccessCodeInput(e.target.value.toUpperCase())}
                                                placeholder={ac('portal.cohort_code_placeholder', { level: dashboard.track.level })}
                                                className="flex-1 rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] px-3 py-2 font-mono text-xs text-[var(--foreground)]"
                                            />
                                            <button
                                                disabled={submitting || !accessCodeInput.trim()}
                                                onClick={async () => {
                                                    setSubmitting(true);
                                                    setError(null);
                                                    try {
                                                        await academy.redeemAccessCode(accessCodeInput.trim(), selectedTrackId);
                                                        setAccessCodeInput('');
                                                        await loadData(selectedTrackId);
                                                    } catch (err: any) {
                                                        setError(err?.message || ac('portal.invalid_code'));
                                                    } finally {
                                                        setSubmitting(false);
                                                    }
                                                }}
                                                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                                            >
                                                {ac('portal.unlock_with_code')}
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {/* Certificat déjà obtenu */}
                                {dashboard.certificate && (
                                    <div className="glass-card border-emerald-500/45 bg-emerald-500/10 p-6">
                                        <div className="flex flex-wrap items-start justify-between gap-4">
                                            <div>
                                                <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--success)]">
                                                    <ShieldCheck size={16} />
                                                    {ac('portal.official_certificate_obtained')} {dashboard.certificate.certificate_code}
                                                </div>
                                                <h2 className="mt-2 text-2xl font-extrabold text-[var(--foreground)]">
                                                    {dashboard.certificate.certificate_title}
                                                </h2>
                                                <p className="mt-1 text-sm text-[var(--text-secondary)]">
                                                    {ac('portal.holder')} <strong className="text-[var(--foreground)]">{dashboard.certificate.recipient_name}</strong> · {ac('portal.score')}{' '}
                                                    <strong className="text-[var(--foreground)]">{dashboard.certificate.score_percent}%</strong> ({dashboard.certificate.mention})
                                                </p>
                                            </div>
                                            <div className="flex flex-wrap gap-2">
                                                <a
                                                    href={academy.certificatePdfUrl(dashboard.certificate.certificate_code)}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-500"
                                                >
                                                    <Download size={15} />
                                                    {ac('portal.download_pdf')}
                                                </a>
                                                <Link
                                                    href={`/certificat/${dashboard.certificate.certificate_code}`}
                                                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--glass-border)] bg-[var(--surface)] px-4 py-2.5 text-xs font-bold text-[var(--foreground)] hover:opacity-85"
                                                >
                                                    <ExternalLink size={15} />
                                                    {ac('portal.verification_page')}
                                                </Link>
                                                <button
                                                    onClick={() => void copyVerifyLink(dashboard.certificate)}
                                                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--glass-border)] bg-[var(--surface)] px-4 py-2.5 text-xs font-bold text-[var(--foreground)] hover:opacity-85"
                                                >
                                                    <Share2 size={15} />
                                                    {copiedCode === dashboard.certificate.certificate_code ? ac('portal.link_copied') : ac('portal.copy_link')}
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* En-tête progression */}
                                <div className="glass-card p-6">
                                    <div className="flex flex-wrap items-center justify-between gap-4">
                                        <div>
                                            <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold text-[var(--success)]">
                                                {ac('portal.level_hours_plan', { level: dashboard.track.level, hours: dashboard.track.estimated_hours, plan: String(dashboard.learner.plan || 'starter').toUpperCase() })}
                                            </span>
                                            <h2 className="mt-3 text-2xl font-extrabold text-[var(--foreground)]">{dashboard.track.title}</h2>
                                            <p className="mt-1 text-sm text-[var(--text-secondary)]">{dashboard.track.subtitle}</p>
                                        </div>
                                        <div className="text-right">
                                            <div className="text-3xl font-extrabold text-[var(--success)]">{dashboard.progress.overall_percent}%</div>
                                            <div className="text-xs text-[var(--text-muted)]">{ac('portal.global_progress')}</div>
                                        </div>
                                    </div>
                                    <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-soft)]">
                                        <div
                                            className="h-full rounded-full bg-emerald-500 transition-all"
                                            style={{ width: `${dashboard.progress.overall_percent}%` }}
                                        />
                                    </div>
                                    <div className="mt-5 grid grid-cols-3 gap-4">
                                        <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3 text-center">
                                            <div className="text-lg font-bold text-[var(--foreground)]">
                                                {dashboard.progress.lessons_completed}/{dashboard.progress.lessons_total}
                                            </div>
                                            <div className="text-xs text-[var(--text-muted)]">{ac('portal.lessons_validated')}</div>
                                        </div>
                                        <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3 text-center">
                                            <div className="text-lg font-bold text-[var(--foreground)]">
                                                {dashboard.progress.quizzes_passed}/{dashboard.progress.quizzes_total}
                                            </div>
                                            <div className="text-xs text-[var(--text-muted)]">{ac('portal.quizzes_passed')}</div>
                                        </div>
                                        <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3 text-center">
                                            <div className="text-lg font-bold text-[var(--foreground)]">
                                                {dashboard.progress.missions_completed}/{dashboard.progress.missions_total}
                                            </div>
                                            <div className="text-xs text-[var(--text-muted)]">{ac('portal.real_shop_missions')}</div>
                                        </div>
                                    </div>
                                </div>

                                {/* Modules */}
                                <div className="grid gap-4 md:grid-cols-2">
                                    {dashboard.modules.map((mod: any) => (
                                        <div
                                            key={mod.module_id}
                                            className="glass-card flex flex-col justify-between p-5 transition hover:border-emerald-500/45"
                                        >
                                            <div>
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-xs font-bold text-[var(--success)]">{ac('portal.module_upper')} {mod.order}</span>
                                                    {mod.module_completed && (
                                                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-bold text-[var(--success)]">
                                                            <CheckCircle2 size={13} />
                                                            {ac('portal.complete')}
                                                        </span>
                                                    )}
                                                </div>
                                                <h3 className="mt-1 text-base font-bold text-[var(--foreground)]">{mod.title}</h3>
                                                <p className="mt-1 text-xs text-[var(--text-secondary)]">{mod.summary}</p>
                                                <div className="mt-4 flex flex-wrap gap-2 text-xs">
                                                    <span className="rounded-full border border-[var(--glass-border)] bg-[var(--surface-soft)] px-2.5 py-1 text-[var(--text-secondary)]">
                                                        {ac('portal.lessons_progress', { done: mod.lessons_completed, total: mod.lessons_total })}
                                                    </span>
                                                    <span
                                                        className={`rounded-full px-2.5 py-1 font-medium ${
                                                            mod.quiz.passed
                                                                ? 'bg-emerald-500/15 text-[var(--success)]'
                                                                : 'border border-[var(--glass-border)] bg-[var(--surface-soft)] text-[var(--text-secondary)]'
                                                        }`}
                                                    >
                                                        {mod.quiz.passed ? ac('portal.quiz_score', { score: mod.quiz.best_score_percent }) : ac('portal.quiz_to_do')}
                                                    </span>
                                                    <span
                                                        className={`rounded-full px-2.5 py-1 font-medium ${
                                                            mod.mission.completed
                                                                ? 'bg-emerald-500/15 text-[var(--success)]'
                                                                : 'bg-amber-500/15 text-[var(--warning)]'
                                                        }`}
                                                    >
                                                        {ac('portal.mission')} {Math.min(mod.mission.current, mod.mission.target)}/{mod.mission.target}
                                                    </span>
                                                </div>
                                            </div>
                                            <button
                                                disabled={Boolean(dashboard.track_locked)}
                                                onClick={() => setView({ type: 'module', moduleId: mod.module_id })}
                                                className="mt-5 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
                                            >
                                                {dashboard.track_locked ? (
                                                    <>
                                                        <Lock size={14} />
                                                        {ac('portal.enterprise_only')}
                                                    </>
                                                ) : (
                                                    <>
                                                        {ac('portal.open_module')}
                                                        <ChevronRight size={15} />
                                                    </>
                                                )}
                                            </button>
                                        </div>
                                    ))}
                                </div>

                                {/* Examen Final */}
                                <div className="glass-card border-emerald-500/35 p-6">
                                    <div className="flex items-center gap-2 text-[var(--success)]">
                                        <Award size={20} />
                                        <h3 className="text-lg font-bold text-[var(--foreground)]">{ac('portal.final_exam')}</h3>
                                    </div>
                                    <p className="mt-1 text-sm text-[var(--text-secondary)]">
                                        {ac('portal.exam_details', { questions: dashboard.track.exam_question_count, minutes: dashboard.track.exam_duration_minutes, threshold: dashboard.track.passing_score_percent })}
                                    </p>

                                    {dashboard.progress.exam_eligible ? (
                                        <div className="mt-4 grid gap-4 md:grid-cols-2">
                                            <div>
                                                <label className="block text-xs font-semibold text-[var(--text-muted)]">{ac('portal.full_name_certificate')}</label>
                                                <input
                                                    type="text"
                                                    value={recipientName}
                                                    onChange={(e) => setRecipientName(e.target.value)}
                                                    className="mt-1 w-full rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] px-3 py-2.5 text-sm text-[var(--foreground)]"
                                                    placeholder={ac('portal.your_full_name')}
                                                />
                                            </div>
                                            <div>
                                                <label className="flex items-center gap-2 text-xs font-semibold text-[var(--text-muted)]">
                                                    <input
                                                        type="checkbox"
                                                        checked={showStoreName}
                                                        onChange={(e) => setShowStoreName(e.target.checked)}
                                                    />
                                                    {ac('portal.show_shop_name')}
                                                </label>
                                                <input
                                                    type="text"
                                                    disabled={!showStoreName}
                                                    value={storeName}
                                                    onChange={(e) => setStoreName(e.target.value)}
                                                    className="mt-1 w-full rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] px-3 py-2.5 text-sm text-[var(--foreground)] disabled:opacity-40"
                                                    placeholder={ac('portal.your_shop_name')}
                                                />
                                            </div>
                                            <div className="md:col-span-2">
                                                <button
                                                    disabled={submitting}
                                                    onClick={() => void handleStartExam()}
                                                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-sm font-bold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                                                >
                                                    <GraduationCap size={18} />
                                                    {submitting
                                                        ? ac('portal.preparing')
                                                        : dashboard.certificate
                                                        ? ac('portal.retake_exam')
                                                        : ac('portal.start_exam')}
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="mt-4 space-y-3">
                                            <div className="flex items-center gap-3 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-4 text-sm text-[var(--text-secondary)]">
                                                <Lock size={18} className="shrink-0 text-[var(--text-muted)]" />
                                                <span>
                                                    {dashboard.track_locked && dashboard.track_lock_reason
                                                        ? dashboard.track_lock_reason
                                                        : dashboard.progress.pedagogical_eligible && dashboard.progress.exam_policy_reason
                                                        ? dashboard.progress.exam_policy_reason
                                                        : ac('portal.unlock_exam_requirements', { lessonsDone: dashboard.progress.lessons_completed, lessonsTotal: dashboard.progress.lessons_total, quizTotal: dashboard.progress.quizzes_total, quizDone: dashboard.progress.quizzes_passed, missionsTotal: dashboard.progress.missions_total, missionsDone: dashboard.progress.missions_completed })}
                                                </span>
                                            </div>
                                            {!dashboard.track_locked &&
                                                dashboard.progress.pedagogical_eligible &&
                                                !dashboard.progress.exam_policy_ok &&
                                                dashboard.track.exam_enabled &&
                                                (dashboard.track.exam_access_mode === 'invite_code' ||
                                                    dashboard.track.exam_access_mode === 'enterprise_only') && (
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <input
                                                            type="text"
                                                            value={accessCodeInput}
                                                            onChange={(e) => setAccessCodeInput(e.target.value.toUpperCase())}
                                                            placeholder={ac('portal.enter_access_code')}
                                                            className="flex-1 rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] px-3 py-2.5 font-mono text-xs text-[var(--foreground)]"
                                                        />
                                                        <button
                                                            disabled={submitting || !accessCodeInput.trim()}
                                                            onClick={async () => {
                                                                setSubmitting(true);
                                                                setError(null);
                                                                try {
                                                                    await academy.redeemAccessCode(accessCodeInput.trim(), selectedTrackId);
                                                                    setAccessCodeInput('');
                                                                    await loadData(selectedTrackId);
                                                                } catch (err: any) {
                                                                    setError(err?.message || ac('portal.invalid_code'));
                                                                } finally {
                                                                    setSubmitting(false);
                                                                }
                                                            }}
                                                            className="rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                                                        >
                                                            {ac('portal.activate_code')}
                                                        </button>
                                                    </div>
                                                )}
                                        </div>
                                    )}
                                </div>

                                {/* Passerelle directe Starter -> Enterprise / Pro -> Enterprise (ou accès direct Niveau 2) */}
                                {dashboard.track.level === 1 && (
                                    <div className="glass-card border-amber-500/35 p-6">
                                        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--warning)]">
                                            <Sparkles size={15} />
                                            {ac('portal.level2_available')}
                                        </div>
                                        <h3 className="mt-1 text-lg font-bold text-[var(--foreground)]">
                                            {dashboard.enterprise_gateway.next_track.title}
                                        </h3>
                                        <p className="mt-1 text-sm text-[var(--text-secondary)]">
                                            {dashboard.enterprise_gateway.next_track.summary}
                                        </p>
                                        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                                            {dashboard.enterprise_gateway.next_track.upgrade_cta ? (
                                                <>
                                                    <span className="text-xs font-semibold text-[var(--warning)]">
                                                        {dashboard.enterprise_gateway.next_track.upgrade_cta}
                                                    </span>
                                                    <div className="flex flex-wrap gap-2">
                                                        <button
                                                            onClick={() => handleSelectTrack('pilotage_enterprise')}
                                                            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] px-4 py-2 text-xs font-bold text-[var(--foreground)] hover:opacity-85"
                                                        >
                                                            {ac('portal.see_level2_program')}
                                                        </button>
                                                        <Link
                                                            href="/pricing"
                                                            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
                                                        >
                                                            {ac('portal.discover_enterprise')}
                                                            <ChevronRight size={14} />
                                                        </Link>
                                                    </div>
                                                </>
                                            ) : (
                                                <button
                                                    onClick={() => handleSelectTrack('pilotage_enterprise')}
                                                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-500"
                                                >
                                                    {ac('portal.open_level2')}
                                                    <ChevronRight size={14} />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </>
                        )}

                        {/* ================= MODULE ================= */}
                        {view.type === 'module' && currentModule && (
                            <div className="space-y-6">
                                <div className="glass-card p-6">
                                    <div className="text-xs font-bold text-[var(--success)]">{ac('portal.module_upper')} {currentModule.order}</div>
                                    <h2 className="mt-1 text-2xl font-extrabold text-[var(--foreground)]">{currentModule.title}</h2>
                                    <p className="mt-1 text-sm text-[var(--text-secondary)]">{currentModule.summary}</p>
                                </div>

                                <div className="space-y-3">
                                    <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">{ac('portal.module_lessons')}</h3>
                                    {currentModule.lessons.map((lesson: any) => (
                                        <button
                                            key={lesson.lesson_id}
                                            onClick={() => setView({ type: 'lesson', moduleId: currentModule.module_id, lessonId: lesson.lesson_id })}
                                            className="glass-card flex w-full items-center justify-between gap-4 p-5 text-left transition hover:border-emerald-500/45"
                                        >
                                            <div>
                                                <div className="text-sm font-bold text-[var(--foreground)]">
                                                    {lesson.order}. {lesson.title}
                                                </div>
                                                <div className="mt-1 text-xs text-[var(--text-secondary)]">
                                                    {ac('portal.minutes_label', { minutes: lesson.duration_minutes })} {lesson.summary}
                                                </div>
                                            </div>
                                            <CheckCircle2
                                                size={22}
                                                className={lesson.completed ? 'shrink-0 text-[var(--success)]' : 'shrink-0 text-[var(--text-muted)]'}
                                            />
                                        </button>
                                    ))}
                                </div>

                                <div className="glass-card border-amber-500/35 p-5">
                                    <div className="flex items-center justify-between gap-4">
                                        <div className="flex items-center gap-2 text-[var(--warning)]">
                                            <Target size={18} />
                                            <h3 className="text-sm font-bold">{ac('portal.real_practical_mission')}</h3>
                                        </div>
                                        <span className="text-sm font-bold text-[var(--foreground)]">
                                            {Math.min(currentModule.mission.current, currentModule.mission.target)} / {currentModule.mission.target}
                                        </span>
                                    </div>
                                    <p className="mt-2 text-sm font-semibold text-[var(--foreground)]">{currentModule.mission.title}</p>
                                    <p className="mt-1 text-xs text-[var(--text-secondary)]">{currentModule.mission.description}</p>
                                    <p className="mt-2 text-xs font-semibold text-[var(--success)]">{ac('portal.where_to_do')} {currentModule.mission.app_hint}</p>
                                </div>

                                <button
                                    onClick={() => {
                                        setQuizAnswers({});
                                        setQuizResult(null);
                                        setView({ type: 'quiz', moduleId: currentModule.module_id });
                                    }}
                                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-500"
                                >
                                    {currentModule.quiz.passed
                                        ? ac('portal.retake_quiz_best', { score: currentModule.quiz.best_score_percent })
                                        : ac('portal.take_module_quiz', { count: currentModule.quiz.questions.length })}
                                </button>
                            </div>
                        )}

                        {/* ================= LEÇON INTERACTIVE PAR ÉTAPES ================= */}
                        {view.type === 'lesson' && currentModule && currentLesson && (
                            <AcademyLessonPlayer
                                moduleOrder={currentModule.order}
                                lesson={currentLesson}
                                submitting={submitting}
                                onComplete={() => void handleCompleteLesson(currentLesson.lesson_id, currentModule.module_id)}
                            />
                        )}

                        {/* ================= QUIZ MODULE ================= */}
                        {view.type === 'quiz' && currentModule && (
                            <div className="space-y-5">
                                <div className="glass-card p-5">
                                    <h2 className="text-xl font-bold text-[var(--foreground)]">{ac('portal.quiz_label')} {currentModule.short_title}</h2>
                                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                                        {ac('portal.required_score', { score: currentModule.quiz.passing_score_percent })}
                                    </p>
                                </div>

                                {currentModule.quiz.questions.map((q: any, qIdx: number) => {
                                    const chosen = quizAnswers[q.question_id];
                                    const graded = quizResult?.results?.find((r: any) => r.question_id === q.question_id);
                                    return (
                                        <div key={q.question_id} className="glass-card space-y-3 p-5">
                                            <div className="text-sm font-bold text-[var(--foreground)]">
                                                {qIdx + 1}. {q.prompt}
                                            </div>
                                            <div className="space-y-2">
                                                {q.options.map((opt: string, optIdx: number) => {
                                                    const selected = chosen === optIdx;
                                                    const isRight = graded && graded.correct_index === optIdx;
                                                    const isWrong = graded && selected && !graded.is_correct;
                                                    return (
                                                        <button
                                                            key={optIdx}
                                                            disabled={Boolean(quizResult)}
                                                            onClick={() => setQuizAnswers((p) => ({ ...p, [q.question_id]: optIdx }))}
                                                            className={`w-full rounded-xl border px-4 py-3 text-left text-sm font-medium transition ${
                                                                isRight
                                                                    ? 'border-emerald-500 bg-emerald-500/15 text-[var(--foreground)]'
                                                                    : isWrong
                                                                    ? 'border-rose-500 bg-rose-500/15 text-[var(--foreground)]'
                                                                    : selected
                                                                    ? 'border-sky-500 bg-sky-500/15 text-[var(--foreground)]'
                                                                    : 'border-[var(--glass-border)] bg-[var(--surface-soft)] text-[var(--foreground)] hover:border-emerald-500/40'
                                                            }`}
                                                        >
                                                            {opt}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                            {graded && (
                                                <p className="text-xs italic text-[var(--text-secondary)]">{graded.explanation}</p>
                                            )}
                                        </div>
                                    );
                                })}

                                {quizResult ? (
                                    <div
                                        className={`glass-card p-5 ${
                                            quizResult.passed ? 'border-emerald-500/45 bg-emerald-500/10' : 'border-rose-500/45 bg-rose-500/10'
                                        }`}
                                    >
                                        <div className="text-base font-bold text-[var(--foreground)]">
                                            {ac('portal.score_result', { score: quizResult.score_percent, correct: quizResult.correct_count, total: quizResult.total_questions })}{' '}
                                            {quizResult.passed ? ac('portal.quiz_validated') : ac('portal.to_improve')}
                                        </div>
                                        <button
                                            onClick={() => {
                                                setQuizResult(null);
                                                setView({ type: 'module', moduleId: currentModule.module_id });
                                            }}
                                            className="mt-3 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                                        >
                                            {ac('portal.back_to_module')}
                                        </button>
                                    </div>
                                ) : (
                                    <button
                                        disabled={submitting}
                                        onClick={() => void handleSubmitQuiz(currentModule.module_id, currentModule.quiz.questions.length)}
                                        className="rounded-xl bg-emerald-600 px-6 py-3 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                                    >
                                        {submitting ? ac('portal.correcting') : ac('portal.validate_answers')}
                                    </button>
                                )}
                            </div>
                        )}

                        {/* ================= EXAMEN CHRONOMÉTRÉ ================= */}
                        {view.type === 'exam' && (() => {
                            const q = view.questions[examIdx];
                            const answered = Object.keys(examAnswers).length;
                            return (
                                <div className="space-y-5">
                                    <div className="glass-card flex flex-wrap items-center justify-between gap-3 p-4">
                                        <div className="text-sm font-bold text-[var(--foreground)]">
                                            {ac('portal.question_answered', { current: examIdx + 1, total: view.questions.length, answered })}
                                        </div>
                                        <div
                                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-sm font-bold ${
                                                remainingSec < 300
                                                    ? 'bg-rose-500/15 text-[var(--danger)]'
                                                    : 'bg-emerald-500/15 text-[var(--success)]'
                                            }`}
                                        >
                                            <Clock size={15} />
                                            {formatTimer(remainingSec)}
                                        </div>
                                    </div>

                                    <div className="glass-card space-y-3 p-6">
                                        <h3 className="text-lg font-bold text-[var(--foreground)]">{q.prompt}</h3>
                                        <div className="space-y-2 pt-2">
                                            {q.options.map((opt: string, idx: number) => {
                                                const selected = examAnswers[q.question_id] === idx;
                                                return (
                                                    <button
                                                        key={idx}
                                                        onClick={() => setExamAnswers((p) => ({ ...p, [q.question_id]: idx }))}
                                                        className={`w-full rounded-xl border px-4 py-3.5 text-left text-sm font-medium transition ${
                                                            selected
                                                                ? 'border-emerald-500 bg-emerald-500/15 text-[var(--foreground)]'
                                                                : 'border-[var(--glass-border)] bg-[var(--surface-soft)] text-[var(--foreground)] hover:border-emerald-500/40'
                                                        }`}
                                                    >
                                                        {opt}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between gap-3">
                                        <button
                                            disabled={examIdx === 0}
                                            onClick={() => setExamIdx((i) => Math.max(0, i - 1))}
                                            className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-semibold text-[var(--foreground)] disabled:opacity-40"
                                        >
                                            {ac('portal.previous')}
                                        </button>
                                        {examIdx < view.questions.length - 1 ? (
                                            <button
                                                onClick={() => setExamIdx((i) => Math.min(view.questions.length - 1, i + 1))}
                                                className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-500"
                                            >
                                                {ac('portal.next')}
                                            </button>
                                        ) : (
                                            <button
                                                disabled={submitting}
                                                onClick={() => void handleSubmitExam(view.attemptId)}
                                                className="rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                                            >
                                                {submitting ? ac('portal.correcting') : ac('portal.submit_exam', { answered, total: view.questions.length })}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            );
                        })()}

                        {/* ================= RÉSULTAT EXAMEN ================= */}
                        {view.type === 'exam_result' && (
                            <div className="space-y-6">
                                <div
                                    className={`glass-card p-6 ${
                                        view.result.passed ? 'border-emerald-500/45 bg-emerald-500/10' : 'border-rose-500/45 bg-rose-500/10'
                                    }`}
                                >
                                    <h2 className="text-2xl font-extrabold text-[var(--foreground)]">
                                        {view.result.passed ? ac('portal.congratulations_certified') : ac('portal.exam_not_validated')}
                                    </h2>
                                    <p className="mt-2 text-sm text-[var(--text-secondary)]">
                                        {ac('portal.exam_score_threshold', { score: view.result.score_percent, correct: view.result.correct_count, total: view.result.total_questions, threshold: view.result.passing_score_percent })}{view.result.mention ? ac('portal.mention', { mention: view.result.mention }) : ''}
                                    </p>
                                    {view.result.certificate && (
                                        <div className="mt-5 flex flex-wrap gap-3">
                                            <a
                                                href={academy.certificatePdfUrl(view.result.certificate.certificate_code)}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-500"
                                            >
                                                <Download size={16} />
                                                {ac('portal.download_certificate_pdf')}
                                            </a>
                                            <Link
                                                href={`/certificat/${view.result.certificate.certificate_code}`}
                                                className="inline-flex items-center gap-2 rounded-xl border border-[var(--glass-border)] bg-[var(--surface)] px-5 py-2.5 text-xs font-bold text-[var(--foreground)] hover:opacity-85"
                                            >
                                                <ExternalLink size={16} />
                                                {ac('portal.open_qr_verification')}
                                            </Link>
                                        </div>
                                    )}
                                </div>

                                <div className="glass-card p-6">
                                    <h3 className="text-sm font-bold uppercase tracking-wider text-[var(--text-muted)]">{ac('portal.detail_by_module')}</h3>
                                    <div className="mt-3 space-y-2">
                                        {(view.result.module_breakdown || []).map((mb: any) => (
                                            <div key={mb.module_id} className="flex items-center justify-between rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] px-4 py-2.5 text-sm">
                                                <span className="text-[var(--foreground)]">{mb.title}</span>
                                                <span className={`font-bold ${mb.percent >= 80 ? 'text-[var(--success)]' : 'text-[var(--warning)]'}`}>
                                                    {mb.correct}/{mb.total} ({mb.percent}%)
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                <button
                                    onClick={() => setView({ type: 'overview' })}
                                    className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface)] px-5 py-2.5 text-sm font-bold text-[var(--foreground)] hover:opacity-85"
                                >
                                    {ac('portal.back_to_academy')}
                                </button>
                            </div>
                        )}
                    </div>
                ) : null}
            </main>
        </div>
    );
}
