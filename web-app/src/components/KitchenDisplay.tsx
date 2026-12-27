'use client';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
    ChefHat, Clock, RefreshCw, CheckCircle2, CheckCheck,
    Utensils, Zap, Coffee, Salad, Beef,
} from 'lucide-react';
import { DEFAULT_KITCHEN_STATIONS, matchesKitchenStation } from '../../../shared/restaurant';
import { trWeb, getWebLocale } from '../lib/webText';
import { useTranslation } from 'react-i18next';

// ─── API helper (request not exported from api.ts) ────────────────────────────

const API_URL = '';

async function apiRequest<T>(
    path: string,
    method: string = 'GET',
    body?: unknown
): Promise<T> {
    const hasJsonBody = body !== undefined && body !== null;
    const res = await fetch(`${API_URL}/api${path}`, {
        method,
        credentials: 'include',
        headers: {
            ...(hasJsonBody ? { 'Content-Type': 'application/json' } : {}),
        },
        body: hasJsonBody ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: 'Erreur serveur' }));
        throw new Error(err.detail || 'Erreur serveur');
    }
    return res.json();
}

// ─── Types ────────────────────────────────────────────────────────────────────

interface KitchenItem {
    item_idx?: number;
    product_id?: string;
    product_name: string;
    quantity: number;
    station?: string;
    notes?: string;
    item_notes?: string;
    selected_modifiers?: Array<{ group_name?: string; option_name?: string }>;
    combo_choices?: Array<{ label?: string; product_name?: string }>;
    ready?: boolean;
}

interface KitchenTicket {
    sale_id: string;
    daily_order_number?: number | null;
    service_type?: string;
    table_name?: string;
    table_id?: string;
    kitchen_sent_at: string;
    covers?: number;
    notes?: string;
    status: string;
    items: KitchenItem[];
    // Local state only
    _localReadyItems?: Set<number>;
    _served?: boolean;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const URGENCY_THRESHOLD_MS = 15 * 60 * 1000; // 15 minutes

type StationTab = 'all' | 'entrees' | 'plats' | 'desserts' | 'boissons';

const STATION_TABS: { key: StationTab; label: string; icon: React.ReactNode; keywords: string[] }[] = [
    { key: 'all', get label() { return trWeb('web_text.tout_6b0b09', 'Tout'); }, icon: <ChefHat size={14} />, keywords: [] },
    { key: 'entrees', get label() { return trWeb('web_text.entrees_f41ca4', 'Entrées'); }, icon: <Salad size={14} />, get keywords() { return [trWeb('web_text.entree_90ad87', 'entrée'), 'entree', 'starter', 'salade']; } },
    { key: 'plats', get label() { return trWeb('web_text.plats_558a5c', 'Plats'); }, icon: <Beef size={14} />, keywords: ['plat', 'main', 'principal', 'viande', 'poisson', 'pasta', 'grill'] },
    { key: 'desserts', get label() { return trWeb('web_text.desserts_3cf2b9', 'Desserts'); }, icon: <Utensils size={14} />, get keywords() { return ['dessert', 'cake', 'glace', trWeb('web_text.sucre_8c8bb9', 'sucré')]; } },
    { key: 'boissons', get label() { return trWeb('web_text.boissons_26b5d2', 'Boissons'); }, icon: <Coffee size={14} />, get keywords() { return ['boisson', 'drink', trWeb('web_text.biere_a74635', 'bière'), 'vin', 'eau', 'jus', trWeb('web_text.cafe_f42445', 'café'), 'cocktail']; } },
];

const STATION_COLORS: Record<string, string> = {
    entrees: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
    plats: 'bg-orange-500/20 text-orange-300 border-orange-500/30',
    desserts: 'bg-pink-500/20 text-pink-300 border-pink-500/30',
    boissons: 'bg-sky-500/20 text-sky-300 border-sky-500/30',
    default: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

function getStationBadgeClass(station?: string): string {
    if (!station) return STATION_COLORS.default;
    const s = (station || '').toLowerCase();
    for (const tab of STATION_TABS.slice(1)) {
        if (tab.keywords.some(kw => s.includes(kw))) {
            return STATION_COLORS[tab.key] ?? STATION_COLORS.default;
        }
    }
    return STATION_COLORS.default;
}

function detectStation(item: KitchenItem): StationTab | null {
    const text = `${item.product_name || ''} ${item.station ?? ''}`.toLowerCase();
    for (const tab of STATION_TABS.slice(1)) {
        if (tab.keywords.some(kw => text.includes(kw))) return tab.key;
    }
    return null;
}

function elapsedMs(dateStr: string): number {
    return Date.now() - new Date(dateStr).getTime();
}

function formatElapsedShort(ms: number): string {
    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

// ─── Live Elapsed Clock ───────────────────────────────────────────────────────

function LiveClock({ since, urgent }: { since: string; urgent: boolean }) {
    const [ms, setMs] = useState(() => elapsedMs(since));

    useEffect(() => {
        const interval = setInterval(() => setMs(elapsedMs(since)), 1000);
        return () => clearInterval(interval);
    }, [since]);

    return (
        <span className={`font-mono text-xs font-bold flex items-center gap-1 ${urgent ? 'text-rose-400' : 'text-slate-400'}`}>
            <Clock size={11} />
            {formatElapsedShort(ms)}
        </span>
    );
}

// ─── Ticket Card ─────────────────────────────────────────────────────────────

interface TicketCardProps {
    ticket: KitchenTicket;
    readyItems: Set<number>;
    warningMs: number;
    urgencyMs: number;
    canServeWholeTicket: boolean;
    onItemReady: (saleId: string, itemIdx: number, checked: boolean) => void;
    onServed: (saleId: string) => void;
    onError: (message: string) => void;
    onToggle86: (productId: string, productName: string) => void;
    readOnly?: boolean;
}

function TicketCard({ ticket, readyItems, warningMs, urgencyMs, canServeWholeTicket, onItemReady, onServed, onError, onToggle86, readOnly }: TicketCardProps) {
    useTranslation();
    const ms = elapsedMs(ticket.kitchen_sent_at);
    const urgent = ms >= urgencyMs;
    const warning = !urgent && ms >= warningMs;
    const allReady = ticket.items.length > 0 && ticket.items.every((item, i) => readyItems.has(typeof item.item_idx === 'number' ? item.item_idx : i) || Boolean(item.ready));
    const [serving, setServing] = useState(false);

    const handleServed = async () => {
        if (serving || readOnly) return;
        setServing(true);
        try {
            await apiRequest(`/sales/${ticket.sale_id}/serve`, 'POST');
            onServed(ticket.sale_id);
        } catch (err: any) {
            onError(err?.message || trWeb('web_text.impossible_de_marquer_le_ticket_servi_410921', 'Impossible de marquer le ticket servi. Vérifiez la connexion.'));
        } finally {
            setServing(false);
        }
    };

    return (
        <div
            className={`
                relative bg-surface-raised rounded-2xl border-2 overflow-hidden
                transition-all duration-300
                ${urgent
                    ? 'border-rose-500/70 shadow-[0_0_20px_rgba(239,68,68,0.15)]'
                    : warning
                        ? 'border-amber-500/60 shadow-[0_0_14px_rgba(245,158,11,0.12)]'
                        : allReady
                            ? 'border-emerald-500/60 shadow-[0_0_16px_rgba(34,197,94,0.1)]'
                            : 'border-white/10'
                }
                ${urgent ? 'animate-[urgentPulse_2s_ease-in-out_infinite]' : ''}
            `}
        >
            {/* Card header */}
            <div className={`px-4 py-3 flex justify-between items-center ${urgent ? 'bg-rose-500/10' : warning ? 'bg-amber-500/10' : allReady ? 'bg-emerald-500/10' : 'bg-white/5'}`}>
                <div className="flex items-center gap-2 min-w-0">
                    {ticket.daily_order_number != null && (
                        <span className="px-2 py-0.5 rounded-lg bg-primary text-white font-black text-xs shrink-0">
                            #{String(ticket.daily_order_number).padStart(2, '0')}
                        </span>
                    )}
                    <span className="text-white font-bold text-sm truncate">
                        {ticket.table_name || (ticket.service_type === 'delivery' ? trWeb('web_text.livraison_5755a8', 'Livraison') : ticket.service_type === 'dine_in' ? trWeb('web_text.sur_place_40f4d0', 'Sur place') : trWeb('web_text.comptoir_a_emporter_62f01b', 'Comptoir / À emporter'))}
                    </span>
                    {ticket.covers != null && ticket.covers > 0 && (
                        <span className="text-xs text-slate-500 shrink-0">{ticket.covers} cvt</span>
                    )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <LiveClock since={ticket.kitchen_sent_at} urgent={urgent} />
                    {urgent && (
                        <span className="flex items-center gap-1 text-xs font-bold text-rose-400 bg-rose-500/15 px-1.5 py-0.5 rounded-full border border-rose-500/30">
                            <Zap size={10} /> Urgent
                        </span>
                    )}
                </div>
            </div>

            {/* Ticket ID */}
            <div className="px-4 pt-1.5 pb-0">
                <span className="text-xs text-slate-600 font-mono">
                    #{ticket.sale_id.slice(-6).toUpperCase()}
                </span>
            </div>

            {/* Notes globales */}
            {ticket.notes && (
                <div className="mx-4 mt-2 p-2 bg-amber-500/10 rounded-lg text-amber-300 text-xs flex items-start gap-1.5 border border-amber-500/20">
                    <span className="shrink-0 mt-0.5">⚠</span>
                    <span>{ticket.notes}</span>
                </div>
            )}

            {/* Items list */}
            <div className="px-4 pt-3 pb-3 space-y-2">
                {ticket.items.map((item, idx) => {
                    const realIdx = typeof item.item_idx === 'number' ? item.item_idx : idx;
                    const isReady = readyItems.has(realIdx) || Boolean(item.ready);
                    const comboText = (item.combo_choices || []).map(c => c.product_name).filter(Boolean).join(' + ');
                    const modText = (item.selected_modifiers || []).map(m => m.option_name).filter(Boolean).join(', ');
                    const displayNote = item.item_notes || item.notes;
                    return (
                        <div
                            key={realIdx}
                            className={`
                                flex items-start gap-2.5 p-2 rounded-xl transition-all
                                ${isReady ? 'opacity-50 bg-white/3' : 'bg-white/5'}
                            `}
                        >
                            {/* Ready checkbox */}
                            <button
                                onClick={() => onItemReady(ticket.sale_id, realIdx, !isReady)}
                                className={`
                                    shrink-0 w-5 h-5 rounded-full border-2 flex items-center justify-center
                                    transition-all duration-200 mt-0.5
                                    ${isReady
                                        ? 'bg-emerald-500 border-emerald-500 text-white'
                                        : 'border-white/20 hover:border-emerald-400'
                                    }
                                `}
                                title={isReady ? trWeb('web_text.marquer_non_pret_af5266', 'Marquer non prêt') : trWeb('web_text.marquer_pret_7a0768', 'Marquer prêt')}
                            >
                                {isReady && <CheckCircle2 size={12} />}
                            </button>

                            {/* Item info */}
                            <div className="flex-1 min-w-0">
                                <div className="flex items-baseline justify-between gap-2">
                                    <span className={`text-sm font-medium truncate ${isReady ? 'line-through text-slate-500' : 'text-white'}`}>
                                        {item.product_name}
                                    </span>
                                    <span className={`text-sm font-bold shrink-0 ${isReady ? 'text-slate-600' : 'text-white'}`}>
                                        ×{item.quantity}
                                    </span>
                                </div>
                                <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                    {item.station && (
                                        <span className={`text-xs px-1.5 py-0.5 rounded-full border font-medium ${getStationBadgeClass(item.station)}`}>
                                            {item.station}
                                        </span>
                                    )}
                                    {comboText && (
                                        <span className="text-xs text-sky-300 font-semibold">
                                            Formule : {comboText}
                                        </span>
                                    )}
                                    {modText && (
                                        <span className="text-xs text-emerald-300 font-semibold">
                                            {modText}
                                        </span>
                                    )}
                                    {displayNote && (
                                        <span className="text-xs text-amber-400 font-semibold">
                                            {displayNote}
                                        </span>
                                    )}
                                    {item.product_id && (
                                        <button
                                            type="button"
                                            onClick={() => onToggle86(item.product_id!, item.product_name)}
                                            className="ml-auto text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30 hover:bg-rose-500/25 transition"
                                            title={trWeb('web_text.basculer_en_epuise_86_sur_la_fff761', 'Basculer en épuisé (86) sur la caisse')}
                                        >
                                            {trWeb('web_text.epuise_86_46a472', 'Épuisé (86)')} </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Footer */}
            <div className="px-4 pb-4">
                {allReady ? (
                    <div className="flex items-center gap-2">
                        <div className="flex-1 flex items-center justify-center gap-2 px-3 py-2 bg-emerald-500/15 rounded-xl text-emerald-400 text-xs font-bold border border-emerald-500/30">
                            <CheckCircle2 size={15} /> {canServeWholeTicket ? trWeb('web_text.pret_a_servir_e46849', 'Prêt à servir') : trWeb('web_text.poste_pret_attente_autres_postes_f77bc1', 'Poste prêt · attente autres postes')}
                        </div>
                        {canServeWholeTicket && (
                            <button
                                onClick={handleServed}
                                disabled={serving}
                                className="btn-primary px-3 py-2 rounded-xl text-sm font-bold flex items-center gap-1.5 disabled:opacity-60"
                            >
                                <CheckCheck size={14} />
                                {serving ? '…' : trWeb('web_text.servi_33c440', 'Servi')}
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="flex items-center justify-between">
                        <span className="text-xs text-slate-600">
                            {readyItems.size}/{ticket.items.length} article{ticket.items.length > 1 ? 's' : ''} {trWeb('web_text.pret_1c8236', 'prêt')}{readyItems.size > 1 ? 's' : ''}
                        </span>
                        <button
                            onClick={handleServed}
                            disabled={serving}
                            className="text-xs text-slate-500 hover:text-slate-300 transition-colors underline underline-offset-2 disabled:opacity-40"
                        >
                            {serving ? '…' : trWeb('web_text.marquer_servi_quand_meme_d6ca88', 'Marquer servi quand même')}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function KitchenDisplay() {
    useTranslation();
    const [viewTab, setViewTab] = useState<'pending' | 'ready'>('pending');
    const [tickets, setTickets] = useState<KitchenTicket[]>([]);
    const [readyTickets, setReadyTickets] = useState<KitchenTicket[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeStation, setActiveStation] = useState<string>('all');
    const [warningMinutes, setWarningMinutes] = useState(10);
    const [urgencyMinutes, setUrgencyMinutes] = useState(15);
    const [soundAlertEnabled, setSoundAlertEnabled] = useState(true);
    const [customStations, setCustomStations] = useState<string[]>([...DEFAULT_KITCHEN_STATIONS]);
    const [serviceMode, setServiceMode] = useState<'table' | 'counter' | 'hybrid'>('table');
    const [actionError, setActionError] = useState<string | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [consultationOnly, setConsultationOnly] = useState(false);
    // Map of sale_id → Set of ready item indices
    const [readyMap, setReadyMap] = useState<Map<string, Set<number>>>(new Map());
    const [lastRefresh, setLastRefresh] = useState<Date>(new Date());
    const loadingRef = useRef(false);
    const prevTicketCount = useRef(0);

    useEffect(() => {
        apiRequest<any>('/user/features')
            .then((f) => {
                if (f?.restaurant_service_mode === 'counter' || f?.restaurant_service_mode === 'hybrid' || f?.restaurant_service_mode === 'table') {
                    setServiceMode(f.restaurant_service_mode);
                }
                setConsultationOnly(Boolean(f?.web_consultation_only));
                const rs = f?.restaurant_settings;
                if (rs) {
                    setWarningMinutes(Number(rs.kitchen_warning_minutes || 10));
                    setUrgencyMinutes(Number(rs.kitchen_urgency_minutes || 15));
                    setSoundAlertEnabled(rs.kitchen_sound_alert !== false);
                    if (Array.isArray(rs.kitchen_stations) && rs.kitchen_stations.length > 0) setCustomStations(rs.kitchen_stations);
                } else if (typeof f?.kitchen_urgency_minutes === 'number') {
                    setUrgencyMinutes(f.kitchen_urgency_minutes);
                } else if (f?.restaurant_service_mode === 'counter' || f?.sector === 'fast_food') {
                    setUrgencyMinutes(7);
                    setWarningMinutes(5);
                }
            })
            .catch(() => {});
    }, []);

    // ── Data loading ─────────────────────────────────────────────────────────

    const load = useCallback(async (silent = false) => {
        if (loadingRef.current) return;
        loadingRef.current = true;
        if (!silent) setLoading(true);
        try {
            const [data, readyData] = await Promise.all([
                apiRequest<any[]>('/kitchen/pending'),
                apiRequest<any[]>('/kitchen/ready'),
            ]);
            setTickets((data || []).map((t: any) => ({
                ...t,
                items: t.items ?? [],
            })));
            setReadyTickets((readyData || []).map((t: any) => ({
                ...t,
                items: t.items ?? [],
            })));
            setLastRefresh(new Date());
            // Alerte sonore pour nouvelles commandes
            const newCount = (data || []).length;
            if (soundAlertEnabled && newCount > prevTicketCount.current && prevTicketCount.current > 0) {
                try {
                    const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
                    const oscillator = audioCtx.createOscillator();
                    const gainNode = audioCtx.createGain();
                    oscillator.connect(gainNode);
                    gainNode.connect(audioCtx.destination);
                    oscillator.frequency.value = 800;
                    oscillator.type = 'sine';
                    gainNode.gain.value = 0.3;
                    oscillator.start();
                    setTimeout(() => { oscillator.frequency.value = 1000; }, 150);
                    setTimeout(() => { oscillator.stop(); audioCtx.close(); }, 400);
                } catch {}
            }
            prevTicketCount.current = newCount;
            setLoadError(null);
        } catch (err: any) {
            // Jamais une cuisine vide trompeuse : on garde les tickets affichés et on signale.
            setLoadError(err?.message || trWeb('web_text.impossible_d_actualiser_la_cuisine_ee0eb9', 'Impossible d’actualiser la cuisine.'));
        } finally {
            loadingRef.current = false;
            if (!silent) setLoading(false);
        }
    }, []);

    useEffect(() => {
        load(false);
        const interval = setInterval(() => load(true), 15_000);
        return () => clearInterval(interval);
    }, [load]);

    // ── Item ready toggle ─────────────────────────────────────────────────────

    const handleItemReady = useCallback(async (saleId: string, itemIdx: number, checked: boolean) => {
        if (consultationOnly) { setActionError(trWeb('web_text.web_en_consultation_starter_pro_utilisez_71c82d', 'Web en consultation (Starter/Pro) : utilisez l’application mobile pour agir en cuisine.')); return; }
        // Optimistic update (restauré si l’API échoue : aucun ticket perdu)
        setReadyMap(prev => {
            const next = new Map(prev);
            const set = new Set(next.get(saleId) ?? []);
            if (checked) set.add(itemIdx);
            else set.delete(itemIdx);
            next.set(saleId, set);
            return next;
        });

        // API call
        setActionError(null);
        try {
            await apiRequest(`/kitchen/${saleId}/items/${itemIdx}/ready`, 'PUT', { ready: checked });
        } catch (err: any) {
            setReadyMap(prev => {
                const next = new Map(prev);
                const set = new Set(next.get(saleId) ?? []);
                if (checked) set.delete(itemIdx);
                else set.add(itemIdx);
                next.set(saleId, set);
                return next;
            });
            setActionError(err?.message || trWeb('web_text.impossible_de_mettre_a_jour_le_5b78e8', 'Impossible de mettre à jour le statut en cuisine. Le ticket est conservé.'));
        }
    }, [consultationOnly]);

    // ── Ticket served ─────────────────────────────────────────────────────────

    const handleServed = useCallback((saleId: string) => {
        setTickets(prev => prev.filter(t => t.sale_id !== saleId));
        setReadyMap(prev => {
            const next = new Map(prev);
            next.delete(saleId);
            return next;
        });
    }, []);

    const [infoBanner, setInfoBanner] = useState<string | null>(null);

    const handleToggle86 = useCallback(async (productId: string, productName: string) => {
        if (consultationOnly) { setActionError(trWeb('web_text.web_en_consultation_starter_pro_utilisez_713da2', 'Web en consultation (Starter/Pro) : utilisez l’application mobile.')); return; }
        setActionError(null);
        setInfoBanner(null);
        try {
            const res = await apiRequest<{ is_sold_out: boolean; name?: string }>(
                `/kitchen/products/${productId}/toggle-86`,
                'POST',
                {}
            );
            setInfoBanner(
                res.is_sold_out
                    ? `« ${res.name || productName} » marqué épuisé (86) sur la caisse.`
                    : `« ${res.name || productName} » remis disponible sur la caisse.`
            );
        } catch (err: any) {
            setActionError(err?.message || trWeb('web_text.impossible_de_mettre_a_jour_la_eddfc1', 'Impossible de mettre à jour la disponibilité du plat.'));
        }
    }, []);

    const handleRecall = useCallback(async (saleId: string) => {
        if (consultationOnly) { setActionError(trWeb('web_text.web_en_consultation_starter_pro_utilisez_713da2', 'Web en consultation (Starter/Pro) : utilisez l’application mobile.')); return; }
        setActionError(null);
        setInfoBanner(null);
        try {
            await apiRequest(`/sales/${saleId}/recall`, 'POST');
            setReadyTickets(prev => prev.filter(r => r.sale_id !== saleId));
            setInfoBanner('Commande rappelée en préparation.');
            void load();
        } catch (err: any) {
            setActionError(err?.message || trWeb('web_text.impossible_de_rappeler_la_commande_8aec4a', 'Impossible de rappeler la commande.'));
        }
    }, [load]);

    // ── Station filtering ─────────────────────────────────────────────────────

    const filteredTickets = activeStation === 'all'
        ? tickets
        : tickets
            .map((ticket) => ({
                ...ticket,
                items: ticket.items.filter((item) => matchesKitchenStation(item.station, item.product_name, activeStation, customStations)),
            }))
            .filter((ticket) => ticket.items.length > 0);

    const warningMs = warningMinutes * 60 * 1000;
    const urgencyMs = urgencyMinutes * 60 * 1000;
    // Count urgents
    const urgentCount = tickets.filter(t => elapsedMs(t.kitchen_sent_at) >= urgencyMs).length;

    // ── Render ────────────────────────────────────────────────────────────────

    return (
        <div className="flex-1 flex flex-col overflow-hidden bg-background">
            {/* Inject urgentPulse keyframe */}
            <style>{`
                @keyframes urgentPulse {
                    0%, 100% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0); }
                    50% { box-shadow: 0 0 12px 4px rgba(239, 68, 68, 0.2); }
                }
            `}</style>

            <div className="flex-1 overflow-y-auto p-6 lg:p-8">

                {/* Header */}
                <header className="flex flex-wrap justify-between items-start gap-4 mb-6">
                    <div>
                        <h1 className="text-2xl lg:text-3xl font-bold text-white mb-1 flex items-center gap-3">
                            <ChefHat size={28} className="text-primary" />
                            Affichage Cuisine
                        </h1>
                        <p className="text-slate-400 text-sm flex items-center gap-3">
                            <span>
                                {tickets.length} commande{tickets.length > 1 ? 's' : ''} en attente
                            </span>
                            {urgentCount > 0 && (
                                <span className="flex items-center gap-1 text-xs font-bold text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded-full border border-rose-500/30">
                                    <Zap size={10} /> {urgentCount} urgent{urgentCount > 1 ? 's' : ''}
                                </span>
                            )}
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-600">
                            {lastRefresh.toLocaleTimeString(getWebLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                        </span>
                        <button
                            onClick={() => load(false)}
                            className="flex items-center gap-2 px-3 py-2 bg-white/5 rounded-xl text-slate-400 text-sm hover:bg-white/10 transition-colors"
                        >
                            <RefreshCw size={14} />
                        </button>
                    </div>
                </header>

                {actionError && (
                    <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm font-semibold text-rose-300">
                        {actionError}
                    </div>
                )}
                {loadError && (
                    <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm font-semibold text-rose-300 flex items-center justify-between gap-3">
                        <span>{trWeb('web_text.cuisine_non_actualisee_depuis_e54950', 'Cuisine non actualisée depuis')} {lastRefresh.toLocaleTimeString(getWebLocale(), { hour: '2-digit', minute: '2-digit' })} : {loadError} {trWeb('web_text.les_tickets_affiches_sont_conserves_0d54df', 'Les tickets affichés sont conservés.')}</span>
                        <button type="button" onClick={() => load(false)} className="underline shrink-0">{trWeb('web_text.reessayer_895d41', 'Réessayer')}</button>
                    </div>
                )}
                {consultationOnly && (
                    <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-sm font-semibold text-amber-200">
                        {trWeb('web_text.web_en_consultation_starter_pro_actions_f63ba9', 'Web en consultation (Starter/Pro) : actions cuisine depuis l’application mobile.')} </div>
                )}
                {infoBanner && (
                    <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm font-semibold text-emerald-300">
                        {infoBanner}
                    </div>
                )}

                {/* Pending vs Ready tabs */}
                <div className="flex gap-2 mb-4">
                    <button
                        type="button"
                        onClick={() => setViewTab('pending')}
                        className={`px-4 py-2 rounded-xl text-sm font-bold border transition ${viewTab === 'pending' ? 'bg-primary text-white border-primary' : 'bg-white/5 text-slate-400 border-white/10'}`}
                    >
                        {trWeb('web_text.en_preparation_b5f207', 'En préparation (')}{tickets.length})
                    </button>
                    <button
                        type="button"
                        onClick={() => setViewTab('ready')}
                        className={`px-4 py-2 rounded-xl text-sm font-bold border transition ${viewTab === 'ready' ? 'bg-emerald-600 text-white border-emerald-500' : 'bg-white/5 text-slate-400 border-white/10'}`}
                    >
                        {serviceMode === 'table' ? trWeb('web_text.prets_a_servir_bf0450', 'Prêts à servir ({{v0}})', { v0: (readyTickets.length) }) : trWeb('web_text.prets_a_remettre_16caf0', 'Prêts à remettre ({{v0}})', { v0: (readyTickets.length) })}
                    </button>
                </div>

                {/* Station tabs */}
                {viewTab === 'pending' && (
                <div className="flex gap-1 mb-6 flex-wrap">
                    {(customStations.length > 0
                        ? [{ key: 'all', label: trWeb('web_text.tout_6b0b09', 'Tout'), icon: <ChefHat size={14} /> }, ...customStations.map((st) => ({ key: st.toLowerCase(), label: st, icon: <Utensils size={14} /> }))]
                        : STATION_TABS
                    ).map(tab => (
                        <button
                            key={tab.key}
                            onClick={() => setActiveStation(tab.key)}
                            className={`
                                flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-sm font-medium transition-all
                                ${activeStation === tab.key
                                    ? 'bg-primary text-white shadow-md'
                                    : 'bg-white/5 text-slate-400 hover:bg-white/10 hover:text-white'
                                }
                            `}
                        >
                            {tab.icon}
                            {tab.label}
                        </button>
                    ))}
                </div>
                )}

                {/* Content */}
                {loading ? (
                    <div className="flex justify-center py-20">
                        <div className="w-10 h-10 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
                    </div>
                ) : viewTab === 'ready' ? (
                    readyTickets.length === 0 ? (
                        <div className="text-center py-20 text-slate-500">
                            <ChefHat size={48} className="mx-auto mb-4 opacity-20" />
                            <p className="text-base">{trWeb('web_text.aucune_commande_prete_en_attente_de_9b5e93', 'Aucune commande prête en attente de remise')}</p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                            {readyTickets.map(ticket => (
                                <div key={ticket.sale_id} className="rounded-2xl border-2 border-emerald-500/40 bg-surface-raised p-4 space-y-3">
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-2">
                                            {ticket.daily_order_number != null && (
                                                <span className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-black text-sm">
                                                    #{String(ticket.daily_order_number).padStart(2, '0')}
                                                </span>
                                            )}
                                            <span className="font-bold text-white text-sm">
                                                {ticket.table_name || (ticket.service_type === 'delivery' ? trWeb('web_text.livraison_5755a8', 'Livraison') : trWeb('web_text.comptoir_a_emporter_62f01b', 'Comptoir / À emporter'))}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="space-y-1 text-xs text-slate-300">
                                        {ticket.items.map((it, idx) => (
                                            <div key={idx}>• {it.quantity} × {it.product_name}</div>
                                        ))}
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => handleRecall(ticket.sale_id)}
                                            className="px-3 py-2 rounded-xl bg-white/10 text-amber-300 text-xs font-bold hover:bg-white/15 border border-amber-500/30"
                                            title={trWeb('web_text.renvoyer_ce_ticket_en_preparation_0ab32d', 'Renvoyer ce ticket en préparation')}
                                        >
                                            Rappeler
                                        </button>
                                        <button
                                            type="button"
                                            onClick={async () => {
                                                if (consultationOnly) { setActionError(trWeb('web_text.web_en_consultation_starter_pro_utilisez_713da2', 'Web en consultation (Starter/Pro) : utilisez l’application mobile.')); return; }
                                                setActionError(null);
                                                try {
                                                    await apiRequest(`/sales/${ticket.sale_id}/pickup`, 'POST');
                                                    setReadyTickets(prev => prev.filter(r => r.sale_id !== ticket.sale_id));
                                                } catch (err: any) {
                                                    setActionError(err?.message || trWeb('web_text.impossible_de_valider_la_remise_verifiez_524877', 'Impossible de valider la remise. Vérifiez la connexion.'));
                                                }
                                            }}
                                            className="flex-1 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90"
                                        >
                                            {serviceMode === 'table' ? trWeb('web_text.servi_33c440', 'Servi') : trWeb('web_text.remis_au_client_a01785', 'Remis au client')}
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )
                ) : filteredTickets.length === 0 ? (
                    <div className="text-center py-20 text-slate-500">
                        <ChefHat size={48} className="mx-auto mb-4 opacity-20" />
                        <p className="text-base">
                            {tickets.length === 0
                                ? trWeb('web_text.aucune_commande_en_attente_en_cuisine_c9f79b', 'Aucune commande en attente en cuisine')
                                : trWeb('web_text.aucune_commande_pour_la_station_0305fd', 'Aucune commande pour la station « {{v0}} »', { v0: (STATION_TABS.find(t => t.key === activeStation)?.label || activeStation) })
                            }
                        </p>
                        <p className="text-sm mt-1 opacity-60">{trWeb('web_text.rafraichissement_automatique_toutes_les_15_secon_0d41a0', 'Rafraîchissement automatique toutes les 15 secondes')}</p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                        {filteredTickets.map(ticket => {
                            const fullTicket = tickets.find(t => t.sale_id === ticket.sale_id) || ticket;
                            const ticketReadySet = readyMap.get(ticket.sale_id) ?? new Set<number>();
                            const fullReady = fullTicket.items.length > 0 && fullTicket.items.every((it, idx) =>
                                ticketReadySet.has(typeof it.item_idx === 'number' ? it.item_idx : idx) || Boolean(it.ready)
                            );
                            return (
                                <TicketCard
                                    key={ticket.sale_id}
                                    ticket={ticket}
                                    readyItems={ticketReadySet}
                                    warningMs={warningMs}
                                    urgencyMs={urgencyMs}
                                    canServeWholeTicket={activeStation === 'all' || fullReady}
                                    onItemReady={handleItemReady}
                                    onServed={handleServed}
                                    onError={(msg) => setActionError(msg)}
                                    onToggle86={handleToggle86}
                                    readOnly={consultationOnly}
                                />
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}
