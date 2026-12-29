'use client';

import React from 'react';
import { Activity, Info, Target, X } from 'lucide-react';

export function hasSufficientHealthData(healthScore: any): boolean {
    if (!healthScore) return false;
    if (typeof healthScore.has_sufficient_data === 'boolean') {
        return healthScore.has_sufficient_data;
    }
    return Number(healthScore.revenue_30d ?? 0) > 0 || Number(healthScore.previous_revenue ?? 0) > 0;
}

export function hasSufficientPredictionData(prediction: any): boolean {
    if (!prediction) return false;
    if (typeof prediction.has_sufficient_data === 'boolean') {
        return prediction.has_sufficient_data;
    }
    return Number(prediction.current_revenue ?? 0) > 0 || Number(prediction.prev_month_revenue ?? 0) > 0;
}

export function resolveHealthComponentPoints(
    healthScore: any,
    key: 'margin' | 'rotation' | 'debt_recovery' | 'trend',
    max: number
): number {
    if (!hasSufficientHealthData(healthScore)) return 0;
    const breakdownKey = key === 'debt_recovery' ? 'debt' : key;
    const bd = healthScore?.breakdown?.[breakdownKey];
    if (bd && typeof bd.points === 'number') {
        return Math.min(Math.max(bd.points, 0), max);
    }
    const raw = Number(healthScore?.components?.[key] ?? 0);
    const looksUnweighted =
        !bd?.max_points &&
        (raw > max ||
            Number(healthScore?.components?.debt_recovery ?? 0) > 20 ||
            Number(healthScore?.components?.trend ?? 0) > 30);
    if (looksUnweighted) {
        return Math.round(Math.min(Math.max(raw, 0), 100) * (max / 100));
    }
    return Math.min(Math.max(raw, 0), max);
}

export function InsightInfoButton({
    onClick,
    label,
    accent = 'emerald',
}: {
    onClick: () => void;
    label: string;
    accent?: 'emerald' | 'violet';
}) {
    const toneClass =
        accent === 'violet'
            ? 'text-violet-500 hover:bg-violet-500/15 border-violet-500/25'
            : 'text-emerald-500 hover:bg-emerald-500/15 border-emerald-500/25';

    return (
        <button
            type="button"
            onClick={(e) => {
                e.stopPropagation();
                onClick();
            }}
            aria-label={label}
            title={label}
            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-colors ${toneClass}`}
        >
            <Info size={14} />
        </button>
    );
}

interface BusinessInsightInfoModalProps {
    type: 'health' | 'prediction' | null;
    onClose: () => void;
    healthScore?: any;
    prediction?: any;
    formatCurrency: (amount: number) => string;
}

export default function BusinessInsightInfoModal({
    type,
    onClose,
    healthScore,
    prediction,
    formatCurrency,
}: BusinessInsightInfoModalProps) {
    if (!type) return null;

    const healthReady = hasSufficientHealthData(healthScore);
    const predictionReady = hasSufficientPredictionData(prediction);

    const marginBd = healthScore?.breakdown?.margin;
    const rotationBd = healthScore?.breakdown?.rotation;
    const debtBd = healthScore?.breakdown?.debt;
    const trendBd = healthScore?.breakdown?.trend;

    const marginPts = resolveHealthComponentPoints(healthScore, 'margin', 30);
    const rotationPts = resolveHealthComponentPoints(healthScore, 'rotation', 20);
    const debtPts = resolveHealthComponentPoints(healthScore, 'debt_recovery', 20);
    const trendPts = resolveHealthComponentPoints(healthScore, 'trend', 30);

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
            onClick={onClose}
        >
            <div
                className="theme-bg-card theme-text theme-border relative max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-2xl border p-6 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-3 border-b theme-border pb-4">
                    <div className="flex items-center gap-2.5">
                        {type === 'health' ? (
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-500">
                                <Activity size={18} />
                            </div>
                        ) : (
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-violet-500">
                                <Target size={18} />
                            </div>
                        )}
                        <div>
                            <h3 className="text-base font-black theme-text">
                                {type === 'health'
                                    ? 'Comprendre le score Santé Business'
                                    : 'Comprendre la Projection fin de mois'}
                            </h3>
                            <p className="text-xs theme-text-muted">
                                {type === 'health'
                                    ? 'Note globale sur 100 calculée sur vos données réelles'
                                    : 'Estimation basée sur votre rythme de ventes réel'}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Fermer"
                        className="rounded-lg p-1.5 theme-text-muted transition hover:bg-slate-500/10"
                    >
                        <X size={18} />
                    </button>
                </div>

                {type === 'health' ? (
                    <div className="mt-4 space-y-4 text-sm">
                        <p className="text-xs leading-relaxed theme-text-muted">
                            Ce score synthétise 4 indicateurs complémentaires sur la période sélectionnée (30 jours par défaut). Il s’active automatiquement dès vos premières ventes enregistrées.
                        </p>

                        <div className="space-y-2.5">
                            <div className="rounded-xl border theme-border p-3">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-bold theme-text">1. Marge brute</span>
                                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-black text-emerald-600 dark:text-emerald-400">
                                        {healthReady ? `${marginPts}/30 pts` : 'Barème : 30 pts'}
                                    </span>
                                </div>
                                <p className="mt-1 text-xs leading-relaxed theme-text-muted">
                                    Rentabilité calculée sur les articles vendus ayant un prix d’achat renseigné (score maximal à partir de 50 % de marge brute).
                                    {healthReady && (
                                        marginBd?.has_cost_data === false
                                            ? ' Renseignez vos prix d’achat pour activer le calcul de la marge.'
                                            : typeof marginBd?.value === 'number'
                                                ? ` Actuel : ${marginBd.value} %.`
                                                : ''
                                    )}
                                </p>
                            </div>

                            <div className="rounded-xl border theme-border p-3">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-bold theme-text">2. Rotation du stock</span>
                                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-black text-emerald-600 dark:text-emerald-400">
                                        {healthReady ? `${rotationPts}/20 pts` : 'Barème : 20 pts'}
                                    </span>
                                </div>
                                <p className="mt-1 text-xs leading-relaxed theme-text-muted">
                                    Vitesse d’écoulement des produits vendus par rapport à la valeur d’achat de votre stock disponible, variantes incluses (score maximal à 2 rotations sur la période).
                                    {healthReady && typeof rotationBd?.value === 'number' ? ` Actuel : ${rotationBd.value}x.` : ''}
                                </p>
                            </div>

                            <div className="rounded-xl border theme-border p-3">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-bold theme-text">3. Recouvrement clients</span>
                                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-black text-emerald-600 dark:text-emerald-400">
                                        {healthReady ? `${debtPts}/20 pts` : 'Barème : 20 pts'}
                                    </span>
                                </div>
                                <p className="mt-1 text-xs leading-relaxed theme-text-muted">
                                    Poids des ventes à crédit non encaissées face au chiffre d’affaires (20/20 lorsqu’il n’y a aucun impayé ; diminue lorsque les dettes dépassent 10 % du CA).
                                    {healthReady && typeof debtBd?.value === 'number' ? ` Encours : ${formatCurrency(debtBd.value)}.` : ''}
                                </p>
                            </div>

                            <div className="rounded-xl border theme-border p-3">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-bold theme-text">4. Tendance du chiffre d’affaires</span>
                                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-black text-emerald-600 dark:text-emerald-400">
                                        {healthReady ? `${trendPts}/30 pts` : 'Barème : 30 pts'}
                                    </span>
                                </div>
                                <p className="mt-1 text-xs leading-relaxed theme-text-muted">
                                    Évolution du chiffre d’affaires par rapport à la période précédente équivalente (15/30 à activité stable, jusqu’à 30/30 à +50 % de croissance).
                                    {healthReady && trendBd?.has_previous_period === false
                                        ? ' Première période active détectée (base neutre 21/30).'
                                        : healthReady && typeof trendBd?.value === 'number'
                                            ? ` Évolution : ${trendBd.value >= 0 ? '+' : ''}${trendBd.value} %.`
                                            : ''}
                                </p>
                            </div>
                        </div>

                        <div className="rounded-xl bg-emerald-500/10 p-3 text-xs leading-relaxed theme-text">
                            <strong>Repères :</strong> <strong>70 à 100</strong> = santé solide (vert) · <strong>40 à 69</strong> = points à surveiller (orange) · <strong>moins de 40</strong> = actions correctives recommandées (rouge).
                        </div>
                    </div>
                ) : (
                    <div className="mt-4 space-y-4 text-sm">
                        <p className="text-xs leading-relaxed theme-text-muted">
                            Cette carte estime le chiffre d’affaires total que votre boutique peut atteindre à la fin du mois civil en cours, à partir de vos ventes réellement encaissées.
                        </p>

                        <div className="space-y-2.5">
                            <div className="rounded-xl border theme-border p-3">
                                <span className="font-bold theme-text">1. Rythme quotidien réel</span>
                                <p className="mt-1 text-xs leading-relaxed theme-text-muted">
                                    Stockman divise votre chiffre d’affaires du mois par le nombre de jours écoulés depuis le début du mois (ou depuis l’ouverture de votre boutique si elle a été créée ce mois-ci), puis projette ce rythme sur les jours restants.
                                    {predictionReady && typeof prediction?.daily_pace === 'number'
                                        ? ` Rythme actuel : ${formatCurrency(prediction.daily_pace)} / jour.`
                                        : ''}
                                </p>
                            </div>

                            <div className="rounded-xl border theme-border p-3">
                                <span className="font-bold theme-text">2. Prise en compte de l’historique</span>
                                <p className="mt-1 text-xs leading-relaxed theme-text-muted">
                                    Si votre boutique dispose d’un historique sur les 1 ou 2 mois précédents, celui-ci pondère les jours restants en début de mois pour stabiliser l’estimation face aux journées creuses ou exceptionnelles.
                                </p>
                            </div>

                            <div className="rounded-xl border theme-border p-3">
                                <span className="font-bold theme-text">3. Indice de confiance</span>
                                <p className="mt-1 text-xs leading-relaxed theme-text-muted">
                                    L’indice dépend du nombre réel de jours avec ventes ce mois-ci et de votre recul historique : <strong>Faible</strong> en tout début d’activité, <strong>Moyenne</strong> dès 3 jours de ventes constatés, et <strong>Élevée</strong> après 10 à 15 jours d’activité régulière.
                                </p>
                            </div>
                        </div>
                    </div>
                )}

                <div className="mt-5 flex justify-end">
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-xl bg-primary px-5 py-2 text-xs font-bold text-white transition hover:opacity-90"
                    >
                        Compris
                    </button>
                </div>
            </div>
        </div>
    );
}
