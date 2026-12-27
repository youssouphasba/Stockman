'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
    AlertTriangle,
    Award,
    CheckCircle2,
    Download,
    GraduationCap,
    Share2,
    ShieldCheck,
    XCircle,
} from 'lucide-react';
import { academy } from '@/services/api';
import { useTranslation } from 'react-i18next';
import { ac, activeLocale, isRtlLanguage } from '@/lib/i18nText';

function formatDate(iso?: string | null): string {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString(activeLocale(), { day: 'numeric', month: 'long', year: 'numeric' });
}

export default function CertificateVerifyPage() {
    const { i18n } = useTranslation();
    const language = i18n.language;
    const params = useParams<{ code: string }>();
    const code = String(params?.code || '').trim().toUpperCase();
    const [loading, setLoading] = useState(true);
    const [certificate, setCertificate] = useState<any | null>(null);
    const [notFound, setNotFound] = useState(false);
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        if (!code) {
            setNotFound(true);
            setLoading(false);
            return;
        }
        let cancelled = false;
        (async () => {
            try {
                const data = await academy.verifyCertificate(code);
                if (!cancelled) setCertificate(data);
            } catch {
                if (!cancelled) setNotFound(true);
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [code]);

    async function handleCopy() {
        try {
            await navigator.clipboard.writeText(window.location.href);
            setCopied(true);
            setTimeout(() => setCopied(false), 2500);
        } catch {
            /* ignore */
        }
    }

    return (
        <div lang={language} dir={isRtlLanguage(language) ? 'rtl' : 'ltr'} className="min-h-screen bg-[var(--background)] px-4 py-10 text-[var(--foreground)] sm:px-6">
            <div className="mx-auto max-w-3xl space-y-6">
                <div className="flex items-center justify-between">
                    <Link href="/academy" className="inline-flex items-center gap-2.5 text-[var(--foreground)]">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-[var(--success)]">
                            <GraduationCap size={20} />
                        </div>
                        <div>
                            <div className="text-sm font-bold text-[var(--foreground)]">Stockman Academy</div>
                            <div className="text-[11px] text-[var(--text-muted)]">{ac('certificate.official_verification')}</div>
                        </div>
                    </Link>
                    <Link
                        href="/academy"
                        className="rounded-lg border border-[var(--glass-border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--foreground)] hover:opacity-85"
                    >
                        {ac('certificate.discover_training')}
                    </Link>
                </div>

                {loading ? (
                    <div className="glass-card p-12 text-center text-sm text-[var(--text-muted)]">
                        {ac('certificate.verifying')} <span className="font-mono font-bold text-[var(--foreground)]">{code}</span>…
                    </div>
                ) : notFound || !certificate ? (
                    <div className="glass-card border-rose-500/40 bg-rose-500/10 p-10 text-center">
                        <XCircle size={42} className="mx-auto text-[var(--danger)]" />
                        <h1 className="mt-4 text-xl font-bold text-[var(--foreground)]">{ac('certificate.not_found')}</h1>
                        <p className="mt-2 text-sm text-[var(--text-secondary)]">
                            {ac('certificate.no_match', { code: code || '—' })}
                        </p>
                    </div>
                ) : (
                    <div className="glass-card overflow-hidden">
                        {/* Bandeau statut */}
                        <div
                            className={`flex flex-wrap items-center justify-between gap-3 px-6 py-4 ${
                                certificate.status === 'valid'
                                    ? 'border-b border-emerald-500/30 bg-emerald-500/15'
                                    : 'border-b border-rose-500/30 bg-rose-500/15'
                            }`}
                        >
                            <div className="flex items-center gap-2.5">
                                {certificate.status === 'valid' ? (
                                    <ShieldCheck size={22} className="text-[var(--success)]" />
                                ) : (
                                    <AlertTriangle size={22} className="text-[var(--danger)]" />
                                )}
                                <span
                                    className={`text-sm font-bold ${
                                        certificate.status === 'valid' ? 'text-[var(--success)]' : 'text-[var(--danger)]'
                                    }`}
                                >
                                    {certificate.status === 'valid'
                                        ? ac('certificate.authentic_valid')
                                        : ac('certificate.revoked')}
                                </span>
                            </div>
                            <span className="rounded-lg border border-[var(--glass-border)] bg-[var(--surface)] px-3 py-1 font-mono text-xs font-bold text-[var(--foreground)]">
                                {certificate.certificate_code}
                            </span>
                        </div>

                        <div className="space-y-6 p-6 sm:p-8">
                            <div>
                                <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-xs font-bold text-[var(--warning)]">
                                    <Award size={14} />
                                    {ac('certificate.skills_level', { level: certificate.level })}
                                </div>
                                <h1 className="mt-4 text-3xl font-extrabold text-[var(--foreground)]">{certificate.recipient_name}</h1>
                                {certificate.store_name && (
                                    <p className="mt-1 text-sm text-[var(--text-muted)]">{ac('certificate.business')} {certificate.store_name}</p>
                                )}
                                <p className="mt-4 text-lg font-bold text-[var(--success)]">{certificate.certificate_title}</p>
                            </div>

                            {certificate.status === 'revoked' && certificate.revoked_reason && (
                                <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-sm text-[var(--danger)]">
                                    {ac('certificate.revocation_reason')} {certificate.revoked_reason}
                                </div>
                            )}

                            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                                <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3.5">
                                    <div className="text-[11px] text-[var(--text-muted)]">{ac('certificate.issued_on')}</div>
                                    <div className="mt-0.5 text-sm font-bold text-[var(--foreground)]">{formatDate(certificate.issued_at)}</div>
                                </div>
                                <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3.5">
                                    <div className="text-[11px] text-[var(--text-muted)]">{ac('certificate.score_grade')}</div>
                                    <div className="mt-0.5 text-sm font-bold text-[var(--foreground)]">
                                        {certificate.score_percent != null ? `${certificate.score_percent}%` : '—'}
                                        {certificate.mention ? ` · ${certificate.mention}` : ''}
                                    </div>
                                </div>
                                <div className="col-span-2 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-3.5 sm:col-span-1">
                                    <div className="text-[11px] text-[var(--text-muted)]">{ac('certificate.signatory')}</div>
                                    <div className="mt-0.5 text-sm font-bold text-[var(--foreground)]">{certificate.signatory}</div>
                                </div>
                            </div>

                            {certificate.competencies?.length > 0 && (
                                <div>
                                    <div className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                                        {ac('certificate.verified_skills')}
                                    </div>
                                    <ul className="mt-3 space-y-2">
                                        {certificate.competencies.map((comp: string, i: number) => (
                                            <li key={i} className="flex items-start gap-2.5 text-sm text-[var(--text-secondary)]">
                                                <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[var(--success)]" />
                                                <span>{comp}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}

                            {certificate.status === 'valid' && (
                                <div className="flex flex-wrap gap-3 border-t border-[var(--glass-border)] pt-5">
                                    <a
                                        href={academy.certificatePdfUrl(certificate.certificate_code)}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-500"
                                    >
                                        <Download size={15} />
                                        {ac('certificate.download_official_pdf')}
                                    </a>
                                    <button
                                        onClick={() => void handleCopy()}
                                        className="inline-flex items-center gap-2 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] px-5 py-2.5 text-xs font-bold text-[var(--foreground)] hover:opacity-85"
                                    >
                                        <Share2 size={15} />
                                        {copied ? ac('certificate.link_copied') : ac('certificate.copy_verification_link')}
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
