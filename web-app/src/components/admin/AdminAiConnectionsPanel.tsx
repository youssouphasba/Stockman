'use client';

import React, { useEffect, useState } from 'react';
import { Bot, RefreshCw } from 'lucide-react';
import { admin as adminApi, type AdminAiConnector } from '../../services/api';
import { useFeedback } from '../ui/Feedback';
import Button from '../ui/Button';

type Props = { showToast: (message: string, type?: 'success' | 'error') => void };

// Interrupteur plateforme du connecteur IA (MCP/API), fermé par défaut.
// Agrégats seulement : aucune donnée de commerçant n'est affichée ici.
export default function AdminAiConnectionsPanel({ showToast }: Props) {
    const { confirm } = useFeedback();
    const [data, setData] = useState<AdminAiConnector | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const load = async () => {
        setLoading(true);
        setError(null);
        try {
            setData(await adminApi.getAiConnector());
        } catch (err: any) {
            setError(err?.message || 'Connecteur IA indisponible.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { void load(); }, []);

    const toggle = async () => {
        if (!data) return;
        const next = !data.enabled;
        const confirmed = await confirm({
            title: next ? 'Ouvrir les connexions IA ?' : 'Fermer les connexions IA ?',
            message: next
                ? 'Les commerçants pourront autoriser un client IA, boutique par boutique et droit par droit. Vérifiez d’abord le consentement, un appel en lecture, une écriture confirmée et la révocation sur une vraie boutique.'
                : 'Tous les clients IA seront refusés immédiatement, y compris ceux déjà autorisés. Les connexions resteront visibles par les commerçants et pourront être révoquées.',
            confirmLabel: next ? 'Ouvrir' : 'Fermer',
            danger: !next,
        });
        if (!confirmed) return;
        setSaving(true);
        try {
            setData(await adminApi.setAiConnector(next));
            showToast(next ? 'Connexions IA ouvertes.' : 'Connexions IA fermées.');
        } catch (err: any) {
            showToast(err?.message || 'Modification impossible.', 'error');
        } finally {
            setSaving(false);
        }
    };

    if (loading && !data) {
        return <div className="glass-card p-10 text-center text-sm text-slate-400">Chargement du connecteur IA…</div>;
    }
    if (!data) {
        return (
            <div className="glass-card border border-rose-500/30 p-6">
                <p className="flex items-center gap-2 text-sm font-black text-white"><Bot size={16} /> Connexions IA (MCP/API)</p>
                <p className="mt-2 text-sm text-rose-300">{error}</p>
                <Button variant="secondary" size="sm" className="mt-4" onClick={() => void load()}>
                    <RefreshCw size={14} /> Réessayer
                </Button>
            </div>
        );
    }

    return (
        <div className="glass-card p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="max-w-2xl">
                    <h3 className="flex items-center gap-2 text-base font-black uppercase tracking-tighter text-white">
                        <Bot size={16} /> Connexions IA (MCP/API)
                    </h3>
                    <p className="mt-1 text-xs leading-5 text-slate-400">
                        Le commerçant autorise son client IA par OAuth, pour une seule boutique et des droits
                        séparés en lecture et en écriture. Fermé par défaut : n’ouvrez qu’après le test complet
                        sur une vraie boutique.
                    </p>
                    <code className="mt-3 block break-all rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-emerald-200">
                        {data.mcp_url}
                    </code>
                </div>
                <div className="flex items-center gap-3">
                    <span className={data.enabled ? 'text-sm font-bold text-emerald-300' : 'text-sm font-bold text-rose-300'}>
                        {data.enabled ? 'Ouvert' : 'Fermé'}
                    </span>
                    <button
                        type="button"
                        role="switch"
                        aria-checked={data.enabled}
                        aria-label={`Connexions IA : ${data.enabled ? 'ouvertes' : 'fermées'}`}
                        disabled={saving}
                        onClick={() => void toggle()}
                        className={`relative h-7 w-14 shrink-0 rounded-full transition disabled:opacity-50 ${data.enabled ? 'bg-primary' : 'bg-slate-700'}`}
                    >
                        <span className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-white transition-transform ${data.enabled ? 'translate-x-7' : 'translate-x-0'}`} />
                    </button>
                    <button type="button" onClick={() => void load()} disabled={loading} className="p-2 text-slate-400 transition hover:text-white disabled:opacity-50" aria-label="Recharger le connecteur IA">
                        <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
                    </button>
                </div>
            </div>
            <dl className="mt-5 grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
                {[
                    ['Connexions actives', data.connections_active],
                    ['Nouvelles connexions (30 jours)', data.connections_30d],
                    ['Appels (30 jours)', data.calls_30d],
                    ['Écritures (30 jours)', data.writes_30d],
                    ['Refus (30 jours)', data.denied_30d],
                    ['Erreurs (30 jours)', data.errors_30d],
                    ['Connexions révoquées', data.connections_revoked],
                ].map(([label, value]) => (
                    <div key={label} className="rounded-xl border border-white/10 bg-white/5 px-4 py-3">
                        <dt className="text-xs text-slate-500">{label}</dt>
                        <dd className="mt-1 text-lg font-black text-white">{value}</dd>
                    </div>
                ))}
            </dl>
            {data.top_tools_30d.length ? (
                <p className="mt-4 text-xs text-slate-500">
                    Outils les plus appelés : {data.top_tools_30d.map((item) => `${item.tool} (${item.calls})`).join(' · ')}
                </p>
            ) : null}
            {data.updated_at || data.updated_by ? (
                <p className="mt-3 text-xs text-slate-500">
                    Dernière modification{data.updated_at ? ` le ${new Date(data.updated_at).toLocaleString('fr-FR')}` : ''}
                    {data.updated_by ? ` par ${data.updated_by}` : ''}.
                </p>
            ) : null}
        </div>
    );
}
