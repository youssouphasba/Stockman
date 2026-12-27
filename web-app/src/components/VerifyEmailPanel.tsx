'use client';

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Mail, RefreshCw } from 'lucide-react';
import { auth, type User } from '../services/api';
import { trWeb } from '../lib/webText';

type Props = {
  user: User;
  onVerified: (user: User) => void;
  onLogout: () => void;
};

export default function VerifyEmailPanel({ user, onVerified, onLogout }: Props) {
  const { t } = useTranslation();
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [pendingDomain] = useState<{ kind: 'buy' | 'connect'; domain: string } | null>(() => {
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

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const handleVerify = async () => {
    if (otp.length !== 6) {
      setError(t('verify_email_web.invalid_length'));
      return;
    }
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const response = await auth.verifyEmail(otp);
      setMessage(response.message);
      try {
        const hydratedUser = await auth.me();
        onVerified(hydratedUser);
      } catch {
        onVerified(response.user);
      }
    } catch (err: any) {
      setError(err?.message || t('verify_email_web.invalid_code'));
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (resending || cooldown > 0) return;
    setResending(true);
    setError('');
    setMessage('');
    try {
      const response = await auth.resendEmailOtp();
      setMessage(response.message);
      setCooldown(60);
    } catch (err: any) {
      setError(err?.message || t('verify_email_web.resend_error'));
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-white flex items-center justify-center p-6">
      <div className="w-full max-w-lg glass-card p-8 space-y-6">
        <div className="space-y-3 text-center">
          <div className="w-16 h-16 rounded-2xl bg-primary/15 border border-primary/20 flex items-center justify-center mx-auto">
            <Mail className="text-primary" size={28} />
          </div>
          <h1 className="text-3xl font-black">{t('verify_email_web.title')}</h1>
          <p className="text-slate-400 text-sm leading-6">
            {t('verify_email_web.instructions', { email: user.email })}
          </p>
          {pendingDomain && (
            <div className="rounded-xl border border-primary/30 bg-primary/10 px-4 py-3 text-xs text-slate-200 text-left">
              <span className="font-semibold text-primary">
                {pendingDomain.kind === 'connect' ? trWeb('web_text.domaine_a_connecter_6cd7e3', 'Domaine à connecter :') : 'Domaine choisi : '}
              </span>
              <span className="font-bold text-white">{pendingDomain.domain}</span>
              <span className="block mt-1 text-slate-300">
                {trWeb('web_text.plus_qu_une_etape_validez_votre_971418', 'Plus qu\'une étape : validez votre code pour accéder directement à la configuration de votre domaine.')} </span>
            </div>
          )}
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-2 uppercase tracking-widest">{t('verify_email_web.code')}</label>
            <input
              type="text"
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              className="w-full bg-white/5 border border-white/10 rounded-xl p-4 text-center text-2xl tracking-[0.4em] text-white placeholder-white/20 focus:outline-none focus:border-primary/50"
            />
          </div>

          {message && (
            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm text-emerald-300 flex items-start gap-2">
              <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
              <span>{message}</span>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/20 bg-rose-500/10 p-3 text-sm text-rose-300">
              {error}
            </div>
          )}

          <button
            onClick={handleVerify}
            disabled={loading || otp.length !== 6}
            className="btn-primary w-full py-4 rounded-xl disabled:opacity-60"
          >
            {loading ? t('verify_email_web.checking') : t('verify_email_web.verify')}
          </button>

          <button
            onClick={handleResend}
            disabled={resending || cooldown > 0}
            className="w-full py-3 rounded-xl border border-white/10 text-slate-300 hover:text-white hover:border-white/20 transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
          >
            <RefreshCw size={16} className={resending ? 'animate-spin' : ''} />
            {cooldown > 0 ? t('verify_email_web.resend_in', { seconds: cooldown }) : t('verify_email_web.resend')}
          </button>

          <button
            onClick={onLogout}
            className="w-full text-sm text-slate-400 hover:text-white transition-colors"
          >
            {t('verify_email_web.switch_account')}
          </button>
        </div>
      </div>
    </div>
  );
}
