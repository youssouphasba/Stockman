'use client';

import { useState, useEffect } from 'react';
import { legal } from '@/services/api';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useTranslation } from 'react-i18next';
import { trWeb } from '../../lib/webText';

export default function TermsPage() {
  const [content, setContent] = useState('');
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const { i18n } = useTranslation();
  const lang = (i18n.resolvedLanguage || i18n.language || 'fr').split('-')[0];

  useEffect(() => {
    legal.getCGU(lang)
      .then((res) => {
        setContent(res.content || '');
        setUpdatedAt(res.updated_at || null);
      })
      .catch(() => setContent('Impossible de charger les conditions générales d\'utilisation.'))
      .finally(() => setLoading(false));
  }, [lang]);

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-3xl mx-auto px-6 py-12">
        <Link
          href="/#dashboard"
          className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white transition-colors mb-8"
        >
          <ArrowLeft size={16} />
          {trWeb('web_text.retour_e5befb', 'Retour')} </Link>

        <div className="glass-card p-8 md:p-10">
          <h1 className="text-2xl font-black text-white mb-2">
            {trWeb('web_text.conditions_generales_d_utilisation_e4fd5c', 'Conditions Générales d\'Utilisation')} </h1>
          {updatedAt && (
            <p className="text-xs text-slate-500 mb-6">
              {trWeb('web_text.derniere_mise_a_jour_adb8af', 'Dernière mise à jour :')} {new Date(updatedAt).toLocaleDateString(lang, { year: 'numeric', month: 'long', day: 'numeric' })}
            </p>
          )}

          {loading ? (
            <div className="flex items-center justify-center py-16">
              <div className="w-8 h-8 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
            </div>
          ) : (
            <div className="prose prose-invert prose-sm max-w-none text-slate-300 leading-relaxed whitespace-pre-wrap">
              {content}
            </div>
          )}
        </div>

        <div className="text-center mt-8">
          <Link href="/privacy" className="text-sm text-primary hover:underline">
            {trWeb('web_text.voir_la_politique_de_confidentialite_dcab69', 'Voir la Politique de Confidentialité →')} </Link>
        </div>
      </div>
    </div>
  );
}
