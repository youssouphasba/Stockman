'use client';

import type { User as AppUser } from '../services/api';
import SettingsWorkspace from './SettingsWorkspace';
import ScreenGuide, { GuideStep } from './ScreenGuide';
import { trWeb } from '../lib/webText';

type SettingsProps = {
    user?: AppUser | null;
    onOpenSupport?: () => void;
};

const settingsSteps: GuideStep[] = [
    {
        get title() { return trWeb('web_text.role_des_parametres_5e8d92', 'Rôle des paramètres'); },
        get content() { return trWeb('web_text.cet_ecran_centralise_les_reglages_du_a47b68', 'Cet écran centralise les réglages du compte, de l\'organisation, des notifications, des documents, des boutiques et de la sécurité. Commencez toujours par choisir le bon onglet selon ce que vous voulez réellement modifier.'); },
    },
    {
        get title() { return trWeb('web_text.lire_les_onglets_correctement_a80432', 'Lire les onglets correctement'); },
        get content() { return trWeb('web_text.les_onglets_en_haut_divisent_les_889811', 'Les onglets en haut divisent les réglages par famille. Ouvrez d\'abord l\'onglet concerné avant de modifier un champ, puis relisez les explications de portée pour savoir si vous agissez au niveau du compte, de l\'organisation ou de la boutique.'); },
        details: [
            { get label() { return trWeb('web_text.support_et_litiges_ff6eba', 'Support et litiges'); }, get description() { return trWeb('web_text.tickets_assistance_et_suivi_des_incidents_b77694', 'Tickets, assistance et suivi des incidents.'); }, type: 'filter' },
            { get label() { return trWeb('web_text.compte_c45740', 'Compte'); }, get description() { return trWeb('web_text.profil_langue_devise_et_informations_de_08d2d6', 'Profil, langue, devise et informations de facturation.'); }, type: 'filter' },
            { get label() { return trWeb('web_text.organisation_6e99c1', 'Organisation'); }, get description() { return trWeb('web_text.modules_actifs_droits_etendus_et_rappels_30ded5', 'Modules actifs, droits étendus et rappels partagés pour votre structure.'); }, type: 'filter' },
            { get label() { return trWeb('web_text.notifications_753a22', 'Notifications'); }, get description() { return trWeb('web_text.preferences_personnelles_et_destinataires_de_not_7d3d78', 'Préférences personnelles et destinataires de notifications.'); }, type: 'filter' },
            { get label() { return trWeb('web_text.boutiques_74c4f1', 'Boutiques'); }, get description() { return trWeb('web_text.identite_caisse_et_materiel_documents_fiscalite_99cc53', 'Identité, caisse et matériel, documents, fiscalité et connexions IA de la boutique.'); }, type: 'filter' },
            { get label() { return trWeb('web_text.securite_33e96f', 'Sécurité'); }, get description() { return trWeb('web_text.mot_de_passe_deconnexion_et_suppression_10f770', 'Mot de passe, déconnexion et suppression du compte.'); }, type: 'filter' },
        ],
    },
    {
        title: 'Modifier puis enregistrer',
        get content() { return trWeb('web_text.chaque_grande_section_possede_son_propre_dfccb3', 'Chaque grande section possède son propre bouton d\'enregistrement. Après une modification, validez uniquement la section concernée pour éviter de penser qu\'un changement a été sauvegardé alors qu\'il est encore local à l\'écran.'); },
    },
    {
        get title() { return trWeb('web_text.notifications_et_contacts_f09f58', 'Notifications et contacts'); },
        get content() { return trWeb('web_text.les_reglages_de_notifications_servent_a_150714', 'Les réglages de notifications servent à choisir qui reçoit quoi et par quel canal. Utilisez-les pour répartir les alertes entre les bonnes personnes sans surcharger toute l\'équipe.'); },
    },
    {
        get title() { return trWeb('web_text.utilisation_de_l_ia_e1b549', 'Utilisation de l\'IA'); },
        get content() { return trWeb('web_text.l_assistant_ia_peut_maintenant_expliquer_4d8c7d', 'L\'assistant IA peut maintenant expliquer les réglages visibles à votre profil, rappeler la portée réelle d\'un paramètre et résumer l\'état actuel des notifications, des documents ou des modules actifs. Il respecte les autorisations du compte : il n\'affiche pas les réglages organisationnels ou de facturation si votre profil n\'y a pas accès.'); },
    },
    {
        get title() { return trWeb('web_text.documents_et_fiscalite_c771bd', 'Documents et fiscalité'); },
        get content() { return trWeb('web_text.dans_l_onglet_boutiques_les_sections_6ff635', 'Dans l\'onglet Boutiques, les sections Documents et Fiscalité servent à personnaliser les tickets, les factures et la TVA. C\'est ici que vous adaptez les documents envoyés aux clients à votre manière de travailler.'); },
    },
    {
        get title() { return trWeb('web_text.securite_et_zone_sensible_498e46', 'Sécurité et zone sensible'); },
        get content() { return trWeb('web_text.les_connexions_ia_accordees_a_une_de4635', 'Les connexions IA accordées à une boutique se gèrent dans l\'onglet Boutiques, avec leur journal et leur révocation immédiate. L\'onglet Sécurité regroupe le changement de mot de passe, la déconnexion et la suppression du compte. Un client IA ne reçoit ni votre mot de passe ni vos clés de paiement.'); },
    },
];

export default function Settings({ user, onOpenSupport }: SettingsProps) {
    return (
        <>
            <ScreenGuide guideKey="settings_tour" steps={settingsSteps} />
            <SettingsWorkspace user={user} onOpenSupport={onOpenSupport} />
        </>
    );
}


