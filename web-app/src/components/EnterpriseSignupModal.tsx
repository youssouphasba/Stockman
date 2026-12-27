'use client';

import { useState, useMemo, useRef, useEffect } from 'react';
import { CheckCircle2, Eye, EyeOff, X, ChevronDown, Search, Globe, Sparkles, Store } from 'lucide-react';
import { auth, publicSettings, type AuthResponse } from '../services/api';
import { COUNTRIES } from '@/data/countries';
import { FOOD_PROFILE_DESCRIPTIONS, type FoodProfileKey } from '../../../shared/restaurant';

const COMMERCE_SECTORS = [
  { key: 'epicerie', label: 'Épicerie / Supérette / Supermarché', icon: '🛒' },
  { key: 'pharmacie', label: 'Pharmacie / Parapharmacie', icon: '💊' },
  { key: 'vetements', label: 'Vêtements / Mode / Couture', icon: '👗' },
  { key: 'bambinerie', label: 'Bambinerie / Enfants', icon: '🍼' },
  { key: 'cosmetiques', label: 'Cosmétiques / Beauté / Savonnerie', icon: '💄' },
  { key: 'electronique', label: 'Électronique / Téléphonie', icon: '📱' },
  { key: 'quincaillerie', label: 'Quincaillerie / Matériaux', icon: '🔧' },
  { key: 'automobile', label: 'Pièces Auto / Garage', icon: '🚗' },
  { key: 'papeterie', label: 'Papeterie / Imprimerie / Bureautique', icon: '📎' },
  { key: 'artisanat', label: 'Artisanat / Atelier / Fabrication', icon: '🧶' },
  { key: 'autre', label: 'Autre', icon: '🔀' },
] as const;

const RESTAURANT_SECTORS = [
  { key: 'restaurant', label: 'Restaurant', icon: '🍽️' },
  { key: 'fast_food', label: 'Fast-food / Snack', icon: '🍔' },
  { key: 'boulangerie', label: 'Boulangerie / Pâtisserie', icon: '🥖' },
  { key: 'traiteur', label: 'Traiteur', icon: '🍰' },
] as const;

const SECTORS = [...COMMERCE_SECTORS, ...RESTAURANT_SECTORS] as const;

const HOW_OPTIONS = [
  { key: '', label: 'Sélectionnez...' },
  { key: 'google', label: 'Recherche Google' },
  { key: 'social_media', label: 'Réseaux sociaux' },
  { key: 'friend', label: 'Recommandation' },
  { key: 'app_store', label: 'App Store / Play Store' },
  { key: 'other', label: 'Autre' },
];

function getPasswordStrength(pw: string): { score: number; label: string; color: string } {
  if (!pw) return { score: 0, label: '', color: '' };
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  if (score <= 1) return { score: 1, label: 'Faible', color: '#ef4444' };
  if (score <= 2) return { score: 2, label: 'Moyen', color: '#f59e0b' };
  if (score <= 3) return { score: 3, label: 'Bon', color: '#3b82f6' };
  return { score: 4, label: 'Fort', color: '#22c55e' };
}

type Props = {
  onClose: () => void;
  onSuccess: (response: AuthResponse) => void;
};

export default function EnterpriseSignupModal({ onClose, onSuccess }: Props) {
  const [trialMonths, setTrialMonths] = useState(1);
  useEffect(() => {
    publicSettings.getTrial().then(data => setTrialMonths(data.months)).catch(() => undefined);
  }, []);
  const [name, setName] = useState('');
  const [pendingDomainInfo] = useState<{ kind: 'buy' | 'connect'; domain: string } | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const connect = (sessionStorage.getItem('stockman_connect_domain') || '').trim();
      if (connect) return { kind: 'connect', domain: connect };
      const buy = (sessionStorage.getItem('stockman_pending_domain') || '').trim();
      if (buy) return { kind: 'buy', domain: buy };
    } catch {
      // Ignore storage errors
    }
    return null;
  });
  const [storeName, setStoreName] = useState(() => {
    if (typeof window === 'undefined') return '';
    try {
      const pending = (
        sessionStorage.getItem('stockman_pending_domain') ||
        sessionStorage.getItem('stockman_connect_domain') ||
        ''
      ).trim().toLowerCase();
      if (!pending) return '';
      const base = pending
        .replace(/^https?:\/\//, '')
        .replace(/^www\./, '')
        .replace(/\.(com\.sn|stockman\.pro|com|fr|sn|net|org|shop)$/i, '');
      if (!base) return '';
      return base
        .split(/[-_]+/)
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ');
    } catch {
      return '';
    }
  });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [profileCategory, setProfileCategory] = useState<'shopkeeper' | 'restaurant'>('shopkeeper');
  const [restaurantEnabled, setRestaurantEnabled] = useState(true);
  const [businessType, setBusinessType] = useState('');

  useEffect(() => {
    auth.getRestaurantRegistration()
      .then(({ enabled }) => setRestaurantEnabled(enabled === true))
      .catch(() => setRestaurantEnabled(true));
  }, []);
  const [selectedCountryCode, setSelectedCountryCode] = useState('SN');
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [howDidYouHear, setHowDidYouHear] = useState('');
  const [hasExistingWebsite, setHasExistingWebsite] = useState<boolean | null>(() =>
    pendingDomainInfo?.kind === 'connect' ? true : null,
  );
  const [existingWebsiteUrl, setExistingWebsiteUrl] = useState(() => {
    if (pendingDomainInfo?.kind !== 'connect') return '';
    const d = pendingDomainInfo.domain.trim();
    return /^https?:\/\//i.test(d) ? d : `https://${d}`;
  });
  const [website, setWebsite] = useState('');
  const [formStartedAt] = useState(() => Date.now());

  // Sector dropdown state
  const [sectorOpen, setSectorOpen] = useState(false);
  const [sectorSearch, setSectorSearch] = useState('');
  const sectorRef = useRef<HTMLDivElement>(null);
  const sectorSearchRef = useRef<HTMLInputElement>(null);

  // Country dropdown state
  const [countryOpen, setCountryOpen] = useState(false);
  const [countrySearch, setCountrySearch] = useState('');
  const countryRef = useRef<HTMLDivElement>(null);
  const countrySearchRef = useRef<HTMLInputElement>(null);

  // How dropdown state
  const [howOpen, setHowOpen] = useState(false);
  const howRef = useRef<HTMLDivElement>(null);

  const selectedCountry = COUNTRIES.find((c) => c.code === selectedCountryCode) || COUNTRIES[0];
  const freeSiteSlug = useMemo(() => {
    const cleaned = (storeName || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return cleaned || 'votre-boutique';
  }, [storeName]);
  const selectedSector = SECTORS.find((s) => s.key === businessType);
  const selectedHow = HOW_OPTIONS.find((o) => o.key === howDidYouHear);
  const passwordStrength = getPasswordStrength(password);

  const activeSectors = profileCategory === 'restaurant' ? RESTAURANT_SECTORS : COMMERCE_SECTORS;

  const filteredSectors = useMemo(() => {
    const q = sectorSearch.trim().toLowerCase();
    if (!q) return activeSectors;
    return activeSectors.filter((s) => s.label.toLowerCase().includes(q) || s.key.toLowerCase().includes(q));
  }, [sectorSearch, activeSectors]);

  const filteredCountries = useMemo(() => {
    const q = countrySearch.trim().toLowerCase();
    if (!q) return COUNTRIES;
    return COUNTRIES.filter((c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q) || c.currency.toLowerCase().includes(q));
  }, [countrySearch]);

  // Close dropdowns on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (sectorRef.current && !sectorRef.current.contains(e.target as Node)) {
        setSectorOpen(false);
      }
      if (countryRef.current && !countryRef.current.contains(e.target as Node)) {
        setCountryOpen(false);
      }
      if (howRef.current && !howRef.current.contains(e.target as Node)) {
        setHowOpen(false);
      }
    }
    if (sectorOpen || countryOpen || howOpen) {
      document.addEventListener('mousedown', handleClick);
      if (sectorOpen) sectorSearchRef.current?.focus();
      if (countryOpen) countrySearchRef.current?.focus();
    }
    return () => document.removeEventListener('mousedown', handleClick);
  }, [sectorOpen, countryOpen, howOpen]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const inputClass = 'w-full bg-white/5 border border-white/10 rounded-xl p-3 text-white placeholder-white/30 focus:outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/50 transition-all text-sm';
  const labelClass = 'block text-xs font-semibold text-slate-400 mb-1';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!name.trim() || !email.trim() || !password || !confirmPassword) {
      setError('Veuillez remplir tous les champs obligatoires.');
      return;
    }
    if (!storeName.trim()) {
      setError(profileCategory === 'restaurant' ? "Veuillez indiquer le nom de votre établissement." : "Veuillez indiquer le nom de votre boutique.");
      return;
    }
    if (!businessType) {
      setError("Veuillez sélectionner votre secteur d'activité.");
      return;
    }
    if (profileCategory === 'shopkeeper' && hasExistingWebsite === true && !existingWebsiteUrl.trim()) {
      setError('Saisissez l’adresse de votre site web ou sélectionnez « Non ».');
      return;
    }
    if (password.length < 8) {
      setError('Le mot de passe doit faire au moins 8 caractères.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Les mots de passe ne correspondent pas.');
      return;
    }
    if (!acceptedTerms || !acceptedPrivacy) {
      setError('Vous devez accepter les CGU et la politique de confidentialité.');
      return;
    }

    const fullPhone = phone.trim()
      ? (phone.trim().startsWith('+') ? phone.trim() : `${selectedCountry.dialCode}${phone.trim()}`)
      : undefined;

    setLoading(true);
    try {
      const response = await auth.register({
        name: name.trim(),
        store_name: storeName.trim(),
        email: email.trim().toLowerCase(),
        password,
        phone: fullPhone,
        plan: 'enterprise',
        role: 'shopkeeper',
        currency: selectedCountry.currency,
        country_code: selectedCountry.code,
        business_type: businessType,
        how_did_you_hear: howDidYouHear || undefined,
        signup_surface: 'web',
        website,
        form_started_at: formStartedAt,
        has_existing_website: profileCategory === 'shopkeeper' && hasExistingWebsite !== null ? hasExistingWebsite : undefined,
        existing_website_url: profileCategory === 'shopkeeper' && hasExistingWebsite === true ? existingWebsiteUrl.trim() : undefined,
      });
      setSuccess(true);
      onSuccess(response);
    } catch (err: any) {
      setError(err?.message || 'Erreur lors de la création du compte.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="relative bg-[#0f0c29] border border-white/10 rounded-2xl w-full max-w-md max-h-[90vh] overflow-y-auto shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          className="sticky top-3 left-full mr-3 mt-3 z-50 flex h-10 w-10 items-center justify-center rounded-full border border-white/20 !bg-slate-950 !text-white shadow-xl shadow-black/30 transition-colors hover:!bg-white hover:!text-slate-950 focus:outline-none focus:ring-2 focus:ring-primary"
          aria-label="Fermer"
        >
          <X size={20} />
        </button>

        {success ? (
          <div className="p-8 text-center flex flex-col items-center gap-4">
            <CheckCircle2 size={56} className="text-green-400" />
            <h2 className="text-2xl font-bold text-white">Compte créé</h2>
            <p className="text-slate-400 text-sm">
              Votre boutique Stockman est créée. Vérifiez maintenant votre email pour débloquer l&apos;accès web.
            </p>
            <button onClick={onClose} className="btn-primary w-full py-3 rounded-xl mt-2">
              Continuer
            </button>
          </div>
        ) : (
          <div className="px-6 pb-6 pt-0">
            <div className="mb-5">
              {pendingDomainInfo && (
                <div className="mb-3 rounded-xl border border-primary/30 bg-primary/10 px-3.5 py-2.5 text-xs text-slate-200">
                  <span className="font-semibold text-primary">
                    {pendingDomainInfo.kind === 'connect' ? 'Domaine à connecter : ' : 'Domaine choisi : '}
                  </span>
                  <span className="font-bold text-white">{pendingDomainInfo.domain}</span>
                </div>
              )}
              <div className="mb-4 grid grid-cols-2 gap-1.5 rounded-xl bg-white/5 p-1 border border-white/10">
                <button
                  type="button"
                  aria-pressed="true"
                  className="rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white shadow cursor-default"
                >
                  Créer ma boutique
                </button>
                <button
                  type="button"
                  aria-pressed="false"
                  onClick={onClose}
                  className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-300 hover:text-white hover:bg-white/5 transition-colors cursor-pointer bg-transparent border-none"
                >
                  J&apos;ai déjà un compte
                </button>
              </div>
              <span className="text-xs font-bold bg-primary/20 text-primary px-3 py-1 rounded-full">
                {trialMonths === 1 ? '1 mois gratuit' : `${trialMonths} mois gratuits`} - sans carte bancaire
              </span>
              <h2 className="text-xl font-bold text-white mt-3">Créer ma boutique Stockman</h2>
              <p className="text-slate-400 text-sm mt-1">
                Essai gratuit complet, sans carte bancaire. Choisissez votre formule (Starter, Pro ou Enterprise) quand vous voulez.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col gap-3">
              <div aria-hidden="true" className="absolute -left-[9999px] top-auto h-px w-px overflow-hidden">
                <label>Site web<input name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
              </div>
              {/* Country */}
              <div ref={countryRef} className="relative">
                <label className={labelClass}>Pays</label>
                <button
                  type="button"
                  onClick={() => { setCountryOpen(!countryOpen); setCountrySearch(''); }}
                  className={`${inputClass} flex items-center justify-between cursor-pointer text-left text-white`}
                >
                  <span>
                    {selectedCountry.flag} {selectedCountry.name} ({selectedCountry.currency})
                  </span>
                  <ChevronDown size={16} className={`text-white/40 transition-transform ${countryOpen ? 'rotate-180' : ''}`} />
                </button>

                {countryOpen && (
                  <div className="absolute z-40 left-0 right-0 mt-1 bg-white text-slate-950 border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
                    <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-200 bg-slate-50">
                      <Search size={14} className="text-slate-500" />
                      <input
                        ref={countrySearchRef}
                        type="text"
                        value={countrySearch}
                        onChange={(e) => setCountrySearch(e.target.value)}
                        placeholder="Rechercher un pays..."
                        className="flex-1 bg-transparent text-sm text-slate-950 placeholder:text-slate-500 outline-none"
                      />
                    </div>
                    <div className="max-h-56 overflow-y-auto">
                      {filteredCountries.map((country) => (
                        <button
                          key={country.code}
                          type="button"
                          onClick={() => { setSelectedCountryCode(country.code); setCountryOpen(false); }}
                          className={`w-full flex items-center gap-3 px-3 py-2.5 text-left text-sm transition-colors ${
                            selectedCountryCode === country.code
                              ? 'bg-primary/10 text-primary font-bold'
                              : 'text-slate-900 hover:bg-slate-100'
                          }`}
                        >
                          <span className="text-base">{country.flag}</span>
                          <span>{country.name} ({country.currency})</span>
                        </button>
                      ))}
                      {filteredCountries.length === 0 && (
                        <p className="text-center text-slate-500 text-xs py-4">Aucun pays trouvé</p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Store name */}
              <div>
                <label className={labelClass}>{profileCategory === 'restaurant' ? "Nom de l'établissement" : "Nom de la boutique"}</label>
                <input
                  type="text"
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder={profileCategory === 'restaurant' ? "Ex. Restaurant Le Teranga" : "Ex. Boutique Ndiaye"}
                  required
                  maxLength={100}
                  className={inputClass}
                />
              </div>

              {/* Name */}
              <div>
                <label className={labelClass}>Nom complet</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Jean Dupont"
                  className={inputClass}
                  required
                  autoFocus
                />
              </div>

              {/* Phone */}
              <div>
                <label className={labelClass}>Téléphone (optionnel)</label>
                <div className="flex gap-2">
                  <span className="flex items-center px-3 bg-white/5 border border-white/10 rounded-xl text-sm text-white/60 whitespace-nowrap">
                    {selectedCountry.flag} {selectedCountry.dialCode}
                  </span>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="77 000 00 00"
                    className={inputClass}
                  />
                </div>
              </div>

              {/* Email */}
              <div>
                <label className={labelClass}>Email professionnel</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="jean@entreprise.com"
                  className={inputClass}
                  required
                />
              </div>

              {/* Password */}
              <div>
                <label className={labelClass}>Mot de passe</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="8 caractères minimum"
                    className={`${inputClass} pr-10`}
                    required
                    minLength={8}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 hover:text-white transition-colors"
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {password && (
                  <div className="flex items-center gap-2 mt-1.5">
                    <div className="flex-1 h-1 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{ width: `${passwordStrength.score * 25}%`, backgroundColor: passwordStrength.color }}
                      />
                    </div>
                    <span className="text-[10px] font-semibold" style={{ color: passwordStrength.color }}>
                      {passwordStrength.label}
                    </span>
                  </div>
                )}
              </div>

              {/* Confirm Password */}
              <div>
                <label className={labelClass}>Confirmer le mot de passe</label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Répétez votre mot de passe"
                  className={inputClass}
                  required
                />
                {confirmPassword && password !== confirmPassword && (
                  <p className="text-[10px] text-red-400 mt-1">Les mots de passe ne correspondent pas</p>
                )}
              </div>

              {/* Profile category: Commerce vs Restaurant */}
              <div>
                <label className={labelClass}>Profil</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileCategory('shopkeeper');
                      if (RESTAURANT_SECTORS.some((s) => s.key === businessType)) setBusinessType('');
                    }}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition ${
                      profileCategory === 'shopkeeper'
                        ? 'border-primary bg-primary/20 text-white'
                        : 'border-white/10 bg-white/5 text-slate-400 hover:text-white'
                    }`}
                  >
                    🏪 Commerçant
                  </button>
                  <button
                    type="button"
                    disabled={!restaurantEnabled}
                    onClick={() => {
                      if (!restaurantEnabled) return;
                      setProfileCategory('restaurant');
                      if (!RESTAURANT_SECTORS.some((s) => s.key === businessType)) setBusinessType('restaurant');
                    }}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition disabled:opacity-45 disabled:cursor-not-allowed ${
                      profileCategory === 'restaurant'
                        ? 'border-amber-400 bg-amber-500/20 text-white'
                        : 'border-white/10 bg-white/5 text-slate-400 hover:text-white'
                    }`}
                  >
                    {restaurantEnabled ? '🍽️ Restaurant & Boulangerie' : '🍽️ Restaurant (bientôt)'}
                  </button>
                </div>
              </div>

              {/* Business type dropdown */}
              <div ref={sectorRef} className="relative">
                <label className={labelClass}>Secteur d&apos;activité</label>
                <button
                  type="button"
                  onClick={() => { setSectorOpen(!sectorOpen); setSectorSearch(''); }}
                  className={`${inputClass} flex items-center justify-between cursor-pointer text-left ${
                    businessType ? 'text-white' : 'text-white/30'
                  }`}
                >
                  <span>
                    {selectedSector ? `${selectedSector.icon} ${selectedSector.label}` : 'Sélectionnez un secteur'}
                  </span>
                  <ChevronDown size={16} className={`text-white/40 transition-transform ${sectorOpen ? 'rotate-180' : ''}`} />
                </button>

                {sectorOpen && (
                  <div className="absolute z-40 left-0 right-0 mt-1 bg-white text-slate-950 border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
                    <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-200 bg-slate-50">
                      <Search size={14} className="text-slate-500" />
                      <input
                        ref={sectorSearchRef}
                        type="text"
                        value={sectorSearch}
                        onChange={(e) => setSectorSearch(e.target.value)}
                        placeholder="Rechercher..."
                        className="flex-1 bg-transparent text-sm text-slate-950 placeholder:text-slate-500 outline-none"
                      />
                    </div>
                    <div className="max-h-48 overflow-y-auto">
                      {filteredSectors.map((sector) => (
                        <button
                          key={sector.key}
                          type="button"
                          onClick={() => { setBusinessType(sector.key); setSectorOpen(false); }}
                          className={`w-full flex items-center gap-3 px-3 py-2.5 text-left text-sm transition-colors ${
                            businessType === sector.key
                              ? 'bg-primary/10 text-primary font-bold'
                              : 'text-slate-900 hover:bg-slate-100'
                          }`}
                        >
                          <span className="text-base shrink-0">{sector.icon}</span>
                          <div className="flex flex-col">
                            <span className="font-semibold">{sector.label}</span>
                            {sector.key in FOOD_PROFILE_DESCRIPTIONS && (
                              <span className="text-[11px] text-slate-500 leading-snug">
                                {FOOD_PROFILE_DESCRIPTIONS[sector.key as FoodProfileKey]}
                              </span>
                            )}
                          </div>
                        </button>
                      ))}
                      {filteredSectors.length === 0 && (
                        <p className="text-center text-slate-500 text-xs py-4">Aucun résultat</p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Existing website question (distinct from anti-bot honeypot `website`) */}
              {profileCategory === 'shopkeeper' && (
                <div className="space-y-2.5">
                  <label className={labelClass}>Vous avez déjà un site web ? (optionnel)</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      aria-pressed={hasExistingWebsite === true}
                      onClick={() => { setHasExistingWebsite(true); setError(''); }}
                      className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-bold transition ${
                        hasExistingWebsite === true
                          ? 'border-primary bg-primary/20 text-white'
                          : 'border-white/10 bg-white/5 text-slate-400 hover:text-white'
                      }`}
                    >
                      <Globe size={14} /> Oui
                    </button>
                    <button
                      type="button"
                      aria-pressed={hasExistingWebsite === false}
                      onClick={() => { setHasExistingWebsite(false); setExistingWebsiteUrl(''); setError(''); }}
                      className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-bold transition ${
                        hasExistingWebsite === false
                          ? 'border-emerald-400 bg-emerald-500/20 text-white'
                          : 'border-white/10 bg-white/5 text-slate-400 hover:text-white'
                      }`}
                    >
                      <Store size={14} /> Non
                    </button>
                  </div>

                  {hasExistingWebsite === true && (
                    <div className="space-y-1.5">
                      <input
                        type="text"
                        inputMode="url"
                        value={existingWebsiteUrl}
                        onChange={(e) => setExistingWebsiteUrl(e.target.value)}
                        placeholder="https://maboutique.com"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        className={inputClass}
                        aria-label="Adresse de votre site web"
                      />
                      <p className="text-[11px] leading-4 text-slate-300">
                        Stockman commence à préparer automatiquement vos produits, catégories, variantes, photos et collections en arrière-plan dès votre inscription. Rien ne sera enregistré sans votre validation.
                      </p>
                    </div>
                  )}

                  {hasExistingWebsite === false && (
                    <div className="flex items-start gap-2.5 rounded-xl border border-emerald-400/35 bg-emerald-500/10 p-3">
                      <Sparkles size={16} className="mt-0.5 shrink-0 text-emerald-300" />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <p className="text-xs font-bold text-white">
                          Stockman vous offre ce site gratuit !
                        </p>
                        <div className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-emerald-400/45 bg-emerald-500/20 px-2.5 py-1 text-xs font-bold text-emerald-200">
                          <Globe size={13} className="shrink-0" />
                          <span className="truncate">{freeSiteSlug}.stockman.pro</span>
                        </div>
                        <p className="text-[11px] leading-4 text-slate-300">
                          Synchronisé automatiquement avec votre stock et personnalisable en quelques clics dès la création de votre compte.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* How did you hear */}
              <div ref={howRef} className="relative">
                <label className={labelClass}>Comment nous avez-vous connu ? (optionnel)</label>
                <button
                  type="button"
                  onClick={() => setHowOpen(!howOpen)}
                  className={`${inputClass} flex items-center justify-between cursor-pointer text-left ${
                    howDidYouHear ? 'text-white' : 'text-white/30'
                  }`}
                >
                  <span>
                    {selectedHow ? selectedHow.label : 'Sélectionnez...'}
                  </span>
                  <ChevronDown size={16} className={`text-white/40 transition-transform ${howOpen ? 'rotate-180' : ''}`} />
                </button>

                {howOpen && (
                  <div className="absolute z-40 left-0 right-0 mt-1 bg-white text-slate-950 border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
                    {HOW_OPTIONS.map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => { setHowDidYouHear(opt.key); setHowOpen(false); }}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 text-left text-sm transition-colors ${
                          howDidYouHear === opt.key
                            ? 'bg-primary/10 text-primary font-bold'
                            : 'text-slate-900 hover:bg-slate-100'
                        }`}
                      >
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Terms */}
              <div className="flex flex-col gap-2 mt-1">
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                    className="mt-0.5 accent-primary"
                    required
                  />
                  <span className="text-xs text-slate-400">
                    J&apos;accepte les{' '}
                    <a href="/terms" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                      CGU
                    </a>
                  </span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptedPrivacy}
                    onChange={(e) => setAcceptedPrivacy(e.target.checked)}
                    className="mt-0.5 accent-primary"
                    required
                  />
                  <span className="text-xs text-slate-400">
                    J&apos;accepte la{' '}
                    <a href="/privacy" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                      Politique de confidentialité
                    </a>
                  </span>
                </label>
              </div>

              {error && (
                <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-3 text-red-400 text-xs">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className={`btn-primary w-full py-3.5 rounded-xl font-semibold mt-1 ${loading ? 'opacity-70 cursor-wait' : ''}`}
              >
                {loading ? (
                  <span className="flex items-center justify-center gap-2">
                    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Création en cours...
                  </span>
                ) : 'Créer ma boutique'}
              </button>
              <p className="text-xs text-slate-400 text-center leading-relaxed">En créant votre compte, vous recevrez sur WhatsApp les messages Stockman Pro liés à votre compte et à l’aide au démarrage. Répondez STOP à tout moment pour ne plus les recevoir.</p>
              <p className="text-xs text-slate-400 text-center pt-1">
                Déjà inscrit sur Stockman ?{' '}
                <button
                  type="button"
                  onClick={onClose}
                  className="font-bold text-primary hover:underline bg-transparent border-none cursor-pointer p-0"
                >
                  Se connecter à mon compte
                </button>
              </p>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
