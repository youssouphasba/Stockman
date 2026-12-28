'use client';
import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Phone, Users, CalendarDays, Check } from 'lucide-react';
import { reservations as reservationsApi, tables as tablesApi, userFeatures as userFeaturesApi } from '../services/api';
import { trWeb } from '../lib/webText';

const STATUS_STYLES: Record<string, string> = {
    pending: 'bg-amber-500/10 text-amber-400 border-amber-500/30',
    confirmed: 'bg-blue-500/10 text-blue-400 border-blue-500/30',
    arrived: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
    cancelled: 'bg-rose-500/10 text-rose-400 border-rose-500/30',
    no_show: 'bg-slate-500/10 text-slate-400 border-slate-500/30',
};

const today = () => new Date().toISOString().split('T')[0];

export default function Reservations() {
    const { t } = useTranslation();
    const statusLabel = (status: string) => t(Object.hasOwn(STATUS_STYLES, status)
        ? `reservation_status.${status}`
        : 'reservation_status.unknown');
    const [date, setDate] = useState(today());
    const [list, setList] = useState<any[]>([]);
    const [tableList, setTableList] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [showCreate, setShowCreate] = useState(false);
    const [form, setForm] = useState({ customer_name: '', phone: '', date: today(), time: '12:00', covers: 2, table_id: '', notes: '' });
    const [saving, setSaving] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [consultationOnly, setConsultationOnly] = useState(false);

    const load = async () => {
        setLoading(true);
        try {
            const [res, tabs] = await Promise.all([reservationsApi.list(date), tablesApi.list()]);
            setList(res || []);
            setTableList(tabs || []);
            setLoadError(null);
        } catch (err: any) {
            setLoadError(err?.message || trWeb('web_text.impossible_de_charger_les_reservations_199cc9', 'Impossible de charger les réservations.'));
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { load(); }, [date]);
    useEffect(() => { userFeaturesApi.get().then((f: any) => setConsultationOnly(Boolean(f?.web_consultation_only))).catch(() => {}); }, []);

    const handleCreate = async () => {
        if (consultationOnly) { setActionError(trWeb('web_text.web_en_consultation_starter_pro_creation_298c6a', 'Web en consultation (Starter/Pro) : création depuis l’application mobile.')); return; }
        if (!form.customer_name.trim()) return;
        setSaving(true);
        try {
            const r = await reservationsApi.create({ ...form, table_id: form.table_id || undefined });
            setList(prev => [...prev, r].sort((a, b) => a.time.localeCompare(b.time)));
            setShowCreate(false);
            setForm({ customer_name: '', phone: '', date: today(), time: '12:00', covers: 2, table_id: '', notes: '' });
            setActionError(null);
        } catch (err: any) {
            setActionError(err?.message || trWeb('web_text.impossible_de_creer_la_reservation_552964', 'Impossible de créer la réservation.'));
        } finally {
            setSaving(false);
        }
    };

    const updateStatus = async (reservation: any, status: string) => {
        if (consultationOnly) { setActionError(trWeb('web_text.web_en_consultation_starter_pro_modification_abc0ad', 'Web en consultation (Starter/Pro) : modification depuis l’application mobile.')); return; }
        try {
            const updated = status === 'arrived'
                ? await reservationsApi.arrive(reservation.reservation_id, reservation.table_id)
                : await reservationsApi.update(reservation.reservation_id, { status });
            setList(prev => prev.map(r => r.reservation_id === reservation.reservation_id ? { ...r, ...(updated || {}), status: updated?.status || status } : r));
            setActionError(null);
        } catch (err: any) {
            setActionError(err?.message || trWeb('web_text.impossible_de_mettre_a_jour_la_200ed4', 'Impossible de mettre à jour la réservation.'));
        }
    };

    return (
        <div className="flex-1 p-4 md:p-6 lg:p-8 overflow-y-auto bg-background">
            <header className="flex justify-between items-center mb-8">
                <div>
                    <h1 className="text-3xl font-bold text-white mb-1">{trWeb('web_text.reservations_3571ba', 'Réservations')}</h1>
                    <p className="text-slate-400 text-sm">{list.length} {trWeb('web_text.reservation_s_le_4ed3a8', 'réservation(s) le')} {date}</p>
                </div>
                <div className="flex items-center gap-3">
                    <input type="date" value={date} onChange={e => setDate(e.target.value)} className="bg-white/5 border border-white/10 rounded-xl p-2.5 text-white text-sm outline-none" />
                    <button onClick={() => setShowCreate(true)} className="btn-primary px-5 py-2.5 rounded-xl flex items-center gap-2 text-sm font-bold">
                        <Plus size={16} /> {trWeb('web_text.nouvelle_reservation_d09e20', 'Nouvelle réservation')} </button>
                </div>
            </header>

            {loadError && (
                <div className="mb-6 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm font-semibold text-rose-300 flex items-center justify-between gap-3">
                    <span>{trWeb('web_text.reservations_non_chargees_dfc5ca', 'Réservations non chargées :')} {loadError} {trWeb('web_text.la_liste_affichee_peut_etre_incomplete_dd3ef6', 'La liste affichée peut être incomplète.')}</span>
                    <button type="button" onClick={load} className="underline shrink-0">{trWeb('web_text.reessayer_895d41', 'Réessayer')}</button>
                </div>
            )}
            {actionError && (
                <div className="mb-6 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm font-semibold text-rose-300">{actionError}</div>
            )}
            {consultationOnly && (
                <div className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-sm font-semibold text-amber-200">
                    {trWeb('web_text.web_en_consultation_starter_pro_creation_2f0a94', 'Web en consultation (Starter/Pro) : création et modification depuis l’application mobile.')} </div>
            )}

            {showCreate && (
                <div className="glass-card p-6 mb-8 space-y-4">
                    <h3 className="text-white font-bold text-lg">{trWeb('web_text.nouvelle_reservation_d09e20', 'Nouvelle réservation')}</h3>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                        <div className="flex flex-col gap-1">
                            <label className="text-xs text-slate-400">Nom client *</label>
                            <input value={form.customer_name} onChange={e => setForm(f => ({ ...f, customer_name: e.target.value }))} placeholder="M. Diallo" className="bg-white/5 border border-white/10 rounded-xl p-3 text-white outline-none text-sm" />
                        </div>
                        <div className="flex flex-col gap-1">
                            <label className="text-xs text-slate-400">{trWeb('web_text.telephone_d3b023', 'Téléphone')}</label>
                            <input value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} placeholder="+221 77..." className="bg-white/5 border border-white/10 rounded-xl p-3 text-white outline-none text-sm" />
                        </div>
                        <div className="flex flex-col gap-1">
                            <label className="text-xs text-slate-400">{trWeb('web_text.date_eb9a4b', 'Date')}</label>
                            <input type="date" value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} className="bg-white/5 border border-white/10 rounded-xl p-3 text-white outline-none text-sm" />
                        </div>
                        <div className="flex flex-col gap-1">
                            <label className="text-xs text-slate-400">{trWeb('web_text.heure_507312', 'Heure')}</label>
                            <input type="time" value={form.time} onChange={e => setForm(f => ({ ...f, time: e.target.value }))} className="bg-white/5 border border-white/10 rounded-xl p-3 text-white outline-none text-sm" />
                        </div>
                        <div className="flex flex-col gap-1">
                            <label className="text-xs text-slate-400">{trWeb('web_text.couverts_4b0d1f', 'Couverts')}</label>
                            <input type="number" min={1} max={50} value={form.covers} onChange={e => setForm(f => ({ ...f, covers: Number(e.target.value) }))} className="bg-white/5 border border-white/10 rounded-xl p-3 text-white outline-none text-sm" />
                        </div>
                        <div className="flex flex-col gap-1">
                            <label className="text-xs text-slate-400">{trWeb('web_text.table_0424f6', 'Table')}</label>
                            <select value={form.table_id} onChange={e => setForm(f => ({ ...f, table_id: e.target.value }))} className="bg-background border border-white/10 rounded-xl p-3 text-white outline-none text-sm">
                                <option value="">{trWeb('web_text.sans_preference_d8f1b9', '— Sans préférence —')}</option>
                                {tableList.map(t => <option key={t.table_id} value={t.table_id}>{t.name} ({t.capacity} pers.)</option>)}
                            </select>
                        </div>
                        <div className="flex flex-col gap-1 col-span-full">
                            <label className="text-xs text-slate-400">{trWeb('web_text.notes_704400', 'Notes')}</label>
                            <input value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder={trWeb('web_text.allergie_occasion_speciale_c48624', 'Allergie, occasion spéciale...')} className="bg-white/5 border border-white/10 rounded-xl p-3 text-white outline-none text-sm" />
                        </div>
                    </div>
                    <div className="flex gap-3">
                        <button onClick={handleCreate} disabled={saving || !form.customer_name.trim()} className="btn-primary px-6 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 disabled:opacity-50">
                            <Check size={16} /> {saving ? trWeb('web_text.enregistrement_e7d5f2', 'Enregistrement…') : trWeb('web_text.confirmer_80a664', 'Confirmer')}
                        </button>
                        <button onClick={() => setShowCreate(false)} className="px-6 py-2.5 rounded-xl bg-white/5 text-slate-400 text-sm hover:bg-white/10">{trWeb('web_text.annuler_49ba32', 'Annuler')}</button>
                    </div>
                </div>
            )}

            {loading ? (
                <div className="flex justify-center py-16"><div className="w-10 h-10 border-4 border-primary/20 border-t-primary rounded-full animate-spin" /></div>
            ) : list.length === 0 ? (
                <div className="text-center py-16 text-slate-500">{trWeb('web_text.aucune_reservation_pour_cette_date_6cbfb4', 'Aucune réservation pour cette date.')}</div>
            ) : (
                <div className="space-y-3">
                    {list.map(r => (
                        <div key={r.reservation_id} className="glass-card p-5 flex items-center justify-between gap-4">
                            <div className="flex items-center gap-4">
                                <div className="w-14 text-center">
                                    <div className="text-xl font-bold text-white">{r.time}</div>
                                </div>
                                <div>
                                    <div className="text-white font-bold">{r.customer_name}</div>
                                    <div className="flex items-center gap-3 mt-1 text-xs text-slate-400">
                                        {r.phone && <span className="flex items-center gap-1"><Phone size={10} /> {r.phone}</span>}
                                        <span className="flex items-center gap-1"><Users size={10} /> {r.covers} {trWeb('web_text.pers_3851d0', 'pers.')}</span>
                                        {r.table_id && <span className="flex items-center gap-1"><CalendarDays size={10} /> {tableList.find(t => t.table_id === r.table_id)?.name || r.table_id}</span>}
                                        {r.notes && <span className="italic">{r.notes}</span>}
                                    </div>
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                <span className={`text-xs font-bold px-3 py-1 rounded-full border ${STATUS_STYLES[r.status] || ''}`}>{statusLabel(r.status)}</span>
                                <select
                                    value={r.status}
                                    onChange={e => updateStatus(r, e.target.value)}
                                    className="bg-background border border-white/10 rounded-lg p-1.5 text-white text-xs outline-none"
                                >
                                    {Object.keys(STATUS_STYLES).map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}
                                </select>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
