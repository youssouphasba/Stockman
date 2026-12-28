'use client';

import { useFeedback } from './ui/Feedback';
import Button from './ui/Button';
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Archive, Check, MapPin, Pencil, Plus, RotateCcw, Trash2, Wand2, X } from 'lucide-react';
import { locations as locationsApi } from '../services/api';
import ScreenGuide, { GuideStep } from './ScreenGuide';
import { trWeb } from '../lib/webText';

type LocationRecord = {
    location_id: string;
    name: string;
    type?: string | null;
    parent_id?: string | null;
    is_active?: boolean;
};

type LevelDraft = {
    id: string;
    type: string;
    mode: 'range' | 'names';
    start: string;
    count: string;
    prefix: string;
    suffix: string;
    names: string;
};

type StructureTemplate = {
    id: string;
    label: string;
    description: string;
    levels: Array<Partial<LevelDraft>>;
};

const TYPE_SUGGESTIONS = [trWeb('web_text.allee_c36110', 'Allée'), trWeb('web_text.rayon_3d06ec', 'Rayon'), trWeb('web_text.niveau_058818', 'Niveau'), trWeb('web_text.etagere_a6b8bf', 'Étagère'), trWeb('web_text.zone_03efcc', 'Zone'), trWeb('web_text.entrepot_c349c0', 'Entrepôt'), trWeb('web_text.reserve_1c8dde', 'Réserve'), 'Vitrine', trWeb('web_text.casier_4397cc', 'Casier'), trWeb('web_text.bloc_eb309d', 'Bloc')];

const STRUCTURE_TEMPLATES: StructureTemplate[] = [
    {
        id: 'warehouse',
        get label() { return trWeb('web_text.allees_niveaux_etageres_22fdea', 'Allées / niveaux / étagères'); },
        get description() { return trWeb('web_text.pour_un_entrepot_une_reserve_ou_8d5ce2', 'Pour un entrepôt, une réserve ou un supermarché structuré.'); },
        levels: [
            { type: 'Allée', mode: 'range', start: '1', count: '4' },
            { type: 'Niveau', mode: 'range', start: '1', count: '3' },
            { type: 'Étagère', mode: 'range', start: '1', count: '6' },
        ],
    },
    {
        id: 'zones',
        get label() { return trWeb('web_text.zones_rayons_baa149', 'Zones / rayons'); },
        get description() { return trWeb('web_text.pour_sectoriser_de_grandes_surfaces_par_c55448', 'Pour sectoriser de grandes surfaces par espace ou famille.'); },
        levels: [
            { type: 'Zone', mode: 'range', start: '1', count: '3' },
            { type: 'Rayon', mode: 'range', start: '1', count: '8' },
        ],
    },
    {
        id: 'blocks',
        get label() { return trWeb('web_text.blocs_casiers_acb902', 'Blocs / casiers'); },
        get description() { return trWeb('web_text.pour_un_stockage_simple_avec_rangees_c02066', 'Pour un stockage simple avec rangées courtes et casiers.'); },
        levels: [
            { type: 'Bloc', mode: 'range', start: '1', count: '5' },
            { type: 'Casier', mode: 'range', start: '1', count: '10' },
        ],
    },
];

const createLevel = (seed?: Partial<LevelDraft>): LevelDraft => ({
    id: `lvl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    type: seed?.type || '',
    mode: seed?.mode || 'range',
    start: seed?.start || '1',
    count: seed?.count || '',
    prefix: seed?.prefix || '',
    suffix: seed?.suffix || '',
    names: seed?.names || '',
});

const parseNames = (value: string) =>
    value
        .split(/\r?\n|,/)
        .map((item) => item.trim())
        .filter(Boolean);

const formatGeneratedName = (level: LevelDraft, index: number) => {
    const start = Number(level.start || '1');
    const labelPrefix = level.prefix.trim() || (level.type.trim() ? `${level.type.trim()} ` : '');
    return `${labelPrefix}${start + index}${level.suffix.trim()}`.trim();
};

export default function Locations() {
    const { confirm: confirmDialog } = useFeedback();
    const { t } = useTranslation();
    const [locations, setLocations] = useState<LocationRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [showArchived, setShowArchived] = useState(false);
    const [saving, setSaving] = useState(false);
    const [actionId, setActionId] = useState<string | null>(null);

    const [newName, setNewName] = useState('');
    const [newType, setNewType] = useState('');
    const [newParent, setNewParent] = useState('');

    const [editingId, setEditingId] = useState<string | null>(null);
    const [editingName, setEditingName] = useState('');
    const [editingType, setEditingType] = useState('');
    const [editingParent, setEditingParent] = useState('');

    const [levels, setLevels] = useState<LevelDraft[]>([
        createLevel({ type: 'Allée', mode: 'range', start: '1', count: '3' }),
        createLevel({ type: 'Niveau', mode: 'range', start: '1', count: '2' }),
        createLevel({ type: 'Étagère', mode: 'range', start: '1', count: '4' }),
    ]);
    const [rootParentId, setRootParentId] = useState('');
    const [reactivateExisting, setReactivateExisting] = useState(true);

    const locationMap = useMemo(() => new Map(locations.map((loc) => [loc.location_id, loc])), [locations]);
    const activeLocations = useMemo(() => locations.filter((loc) => loc.is_active !== false), [locations]);
    const visibleLocations = useMemo(() => (showArchived ? locations : activeLocations), [activeLocations, locations, showArchived]);

    const loadLocations = async () => {
        setLoading(true);
        setError(null);
        try {
            const list = await locationsApi.list();
            setLocations(list || []);
        } catch (err: any) {
            setError(err?.message || trWeb('web_text.impossible_de_charger_les_emplacements_09b5e3', 'Impossible de charger les emplacements.'));
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        void loadLocations();
    }, []);

    const getLocationPath = (locationId: string) => {
        const parts: string[] = [];
        let current = locationMap.get(locationId);
        let guard = 0;
        while (current && guard < 12) {
            if (current.name) parts.push(current.name);
            current = current.parent_id ? locationMap.get(current.parent_id) : undefined;
            guard += 1;
        }
        return parts.reverse().join(' / ');
    };

    const sortedActiveLocations = useMemo(
        () => [...activeLocations].sort((a, b) => getLocationPath(a.location_id).localeCompare(getLocationPath(b.location_id), 'fr')),
        [activeLocations, locationMap],
    );

    const getLevelEntryCount = (level: LevelDraft) => {
        if (level.mode === 'names') return parseNames(level.names).length;
        const count = Number(level.count);
        return Number.isFinite(count) && count > 0 ? count : 0;
    };

    const getLevelPreview = (level: LevelDraft) => {
        if (level.mode === 'names') return parseNames(level.names).slice(0, 3);
        const count = Math.min(getLevelEntryCount(level), 3);
        return Array.from({ length: count }, (_, index) => formatGeneratedName(level, index));
    };

    const totalGeneratedCount = useMemo(() => {
        if (!levels.length) return 0;
        return levels.reduce((accumulator, level) => {
            const count = getLevelEntryCount(level);
            if (!count) return 0;
            return accumulator * count;
        }, 1);
    }, [levels]);

    const examplePath = useMemo(() => {
        const items = levels.map((level) => getLevelPreview(level)[0]).filter(Boolean);
        return items.join(' / ');
    }, [levels]);

    const generationIssues = useMemo(() => {
        const issues: string[] = [];
        if (!levels.length) {
            issues.push('Ajoutez au moins un niveau.');
            return issues;
        }
        levels.forEach((level, index) => {
            if (!level.type.trim()) issues.push(`Le niveau ${index + 1} doit avoir un type.`);
            if (level.mode === 'range') {
                const start = Number(level.start);
                const count = Number(level.count);
                if (!Number.isFinite(start) || start < 0) issues.push(`Le niveau ${index + 1} doit avoir un premier numéro valide.`);
                if (!Number.isFinite(count) || count <= 0) issues.push(`Le niveau ${index + 1} doit avoir une quantité supérieure à 0.`);
            } else if (!parseNames(level.names).length) {
                issues.push(`Le niveau ${index + 1} doit contenir au moins un nom.`);
            }
        });
        if (totalGeneratedCount > 1000) issues.push('La génération dépasse la limite de 1000 emplacements en une seule fois.');
        return issues;
    }, [levels, totalGeneratedCount]);

    const handleCreate = async () => {
        if (!newName.trim()) return;
        setSaving(true);
        setError(null);
        try {
            const payload: any = { name: newName.trim() };
            if (newType.trim()) payload.type = newType.trim();
            if (newParent) payload.parent_id = newParent;
            await locationsApi.create(payload);
            setNewName('');
            setNewType('');
            setNewParent('');
            await loadLocations();
        } catch (err: any) {
            setError(err?.message || trWeb('web_text.impossible_de_creer_l_emplacement_2d37b6', 'Impossible de créer l\'emplacement.'));
        } finally {
            setSaving(false);
        }
    };

    const generateStructure = async () => {
        if (generationIssues.length) {
            setError(generationIssues[0]);
            return;
        }
        setSaving(true);
        setError(null);
        try {
            const result = await locationsApi.generate({
                levels: levels.map((level) => {
                    if (level.mode === 'names') {
                        return {
                            type: level.type.trim(),
                            mode: 'names' as const,
                            names: parseNames(level.names),
                        };
                    }
                    const start = Number(level.start || '1');
                    const count = Number(level.count || '0');
                    return {
                        type: level.type.trim(),
                        mode: 'range' as const,
                        start,
                        end: start + count - 1,
                        prefix: level.prefix.trim() || `${level.type.trim()} `,
                        suffix: level.suffix.trim() || undefined,
                    };
                }),
                root_parent_id: rootParentId || undefined,
                reactivate_existing: reactivateExisting,
            });
            setError(trWeb('web_text.emplacement_s_cree_s_reutilise_s_43f701', '{{v0}} emplacement(s) créé(s), {{v1}} réutilisé(s).', { v0: (result.created_count), v1: (result.reused_count) }));
            await loadLocations();
        } catch (err: any) {
            setError(err?.message || trWeb('web_text.impossible_de_generer_la_structure_e228d9', 'Impossible de générer la structure.'));
        } finally {
            setSaving(false);
        }
    };

    const startEditing = (loc: LocationRecord) => {
        setEditingId(loc.location_id);
        setEditingName(loc.name || '');
        setEditingType(loc.type || '');
        setEditingParent(loc.parent_id || '');
    };

    const cancelEditing = () => {
        setEditingId(null);
        setEditingName('');
        setEditingType('');
        setEditingParent('');
    };

    const saveEditing = async () => {
        if (!editingId || !editingName.trim()) return;
        setSaving(true);
        setError(null);
        try {
            const payload: any = { name: editingName.trim() };
            if (editingType.trim()) payload.type = editingType.trim();
            if (editingParent) payload.parent_id = editingParent;
            else payload.parent_id = null;
            await locationsApi.update(editingId, payload);
            await loadLocations();
            cancelEditing();
        } catch (err: any) {
            setError(err?.message || trWeb('web_text.impossible_de_mettre_a_jour_l_616e0a', 'Impossible de mettre à jour l\'emplacement.'));
        } finally {
            setSaving(false);
        }
    };

    const toggleArchive = async (loc: LocationRecord, nextActive: boolean) => {
        setActionId(loc.location_id);
        setError(null);
        try {
            await locationsApi.update(loc.location_id, { is_active: nextActive });
            await loadLocations();
        } catch (err: any) {
            setError(err?.message || trWeb('web_text.impossible_de_mettre_a_jour_l_616e0a', 'Impossible de mettre à jour l\'emplacement.'));
        } finally {
            setActionId(null);
        }
    };

    const deleteLocation = async (loc: LocationRecord) => {
        if (!(await confirmDialog(`Supprimer définitivement l'emplacement "${loc.name}" ?`))) {
            return;
        }
        setActionId(loc.location_id);
        setError(null);
        try {
            await locationsApi.delete(loc.location_id);
            await loadLocations();
        } catch (err: any) {
            setError(err?.message || trWeb('web_text.impossible_de_supprimer_l_emplacement_2d163f', 'Impossible de supprimer l\'emplacement.'));
        } finally {
            setActionId(null);
        }
    };

    const applyTemplate = (template: StructureTemplate) => {
        setLevels(template.levels.map((seed) => createLevel(seed)));
    };

    const updateLevel = (levelId: string, patch: Partial<LevelDraft>) => {
        setLevels((current) => current.map((level) => (level.id === levelId ? { ...level, ...patch } : level)));
    };

    const addLevel = () => setLevels((current) => [...current, createLevel()]);
    const removeLevel = (levelId: string) => setLevels((current) => current.filter((level) => level.id !== levelId));
    const resetGenerator = () => {
        setLevels([createLevel()]);
        setRootParentId('');
        setReactivateExisting(true);
    };

    const locationSteps: GuideStep[] = [
        {
            title: trWeb('web_text.a_quoi_sert_cet_ecran_fb5f3f', 'À quoi sert cet écran'),
            content: trWeb('web_text.cet_ecran_sert_a_organiser_physiquement_fc7d8c', 'Cet écran sert à organiser physiquement votre stock. Utilisez-le pour créer une structure claire, puis affecter les produits aux bons emplacements afin de gagner du temps au rangement, à l\'inventaire et à la préparation.'),
        },
        {
            title: trWeb('web_text.demarrer_avec_un_modele_c3cc25', 'Démarrer avec un modèle'),
            content: trWeb('web_text.les_cartes_de_modele_vous_evitent_2ff512', 'Les cartes de modèle vous évitent de tout construire à la main. Choisissez celle qui ressemble le plus à votre organisation, puis ajustez les niveaux si nécessaire.'),
            details: [
                { label: trWeb('web_text.allees_niveaux_etageres_22fdea', 'Allées / niveaux / étagères'), description: trWeb('web_text.convient_a_un_entrepot_une_reserve_732168', 'Convient à un entrepôt, une réserve ou un magasin très structuré.'), type: 'card' },
                { label: trWeb('web_text.zones_rayons_baa149', 'Zones / rayons'), description: trWeb('web_text.pratique_si_vous_raisonnez_par_espaces_831428', 'Pratique si vous raisonnez par espaces ou familles de produits.'), type: 'card' },
                { label: trWeb('web_text.blocs_casiers_acb902', 'Blocs / casiers'), description: trWeb('web_text.adapte_a_un_stockage_plus_compact_1c1e88', 'Adapté à un stockage plus compact ou plus simple.'), type: 'card' },
            ],
        },
        {
            title: trWeb('web_text.configurer_les_niveaux_89e254', 'Configurer les niveaux'),
            content: trWeb('web_text.chaque_niveau_represente_une_couche_de_77b9f2', 'Chaque niveau représente une couche de votre organisation. Donnez-lui un type, puis choisissez si vous créez des éléments par numérotation ou par noms libres.'),
            details: [
                { label: trWeb('web_text.numerotation_326ff8', 'Numérotation'), description: trWeb('web_text.saisissez_un_depart_et_une_quantite_1455a5', 'Saisissez un départ et une quantité pour générer rapidement une série d\'emplacements.'), type: 'filter' },
                { label: trWeb('web_text.noms_libres_d2373c', 'Noms libres'), description: trWeb('web_text.utilisez_ce_mode_si_vos_emplacements_c8ce1d', 'Utilisez ce mode si vos emplacements doivent porter des noms précis au lieu d\'une suite numérique.'), type: 'filter' },
                { label: trWeb('web_text.prefixe_et_suffixe_1b338b', 'Préfixe et suffixe'), description: trWeb('web_text.affinent_le_libelle_genere_si_vous_e1922e', 'Affinent le libellé généré si vous avez une convention interne particulière.'), type: 'info' },
            ],
        },
        {
            title: trWeb('web_text.controler_avant_generation_ac3de2', 'Contrôler avant génération'),
            content: trWeb('web_text.relisez_toujours_l_apercu_du_chemin_fb733b', 'Relisez toujours l\'aperçu du chemin et le nombre d\'emplacements prévus avant de lancer la création. Cela vous évite de produire une arborescence trop large ou mal nommée.'),
            details: [
                { label: trWeb('web_text.exemple_de_chemin_ffcbcb', 'Exemple de chemin'), description: trWeb('web_text.montre_a_quoi_ressemblera_un_chemin_3c7f7a', 'Montre à quoi ressemblera un chemin complet avec votre configuration actuelle.'), type: 'info' },
                { label: trWeb('web_text.emplacements_prevus_57ed0e', 'Emplacements prévus'), description: trWeb('web_text.indique_le_volume_total_qui_sera_d8aa89', 'Indique le volume total qui sera créé pour vous aider à valider la configuration.'), type: 'info' },
            ],
        },
        {
            title: trWeb('web_text.generer_ou_creer_a_l_unite_7c948e', 'Générer ou créer à l’unité'),
            content: trWeb('web_text.utilisez_la_generation_guidee_quand_vous_363bcf', 'Utilisez la génération guidée quand vous devez construire une structure complète. Utilisez la création manuelle pour ajouter un emplacement isolé, corriger un oubli ou compléter une structure existante.'),
            details: [
                { label: trWeb('web_text.generer_la_structure_bccbfd', 'Générer la structure'), description: trWeb('web_text.cree_toute_l_arborescence_definie_dans_68990f', 'Crée toute l\'arborescence définie dans les niveaux.'), type: 'button' },
                { label: trWeb('web_text.creer_l_emplacement_596765', 'Créer l’emplacement'), description: trWeb('web_text.ajoute_un_seul_emplacement_avec_un_b4fd3e', 'Ajoute un seul emplacement avec un nom, un type et un parent éventuel.'), type: 'button' },
            ],
        },
        {
            title: trWeb('web_text.entretenir_la_liste_des_emplacements_ea05d2', 'Entretenir la liste des emplacements'),
            content: trWeb('web_text.la_liste_finale_vous_sert_a_130362', 'La liste finale vous sert à vérifier le résultat, retrouver le chemin complet d\'un emplacement et le faire évoluer dans le temps.'),
            details: [
                { label: trWeb('web_text.modifier_f260e7', 'Modifier'), description: trWeb('web_text.corrige_le_nom_le_type_ou_0f4c85', 'Corrige le nom, le type ou le parent d\'un emplacement existant.'), type: 'button' },
                { label: trWeb('web_text.archiver_reactiver_e1113b', 'Archiver / réactiver'), description: trWeb('web_text.masque_un_emplacement_inutilise_sans_le_4063f6', 'Masque un emplacement inutilisé sans le perdre définitivement, puis le remet en service si besoin.'), type: 'button' },
                { label: trWeb('web_text.supprimer_1acfc1', 'Supprimer'), description: trWeb('web_text.a_reserver_aux_emplacements_crees_par_36d658', 'À réserver aux emplacements créés par erreur ou qui ne doivent plus exister.'), type: 'button' },
            ],
        },
    ];

    return (
        <div className="custom-scrollbar flex-1 overflow-y-auto bg-background p-8">
            <ScreenGuide steps={locationSteps} guideKey="locations_tour" />
            <header className="mb-8 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                <div>
                    <h1 className="text-3xl font-black tracking-tight text-white">{t('settings_workspace.stores.locations.title')}</h1>
                    <p className="mt-2 max-w-3xl text-sm theme-text-muted">
                        {trWeb('web_text.organisez_vos_zones_de_stockage_avec_2df4dd', 'Organisez vos zones de stockage avec une structure guidée : allées, zones, rayons, niveaux, étagères ou toute autre configuration choisie.')} </p>
                </div>
                <button
                    type="button"
                    onClick={() => setShowArchived((value) => !value)}
                    className="rounded-2xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-bold uppercase tracking-[0.2em] theme-text transition-colors hover:border-white/20"
                >
                    {showArchived ? trWeb('web_text.masquer_les_archives_b3f534', 'Masquer les archivés') : trWeb('web_text.voir_les_archives_8d42b5', 'Voir les archivés')}
                </button>
            </header>

            {error && (
                <div className="mb-6 rounded-2xl border border-rose-400/35 bg-rose-500/15 px-4 py-3 text-sm text-rose-50">
                    {error}
                </div>
            )}

            <section className="glass-card mb-8 p-6">
                <div className="mb-4 flex items-center gap-3 text-sm font-bold uppercase tracking-[0.2em] theme-text-muted">
                    <Wand2 size={16} className="text-primary" />
                    {trWeb('web_text.generation_guidee_a0e926', 'Génération guidée')} </div>
                <p className="mb-5 max-w-3xl text-sm theme-text-muted">
                    {trWeb('web_text.configurez_votre_structure_en_quelques_etapes_bfb3e5', 'Configurez votre structure en quelques étapes. Vous pouvez partir d’un modèle, ajuster les niveaux, choisir une numérotation ou des noms libres, puis générer toute l’arborescence d’un coup.')} </p>

                <div className="mb-5 grid gap-4 lg:grid-cols-3">
                    {STRUCTURE_TEMPLATES.map((template) => (
                        <button
                            key={template.id}
                            type="button"
                            onClick={() => applyTemplate(template)}
                            className="rounded-3xl border border-white/10 bg-white/[0.04] p-4 text-left transition hover:border-primary/40 hover:bg-primary/10"
                        >
                            <div className="text-sm font-black text-white">{template.label}</div>
                            <p className="mt-2 text-xs leading-5 theme-text-muted">{template.description}</p>
                        </button>
                    ))}
                </div>

                {sortedActiveLocations.length > 0 && (
                    <div className="mb-5">
                        <label className="mb-2 block text-xs font-black uppercase tracking-[0.18em] theme-text-muted">
                            {trWeb('web_text.creer_sous_01f204', 'Créer sous')} </label>
                        <select
                            value={rootParentId}
                            onChange={(event) => setRootParentId(event.target.value)}
                            className="w-full rounded-2xl border border-white/10 bg-background px-4 py-3 text-sm text-white outline-none focus:border-primary/50"
                        >
                            <option value="">{trWeb('web_text.a_la_racine_3d3d53', 'À la racine')}</option>
                            {sortedActiveLocations.map((loc) => (
                                <option key={loc.location_id} value={loc.location_id}>
                                    {getLocationPath(loc.location_id)}
                                </option>
                            ))}
                        </select>
                    </div>
                )}

                <div className="mb-5 grid gap-4 xl:grid-cols-[220px,1fr]">
                    <div className="rounded-3xl border border-white/10 bg-white/[0.04] p-4">
                        <div className="text-xs font-black uppercase tracking-[0.18em] theme-text-muted">{trWeb('web_text.prevision_a153d3', 'Prévision')}</div>
                        <div className="mt-3 text-3xl font-black text-primary">{totalGeneratedCount || 0}</div>
                        <div className="mt-1 text-xs theme-text-muted">{trWeb('web_text.emplacement_s_prevus_2055cf', 'emplacement(s) prévus')}</div>
                    </div>
                    <div className="rounded-3xl border border-white/10 bg-white/[0.04] p-4">
                        <div className="text-xs font-black uppercase tracking-[0.18em] theme-text-muted">{trWeb('web_text.exemple_de_chemin_ffcbcb', 'Exemple de chemin')}</div>
                        <div className="mt-3 text-sm font-semibold text-white">
                            {examplePath || trWeb('web_text.ajoutez_des_niveaux_pour_voir_un_5a3190', 'Ajoutez des niveaux pour voir un aperçu.')}
                        </div>
                    </div>
                </div>

                {generationIssues.length > 0 && (
                    <div className="mb-5 rounded-2xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
                        {generationIssues[0]}
                    </div>
                )}

                <div className="space-y-4">
                    {levels.map((level, index) => {
                        const preview = getLevelPreview(level);
                        return (
                            <div key={level.id} className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
                                <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                                    <div>
                                        <div className="text-sm font-black text-white">{trWeb('web_text.niveau_058818', 'Niveau')} {index + 1}</div>
                                        <p className="mt-1 text-xs theme-text-muted">
                                            {trWeb('web_text.definissez_le_type_du_niveau_et_fcaa40', 'Définissez le type du niveau et la manière de créer ses éléments.')} </p>
                                    </div>
                                    {levels.length > 1 && (
                                        <button
                                            type="button"
                                            onClick={() => removeLevel(level.id)}
                                            className="inline-flex items-center gap-2 rounded-2xl border border-rose-400/40 bg-rose-500/20 px-3 py-2 text-xs font-bold text-rose-50"
                                        >
                                            <Trash2 size={14} />
                                            {trWeb('web_text.supprimer_1acfc1', 'Supprimer')} </button>
                                    )}
                                </div>

                                <div className="grid gap-4 lg:grid-cols-2">
                                    <input
                                        type="text"
                                        list={`location-type-options-${level.id}`}
                                        value={level.type}
                                        onChange={(event) => updateLevel(level.id, { type: event.target.value })}
                                        placeholder={trWeb('web_text.type_du_niveau_ex_allee_zone_ddd5c9', 'Type du niveau (ex. Allée, Zone, Niveau)')}
                                        className="w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none focus:border-primary/50"
                                    />
                                    <datalist id={`location-type-options-${level.id}`}>
                                        {TYPE_SUGGESTIONS.map((type) => (
                                            <option key={type} value={type} />
                                        ))}
                                    </datalist>
                                    <div className="flex gap-3">
                                        <button
                                            type="button"
                                            onClick={() => updateLevel(level.id, { mode: 'range' })}
                                            className={`flex-1 rounded-2xl border px-4 py-3 text-sm font-bold transition ${level.mode === 'range' ? 'border-primary bg-primary/15 text-primary' : 'border-white/10 bg-white/[0.03] text-slate-300'}`}
                                        >
                                            {trWeb('web_text.numerotation_326ff8', 'Numérotation')} </button>
                                        <button
                                            type="button"
                                            onClick={() => updateLevel(level.id, { mode: 'names' })}
                                            className={`flex-1 rounded-2xl border px-4 py-3 text-sm font-bold transition ${level.mode === 'names' ? 'border-primary bg-primary/15 text-primary' : 'border-white/10 bg-white/[0.03] text-slate-300'}`}
                                        >
                                            {trWeb('web_text.noms_libres_d2373c', 'Noms libres')} </button>
                                    </div>
                                </div>

                                {level.mode === 'range' ? (
                                    <div className="mt-4 grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
                                        <input
                                            type="number"
                                            min="0"
                                            value={level.start}
                                            onChange={(event) => updateLevel(level.id, { start: event.target.value.replace(/[^0-9]/g, '') })}
                                            placeholder={trWeb('web_text.premier_numero_46f55d', 'Premier numéro')}
                                            className="w-full rounded-2xl border border-white/10 bg-background px-4 py-3 text-sm text-white outline-none focus:border-primary/50"
                                        />
                                        <input
                                            type="number"
                                            min="1"
                                            value={level.count}
                                            onChange={(event) => updateLevel(level.id, { count: event.target.value.replace(/[^0-9]/g, '') })}
                                            placeholder={trWeb('web_text.quantite_09a38f', 'Quantité')}
                                            className="w-full rounded-2xl border border-white/10 bg-background px-4 py-3 text-sm text-white outline-none focus:border-primary/50"
                                        />
                                        <input
                                            type="text"
                                            value={level.prefix}
                                            onChange={(event) => updateLevel(level.id, { prefix: event.target.value })}
                                            placeholder={trWeb('web_text.texte_avant_le_numero_5fd4e1', 'Texte avant le numéro')}
                                            className="w-full rounded-2xl border border-white/10 bg-background px-4 py-3 text-sm text-white outline-none focus:border-primary/50"
                                        />
                                        <input
                                            type="text"
                                            value={level.suffix}
                                            onChange={(event) => updateLevel(level.id, { suffix: event.target.value })}
                                            placeholder={trWeb('web_text.texte_apres_le_numero_3a1b1b', 'Texte après le numéro')}
                                            className="w-full rounded-2xl border border-white/10 bg-background px-4 py-3 text-sm text-white outline-none focus:border-primary/50"
                                        />
                                    </div>
                                ) : (
                                    <div className="mt-4">
                                        <textarea
                                            value={level.names}
                                            onChange={(event) => updateLevel(level.id, { names: event.target.value })}
                                            placeholder={trWeb('web_text.un_nom_par_ligne_ou_separes_2531cc', 'Un nom par ligne ou séparés par des virgules')}
                                            rows={4}
                                            className="w-full rounded-2xl border border-white/10 bg-background px-4 py-3 text-sm text-white outline-none focus:border-primary/50"
                                        />
                                    </div>
                                )}

                                <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
                                    <div className="text-[11px] font-black uppercase tracking-[0.18em] theme-text-muted">{trWeb('web_text.apercu_f0f530', 'Aperçu')}</div>
                                    <div className="mt-2 text-sm font-semibold text-white">
                                        {preview.length ? preview.join(' • ') : trWeb('web_text.completez_ce_niveau_pour_voir_un_beeca9', 'Complétez ce niveau pour voir un aperçu.')}
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>

                <div className="mt-5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <div className="flex flex-wrap gap-3">
                        <button
                            type="button"
                            onClick={addLevel}
                            className="inline-flex items-center gap-2 rounded-2xl border border-primary/30 bg-primary/10 px-4 py-3 text-sm font-bold text-primary"
                        >
                            <Plus size={16} />
                            {trWeb('web_text.ajouter_un_niveau_d95d66', 'Ajouter un niveau')} </button>
                        <button
                            type="button"
                            onClick={resetGenerator}
                            className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm font-bold text-slate-300"
                        >
                            <RotateCcw size={16} />
                            {trWeb('web_text.reinitialiser_e0e2ad', 'Réinitialiser')} </button>
                    </div>
                    <label className="inline-flex items-center gap-3 text-sm text-slate-300">
                        <input
                            type="checkbox"
                            checked={reactivateExisting}
                            onChange={(event) => setReactivateExisting(event.target.checked)}
                            className="h-4 w-4 rounded border-white/20 bg-background text-primary focus:ring-primary"
                        />
                        {trWeb('web_text.reactiver_les_emplacements_deja_existants_96ca67', 'Réactiver les emplacements déjà existants')} </label>
                </div>

                <div className="mt-5">
                    <Button variant="primary" size="md"
                        type="button"
                        onClick={generateStructure}
                        disabled={saving || generationIssues.length > 0}
                        className="text-sm"
                    >
                        <Wand2 size={18} />
                        {trWeb('web_text.generer_la_structure_bccbfd', 'Générer la structure')} </Button>
                </div>
            </section>

            <section className="glass-card mb-8 p-6">
                <div className="mb-4 flex items-center gap-3 text-sm font-bold uppercase tracking-[0.2em] theme-text-muted">
                    <MapPin size={16} className="text-primary" />
                    Ajout ponctuel
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-[1.2fr,1fr,1fr,auto]">
                    <input
                        type="text"
                        value={newName}
                        onChange={(event) => setNewName(event.target.value)}
                        placeholder={trWeb('web_text.nom_de_l_emplacement_1d14b3', 'Nom de l\'emplacement')}
                        className="w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none focus:border-primary/50"
                    />
                    <div className="flex flex-col">
                        <input
                            type="text"
                            list="location-type-options-manual"
                            value={newType}
                            onChange={(event) => setNewType(event.target.value)}
                            placeholder={trWeb('web_text.type_allee_rayon_etagere_b1da83', 'Type (allée, rayon, étagère...)')}
                            className="w-full rounded-2xl border border-white/10 bg-background px-4 py-3 text-sm text-white outline-none focus:border-primary/50"
                        />
                        <datalist id="location-type-options-manual">
                            {TYPE_SUGGESTIONS.map((type) => (
                                <option key={type} value={type} />
                            ))}
                        </datalist>
                    </div>
                    <select
                        value={newParent}
                        onChange={(event) => setNewParent(event.target.value)}
                        className="w-full rounded-2xl border border-white/10 bg-background px-4 py-3 text-sm text-white outline-none focus:border-primary/50"
                    >
                        <option value="">{trWeb('web_text.aucun_parent_37e00a', 'Aucun parent')}</option>
                        {sortedActiveLocations.map((loc) => (
                            <option key={loc.location_id} value={loc.location_id}>{getLocationPath(loc.location_id)}</option>
                        ))}
                    </select>
                    <Button variant="primary" size="md"
                        type="button"
                        onClick={handleCreate}
                        disabled={saving || !newName.trim()}
                    >
                        <Plus size={18} />
                        {trWeb('web_text.ajouter_87c57e', 'Ajouter')} </Button>
                </div>
            </section>

            <section className="glass-card p-6">
                <div className="mb-4 flex items-center justify-between">
                    <h2 className="text-lg font-black text-white">{trWeb('web_text.liste_des_emplacements_f45872', 'Liste des emplacements')}</h2>
                    {loading && <span className="text-xs theme-text-muted">{trWeb('web_text.chargement_a209b6', 'Chargement...')}</span>}
                </div>

                {visibleLocations.length === 0 && !loading && (
                    <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-6 text-sm theme-text-muted">
                        {trWeb('web_text.aucun_emplacement_pour_le_moment_3aed7a', 'Aucun emplacement pour le moment.')} </div>
                )}

                <div className="space-y-3">
                    {visibleLocations
                        .slice()
                        .sort((a, b) => getLocationPath(a.location_id).localeCompare(getLocationPath(b.location_id), 'fr'))
                        .map((loc) => {
                            const isEditing = editingId === loc.location_id;
                            const path = getLocationPath(loc.location_id);
                            const typeLabel = loc.type ? loc.type : trWeb('web_text.type_non_defini_f6e04b', 'Type non défini');
                            const parentOptions = sortedActiveLocations.filter((item) => item.location_id !== loc.location_id);
                            return (
                                <div key={loc.location_id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                                    <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                                        <div className="space-y-1">
                                            <p className="text-sm font-bold text-white">{loc.name}</p>
                                        <p className="text-xs theme-text-muted">{path}</p>
                                        <span className="inline-flex items-center rounded-full border border-white/10 bg-white/5 px-2 py-1 text-[10px] font-black uppercase tracking-[0.16em] theme-text-muted">
                                                {typeLabel}
                                            </span>
                                        </div>
                                        <div className="flex flex-wrap gap-2">
                                            {isEditing ? (
                                                <>
                                                    <Button variant="primary" size="sm"
                                                        type="button"
                                                        onClick={saveEditing}
                                                        disabled={saving}
                                                        className="gap-1 text-xs"
                                                    >
                                                        <Check size={14} />
                                                        {trWeb('web_text.enregistrer_f7c8bc', 'Enregistrer')} </Button>
                                                    <button
                                                        type="button"
                                                        onClick={cancelEditing}
                                                        className="inline-flex items-center gap-1 rounded-xl border border-white/10 px-3 py-2 text-xs font-bold text-slate-300"
                                                    >
                                                        <X size={14} />
                                                        {trWeb('web_text.annuler_49ba32', 'Annuler')} </button>
                                                </>
                                            ) : (
                                                <>
                                                    <button
                                                        type="button"
                                                        onClick={() => startEditing(loc)}
                                                        className="inline-flex items-center gap-1 rounded-xl border border-white/10 px-3 py-2 text-xs font-bold text-slate-300 hover:border-white/20"
                                                    >
                                                        <Pencil size={14} />
                                                        {trWeb('web_text.modifier_f260e7', 'Modifier')} </button>
                                                    {loc.is_active === false ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => toggleArchive(loc, true)}
                                                            disabled={actionId === loc.location_id}
                                                            className="inline-flex items-center gap-1 rounded-xl bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-300 disabled:opacity-50"
                                                        >
                                                            <RotateCcw size={14} />
                                                            {trWeb('web_text.reactiver_822dbd', 'Réactiver')} </button>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={() => toggleArchive(loc, false)}
                                                            disabled={actionId === loc.location_id}
                                                            className="inline-flex items-center gap-1 rounded-xl bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-200 disabled:opacity-50"
                                                        >
                                                            <Archive size={14} />
                                                            {trWeb('web_text.archiver_5d86b0', 'Archiver')} </button>
                                                    )}
                                                    {loc.is_active === false && (
                                                        <button
                                                            type="button"
                                                            onClick={() => deleteLocation(loc)}
                                                            disabled={actionId === loc.location_id}
                                                    className="inline-flex items-center gap-1 rounded-xl border border-rose-400/40 bg-rose-500/20 px-3 py-2 text-xs font-bold text-rose-50 disabled:opacity-50"
                                                        >
                                                            <Trash2 size={14} />
                                                            {trWeb('web_text.supprimer_1acfc1', 'Supprimer')} </button>
                                                    )}
                                                </>
                                            )}
                                        </div>
                                    </div>

                                    {isEditing && (
                                        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-[1.2fr,1fr,1fr]">
                                            <input
                                                type="text"
                                                value={editingName}
                                                onChange={(event) => setEditingName(event.target.value)}
                                                className="w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-2 text-sm text-white outline-none focus:border-primary/50"
                                            />
                                            <input
                                                type="text"
                                                list="location-type-options-edit"
                                                value={editingType}
                                                onChange={(event) => setEditingType(event.target.value)}
                                                className="w-full rounded-2xl border border-white/10 bg-background px-4 py-2 text-sm text-white outline-none focus:border-primary/50"
                                            />
                                            <datalist id="location-type-options-edit">
                                                {TYPE_SUGGESTIONS.map((type) => (
                                                    <option key={type} value={type} />
                                                ))}
                                            </datalist>
                                            <select
                                                value={editingParent}
                                                onChange={(event) => setEditingParent(event.target.value)}
                                                className="w-full rounded-2xl border border-white/10 bg-background px-4 py-2 text-sm text-white outline-none focus:border-primary/50"
                                            >
                                                <option value="">{trWeb('web_text.aucun_parent_37e00a', 'Aucun parent')}</option>
                                                {parentOptions.map((item) => (
                                                    <option key={item.location_id} value={item.location_id}>{getLocationPath(item.location_id)}</option>
                                                ))}
                                            </select>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                </div>
            </section>
        </div>
    );
}
