'use client';

// Livraison Denkma de la boutique : connexion d'un compte Denkma Pro existant. La création d'un compte
// se fait dans l'application mobile, qui localise le point de collecte et confirme le numéro par SMS.
import { useFeedback } from './ui/Feedback';
import React, { useCallback, useEffect, useState } from 'react';
import { Bike } from 'lucide-react';
import { ecommerce as ecommerceApi, type DenkmaConnection } from '../services/api';
import { trWeb } from '../lib/webText';
import { useTranslation } from 'react-i18next';

// Après la création du compte, le commerçant recharge son compte transport et suit ses colis dans
// l'application Denkma (espace Pro) ou dans Denkma Pro sur le web.
const DENKMA_LINKS: Array<{ href: string; label: string }> = [
    { href: 'https://play.google.com/store/apps/details?id=com.denkma.app', get label() { return trWeb('web_text.google_play_da68b6', 'Google Play'); } },
    { href: 'https://apps.apple.com/fr/app/denkma/id6760837156', label: 'App Store' },
    { href: 'https://api.denkma.com/pro/', get label() { return trWeb('web_text.denkma_pro_sur_le_web_f3aca7', 'Denkma Pro sur le web'); } },
];

const CATEGORIES: Array<{ value: 'small' | 'large'; label: string }> = [
    { value: 'small', get label() { return trWeb('web_text.petit_colis_9d455b', 'Petit colis'); } },
    { value: 'large', get label() { return trWeb('web_text.gros_colis_aeddf7', 'Gros colis'); } },
];

export default function DenkmaSettingsPanel({ canEdit, readOnlyMessage, onNotice }: {
    canEdit: boolean;
    readOnlyMessage?: string;
    onNotice: (tone: 'success' | 'error', message: string) => void;
}) {
    useTranslation();
    const { confirm: confirmDialog } = useFeedback();
    const [state, setState] = useState<DenkmaConnection | null>(null);
    const [weight, setWeight] = useState('');
    const [category, setCategory] = useState<'small' | 'large'>('small');
    const [busy, setBusy] = useState(false);

    const load = useCallback(async () => {
        try {
            const next = await ecommerceApi.getDenkma();
            setState(next);
            setWeight(next.weight_kg == null ? '' : String(next.weight_kg));
            setCategory(next.parcel_category || 'small');
        } catch {
            setState(null);
        }
    }, []);

    // Au retour de l'onglet Denkma Pro (autorisation donnée), l'état est relu.
    useEffect(() => {
        void load();
        const onFocus = () => void load();
        window.addEventListener('focus', onFocus);
        return () => window.removeEventListener('focus', onFocus);
    }, [load]);

    async function connect() {
        setBusy(true);
        try {
            const { url } = await ecommerceApi.connectDenkma();
            window.open(url, '_blank', 'noopener,noreferrer');
        } catch (err: any) {
            onNotice('error', err?.message || trWeb('web_text.impossible_d_ouvrir_denkma_pro_pour_9f6e8b', 'Impossible d\'ouvrir Denkma Pro pour le moment.'));
        } finally {
            setBusy(false);
        }
    }

    async function save(event: React.FormEvent) {
        event.preventDefault();
        const value = Number(weight.replace(',', '.'));
        if (!Number.isFinite(value) || value <= 0 || value > 1000) {
            onNotice('error', trWeb('web_text.indiquez_un_poids_entre_0_1_5bad00', 'Indiquez un poids entre 0,1 et 1 000 kg.'));
            return;
        }
        setBusy(true);
        try {
            setState(await ecommerceApi.updateDenkmaSettings({ weight_kg: value, parcel_category: category }));
            onNotice('success', trWeb('web_text.reglages_de_livraison_denkma_enregistres_4e831e', 'Réglages de livraison Denkma enregistrés.'));
        } catch (err: any) {
            onNotice('error', err?.message || trWeb('web_text.impossible_d_enregistrer_les_reglages_denkma_45c203', 'Impossible d\'enregistrer les réglages Denkma.'));
        } finally {
            setBusy(false);
        }
    }

    async function disconnect() {
        if (!(await confirmDialog("Déconnecter Denkma ? Vos clients écriront de nouveau leur adresse. Les livraisons déjà demandées continuent. Révoquez aussi l'accès dans Mes boutiques de Denkma Pro si vous ne l'utilisez plus."))) return;
        try {
            await ecommerceApi.disconnectDenkma();
            await load();
            onNotice('success', trWeb('web_text.denkma_est_deconnecte_2c7778', 'Denkma est déconnecté.'));
        } catch (err: any) {
            onNotice('error', err?.message || trWeb('web_text.impossible_de_deconnecter_denkma_64f586', 'Impossible de déconnecter Denkma.'));
        }
    }

    // Denkma livre au Sénégal : le panneau n'est pas proposé aux autres commerces.
    if (state?.available === false && !state.connected) return null;

    return (
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
            <div className="mb-4 flex items-start gap-3">
                <Bike size={22} className="mt-0.5 shrink-0 text-blue-300" aria-hidden="true" />
                <div>
                    <p className="text-sm font-black text-white">{trWeb('web_text.livraison_denkma_1ba1f1', 'Livraison Denkma')}</p>
                    <p className="mt-1 text-sm leading-6 text-slate-400">{trWeb('web_text.vos_clients_indiquent_leur_position_sur_b4b61c', 'Vos clients indiquent leur position sur une carte ou choisissent un point relais, au lieu d\'écrire une adresse. Le prix exact de la livraison s\'ajoute à leur commande, et vous expédiez en un geste.')}</p>
                </div>
            </div>
            {!state?.connected ? (
                <div className="space-y-3">
                    <p className="text-sm leading-6 text-slate-400">{trWeb('web_text.il_faut_un_compte_denkma_pro_a43f17', 'Il faut un compte Denkma Pro approuvé, avec votre point de collecte confirmé et votre compte transport rechargé.')}</p>
                    {state?.signup_available && (
                        <p className="rounded-2xl border border-blue-400/20 bg-blue-500/10 p-3 text-sm leading-6 text-slate-200">{trWeb('web_text.pas_encore_de_compte_denkma_pro_45710b', 'Pas encore de compte Denkma Pro ? Créez-le depuis l\'application mobile Stockman, dans Paramètres > Site e-commerce > Livraison Denkma : votre téléphone y localise votre point de collecte et confirme votre numéro par SMS.')}</p>
                    )}
                    {canEdit ? (
                        <>
                            <button type="button" disabled={busy} onClick={() => void connect()} className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-blue-600 px-5 text-sm font-black text-white hover:bg-blue-500 disabled:opacity-50">
                                <Bike size={18} aria-hidden="true" />{busy ? 'Ouverture...' : trWeb('web_text.connecter_denkma_pro_b981bc', 'Connecter Denkma Pro')}
                            </button>
                            <p className="text-xs text-slate-500">{trWeb('web_text.vous_autorisez_stockman_dans_votre_espace_2c05dd', 'Vous autorisez Stockman dans votre espace Denkma Pro, puis revenez sur cette page.')}</p>
                        </>
                    ) : readOnlyMessage && <p className="text-sm text-slate-300">{readOnlyMessage}</p>}
                </div>
            ) : (
                <div className="space-y-4">
                    <div role="status" className={`rounded-2xl border-l-4 border p-4 ${state.validation_pending || state.problem || state.transport_open === false ? 'border-amber-400/40 bg-amber-500/10' : 'border-emerald-400/40 bg-emerald-500/10'}`}>
                        <p className="text-sm font-black text-white">{state.validation_pending ? trWeb('web_text.compte_denkma_pro_en_attente_de_371a95', 'Compte Denkma Pro en attente de validation') : trWeb('web_text.denkma_est_connecte_7e29a2', 'Denkma est connecté{{v0}}', { v0: (state.key_hint ? ` (clé …${state.key_hint})` : '') })}</p>
                        <p className="mt-1 text-sm text-slate-300">{state.problem || (state.transport_open === false ? trWeb('web_text.le_service_de_livraison_denkma_pro_e26c02', 'Le service de livraison Denkma Pro est fermé pour votre commerce.') : trWeb('web_text.vos_clients_choisissent_leur_position_ou_3bd822', 'Vos clients choisissent leur position ou un point relais Denkma au moment de commander.'))}</p>
                    </div>
                    <div className="rounded-2xl border border-blue-400/20 bg-blue-500/10 p-4">
                        <p className="text-sm font-black text-white">{trWeb('web_text.gerez_vos_livraisons_dans_l_application_e1818a', 'Gérez vos livraisons dans l\'application Denkma')}</p>
                        <p className="mt-1 text-sm leading-6 text-slate-300">{trWeb('web_text.connectez_vous_avec_le_numero_et_36ccbd', 'Connectez-vous avec le numéro et le code PIN de votre compte Denkma Pro. Vous y rechargez votre compte transport, sans lequel aucune expédition ne part, et vous suivez vos colis. Les expéditions se lancent dans Stockman, depuis chaque commande, avec « Livrer avec Denkma ».')}</p>
                        <div className="mt-3 flex flex-wrap gap-2">
                            {DENKMA_LINKS.map((link) => (
                                <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center rounded-2xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white hover:bg-white/10">{link.label}</a>
                            ))}
                        </div>
                    </div>
                    {canEdit ? (
                        <form onSubmit={(event) => void save(event)} className="space-y-3">
                            <p className="text-sm font-bold text-white">{trWeb('web_text.colis_habituel_4a26ad', 'Colis habituel')}</p>
                            <p className="text-xs text-slate-400">{trWeb('web_text.sert_au_calcul_du_prix_de_788f91', 'Sert au calcul du prix de livraison. Les gros colis ne vont pas en point relais.')}</p>
                            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={trWeb('web_text.taille_du_colis_habituel_d6d70d', 'Taille du colis habituel')}>
                                {CATEGORIES.map((item) => (
                                    <button key={item.value} type="button" role="radio" aria-checked={category === item.value} onClick={() => setCategory(item.value)} className={`min-h-10 rounded-full border px-4 text-sm font-bold ${category === item.value ? 'border-primary bg-primary/15 text-white' : 'border-white/10 bg-white/5 text-slate-300'}`}>{item.label}</button>
                                ))}
                            </div>
                            <label className="flex max-w-xs items-center gap-2 text-sm text-slate-300">
                                <span className="sr-only">{trWeb('web_text.poids_habituel_d_un_colis_0d60c7', 'Poids habituel d\'un colis')}</span>
                                <input value={weight} onChange={(event) => setWeight(event.target.value)} inputMode="decimal" className="min-w-0 flex-1 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none focus:border-primary/50" />
                                kg
                            </label>
                            <div className="flex flex-wrap items-center gap-3">
                                <button type="submit" disabled={busy} className="inline-flex min-h-11 items-center rounded-2xl bg-white/10 px-5 text-sm font-black text-white hover:bg-white/15 disabled:opacity-50">{trWeb('web_text.enregistrer_f7c8bc', 'Enregistrer')}</button>
                                <button type="button" onClick={() => void disconnect()} className="inline-flex min-h-11 items-center rounded-2xl px-4 text-sm font-bold text-rose-200 hover:bg-rose-500/10">{trWeb('web_text.deconnecter_denkma_b20701', 'Déconnecter Denkma')}</button>
                            </div>
                        </form>
                    ) : readOnlyMessage && <p className="text-xs text-slate-400">{readOnlyMessage}</p>}
                </div>
            )}
        </div>
    );
}
