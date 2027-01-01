'use client';

function buildInternationalPhone(rawPhone: string, dialCode: string): string {
  const trimmed = rawPhone.trim();
  if (!trimmed) return '';
  const cleaned = trimmed.replace(/[\s().-]+/g, '');
  const dialDigits = dialCode.replace(/\D/g, '');
  if (cleaned.startsWith('+')) {
    const digits = cleaned.slice(1).replace(/\D/g, '');
    if (dialDigits && digits.startsWith(dialDigits + dialDigits) && digits.length - dialDigits.length >= dialDigits.length + 7) {
      return `+${digits.slice(dialDigits.length)}`;
    }
    return `+${digits}`;
  }
  if (cleaned.startsWith('00')) {
    const digits = cleaned.slice(2).replace(/\D/g, '');
    if (dialDigits && digits.startsWith(dialDigits + dialDigits) && digits.length - dialDigits.length >= dialDigits.length + 7) {
      return `+${digits.slice(dialDigits.length)}`;
    }
    return `+${digits}`;
  }
  const digits = cleaned.replace(/\D/g, '');
  if (dialDigits && digits.startsWith(dialDigits) && digits.length >= dialDigits.length + 7) {
    return `+${digits}`;
  }
  return `${dialCode}${digits}`;
}

import { useMemo, useState } from 'react';
import { CheckCircle2, ChevronDown, Globe2, Phone, UserRound, BriefcaseBusiness, LockKeyhole, Sparkles, Store } from 'lucide-react';
import { auth, type User } from '../services/api';
import { COUNTRIES } from '../data/countries';
import { BUSINESS_SECTORS } from '../data/businessSectors';
import { trWeb } from '../lib/webText';
import { useTranslation } from 'react-i18next';

type Props = {
  user: User;
  onCompleted: (user: User) => void;
  onLogout: () => void;
};

const REFERRAL_OPTIONS = [
  { key: '', label: 'Selectionnez...' },
  { key: 'google', label: 'Recherche Google' },
  { key: 'social_media', label: 'Reseaux sociaux' },
  { key: 'friend', label: 'Recommandation' },
  { key: 'app_store', label: 'Store / App mobile' },
  { key: 'other', get label() { return trWeb('web_text.autre_43dacf', 'Autre'); } },
];

export default function CompleteSocialProfilePanel({ user, onCompleted, onLogout }: Props) {
    useTranslation();
  const initialCountryCode = useMemo(() => {
    const normalized = String(user?.country_code || '').trim().toUpperCase();
    return COUNTRIES.some((country) => country.code === normalized) ? normalized : 'SN';
  }, [user?.country_code]);

  const [name, setName] = useState(user?.name || '');
  const [countryCode, setCountryCode] = useState(initialCountryCode);
  const [phone, setPhone] = useState('');
  const [businessType, setBusinessType] = useState(typeof user?.business_type === 'string' ? user.business_type : '');
  const [howDidYouHear, setHowDidYouHear] = useState('');
  const [hasExistingWebsite, setHasExistingWebsite] = useState<boolean | null>(null);
  const [existingWebsiteUrl, setExistingWebsiteUrl] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const isFoodBusiness = ['restaurant', 'fast_food', 'boulangerie', 'traiteur'].includes(businessType);
  const freeSiteSlug = useMemo(() => {
    const cleaned = (name || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return cleaned || trWeb('web_text.votre_boutique_cdaa3d', 'votre-boutique');
  }, [name]);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const selectedCountry = useMemo(
    () => COUNTRIES.find((country) => country.code === countryCode) || COUNTRIES[0],
    [countryCode],
  );

  const normalizePhone = () => buildInternationalPhone(phone, selectedCountry.dialCode);

  const handleSubmit = async () => {
    if (!name.trim()) {
      setError(trWeb('web_text.le_nom_est_obligatoire_c4331d', 'Le nom est obligatoire.'));
      return;
    }
    if (!phone.trim()) {
      setError(trWeb('web_text.le_numero_de_telephone_est_obligatoire_e7e542', 'Le numero de telephone est obligatoire.'));
      return;
    }
    if (!businessType) {
      setError(trWeb('web_text.le_secteur_d_activite_est_obligatoire_49c24b', 'Le secteur d\'activite est obligatoire.'));
      return;
    }
    if (!isFoodBusiness && hasExistingWebsite === true && !existingWebsiteUrl.trim()) {
      setError(trWeb('web_text.saisissez_l_adresse_de_votre_site_7dd68b', 'Saisissez l’adresse de votre site web ou sélectionnez « Non ».'));
      return;
    }
    if (!user?.password_set && (!newPassword || !confirmPassword)) {
      setError(trWeb('web_text.creez_un_mot_de_passe_stockman_91c69c', 'Creez un mot de passe Stockman pour proteger les actions sensibles du compte.'));
      return;
    }
    if (newPassword || confirmPassword) {
      if (newPassword.length < 8) {
        setError(trWeb('web_text.le_mot_de_passe_doit_contenir_a95d5d', 'Le mot de passe doit contenir au moins 8 caracteres.'));
        return;
      }
      if (newPassword !== confirmPassword) {
        setError(trWeb('web_text.les_mots_de_passe_ne_correspondent_bf6e97', 'Les mots de passe ne correspondent pas.'));
        return;
      }
    }

    setLoading(true);
    setError('');
    setMessage('');
    try {
      const response = await auth.completeSocialProfile({
        name: name.trim(),
        country_code: countryCode,
        phone: normalizePhone(),
        business_type: businessType,
        how_did_you_hear: howDidYouHear || undefined,
        new_password: newPassword || undefined,
        has_existing_website: !isFoodBusiness && hasExistingWebsite !== null ? hasExistingWebsite : undefined,
        existing_website_url: !isFoodBusiness && hasExistingWebsite === true ? existingWebsiteUrl.trim() : undefined,
      });
      setMessage(response.message);
      onCompleted(response.user);
    } catch (err: any) {
      setError(err?.message || trWeb('web_text.impossible_de_terminer_la_configuration_du_6d12f4', 'Impossible de terminer la configuration du compte.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-white flex items-center justify-center p-6">
      <div className="w-full max-w-2xl glass-card p-8 space-y-6">
        <div className="space-y-3 text-center">
          <div className="w-16 h-16 rounded-2xl bg-primary/15 border border-primary/20 flex items-center justify-center mx-auto">
            <CheckCircle2 className="text-primary" size={28} />
          </div>
          <h1 className="text-3xl font-black">{trWeb('web_text.terminez_la_configuration_de_votre_compte_2bbeff', 'Terminez la configuration de votre compte')}</h1>
          <p className="text-slate-400 text-sm leading-6">
            {trWeb('web_text.votre_connexion_google_a_bien_fonctionne_c0e9f7', 'Votre connexion Google a bien fonctionne. Avant d\'ouvrir l\'application web, confirmez votre pays, votre numero de telephone et votre secteur d\'activite pour appliquer la bonne devise et le bon contexte metier.')} </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="block">
            <span className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-slate-400">
              <UserRound size={14} />
              {trWeb('web_text.nom_7ff203', 'Nom')} </span>
            <input
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={trWeb('web_text.votre_nom_cf893e', 'Votre nom')}
              className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none transition-colors focus:border-primary/50"
            />
          </label>

          <label className="block">
            <span className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-slate-400">
              <Globe2 size={14} />
              {trWeb('web_text.pays_et_devise_d7bb28', 'Pays et devise')} </span>
            <div className="relative">
              <select
                value={countryCode}
                onChange={(event) => setCountryCode(event.target.value)}
                className="w-full appearance-none rounded-xl border border-white/10 bg-white/5 px-4 py-3 pr-10 text-white outline-none transition-colors focus:border-primary/50"
              >
                {COUNTRIES.map((country) => (
                  <option key={country.code} value={country.code} className="bg-slate-900 text-white">
                    {country.name} ({country.currency})
                  </option>
                ))}
              </select>
              <ChevronDown size={16} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-slate-400" />
            </div>
          </label>

          <label className="block">
            <span className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-slate-400">
              <Phone size={14} />
              Telephone
            </span>
            <div className="flex rounded-xl border border-white/10 bg-white/5 focus-within:border-primary/50">
              <span className="flex items-center border-r border-white/10 px-4 text-sm text-slate-300">
                {selectedCountry.dialCode}
              </span>
              <input
                type="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="77 000 00 00"
                className="w-full bg-transparent px-4 py-3 text-white outline-none"
              />
            </div>
          </label>

          <label className="block">
            <span className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-slate-400">
              <BriefcaseBusiness size={14} />
              Secteur d'activite
            </span>
            <div className="relative">
              <select
                value={businessType}
                onChange={(event) => setBusinessType(event.target.value)}
                className="w-full appearance-none rounded-xl border border-white/10 bg-white/5 px-4 py-3 pr-10 text-white outline-none transition-colors focus:border-primary/50"
              >
                <option value="" className="bg-slate-900 text-white">Selectionnez...</option>
                {BUSINESS_SECTORS.map((sector) => (
                  <option key={sector.key} value={sector.key} className="bg-slate-900 text-white">
                    {sector.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-slate-400" />
            </div>
          </label>

          {!isFoodBusiness && (
            <div className="md:col-span-2 space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
              <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-slate-300">
                <Globe2 size={14} className="text-sky-400" />
                {trWeb('web_text.vous_avez_deja_un_site_web_0cba27', 'Vous avez déjà un site web ? (optionnel)')} </span>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  aria-pressed={hasExistingWebsite === true}
                  onClick={() => { setHasExistingWebsite(true); setError(''); }}
                  className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-sm font-bold transition ${
                    hasExistingWebsite === true
                      ? 'border-primary bg-primary/20 text-white'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:text-white'
                  }`}
                >
                  <Globe2 size={16} /> {trWeb('web_text.oui_eaa02f', 'Oui')} </button>
                <button
                  type="button"
                  aria-pressed={hasExistingWebsite === false}
                  onClick={() => { setHasExistingWebsite(false); setExistingWebsiteUrl(''); setError(''); }}
                  className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-sm font-bold transition ${
                    hasExistingWebsite === false
                      ? 'border-emerald-400 bg-emerald-500/20 text-white'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:text-white'
                  }`}
                >
                  <Store size={16} /> {trWeb('web_text.non_a72199', 'Non')} </button>
              </div>
              {hasExistingWebsite === true && (
                <div className="space-y-1.5">
                  <input
                    type="text"
                    inputMode="url"
                    value={existingWebsiteUrl}
                    onChange={(event) => setExistingWebsiteUrl(event.target.value)}
                    placeholder="https://maboutique.com"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className="w-full rounded-xl border border-white/10 bg-slate-950/60 px-4 py-3 text-sm text-white outline-none transition-colors focus:border-primary/50"
                  />
                  <p className="text-xs leading-5 text-slate-300">
                    {trWeb('web_text.stockman_commence_a_preparer_automatiquement_vos_cc21de', 'Stockman commence à préparer automatiquement vos produits, catégories, variantes, photos et collections en arrière-plan dès la fin de votre inscription. Rien ne sera enregistré sans votre validation.')} </p>
                </div>
              )}
              {hasExistingWebsite === false && (
                <div className="flex items-start gap-3 rounded-xl border border-emerald-400/35 bg-emerald-500/10 p-3.5">
                  <Sparkles size={18} className="mt-0.5 shrink-0 text-emerald-300" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="text-sm font-bold text-white">
                      {trWeb('web_text.stockman_vous_offre_ce_site_gratuit_7e9965', 'Stockman vous offre ce site gratuit !')} </p>
                    <div className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-emerald-400/45 bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-200">
                      <Globe2 size={13} className="shrink-0" />
                      <span className="truncate">{freeSiteSlug}.stockman.pro</span>
                    </div>
                    <p className="text-xs leading-5 text-slate-300">
                      {trWeb('web_text.synchronise_automatiquement_avec_votre_stock_et_7d1387', 'Synchronisé automatiquement avec votre stock et personnalisable en quelques clics dès la création de votre compte.')} </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {!user?.password_set && (
            <div className="md:col-span-2 rounded-2xl border border-primary/20 bg-primary/10 p-4">
              <div className="mb-4 flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-950 text-primary">
                  <LockKeyhole size={18} />
                </div>
                <div>
                  <h2 className="text-sm font-black text-white">{trWeb('web_text.creez_votre_mot_de_passe_stockman_0de56b', 'Creez votre mot de passe Stockman')}</h2>
                  <p className="mt-1 text-xs leading-5 text-slate-300">
                    {trWeb('web_text.vous_pourrez_toujours_vous_connecter_avec_694547', 'Vous pourrez toujours vous connecter avec Google. Ce mot de passe sert aussi pour la connexion par email et les actions sensibles comme la suppression du compte.')} </p>
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <label className="block">
                  <span className="mb-2 block text-xs font-semibold uppercase tracking-widest text-slate-400">
                    {trWeb('web_text.mot_de_passe_94e2f3', 'Mot de passe')} </span>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    placeholder="8 caracteres minimum"
                    className="w-full rounded-xl border border-white/10 bg-slate-950/60 px-4 py-3 text-white outline-none transition-colors focus:border-primary/50"
                  />
                </label>
                <label className="block">
                  <span className="mb-2 block text-xs font-semibold uppercase tracking-widest text-slate-400">
                    {trWeb('web_text.confirmer_le_mot_de_passe_88362d', 'Confirmer le mot de passe')} </span>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    placeholder={trWeb('web_text.repetez_votre_mot_de_passe_16c7b9', 'Repetez votre mot de passe')}
                    className="w-full rounded-xl border border-white/10 bg-slate-950/60 px-4 py-3 text-white outline-none transition-colors focus:border-primary/50"
                  />
                </label>
              </div>
            </div>
          )}

          <label className="block md:col-span-2">
            <span className="mb-2 block text-xs font-semibold uppercase tracking-widest text-slate-400">
              {trWeb('web_text.comment_nous_avez_vous_connus_1a9bab', 'Comment nous avez-vous connus ?')} </span>
            <div className="relative">
              <select
                value={howDidYouHear}
                onChange={(event) => setHowDidYouHear(event.target.value)}
                className="w-full appearance-none rounded-xl border border-white/10 bg-white/5 px-4 py-3 pr-10 text-white outline-none transition-colors focus:border-primary/50"
              >
                {REFERRAL_OPTIONS.map((option) => (
                  <option key={option.key || 'empty'} value={option.key} className="bg-slate-900 text-white">
                    {option.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-slate-400" />
            </div>
          </label>
        </div>

        {message && (
          <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm text-emerald-300">
            {message}
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/20 bg-rose-500/10 p-3 text-sm text-rose-300">
            {error}
          </div>
        )}

        <div className="flex flex-col gap-3 sm:flex-row">
          <button
            onClick={handleSubmit}
            disabled={loading}
            className="btn-primary flex-1 rounded-xl py-4 disabled:opacity-60"
          >
            {loading ? trWeb('web_text.configuration_en_cours_eb96b8', 'Configuration en cours...') : trWeb('web_text.continuer_129fff', 'Continuer')}
          </button>
          <button
            onClick={onLogout}
            disabled={loading}
            className="rounded-xl border border-white/10 px-5 py-4 text-sm font-bold text-slate-300 transition-colors hover:border-white/20 hover:text-white disabled:opacity-60"
          >
            {trWeb('web_text.utiliser_un_autre_compte_766ee8', 'Utiliser un autre compte')} </button>
        </div>
      </div>
    </div>
  );
}
