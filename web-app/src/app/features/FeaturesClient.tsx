'use client';

import Link from "next/link";
import {
  LayoutDashboard, Package, ShoppingCart, LineChart, Users, Truck,
  Bell, Store, BarChart3, Settings2, ClipboardList, CheckCircle2,
  Zap, ArrowRight,
} from "lucide-react";
import { BUSINESS_TYPE_GROUPS, ENTERPRISE_SIGNUP_URL, PUBLIC_BUSINESS_TYPES_URL, PUBLIC_ENTERPRISE_URL } from "@/data/marketing";
import { trWeb } from '../../lib/webText';
import { useTranslation } from 'react-i18next';

const MODULES = [
  {
    icon: LayoutDashboard, color: "text-sky-400", bg: "bg-sky-500/10", border: "border-sky-500/20",
    get name() { return trWeb('web_text.dashboard_d87f47', 'Dashboard'); }, get tagline() { return trWeb('web_text.pilotage_en_temps_reel_a62d11', 'Pilotage en temps réel'); },
    get features() { return [trWeb('web_text.kpis_instantanes_ca_ventes_marge_nette_7125f5', 'KPIs instantanés : CA, ventes, marge nette'), trWeb('web_text.graphiques_de_revenus_7j_30j_90j_49153b', 'Graphiques de revenus 7j / 30j / 90j'), trWeb('web_text.alertes_stock_bas_et_peremptions_9a57e9', 'Alertes stock bas et péremptions'), trWeb('web_text.resume_ia_quotidien_de_votre_activite_dc9d7f', 'Résumé IA quotidien de votre activité'), trWeb('web_text.comparaison_automatique_periode_sur_periode_56acd5', 'Comparaison automatique période sur période')]; },
  },
  {
    icon: Package, color: "text-emerald-400", bg: "bg-emerald-500/10", border: "border-emerald-500/20",
    get name() { return trWeb('web_text.inventaire_10ad1a', 'Inventaire'); }, get tagline() { return trWeb('web_text.gestion_de_stock_complete_671b6a', 'Gestion de stock complète'); },
    get features() { return [trWeb('web_text.import_en_masse_via_csv_ou_735593', 'Import en masse via CSV ou Excel'), trWeb('web_text.scan_code_barres_integre_3b2c9c', 'Scan code-barres intégré'), trWeb('web_text.filtres_par_emplacement_categorie_fournisseur_9f8dd5', 'Filtres par emplacement, catégorie, fournisseur'), trWeb('web_text.gestion_des_lots_numeros_de_serie_3e6241', 'Gestion des lots, numéros de série et péremptions'), "Analyse ABC (classification A/B/C)"]; },
  },
  {
    icon: ShoppingCart, color: "text-violet-400", bg: "bg-violet-500/10", border: "border-violet-500/20",
    get name() { return trWeb('web_text.caisse_pos_44ec10', 'Caisse (POS)'); }, get tagline() { return trWeb('web_text.point_de_vente_professionnel_0bdeb6', 'Point de vente professionnel'); },
    get features() { return [trWeb('web_text.interface_caisse_rapide_avec_recherche_produit_30e604', 'Interface caisse rapide avec recherche produit'), trWeb('web_text.remises_en_ou_montant_fixe_962721', 'Remises en % ou montant fixe'), trWeb('web_text.paiements_partages_especes_mobile_carte_3085ed', 'Paiements partagés : espèces + mobile + carte'), "Multi-terminaux : caisse 1, caisse 2...", trWeb('web_text.retours_sur_vente_avec_avoir_cbdb55', 'Retours sur vente avec avoir')]; },
  },
  {
    icon: LineChart, color: "text-amber-400", bg: "bg-amber-500/10", border: "border-amber-500/20",
    get name() { return trWeb('web_text.comptabilite_20af72', 'Comptabilité'); }, get tagline() { return trWeb('web_text.finances_reporting_avance_0a6d79', 'Finances & reporting avancé'); },
    get features() { return [trWeb('web_text.compte_de_resultat_p_l_833508', 'Compte de résultat P&L'), trWeb('web_text.gestion_des_depenses_par_categorie_8ec272', 'Gestion des dépenses par catégorie'), trWeb('web_text.valeur_du_stock_au_cout_et_e74381', 'Valeur du stock au coût et à la vente'), trWeb('web_text.classement_produits_les_plus_rentables_40351a', 'Classement produits les plus rentables'), trWeb('web_text.export_csv_des_donnees_financieres_530e67', 'Export CSV des données financières')]; },
  },
  {
    icon: Users, color: "text-rose-400", bg: "bg-rose-500/10", border: "border-rose-500/20",
    get name() { return trWeb('web_text.crm_clients_677512', 'CRM Clients'); }, get tagline() { return trWeb('web_text.fidelisation_marketing_efe969', 'Fidélisation & marketing'); },
    get features() { return ["Segmentation Bronze / Silver / Gold", trWeb('web_text.banniere_anniversaires_clients_e39f42', 'Bannière anniversaires clients'), trWeb('web_text.historique_complet_des_achats_817e17', 'Historique complet des achats'), trWeb('web_text.campagnes_de_fidelite_et_points_689e61', 'Campagnes de fidélité et points'), "Export liste clients CSV"]; },
  },
  {
    icon: ClipboardList, color: "text-cyan-400", bg: "bg-cyan-500/10", border: "border-cyan-500/20",
    get name() { return trWeb('web_text.commandes_172759', 'Commandes'); }, get tagline() { return trWeb('web_text.reapprovisionnement_intelligent_9c5298', 'Réapprovisionnement intelligent'); },
    get features() { return [trWeb('web_text.bons_de_commande_fournisseurs_76ef8b', 'Bons de commande fournisseurs'), trWeb('web_text.suggestions_de_reapprovisionnement_auto_91d934', 'Suggestions de réapprovisionnement auto'), trWeb('web_text.suivi_statut_brouillon_vers_recu_d1dcf5', 'Suivi statut : brouillon vers reçu'), trWeb('web_text.reception_partielle_avec_mise_a_jour_2257a5', 'Réception partielle avec mise à jour stock'), trWeb('web_text.historique_pdf_telechargeable_ba721f', 'Historique PDF téléchargeable')]; },
  },
  {
    icon: Truck, color: "text-orange-400", bg: "bg-orange-500/10", border: "border-orange-500/20",
    get name() { return trWeb('web_text.fournisseurs_06b6d8', 'Fournisseurs'); }, get tagline() { return trWeb('web_text.portail_fournisseur_dedie_26acd2', 'Portail fournisseur dédié'); },
    get features() { return [trWeb('web_text.fiche_fournisseur_complete_059817', 'Fiche fournisseur complète'), trWeb('web_text.portail_web_securise_par_fournisseur_897ab9', 'Portail web sécurisé par fournisseur'), trWeb('web_text.catalogue_et_prix_fournisseur_6682d3', 'Catalogue et prix fournisseur'), trWeb('web_text.historique_des_echanges_b3c7da', 'Historique des échanges'), trWeb('web_text.integration_directe_commandes_17af19', 'Intégration directe commandes')]; },
  },
  {
    icon: Bell, color: "text-red-400", bg: "bg-red-500/10", border: "border-red-500/20",
    get name() { return trWeb('web_text.alertes_12e7de', 'Alertes'); }, get tagline() { return trWeb('web_text.surveillance_proactive_11d09f', 'Surveillance proactive'); },
    get features() { return ["Alertes stock bas configurables", trWeb('web_text.alertes_peremption_7j_14j_30j_06bee5', 'Alertes péremption : 7j, 14j, 30j'), trWeb('web_text.journal_des_alertes_complet_fabf17', 'Journal des alertes complet'), trWeb('web_text.seuils_personnalisables_par_article_34ea49', 'Seuils personnalisables par article'), "Notifications push mobile"]; },
  },
  {
    icon: Users, color: "text-indigo-400", bg: "bg-indigo-500/10", border: "border-indigo-500/20",
    get name() { return trWeb('web_text.equipe_1a7daf', 'Équipe'); }, get tagline() { return trWeb('web_text.gestion_du_personnel_roles_1fc9bf', 'Gestion du personnel & rôles'); },
    get features() { return ["6 modules de permission granulaires", "Templates : caissier, comptable, manager", trWeb('web_text.delegation_de_gestion_d_equipe_d184d4', 'Délégation de gestion d\'équipe'), trWeb('web_text.anti_escalade_de_privileges_91622a', 'Anti-escalade de privilèges'), "Audit log complet"]; },
  },
  {
    icon: Store, color: "text-teal-400", bg: "bg-teal-500/10", border: "border-teal-500/20",
    get name() { return trWeb('web_text.multi_boutiques_a86d95', 'Multi-Boutiques'); }, get tagline() { return trWeb('web_text.vue_consolidee_transferts_5249d4', 'Vue consolidée & transferts'); },
    get features() { return [trWeb('web_text.dashboard_consolide_toutes_boutiques_927511', 'Dashboard consolidé toutes boutiques'), trWeb('web_text.tableau_comparatif_des_performances_fc4e60', 'Tableau comparatif des performances'), trWeb('web_text.transfert_de_stock_entre_boutiques_c8ed67', 'Transfert de stock entre boutiques'), trWeb('web_text.parametres_individuels_par_boutique_cd75dc', 'Paramètres individuels par boutique'), trWeb('web_text.boutiques_illimitees_741d77', 'Boutiques illimitées')]; },
  },
  {
    icon: BarChart3, color: "text-purple-400", bg: "bg-purple-500/10", border: "border-purple-500/20",
    get name() { return trWeb('web_text.historique_analyse_84dcc1', 'Historique & Analyse'); }, get tagline() { return trWeb('web_text.tracabilite_totale_f90d5a', 'Traçabilité totale'); },
    get features() { return [trWeb('web_text.historique_complet_des_mouvements_de_stock_c653ee', 'Historique complet des mouvements de stock'), trWeb('web_text.analyse_abc_c9d424', 'Analyse ABC'), trWeb('web_text.rapport_de_pertes_et_ajustements_7bec8b', 'Rapport de pertes et ajustements'), trWeb('web_text.filtres_avances_multi_criteres_f4d3aa', 'Filtres avancés multi-critères'), trWeb('web_text.export_pour_audit_comptable_a959c7', 'Export pour audit comptable')]; },
  },
  {
    icon: Settings2, color: "text-slate-400", bg: "bg-slate-500/10", border: "border-slate-500/20",
    get name() { return trWeb('web_text.parametres_ef8f01', 'Paramètres'); }, get tagline() { return trWeb('web_text.personnalisation_totale_39b6ee', 'Personnalisation totale'); },
    get features() { return [trWeb('web_text.emplacements_de_stock_personnalises_0664b7', 'Emplacements de stock personnalisés'), trWeb('web_text.multi_terminaux_par_boutique_00bf46', 'Multi-terminaux par boutique'), trWeb('web_text.personnalisation_des_recus_logo_en_tete_2fda45', 'Personnalisation des reçus (logo, en-tête)'), trWeb('web_text.devise_par_boutique_xof_eur_usd_3df49d', 'Devise par boutique (XOF, EUR, USD...)'), trWeb('web_text.regles_de_rappel_automatiques_ef262e', 'Règles de rappel automatiques')]; },
  },
];

export default function FeaturesClient() {
    useTranslation();
  return (
    <main className="min-h-screen bg-background overflow-y-auto">

      <section className="border-b border-white/5 bg-gradient-to-b from-primary/10 to-transparent">
        <div className="max-w-6xl mx-auto px-6 py-16 text-center">
          <div className="inline-flex items-center gap-2 bg-primary/10 text-primary text-xs font-bold px-4 py-2 rounded-full border border-primary/20 mb-6">
            <Zap size={13} /> Plan Enterprise - Essai gratuit 1 mois
          </div>
          <h1 className="text-4xl md:text-5xl font-black text-white mb-4 leading-tight">
            12 modules professionnels<br />
            <span className="text-primary">{trWeb('web_text.pour_piloter_votre_activite_3aa682', 'pour piloter votre activité')}</span>
          </h1>
          <p className="text-slate-400 max-w-2xl mx-auto text-base mb-8">
            {trWeb('web_text.stockman_enterprise_debloque_l_application_web_86c37d', 'Stockman Enterprise débloque l\'application web complète pour les business, restaurants, boulangeries, grossistes et activités de production.')} </p>
          <div className="flex flex-wrap justify-center gap-2 mb-8">
            {BUSINESS_TYPE_GROUPS.map((group) => (
              <span key={group.title} className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs font-semibold text-slate-300">
                {group.title}
              </span>
            ))}
          </div>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link
              href={ENTERPRISE_SIGNUP_URL}
              className="inline-flex items-center justify-center gap-2 px-8 py-3.5 bg-primary hover:bg-primary/90 text-white font-black rounded-xl transition-all shadow-xl shadow-primary/25 text-sm"
            >
              <Zap size={16} /> Commencer l&apos;essai gratuit
            </Link>
            <a
              href={PUBLIC_ENTERPRISE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-6 py-3.5 bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white font-bold rounded-xl transition-all text-sm"
            >
              {trWeb('web_text.retour_a_la_page_enterprise_8406eb', 'Retour à la page Enterprise')} <ArrowRight size={14} />
            </a>
          </div>
        </div>
      </section>

      <section className="max-w-6xl mx-auto px-6 py-14">
        <div className="text-center mb-10">
          <p className="text-xs font-bold text-primary uppercase tracking-widest mb-2">{trWeb('web_text.inclus_dans_enterprise_0693f1', 'Inclus dans Enterprise')}</p>
          <h2 className="text-2xl font-black text-white">{trWeb('web_text.tout_ce_dont_votre_activite_a_4bf9aa', 'Tout ce dont votre activité a besoin')}</h2>
          <p className="text-slate-500 text-sm mt-1">{trWeb('web_text.chaque_module_concu_pour_aller_plus_38d1a0', 'Chaque module conçu pour aller plus loin que l\'application mobile.')}</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {MODULES.map((module) => {
            const Icon = module.icon;
            return (
              <article key={module.name} className={`rounded-2xl border ${module.border} ${module.bg} p-5 flex flex-col gap-3`}>
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-black/30">
                    <Icon size={18} className={module.color} />
                  </div>
                  <div>
                    <h3 className={`text-sm font-black ${module.color}`}>{module.name}</h3>
                    <p className="text-[11px] text-slate-500">{module.tagline}</p>
                  </div>
                </div>
                <ul className="space-y-1.5">
                  {module.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2">
                      <CheckCircle2 size={12} className="text-emerald-400 shrink-0 mt-0.5" />
                      <span className="text-xs text-slate-300 leading-relaxed">{feature}</span>
                    </li>
                  ))}
                </ul>
              </article>
            );
          })}
        </div>
      </section>

      <section className="max-w-6xl mx-auto px-6 pb-14">
        <div className="rounded-2xl border border-primary/30 bg-primary/5 p-8 text-center">
          <h2 className="text-2xl font-black text-white mb-2">{trWeb('web_text.pret_a_passer_au_niveau_superieur_a82192', 'Prêt à passer au niveau supérieur ?')}</h2>
          <p className="text-slate-400 text-sm max-w-lg mx-auto mb-6">
            {trWeb('web_text.essai_gratuit_1_mois_inclus_aucune_60797e', 'Essai gratuit 1 mois inclus. Aucune carte bancaire requise.')} </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <a
              href={PUBLIC_BUSINESS_TYPES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-8 py-4 bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white font-bold rounded-xl transition-all text-base"
            >
              {trWeb('web_text.voir_les_business_types_9a79d6', 'Voir les business types')} <ArrowRight size={16} />
            </a>
            <Link
              href={ENTERPRISE_SIGNUP_URL}
              className="inline-flex items-center justify-center gap-2 px-10 py-4 bg-primary hover:bg-primary/90 text-white font-black rounded-xl transition-all shadow-xl shadow-primary/30 text-base"
            >
              <Zap size={18} /> {trWeb('web_text.creer_mon_compte_gratuitement_57d88e', 'Créer mon compte gratuitement')} </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
