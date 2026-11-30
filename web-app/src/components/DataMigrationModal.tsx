'use client';

// Reprise des données d'un ancien logiciel ou d'un cahier : produits, clients et dettes, ventes, dépenses.
// Le serveur analyse le fichier (règles puis IA), le commerçant relit l'aperçu, puis valide.
// Même parcours et mêmes textes que l'application mobile (frontend/components/DataMigrationModal.tsx).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, FileUp, Loader2, Sparkles, Table2 } from 'lucide-react';
import Modal from './Modal';
import Button from './ui/Button';
import { useFeedback } from './ui/Feedback';
import { useDateFormatter } from '../hooks/useDateFormatter';
import {
    dataMigration,
    MigrationBatch,
    MigrationDraft,
    MigrationKind,
    MigrationReport,
    MigrationTable,
} from '../services/api';

type Props = {
    isOpen: boolean;
    onClose: () => void;
    onImported?: () => void;
};

type Step = 'home' | 'analyzing' | 'review' | 'importing' | 'report';

const ACCEPTED_FILES = '.xlsx,.xlsm,.csv,.txt,.pdf,image/*';

const FIELDS: Record<Exclude<MigrationKind, 'ignore'>, string[]> = {
    products: ['name', 'sku', 'quantity', 'purchase_price', 'selling_price', 'category_name', 'unit', 'min_stock', 'description'],
    customers: ['name', 'phone', 'email', 'debt', 'debt_date', 'notes', 'category'],
    sales: ['date', 'time', 'reference', 'product_name', 'quantity', 'unit_price', 'total', 'purchase_price', 'payment_method', 'customer_name'],
    expenses: ['date', 'amount', 'category', 'description', 'reference'],
};

const KINDS: MigrationKind[] = ['products', 'customers', 'sales', 'expenses', 'ignore'];

export default function DataMigrationModal({ isOpen, onClose, onImported }: Props) {
    const { t, i18n } = useTranslation();
    const { confirm: confirmDialog, notify } = useFeedback();
    const { formatCurrency } = useDateFormatter();
    const fileInput = useRef<HTMLInputElement>(null);

    const [step, setStep] = useState<Step>('home');
    const [draft, setDraft] = useState<MigrationDraft | null>(null);
    const [report, setReport] = useState<MigrationReport | null>(null);
    const [batches, setBatches] = useState<MigrationBatch[]>([]);
    const [busyTable, setBusyTable] = useState<number | null>(null);
    const [editingTable, setEditingTable] = useState<number | null>(null);
    const [undoingId, setUndoingId] = useState<string | null>(null);
    const [imported, setImported] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const money = (amount?: number) => formatCurrency(amount || 0);
    const categoryName = (category: string) => t(`accounting.expenses_categories.${category}`, { defaultValue: category });
    const formatDay = (value?: string | null) => {
        if (!value) return '';
        const parsed = new Date(value.length === 10 ? `${value}T12:00:00` : value);
        return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString(i18n.language);
    };

    const loadBatches = useCallback(async () => {
        try {
            const result = await dataMigration.batches();
            setBatches(result.batches || []);
        } catch {
            setBatches([]);
        }
    }, []);

    useEffect(() => {
        if (!isOpen) return;
        setStep('home');
        setDraft(null);
        setReport(null);
        setEditingTable(null);
        setImported(false);
        setError(null);
        void loadBatches();
    }, [isOpen, loadBatches]);

    const close = () => {
        if (step === 'analyzing' || step === 'importing') return;
        if (imported) onImported?.();
        onClose();
    };

    const requestClose = async () => {
        if (step !== 'review') {
            close();
            return;
        }
        if (await confirmDialog({ title: t('data_migration.leave_title'), message: t('data_migration.leave_message') })) close();
    };

    const analyze = async (file: File) => {
        setStep('analyzing');
        setError(null);
        try {
            const formData = new FormData();
            formData.append('file', file, file.name);
            const result = await dataMigration.analyze(formData);
            setDraft(result);
            setEditingTable(null);
            setStep('review');
        } catch (err: any) {
            setStep('home');
            setError(err?.message || t('data_migration.analyze_error'));
        }
    };

    const onFileChosen = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void analyze(file);
    };

    const replaceTable = (table: MigrationTable) => {
        setDraft((current) => current && { ...current, tables: current.tables.map((item) => (item.index === table.index ? table : item)) });
    };

    const changeKind = async (table: MigrationTable, kind: MigrationKind) => {
        if (!draft || table.kind === kind) return;
        setBusyTable(table.index);
        try {
            replaceTable(await dataMigration.setKind(draft.draft_id, table.index, kind));
        } catch (err: any) {
            notify(err?.message || t('data_migration.update_error'), 'error');
        } finally {
            setBusyTable(null);
        }
    };

    const changeColumn = async (table: MigrationTable, field: string, column: string) => {
        if (!draft) return;
        const mapping = { ...table.mapping };
        if (column) {
            // Une colonne ne sert qu'à un seul champ.
            Object.keys(mapping).forEach((key) => { if (mapping[key] === column) delete mapping[key]; });
            mapping[field] = column;
        } else {
            delete mapping[field];
        }
        setBusyTable(table.index);
        try {
            replaceTable(await dataMigration.setMapping(draft.draft_id, table.index, mapping));
        } catch (err: any) {
            notify(err?.message || t('data_migration.update_error'), 'error');
        } finally {
            setBusyTable(null);
        }
    };

    const runImport = async () => {
        if (!draft) return;
        setStep('importing');
        try {
            const result = await dataMigration.confirm(draft.draft_id, t('data_migration.unnamed_sales_label'));
            setReport(result);
            setImported(true);
            setStep('report');
            void loadBatches();
        } catch (err: any) {
            setStep('review');
            notify(err?.message || t('data_migration.import_error'), 'error');
        }
    };

    const undo = async (batch: MigrationBatch) => {
        const ok = await confirmDialog({
            title: t('data_migration.undo_title'),
            message: t('data_migration.undo_message', { file: batch.file_name }),
            confirmLabel: t('data_migration.undo_confirm'),
        });
        if (!ok) return;
        setUndoingId(batch.batch_id);
        try {
            const result = await dataMigration.undo(batch.batch_id);
            setImported(true);
            notify([
                t('data_migration.undo_done', {
                    sales: result.sales_removed, expenses: result.expenses_removed || 0,
                    products: result.products_removed, customers: result.customers_removed || 0,
                }),
                result.products_kept ? t('data_migration.undo_kept', { count: result.products_kept }) : '',
                result.customers_kept ? t('data_migration.undo_customers_kept', { count: result.customers_kept }) : '',
            ].filter(Boolean).join(' '), 'success');
            void loadBatches();
        } catch (err: any) {
            notify(err?.message || t('data_migration.undo_error'), 'error');
        } finally {
            setUndoingId(null);
        }
    };

    const importable = (draft?.tables || []).filter((table) => table.kind !== 'ignore');
    const canImport = importable.length > 0
        && importable.every((table) => table.missing_fields.length === 0)
        && importable.some((table) => (table.products_ready || 0) + (table.sales_ready || 0) + (table.expenses_ready || 0) + (table.customers_ready || 0) > 0)
        && busyTable === null;

    const meta = 'text-xs leading-5 text-slate-400';

    const renderHome = () => (
        <div className="space-y-5">
            <p className="text-sm leading-relaxed text-slate-300">{t('data_migration.intro')}</p>
            <ul className="space-y-2">
                {['tip_export', 'tip_notebook', 'tip_safe'].map((key) => (
                    <li key={key} className="flex items-start gap-2 text-sm text-slate-200">
                        <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-400" />
                        <span>{t(`data_migration.${key}`)}</span>
                    </li>
                ))}
            </ul>
            <input ref={fileInput} type="file" accept={ACCEPTED_FILES} className="hidden" onChange={onFileChosen} />
            <Button className="w-full" onClick={() => fileInput.current?.click()}>
                <FileUp size={18} /> {t('data_migration.pick_file')}
            </Button>
            <p className="text-center text-xs text-slate-500">{t('data_migration.formats')}</p>
            {error && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
                    <AlertCircle size={16} className="mt-0.5 shrink-0" />
                    <span>{error}</span>
                </div>
            )}
            {batches.length > 0 && (
                <div className="space-y-2 pt-2">
                    <h4 className="text-sm font-bold text-white">{t('data_migration.history_title')}</h4>
                    {batches.map((batch) => (
                        <div key={batch.batch_id} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-semibold text-white">{batch.file_name}</p>
                                <p className={meta}>
                                    {formatDay(batch.created_at)} · {t('data_migration.history_counts', {
                                        products: batch.report?.products_created || 0,
                                        customers: batch.report?.customers_created || 0,
                                        sales: batch.report?.sales_created || 0,
                                        expenses: batch.report?.expenses_created || 0,
                                    })}
                                </p>
                                {batch.status === 'undone' && <p className="text-xs text-rose-300">{t('data_migration.history_undone')}</p>}
                            </div>
                            {batch.can_undo && (
                                <Button variant="danger" size="sm" loading={undoingId === batch.batch_id} onClick={() => void undo(batch)}>
                                    {t('data_migration.undo')}
                                </Button>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );

    const renderWaiting = (title: string, body: string) => (
        <div className="flex flex-col items-center gap-3 py-12 text-center">
            <Loader2 size={32} className="animate-spin text-primary" />
            <p className="font-bold text-white">{title}</p>
            <p className="text-sm text-slate-400">{body}</p>
        </div>
    );

    const renderSummary = (table: MigrationTable) => {
        if (table.missing_fields.length > 0) {
            return (
                <div className="flex items-start gap-2 rounded-xl bg-amber-500/10 p-3 text-sm text-amber-200">
                    <AlertCircle size={16} className="mt-0.5 shrink-0" />
                    <span>{t('data_migration.missing_column', { field: table.missing_fields.map((field) => t(`data_migration.fields.${field}`)).join(', ') })}</span>
                </div>
            );
        }
        if (table.kind === 'products') {
            return (
                <div>
                    <p className="text-sm font-bold text-white">{t('data_migration.products_ready', { count: table.products_ready || 0 })}</p>
                    {!!table.products_skipped && <p className={meta}>{t('data_migration.products_skipped', { count: table.products_skipped })}</p>}
                </div>
            );
        }
        if (table.kind === 'customers') {
            return (
                <div>
                    <p className="text-sm font-bold text-white">{t('data_migration.customers_ready', { count: table.customers_ready || 0 })}</p>
                    {!!table.debtors && <p className={meta}>{t('data_migration.customers_debt', { count: table.debtors, amount: money(table.debt_total) })}</p>}
                    {!!table.merged_lines && <p className={meta}>{t('data_migration.customers_merged', { count: table.merged_lines })}</p>}
                    {!!table.customers_skipped && <p className={meta}>{t('data_migration.customers_skipped', { count: table.customers_skipped })}</p>}
                    <p className={meta}>{t('data_migration.customers_rules')}</p>
                </div>
            );
        }
        if (table.kind === 'expenses') {
            return (
                <div>
                    <p className="text-sm font-bold text-white">{t('data_migration.expenses_ready', { count: table.expenses_ready || 0 })}</p>
                    {!!table.expenses_ready && (
                        <p className={meta}>{t('data_migration.sales_period', { from: formatDay(table.first_date), to: formatDay(table.last_date), amount: money(table.expenses_total) })}</p>
                    )}
                    {(table.categories || []).slice(0, 5).map((item) => (
                        <p key={item.category} className={meta}>{categoryName(item.category)} : {money(item.amount)}</p>
                    ))}
                    {!!table.already_imported && <p className={meta}>{t('data_migration.already_imported', { count: table.already_imported })}</p>}
                    {!!table.merchandise_total && <p className="text-xs leading-5 text-sky-300">{t('data_migration.merchandise_warning', { amount: money(table.merchandise_total) })}</p>}
                    <p className={meta}>{t('data_migration.expenses_rules')}</p>
                </div>
            );
        }
        return (
            <div>
                <p className="text-sm font-bold text-white">{t('data_migration.sales_ready', { count: table.sales_ready || 0 })}</p>
                {!!table.sales_ready && (
                    <p className={meta}>{t('data_migration.sales_period', { from: formatDay(table.first_date), to: formatDay(table.last_date), amount: money(table.revenue) })}</p>
                )}
                {!!table.already_imported && <p className={meta}>{t('data_migration.already_imported', { count: table.already_imported })}</p>}
                {!!table.unmatched_lines && (
                    <p className={meta}>{t('data_migration.unmatched', { count: table.unmatched_lines, names: (table.unmatched_names || []).slice(0, 3).join(', ') })}</p>
                )}
                <p className={meta}>{t('data_migration.sales_rules')}</p>
            </div>
        );
    };

    const renderTable = (table: MigrationTable) => {
        const busy = busyTable === table.index;
        const editing = editingTable === table.index;
        const fields = table.kind === 'ignore' ? [] : FIELDS[table.kind];
        return (
            <div key={table.index} className="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-4">
                <div className="flex items-center gap-2">
                    <Table2 size={18} className="text-primary" />
                    <p className="min-w-0 flex-1 truncate font-semibold text-white">{table.name}</p>
                    <span className="text-xs text-slate-400">{t('data_migration.rows', { count: table.row_count })}</span>
                </div>
                <div>
                    <p className="mb-2 text-xs font-bold text-slate-400">{t('data_migration.kind_question')}</p>
                    <div className="flex flex-wrap gap-2">
                        {KINDS.map((kind) => (
                            <button
                                key={kind}
                                type="button"
                                disabled={busy}
                                onClick={() => void changeKind(table, kind)}
                                className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${table.kind === kind ? 'border-primary bg-primary font-bold text-white' : 'border-white/10 text-slate-200 hover:bg-white/10'}`}
                            >
                                {t(`data_migration.kind_${kind}`)}
                            </button>
                        ))}
                    </div>
                    {(table.method === 'ai' || table.method === 'ai_document') && (
                        <p className="mt-2 flex items-center gap-1 text-xs font-semibold text-primary">
                            <Sparkles size={12} /> {t(table.method === 'ai' ? 'data_migration.recognized_ai' : 'data_migration.read_by_ai')}
                        </p>
                    )}
                </div>

                {busy && <Loader2 size={20} className="animate-spin text-primary" />}

                {!busy && table.kind !== 'ignore' && (
                    <>
                        {renderSummary(table)}
                        {!!table.error_count && (
                            <div>
                                <p className="text-xs text-amber-300">{t('data_migration.rows_rejected', { count: table.error_count })}</p>
                                {(table.errors || []).slice(0, 3).map((item, position) => (
                                    <p key={position} className={meta}>{item.row ? `${t('data_migration.line', { line: item.row })} : ` : ''}{item.error}</p>
                                ))}
                            </div>
                        )}
                        <button type="button" onClick={() => setEditingTable(editing ? null : table.index)} className="flex items-center gap-1 text-sm font-semibold text-primary">
                            {editing ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                            {editing ? t('data_migration.hide_columns') : t('data_migration.check_columns')}
                        </button>
                        {editing && (
                            <div className="grid gap-3 sm:grid-cols-2">
                                {fields.map((field) => (
                                    <label key={field} className="block text-xs font-bold text-slate-400">
                                        {t(`data_migration.fields.${field}`)}
                                        <select
                                            value={table.mapping[field] || ''}
                                            disabled={table.method === 'ai_document'}
                                            onChange={(event) => void changeColumn(table, field, event.target.value)}
                                            className="mt-1 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-normal text-white"
                                        >
                                            <option value="">{t('data_migration.no_column')}</option>
                                            {table.columns.map((column) => (
                                                <option key={column} value={column}>
                                                    {table.method === 'ai_document' ? t(`data_migration.fields.${column}`) : column}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                ))}
                            </div>
                        )}
                        {table.preview.length > 0 && (
                            <div>
                                <p className="text-xs font-bold text-slate-400">{t('data_migration.preview')}</p>
                                {table.preview.slice(0, 3).map((row, position) => (
                                    <p key={position} className="truncate text-xs leading-5 text-slate-200">
                                        {fields.filter((field) => row[field]).map((field) => `${t(`data_migration.fields.${field}`)} : ${row[field]}`).join(' · ')}
                                    </p>
                                ))}
                            </div>
                        )}
                    </>
                )}
            </div>
        );
    };

    const renderReview = () => (
        <div className="space-y-4">
            <p className="text-sm text-slate-300">{t('data_migration.review_intro', { file: draft?.file_name })}</p>
            {(draft?.tables || []).map(renderTable)}
            <Button className="w-full" disabled={!canImport} onClick={() => void runImport()}>{t('data_migration.import_button')}</Button>
            <p className="text-center text-xs text-slate-500">{t('data_migration.undo_hint_web')}</p>
            <Button variant="secondary" className="w-full" onClick={() => setStep('home')}>{t('data_migration.other_file')}</Button>
        </div>
    );

    const renderReport = () => (
        <div className="space-y-4">
            <div className="flex flex-col items-center gap-2 text-center">
                <CheckCircle2 size={48} className="text-emerald-400" />
                <p className="text-lg font-bold text-white">{t('data_migration.done_title')}</p>
            </div>
            <div className="space-y-1">
                {!!report?.products_created && <p className="text-sm font-bold text-white">{t('data_migration.done_products', { count: report.products_created })}</p>}
                {!!report?.customers_created && (
                    <p className="text-sm font-bold text-white">{t('data_migration.done_customers', { count: report.customers_created, debtors: report.debtors || 0, amount: money(report.debt_total) })}</p>
                )}
                {!!report?.sales_created && (
                    <p className="text-sm font-bold text-white">{t('data_migration.done_sales', { count: report.sales_created, from: formatDay(report.first_date), to: formatDay(report.last_date), amount: money(report.revenue) })}</p>
                )}
                {!!report?.sales_linked_to_customers && <p className={meta}>{t('data_migration.done_sales_linked', { count: report.sales_linked_to_customers })}</p>}
                {!!report?.expenses_created && (
                    <p className="text-sm font-bold text-white">{t('data_migration.done_expenses', { count: report.expenses_created, from: formatDay(report.expenses_first_date), to: formatDay(report.expenses_last_date), amount: money(report.expenses_total) })}</p>
                )}
                {!!report?.products_skipped && <p className={meta}>{t('data_migration.products_skipped', { count: report.products_skipped })}</p>}
                {!!report?.customers_skipped && <p className={meta}>{t('data_migration.customers_skipped', { count: report.customers_skipped })}</p>}
                {!!report?.sales_already_imported && <p className={meta}>{t('data_migration.already_imported', { count: report.sales_already_imported })}</p>}
                {!!report?.expenses_already_imported && <p className={meta}>{t('data_migration.already_imported', { count: report.expenses_already_imported })}</p>}
                {!!report?.error_count && <p className="text-xs text-amber-300">{t('data_migration.rows_rejected', { count: report.error_count })}</p>}
                {(report?.errors || []).slice(0, 8).map((item, position) => (
                    <p key={position} className={meta}>{item.table}{item.row ? `, ${t('data_migration.line', { line: item.row })}` : ''} : {item.error}</p>
                ))}
                {!!report?.unmatched_names?.length && <p className={meta}>{t('data_migration.done_unmatched', { names: report.unmatched_names.slice(0, 5).join(', ') })}</p>}
            </div>
            <p className="text-center text-xs text-slate-500">{t('data_migration.undo_hint_web')}</p>
            <Button className="w-full" onClick={close}>{t('data_migration.finish')}</Button>
            <Button variant="secondary" className="w-full" onClick={() => setStep('home')}>{t('data_migration.add_another')}</Button>
        </div>
    );

    return (
        <Modal isOpen={isOpen} onClose={() => void requestClose()} title={t('data_migration.title')} maxWidth="2xl">
            {step === 'home' && renderHome()}
            {step === 'analyzing' && renderWaiting(t('data_migration.analyzing_title'), t('data_migration.analyzing_body'))}
            {step === 'review' && renderReview()}
            {step === 'importing' && renderWaiting(t('data_migration.importing_title'), t('data_migration.importing_body_web'))}
            {step === 'report' && renderReport()}
        </Modal>
    );
}
