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
                    setDisabledReason(err?.message || 'Stockman Academy n’est pas encore activée pour votre compte.');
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
                setDisabledReason('Stockman Academy ouvrira prochainement. Restez attentif aux annonces dans votre application Stockman.');
                setPublicData(null);
            } else {
                setPublicData(pub);
            }
        } catch (err: any) {
            setError(err?.message || 'Impossible de charger Stockman Academy.');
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
            setError(err?.message || 'Impossible de valider cette leçon.');
        } finally {
            setSubmitting(false);
        }
    }

    async function handleSubmitQuiz(moduleId: string, totalQuestions: number) {
        if (Object.keys(quizAnswers).length < totalQuestions) {
            setError('Répondez à toutes les questions avant de valider le quiz.');
            return;
        }
        setSubmitting(true);
        setError(null);
        try {
            const res = await academy.submitModuleQuiz(moduleId, quizAnswers);
            setQuizResult(res);
            await loadData();
        } catch (err: any) {
            setError(err?.message || 'Impossible de corriger le quiz.');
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
            setError(err?.message || 'Impossible de lancer l’examen.');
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
            setError(err?.message || 'Impossible de soumettre l’examen.');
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
        <div className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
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
                                Formation certifiante en gestion de commerce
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
                                title="Actualiser"
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--glass-border)] bg-[var(--surface-soft)] px-2.5 py-2 text-xs font-semibold text-[var(--foreground)] transition hover:opacity-85 sm:px-3"
                            >
                                <RefreshCw size={14} />
                                <span className="hidden sm:inline">Actualiser</span>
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
                        <p className="text-sm">Chargement de Stockman Academy…</p>
                    </div>
                ) : disabledReason ? (
                    <div className="glass-card mx-auto max-w-xl p-10 text-center">
                        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-[var(--success)]">
                            <GraduationCap size={28} />
                        </div>
                        <h2 className="mt-5 text-2xl font-extrabold text-[var(--foreground)]">Stockman Academy arrive bientôt</h2>
                        <p className="mt-2 text-sm text-[var(--text-secondary)]">{disabledReason}</p>
                        <Link
                            href="/"
                            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-500"
                        >
                            Retour à Stockman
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
                                                    Niveau {t.level} · {t.required_plan === 'enterprise' ? 'Plan Enterprise' : 'Starter, Pro & Enterprise'}
                                                </div>
                                                <div className="mt-0.5 text-sm font-bold text-[var(--foreground)]">{t.title}</div>
                                                <div className="mt-1 text-xs text-[var(--text-muted)]">
                                                    {t.total_modules} modules · {t.total_lessons} leçons · {t.estimated_hours} h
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
                                            NIVEAU {track.level} ·{' '}
                                            {track.required_plan === 'enterprise'
                                                ? 'INCLUS AVEC LE PLAN ENTERPRISE'
                                                : 'ACCESSIBLE DÈS STARTER, PRO ET ENTERPRISE'}
                                        </span>
                                        <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-[var(--foreground)] sm:text-4xl">
                                            {track.title}
                                        </h2>
                                        <p className="mt-3 max-w-3xl text-base text-[var(--text-secondary)]">{track.subtitle}</p>

                                        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
                                            <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-4">
                                                <div className="text-2xl font-extrabold text-[var(--foreground)]">{track.total_modules}</div>
                                                <div className="text-xs text-[var(--text-muted)]">Modules pratiques</div>
                                            </div>
                                            <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-4">
                                                <div className="text-2xl font-extrabold text-[var(--foreground)]">{track.total_lessons}</div>
                                                <div className="text-xs text-[var(--text-muted)]">Leçons illustrées</div>
                                            </div>
                                            <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-4">
                                                <div className="text-2xl font-extrabold text-[var(--foreground)]">{track.estimated_hours} h</div>
                                                <div className="text-xs text-[var(--text-muted)]">À votre rythme</div>
                                            </div>
                                            <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-4">
                                                <div className="text-2xl font-extrabold text-[var(--success)]">QR + PDF</div>
                                                <div className="text-xs text-[var(--text-muted)]">Certificat vérifiable</div>
                                            </div>
                                        </div>

                                        <div className="mt-8 flex flex-wrap gap-3">
                                            <Link
                                                href="/"
                                                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-emerald-500"
                                            >
                                                Se connecter pour démarrer
                                                <ChevronRight size={16} />
                                            </Link>
                                        </div>
                                    </section>

                                    <section className="space-y-4">
                                        <h3 className="text-lg font-bold text-[var(--foreground)]">
                                            Programme détaillé ({track.total_modules} modules + {track.total_modules} missions réelles)
                                        </h3>
                                        <div className="grid gap-4 md:grid-cols-2">
                                            {track.modules.map((mod: any) => (
                                                <div key={mod.module_id} className="glass-card p-5">
                                                    <div className="text-xs font-bold text-[var(--success)]">MODULE {mod.order} · {mod.estimated_minutes} MIN</div>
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
                                                        <span className="font-bold text-[var(--warning)]">Mission réelle :</span> {mod.mission.title}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </section>

                                    <section className="glass-card border-amber-500/35 p-6">
                                        <div className="text-xs font-bold uppercase tracking-wider text-[var(--warning)]">
                                            Évolution · Passerelle directe vers Enterprise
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
                                Retour
                            </button>
                        )}

                        {view.type === 'overview' && (
                            <>
                                {dashboard.admin_preview && (
                                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-3 text-xs font-semibold text-[var(--foreground)]">
                                        Mode aperçu administrateur : Stockman Academy est actuellement désactivée pour les commerçants. Activez-la dans Admin &gt; Academy quand vous êtes prêt.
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
                                                                Niveau {t.level} · {t.code}
                                                            </span>
                                                            {t.certified && (
                                                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-[var(--success)]">
                                                                    <CheckCircle2 size={11} />
                                                                    Certifié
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
                                                            {t.lessons_completed}/{t.total_lessons} leçons · {t.total_modules} modules · {t.estimated_hours} h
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
                                                        Parcours Niveau {dashboard.track.level} inclus avec Stockman Enterprise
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
                                                Passer à Enterprise
                                                <ChevronRight size={14} />
                                            </Link>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 pt-1">
                                            <input
                                                type="text"
                                                value={accessCodeInput}
                                                onChange={(e) => setAccessCodeInput(e.target.value.toUpperCase())}
                                                placeholder={`Ou saisissez un code cohorte Niveau ${dashboard.track.level}`}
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
                                                        setError(err?.message || 'Code invalide.');
                                                    } finally {
                                                        setSubmitting(false);
                                                    }
                                                }}
                                                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                                            >
                                                Débloquer avec un code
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
                                                    Certificat officiel obtenu · {dashboard.certificate.certificate_code}
                                                </div>
                                                <h2 className="mt-2 text-2xl font-extrabold text-[var(--foreground)]">
                                                    {dashboard.certificate.certificate_title}
                                                </h2>
                                                <p className="mt-1 text-sm text-[var(--text-secondary)]">
                                                    Titulaire : <strong className="text-[var(--foreground)]">{dashboard.certificate.recipient_name}</strong> · Score :{' '}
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
                                                    Télécharger le PDF
                                                </a>
                                                <Link
                                                    href={`/certificat/${dashboard.certificate.certificate_code}`}
                                                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--glass-border)] bg-[var(--surface)] px-4 py-2.5 text-xs font-bold text-[var(--foreground)] hover:opacity-85"
                                                >
                                                    <ExternalLink size={15} />
                                                    Page de vérification
                                                </Link>
                                                <button
                                                    onClick={() => void copyVerifyLink(dashboard.certificate)}
                                                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--glass-border)] bg-[var(--surface)] px-4 py-2.5 text-xs font-bold text-[var(--foreground)] hover:opacity-85"
                                                >
                                                    <Share2 size={15} />
                                                    {copiedCode === dashboard.certificate.certificate_code ? 'Lien copié !' : 'Copier le lien'}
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
                                                NIVEAU {dashboard.track.level} · {dashboard.track.estimated_hours} H · PLAN {String(dashboard.learner.plan || 'starter').toUpperCase()}
                                            </span>
                                            <h2 className="mt-3 text-2xl font-extrabold text-[var(--foreground)]">{dashboard.track.title}</h2>
                                            <p className="mt-1 text-sm text-[var(--text-secondary)]">{dashboard.track.subtitle}</p>
                                        </div>
                                        <div className="text-right">
                                            <div className="text-3xl font-extrabold text-[var(--success)]">{dashboard.progress.overall_percent}%</div>
                                            <div className="text-xs text-[var(--text-muted)]">Progression globale</div>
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
                                            <div className="text-xs text-[var(--text-muted)]">Leçons validées</div>
                                        </div>
                                        <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3 text-center">
                                            <div className="text-lg font-bold text-[var(--foreground)]">
                                                {dashboard.progress.quizzes_passed}/{dashboard.progress.quizzes_total}
                                            </div>
                                            <div className="text-xs text-[var(--text-muted)]">Quiz réussis</div>
                                        </div>
                                        <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3 text-center">
                                            <div className="text-lg font-bold text-[var(--foreground)]">
                                                {dashboard.progress.missions_completed}/{dashboard.progress.missions_total}
                                            </div>
                                            <div className="text-xs text-[var(--text-muted)]">Missions réelles boutique</div>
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
                                                    <span className="text-xs font-bold text-[var(--success)]">MODULE {mod.order}</span>
                                                    {mod.module_completed && (
                                                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-bold text-[var(--success)]">
                                                            <CheckCircle2 size={13} />
                                                            Complet
                                                        </span>
                                                    )}
                                                </div>
                                                <h3 className="mt-1 text-base font-bold text-[var(--foreground)]">{mod.title}</h3>
                                                <p className="mt-1 text-xs text-[var(--text-secondary)]">{mod.summary}</p>
                                                <div className="mt-4 flex flex-wrap gap-2 text-xs">
                                                    <span className="rounded-full border border-[var(--glass-border)] bg-[var(--surface-soft)] px-2.5 py-1 text-[var(--text-secondary)]">
                                                        Leçons : {mod.lessons_completed}/{mod.lessons_total}
                                                    </span>
                                                    <span
                                                        className={`rounded-full px-2.5 py-1 font-medium ${
                                                            mod.quiz.passed
                                                                ? 'bg-emerald-500/15 text-[var(--success)]'
                                                                : 'border border-[var(--glass-border)] bg-[var(--surface-soft)] text-[var(--text-secondary)]'
                                                        }`}
                                                    >
                                                        {mod.quiz.passed ? `Quiz : ${mod.quiz.best_score_percent}%` : 'Quiz à faire'}
                                                    </span>
                                                    <span
                                                        className={`rounded-full px-2.5 py-1 font-medium ${
                                                            mod.mission.completed
                                                                ? 'bg-emerald-500/15 text-[var(--success)]'
                                                                : 'bg-amber-500/15 text-[var(--warning)]'
                                                        }`}
                                                    >
                                                        Mission : {Math.min(mod.mission.current, mod.mission.target)}/{mod.mission.target}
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
                                                        Réservé au plan Enterprise
                                                    </>
                                                ) : (
                                                    <>
                                                        Ouvrir le module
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
                                        <h3 className="text-lg font-bold text-[var(--foreground)]">Examen final certifiant</h3>
                                    </div>
                                    <p className="mt-1 text-sm text-[var(--text-secondary)]">
                                        {dashboard.track.exam_question_count} questions tirées aléatoirement · {dashboard.track.exam_duration_minutes} minutes · Seuil de réussite :{' '}
                                        <strong className="text-[var(--foreground)]">{dashboard.track.passing_score_percent}%</strong>.
                                    </p>

                                    {dashboard.progress.exam_eligible ? (
                                        <div className="mt-4 grid gap-4 md:grid-cols-2">
                                            <div>
                                                <label className="block text-xs font-semibold text-[var(--text-muted)]">Nom complet sur le certificat</label>
                                                <input
                                                    type="text"
                                                    value={recipientName}
                                                    onChange={(e) => setRecipientName(e.target.value)}
                                                    className="mt-1 w-full rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] px-3 py-2.5 text-sm text-[var(--foreground)]"
                                                    placeholder="Votre nom complet"
                                                />
                                            </div>
                                            <div>
                                                <label className="flex items-center gap-2 text-xs font-semibold text-[var(--text-muted)]">
                                                    <input
                                                        type="checkbox"
                                                        checked={showStoreName}
                                                        onChange={(e) => setShowStoreName(e.target.checked)}
                                                    />
                                                    Afficher le nom de ma boutique
                                                </label>
                                                <input
                                                    type="text"
                                                    disabled={!showStoreName}
                                                    value={storeName}
                                                    onChange={(e) => setStoreName(e.target.value)}
                                                    className="mt-1 w-full rounded-xl border border-[var(--glass-border)] bg-[var(--input-bg)] px-3 py-2.5 text-sm text-[var(--foreground)] disabled:opacity-40"
                                                    placeholder="Nom de votre boutique"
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
                                                        ? 'Préparation…'
                                                        : dashboard.certificate
                                                        ? 'Repasser l’examen pour améliorer ma mention'
                                                        : 'Lancer l’examen certifiant'}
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
                                                        : `Validez toutes les leçons (${dashboard.progress.lessons_completed}/${dashboard.progress.lessons_total}), les ${dashboard.progress.quizzes_total} quiz (${dashboard.progress.quizzes_passed}/${dashboard.progress.quizzes_total}) et les ${dashboard.progress.missions_total} missions réelles (${dashboard.progress.missions_completed}/${dashboard.progress.missions_total}) pour débloquer l’examen.`}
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
                                                            placeholder="Saisissez un code d’accès Stockman Academy"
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
                                                                    setError(err?.message || 'Code invalide.');
                                                                } finally {
                                                                    setSubmitting(false);
                                                                }
                                                            }}
                                                            className="rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                                                        >
                                                            Activer le code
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
                                            Niveau 2 · Disponible · Plan Enterprise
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
                                                            Voir le programme N2
                                                        </button>
                                                        <Link
                                                            href="/pricing"
                                                            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
                                                        >
                                                            Découvrir Enterprise
                                                            <ChevronRight size={14} />
                                                        </Link>
                                                    </div>
                                                </>
                                            ) : (
                                                <button
                                                    onClick={() => handleSelectTrack('pilotage_enterprise')}
                                                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-500"
                                                >
                                                    Ouvrir le Niveau 2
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
                                    <div className="text-xs font-bold text-[var(--success)]">MODULE {currentModule.order}</div>
                                    <h2 className="mt-1 text-2xl font-extrabold text-[var(--foreground)]">{currentModule.title}</h2>
                                    <p className="mt-1 text-sm text-[var(--text-secondary)]">{currentModule.summary}</p>
                                </div>

                                <div className="space-y-3">
                                    <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">Leçons du module</h3>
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
                                                    {lesson.duration_minutes} min · {lesson.summary}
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
                                            <h3 className="text-sm font-bold">Mission pratique réelle sur votre boutique</h3>
                                        </div>
                                        <span className="text-sm font-bold text-[var(--foreground)]">
                                            {Math.min(currentModule.mission.current, currentModule.mission.target)} / {currentModule.mission.target}
                                        </span>
                                    </div>
                                    <p className="mt-2 text-sm font-semibold text-[var(--foreground)]">{currentModule.mission.title}</p>
                                    <p className="mt-1 text-xs text-[var(--text-secondary)]">{currentModule.mission.description}</p>
                                    <p className="mt-2 text-xs font-semibold text-[var(--success)]">Où le faire : {currentModule.mission.app_hint}</p>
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
                                        ? `Refaire le quiz (meilleur score : ${currentModule.quiz.best_score_percent}%)`
                                        : `Passer le quiz du module (${currentModule.quiz.questions.length} questions)`}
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
                                    <h2 className="text-xl font-bold text-[var(--foreground)]">Quiz · {currentModule.short_title}</h2>
                                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                                        Score requis : {currentModule.quiz.passing_score_percent}% pour valider ce module.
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
                                            Score : {quizResult.score_percent}% ({quizResult.correct_count}/{quizResult.total_questions}) —{' '}
                                            {quizResult.passed ? 'Quiz validé !' : 'À retravailler'}
                                        </div>
                                        <button
                                            onClick={() => {
                                                setQuizResult(null);
                                                setView({ type: 'module', moduleId: currentModule.module_id });
                                            }}
                                            className="mt-3 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                                        >
                                            Retour au module
                                        </button>
                                    </div>
                                ) : (
                                    <button
                                        disabled={submitting}
                                        onClick={() => void handleSubmitQuiz(currentModule.module_id, currentModule.quiz.questions.length)}
                                        className="rounded-xl bg-emerald-600 px-6 py-3 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                                    >
                                        {submitting ? 'Correction…' : 'Valider mes réponses'}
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
                                            Question {examIdx + 1} / {view.questions.length} · {answered} répondue(s)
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
                                            Précédent
                                        </button>
                                        {examIdx < view.questions.length - 1 ? (
                                            <button
                                                onClick={() => setExamIdx((i) => Math.min(view.questions.length - 1, i + 1))}
                                                className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-500"
                                            >
                                                Suivant
                                            </button>
                                        ) : (
                                            <button
                                                disabled={submitting}
                                                onClick={() => void handleSubmitExam(view.attemptId)}
                                                className="rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                                            >
                                                {submitting ? 'Correction…' : `Soumettre l'examen (${answered}/${view.questions.length})`}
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
                                        {view.result.passed ? 'Félicitations ! Certification obtenue' : 'Examen non validé cette fois'}
                                    </h2>
                                    <p className="mt-2 text-sm text-[var(--text-secondary)]">
                                        Score : <strong className="text-[var(--foreground)]">{view.result.score_percent}%</strong> ({view.result.correct_count}/{view.result.total_questions}) · Seuil :{' '}
                                        {view.result.passing_score_percent}%{view.result.mention ? ` · Mention : ${view.result.mention}` : ''}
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
                                                Télécharger le certificat PDF
                                            </a>
                                            <Link
                                                href={`/certificat/${view.result.certificate.certificate_code}`}
                                                className="inline-flex items-center gap-2 rounded-xl border border-[var(--glass-border)] bg-[var(--surface)] px-5 py-2.5 text-xs font-bold text-[var(--foreground)] hover:opacity-85"
                                            >
                                                <ExternalLink size={16} />
                                                Ouvrir la page de vérification QR
                                            </Link>
                                        </div>
                                    )}
                                </div>

                                <div className="glass-card p-6">
                                    <h3 className="text-sm font-bold uppercase tracking-wider text-[var(--text-muted)]">Détail par module</h3>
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
                                    Retour à Stockman Academy
                                </button>
                            </div>
                        )}
                    </div>
                ) : null}
            </main>
        </div>
    );
}
