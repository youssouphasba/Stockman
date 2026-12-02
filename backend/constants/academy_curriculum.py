# -*- coding: utf-8 -*-
"""
Référentiel pédagogique officiel de Stockman Academy — Niveau 1.
Format interactif étape par étape (cartes courtes, langage simple de terrain,
mises en situation concrètes, mini-exercices intégrés dans chaque leçon et
calculateurs interactifs pour tester ses propres chiffres de boutique).
"""

from typing import Any, Dict, List

from constants.academy_curriculum_n2 import LEVEL2_TRACK
from constants.academy_curriculum_n3 import LEVEL3_TRACK

ACADEMY_DEFAULT_SIGNATORY = "Fondateur de Stockman"

ACADEMY_TRACKS: List[Dict[str, Any]] = [
    {
        "track_id": "fondamentaux_commerce",
        "level": 1,
        "code": "N1",
        "title": "Fondamentaux de la Gestion Commerciale",
        "certificate_title": "Gestionnaire de Commerce — Niveau Fondamentaux",
        "subtitle": "Apprenez simplement, étape par étape, à fixer vos prix, tenir votre caisse, suivre votre stock, gérer les crédits clients et connaître votre vrai bénéfice.",
        "language": "fr",
        "estimated_hours": 4,
        "passing_score_percent": 80,
        "mention_bien_percent": 85,
        "mention_tres_bien_percent": 92,
        "module_quiz_passing_percent": 75,
        "exam_question_count": 25,
        "exam_questions_per_module": 5,
        "exam_duration_minutes": 30,
        "signatory": ACADEMY_DEFAULT_SIGNATORY,
        "competencies": [
            "Organiser un catalogue clair, calculer le vrai coût d'un article et fixer un prix rentable",
            "Enregistrer chaque vente, séparer les moyens de paiement et vérifier sa caisse le soir",
            "Suivre son stock, recalculer le prix d'achat moyen et réduire les pertes par inventaire",
            "Suivre ses clients réguliers et encadrer les ventes à crédit sans bloquer sa caisse",
            "Distinguer chiffre d'affaires, vrai bénéfice et argent disponible au quotidien",
        ],
        "modules": [
            # ==================================================================
            # MODULE 1
            # ==================================================================
            {
                "module_id": "m1_catalogue_marges",
                "order": 1,
                "title": "Bien préparer ses produits et fixer ses prix",
                "short_title": "Produits & prix",
                "summary": "Un produit bien rangé et un prix bien calculé évitent de vendre à perte sans s'en rendre compte.",
                "estimated_minutes": 45,
                "mission": {
                    "mission_id": "catalog_structured",
                    "title": "Enregistrer au moins 3 produits complets dans votre boutique",
                    "description": "Ajoutez ou complétez au moins 3 produits actifs dans Stockman avec leur vrai prix d'achat et leur prix de vente.",
                    "target": 3,
                    "unit_label": "produits complets",
                    "app_hint": "Onglet Produits > Ajouter ou modifier un produit (prix d'achat > 0 et prix de vente > 0).",
                },
                "lessons": [
                    # --- M1 L1 ---
                    {
                        "lesson_id": "m1_l1",
                        "order": 1,
                        "title": "Donner un nom clair et la bonne unité à chaque produit",
                        "duration_minutes": 6,
                        "summary": "Comment éviter les fiches en double et savoir exactement combien d'articles il reste en rayon.",
                        "objectives": [
                            "Nommer chaque article pour que tout le monde le reconnaisse du premier coup",
                            "Passer facilement d'un carton acheté en gros à des pièces vendues à l'unité",
                        ],
                        "video_url": None,
                        "steps": [
                            {
                                "step_id": "m1_l1_s1",
                                "kind": "story",
                                "badge": "Situation réelle",
                                "title": "Pourquoi le stock de Moussa ne tombe jamais juste",
                                "paragraphs": [
                                    "Moussa tient une boutique de quartier. Un jour, il crée un produit appelé simplement « Huile ». Deux semaines plus tard, son vendeur ne le retrouve pas et crée « Huile 1L », puis « Huile Dinor ».",
                                    "Résultat : les ventes partent sur trois fiches différentes. Quand Moussa regarde son stock, il ne sait plus combien de bouteilles il lui reste vraiment.",
                                ],
                                "highlight": "Une règle simple évite tout ce désordre : 1 produit réel dans votre rayon = 1 seule fiche, avec un nom précis.",
                            },
                            {
                                "step_id": "m1_l1_s2",
                                "kind": "explain",
                                "badge": "Méthode simple",
                                "title": "La formule en 3 mots pour bien nommer un produit",
                                "paragraphs": [
                                    "Pour que vous et vos vendeurs retrouviez n'importe quel article en 2 secondes, écrivez toujours le nom dans le même ordre :",
                                ],
                                "bullets": [
                                    "1. Ce que c'est : Huile végétale, Riz parfumé, Savon, Sucre…",
                                    "2. La marque ou le type : Dinor, Nido, Omo…",
                                    "3. La taille ou le poids : 1 L, 400 g, 25 kg, 500 ml…",
                                ],
                                "comparison": {
                                    "bad_label": "À éviter",
                                    "bad_items": ["Huile", "Lait boîte", "Savon vert"],
                                    "good_label": "Bien mieux",
                                    "good_items": ["Huile végétale Dinor 1 L", "Lait en poudre Nido 400 g", "Savon Marseille 200 g"],
                                },
                            },
                            {
                                "step_id": "m1_l1_s3",
                                "kind": "explain",
                                "badge": "Piège courant",
                                "title": "J'achète par carton, je vends à la pièce : comment faire ?",
                                "paragraphs": [
                                    "C'est la question que presque tous les commerçants se posent au début. La réponse est très simple : enregistrez le produit selon la façon dont vos clients l'achètent.",
                                    "Si vous achetez 1 carton de 24 bouteilles d'eau à 4 800 FCFA, mais que vos clients achètent 1 bouteille à la fois :",
                                ],
                                "bullets": [
                                    "Divisez le prix du carton par le nombre de bouteilles : 4 800 ÷ 24 = 200 FCFA par bouteille.",
                                    "Enregistrez 24 pièces (et non 1 carton) avec un prix d'achat de 200 FCFA et votre prix de vente (ex. 300 FCFA).",
                                    "À chaque bouteille vendue, votre stock passe proprement de 24 à 23, puis 22…",
                                ],
                            },
                            {
                                "step_id": "m1_l1_s4",
                                "kind": "check",
                                "badge": "À vous de jouer",
                                "title": "Petit test rapide",
                                "prompt": "Vous achetez un pack de 12 jus à 6 000 FCFA et vous vendez chaque bouteille 700 FCFA à vos clients. Que saisissez-vous dans votre boutique ?",
                                "options": [
                                    "1 pack acheté 6 000 FCFA, vendu 700 FCFA",
                                    "12 pièces achetées 500 FCFA l'unité, vendues 700 FCFA l'unité",
                                    "12 pièces avec un prix d'achat à 0 FCFA",
                                ],
                                "correct_index": 1,
                                "feedback_correct": "Exactement ! 6 000 ÷ 12 = 500 FCFA d'achat par bouteille. À chaque vente à 700 FCFA, vous savez tout de suite que vous gagnez 200 FCFA.",
                                "feedback_wrong": "Attention : si vous vendez à la bouteille, il faut diviser 6 000 FCFA par 12 bouteilles (= 500 FCFA pièce) et mettre 12 pièces en stock.",
                            },
                            {
                                "step_id": "m1_l1_s5",
                                "kind": "practice",
                                "badge": "Dans Stockman",
                                "title": "Comment bien faire dans votre application",
                                "paragraphs": [
                                    "Dans l'onglet Produits, choisissez une catégorie claire (Boissons, Épicerie, Hygiène…) et scannez le code-barres si le produit en a un. Stockman bloque automatiquement les doublons de code-barres dans la même boutique.",
                                ],
                                "memo": [
                                    "Toujours écrire : Produit + Marque + Format.",
                                    "Choisir l'unité que le client achète vraiment (pièce, kg, litre).",
                                    "Diviser le prix du carton pour trouver le vrai prix d'achat d'une pièce.",
                                ],
                            },
                        ],
                    },
                    # --- M1 L2 ---
                    {
                        "lesson_id": "m1_l2",
                        "order": 2,
                        "title": "Savoir combien vous gagnez vraiment sur chaque vente",
                        "duration_minutes": 8,
                        "summary": "Partir du vrai coût d'achat, calculer son gain normal, puis comprendre l'effet d'une remise.",
                        "objectives": [
                            "Trouver le vrai coût d'un produit (achat + transport)",
                            "Calculer facilement ce qui reste dans votre poche à chaque vente",
                            "Vérifier avant d'accorder une remise si la vente reste rentable",
                        ],
                        "video_url": None,
                        "steps": [
                            {
                                "step_id": "m1_l2_s1",
                                "kind": "explain",
                                "badge": "Étape de base",
                                "title": "1. D'abord : combien le produit vous a vraiment coûté ?",
                                "paragraphs": [
                                    "Avant de fixer un prix de vente, il faut connaître votre vrai coût d'achat : c'est ce que vous avez payé au fournisseur, PLUS le transport pour ramener la marchandise à la boutique.",
                                    "Exemple concret : vous achetez 10 sacs de riz à 15 000 FCFA pièce, et vous payez 5 000 FCFA de taxi/livraison pour les amener au magasin.",
                                ],
                                "bullets": [
                                    "Transport par sac : 5 000 FCFA ÷ 10 sacs = 500 FCFA par sac.",
                                    "Vrai coût d'un sac posé en boutique : 15 000 + 500 = 15 500 FCFA.",
                                    "Si vous oubliez les 500 FCFA de transport, vous pensez gagner plus que la réalité !",
                                ],
                            },
                            {
                                "step_id": "m1_l2_s2",
                                "kind": "explain",
                                "badge": "Calcul simple",
                                "title": "2. Combien gagnez-vous quand le client paie ?",
                                "paragraphs": [
                                    "Maintenant que vous connaissez votre vrai coût d'achat, le calcul de votre gain (la marge) est tout simple :",
                                    "Votre gain = Prix de vente − Vrai coût d'achat.",
                                ],
                                "bullets": [
                                    "Exemple : Aminata achète un paquet de café à 1 500 FCFA (transport inclus) et le vend 2 000 FCFA.",
                                    "Sur ces 2 000 FCFA que le client donne, 1 500 FCFA servent à racheter le prochain paquet chez le fournisseur.",
                                    "Il reste donc 500 FCFA de gain brut pour payer les charges de la boutique et vous rémunérer.",
                                ],
                                "highlight": "Ici, 500 FCFA sur 2 000 FCFA, c'est un quart du prix (25 %). Les trois autres quarts appartiennent au réapprovisionnement du stock.",
                            },
                            {
                                "step_id": "m1_l2_s3",
                                "kind": "story",
                                "badge": "Attention au piège",
                                "title": "3. Maintenant : que se passe-t-il si un client demande une remise ?",
                                "paragraphs": [
                                    "Un client fidèle demande à Aminata une « petite » remise de 300 FCFA sur son paquet à 2 000 FCFA. Aminata accepte et le vend 1 700 FCFA.",
                                    "Le fournisseur, lui, ne fait pas de remise : le paquet a toujours coûté 1 500 FCFA à Aminata.",
                                    "Résultat : il ne lui reste plus que 200 FCFA (1 700 − 1 500) au lieu de 500 FCFA ! Une remise de 300 FCFA lui a retiré plus de la moitié de son gain.",
                                ],
                                "highlight": "Une remise ne se retire jamais du prix du fournisseur : elle se retire à 100 % de VOTRE gain.",
                            },
                            {
                                "step_id": "m1_l2_s4",
                                "kind": "calculator",
                                "badge": "Simulateur interactif",
                                "title": "Testez avec un vrai produit de votre boutique",
                                "calculator_type": "margin_discount",
                                "intro": "Changez le prix d'achat, le transport, le prix de vente ou la remise pour voir tout de suite ce qu'il reste vraiment dans votre poche.",
                            },
                            {
                                "step_id": "m1_l2_s5",
                                "kind": "check",
                                "badge": "À vous de jouer",
                                "title": "Vérifiez votre calcul",
                                "prompt": "Vous achetez une paire de chaussures 8 000 FCFA et vous la vendez 10 000 FCFA (gain normal : 2 000 FCFA). Si vous faites 1 000 FCFA de remise, que reste-t-il de votre gain ?",
                                "options": [
                                    "Il reste 1 800 FCFA",
                                    "Il reste 1 000 FCFA : vous avez cédé la moitié de votre gain",
                                    "Vous perdez 1 000 FCFA",
                                ],
                                "correct_index": 1,
                                "feedback_correct": "Bravo ! Vous vendez à 9 000 FCFA au lieu de 10 000 FCFA. Comme la chaussure vous a coûté 8 000 FCFA, votre gain passe de 2 000 à 1 000 FCFA (la moitié en moins).",
                                "feedback_wrong": "Regardons ensemble : Prix vendu après remise = 9 000 FCFA. Moins votre coût d'achat (8 000 FCFA) = 1 000 FCFA. Vous avez donné la moitié de votre gain !",
                            },
                            {
                                "step_id": "m1_l2_s6",
                                "kind": "practice",
                                "badge": "Dans Stockman",
                                "title": "Ne laissez jamais un prix d'achat à 0",
                                "paragraphs": [
                                    "Si vous laissez le prix d'achat vide ou à 0 FCFA dans Stockman, l'application croira que le produit ne vous a rien coûté et affichera un faux bénéfice trop élevé dans la Compta.",
                                    "Prenez 10 secondes pour saisir le vrai coût d'achat (transport compris si important) : Stockman calculera alors automatiquement vos vrais gains à chaque vente.",
                                ],
                                "memo": [
                                    "Vrai coût = Prix fournisseur + Transport par article.",
                                    "Votre gain = Prix de vente − Vrai coût d'achat.",
                                    "Vérifiez toujours votre gain avant d'accepter une remise.",
                                ],
                            },
                        ],
                    },
                    # --- M1 L3 ---
                    {
                        "lesson_id": "m1_l3",
                        "order": 3,
                        "title": "Que faire quand le fournisseur change ses prix ?",
                        "duration_minutes": 7,
                        "summary": "Comprendre simplement comment calculer son vrai prix d'achat moyen (CMP) quand un nouvel arrivage coûte plus cher ou moins cher.",
                        "objectives": [
                            "Comprendre pourquoi il faut faire la moyenne entre l'ancien stock et un nouvel arrivage à prix différent",
                            "Protéger sa marge quand le prix fournisseur augmente",
                            "Savoir comment Stockman recalcule automatiquement ce prix moyen pour vous",
                        ],
                        "video_url": None,
                        "steps": [
                            {
                                "step_id": "m1_l3_s1",
                                "kind": "story",
                                "badge": "Situation réelle",
                                "title": "1. Quand vous rachetez le même produit à un prix différent",
                                "paragraphs": [
                                    "Il vous reste 10 bidons d'huile en rayon que vous aviez achetés 1 000 FCFA pièce. Lors du réapprovisionnement, le fournisseur augmente son tarif : vous achetez 10 nouveaux bidons à 1 400 FCFA pièce.",
                                    "Vous avez maintenant 20 bidons en boutique. Deux réflexes courants faussent vos marges : garder 1 000 FCFA (vous oubliez la hausse et croyez gagner plus) ou tout passer à 1 400 FCFA (les 10 anciens bidons ne vous ont pas coûté si cher).",
                                ],
                                "highlight": "La bonne solution consiste simplement à calculer le prix d'achat moyen de vos 20 bidons.",
                            },
                            {
                                "step_id": "m1_l3_s2",
                                "kind": "explain",
                                "badge": "Calcul pas à pas",
                                "title": "2. Comment trouver le prix d'achat moyen (CMP) en 3 lignes",
                                "paragraphs": [
                                    "Regardons combien tous vos bidons vous ont coûté au total :",
                                ],
                                "bullets": [
                                    "Valeur des 10 anciens bidons : 10 × 1 000 FCFA = 10 000 FCFA.",
                                    "Valeur des 10 nouveaux bidons : 10 × 1 400 FCFA = 14 000 FCFA.",
                                    "Total dépensé pour les 20 bidons : 10 000 + 14 000 = 24 000 FCFA.",
                                    "Prix moyen d'un bidon : 24 000 ÷ 20 = 1 200 FCFA pièce !",
                                ],
                                "highlight": "C'est tout ce que veut dire « CMP » (Coût Moyen Pondéré) : Total dépensé pour le stock ÷ Nombre total d'articles.",
                            },
                            {
                                "step_id": "m1_l3_s3",
                                "kind": "calculator",
                                "badge": "Simulateur interactif",
                                "title": "Calculez votre nouveau prix d'achat moyen en direct",
                                "calculator_type": "avg_cost",
                                "intro": "Entrez ce qu'il vous reste en rayon et votre nouvelle livraison : voyez le calcul étape par étape.",
                            },
                            {
                                "step_id": "m1_l3_s4",
                                "kind": "check",
                                "badge": "À vous de jouer",
                                "title": "Test rapide sur le prix d'achat moyen",
                                "prompt": "Vous avez 10 paquets en stock achetés 1 000 FCFA. Vous recevez 10 nouveaux paquets achetés 1 200 FCFA. Quel est votre prix d'achat moyen ?",
                                "options": ["1 000 FCFA", "1 100 FCFA", "1 200 FCFA"],
                                "correct_index": 1,
                                "feedback_correct": "Bravo ! (10 × 1 000) + (10 × 1 200) = 22 000 FCFA pour 20 paquets, soit 1 100 FCFA en moyenne.",
                                "feedback_wrong": "Faisons le calcul ensemble : ancien stock = 10 000 FCFA, nouveau stock = 12 000 FCFA. Total = 22 000 FCFA pour 20 paquets → 22 000 ÷ 20 = 1 100 FCFA.",
                            },
                            {
                                "step_id": "m1_l3_s5",
                                "kind": "practice",
                                "badge": "Dans Stockman",
                                "title": "Bonne nouvelle : Stockman le calcule tout seul",
                                "paragraphs": [
                                    "Quand vous ajoutez une entrée de stock dans Stockman, renseignez simplement le prix d'achat unitaire réellement payé pour cette nouvelle livraison. Stockman recalcule automatiquement votre prix moyen (CMP) !",
                                ],
                                "memo": [
                                    "Prix moyen (CMP) = Valeur totale du stock ÷ Quantité totale.",
                                    "Toujours indiquer le vrai prix payé lors d'une nouvelle livraison.",
                                    "Si le prix fournisseur monte durablement, vérifiez aussi si votre prix de vente doit évoluer.",
                                ],
                            },
                        ],
                    },
                ],
                "quiz": [
                    {
                        "question_id": "m1_q1",
                        "prompt": "Un article est acheté 3 000 FCFA et vendu 4 000 FCFA. Combien gagnez-vous en francs et quelle part du prix de vente cela représente-t-il ?",
                        "options": [
                            "500 FCFA (15 % du prix de vente)",
                            "1 000 FCFA (25 % du prix de vente)",
                            "1 000 FCFA (50 % du prix de vente)",
                            "3 000 FCFA (75 % du prix de vente)",
                        ],
                        "correct_index": 1,
                        "explanation": "Vous gagnez 4 000 − 3 000 = 1 000 FCFA. 1 000 sur 4 000, c'est un quart, soit 25 % du prix de vente.",
                    },
                    {
                        "question_id": "m1_q2",
                        "prompt": "Vous achetez un carton de 12 boîtes à 6 000 FCFA et vos clients achètent les boîtes à l'unité. Comment l'enregistrer dans Stockman ?",
                        "options": [
                            "1 carton à 6 000 FCFA",
                            "12 pièces avec un prix d'achat de 500 FCFA par pièce",
                            "12 pièces avec un prix d'achat à 0 FCFA",
                            "Deux fiches différentes pour le même article",
                        ],
                        "correct_index": 1,
                        "explanation": "6 000 ÷ 12 = 500 FCFA par boîte. En mettant 12 pièces à 500 FCFA, chaque vente met à jour le stock et votre vrai gain.",
                    },
                    {
                        "question_id": "m1_q3",
                        "prompt": "Vous avez 10 articles en stock achetés 1 000 FCFA, puis vous recevez 10 articles achetés 1 200 FCFA. Quel est votre nouveau prix d'achat moyen (CMP) ?",
                        "options": ["1 000 FCFA", "1 100 FCFA", "1 150 FCFA", "1 200 FCFA"],
                        "correct_index": 1,
                        "explanation": "(10 × 1 000 + 10 × 1 200) ÷ 20 = 22 000 ÷ 20 = 1 100 FCFA.",
                    },
                    {
                        "question_id": "m1_q4",
                        "prompt": "Que se passe-t-il si vous laissez le prix d'achat d'un produit à 0 FCFA ?",
                        "options": [
                            "La caisse refuse de le vendre",
                            "Votre bénéfice affiché est faux et trop élevé car le coût du produit n'est pas retiré",
                            "Le stock ne diminue plus",
                            "Le prix de vente passe à 0",
                        ],
                        "correct_index": 1,
                        "explanation": "Sans prix d'achat, Stockman ne peut pas savoir combien le produit vous a coûté : le bénéfice affiché semble plus grand que la réalité.",
                    },
                ],
            },
            # ==================================================================
            # MODULE 2
            # ==================================================================
            {
                "module_id": "m2_caisse_encaissements",
                "order": 2,
                "title": "Tenir une caisse juste du matin au soir",
                "short_title": "Caisse & paiements",
                "summary": "Enregistrez chaque encaissement simplement, séparez bien espèces et Mobile Money, et vérifiez votre caisse en 5 minutes le soir.",
                "estimated_minutes": 45,
                "mission": {
                    "mission_id": "first_sale_recorded",
                    "title": "Enregistrer au moins 1 vente réelle en Caisse",
                    "description": "Passez et validez au moins une vente réelle dans la Caisse Stockman.",
                    "target": 1,
                    "unit_label": "vente enregistrée",
                    "app_hint": "Onglet Caisse > Ajoutez un produit au panier > Encaissez.",
                },
                "lessons": [
                    # --- M2 L1 ---
                    {
                        "lesson_id": "m2_l1",
                        "order": 1,
                        "title": "Pourquoi chaque petite vente compte",
                        "duration_minutes": 6,
                        "summary": "Comprendre comment les petits oublis de la journée créent de gros écarts à la fin du mois.",
                        "objectives": [
                            "Prendre le réflexe d'enregistrer même les achats de 200 ou 500 FCFA",
                            "Savoir quoi faire quand Internet coupe ou quand une vente a lieu hors de la caisse",
                        ],
                        "video_url": None,
                        "steps": [
                            {
                                "step_id": "m2_l1_s1",
                                "kind": "story",
                                "badge": "Situation réelle",
                                "title": "Les 75 000 FCFA qui « disparaissent » chaque mois",
                                "paragraphs": [
                                    "Dans une boutique animée, on se dit facilement : « C'est juste une eau à 500 FCFA, je la noterai plus tard. »",
                                    "Mais seulement 5 petits oublis de 500 FCFA par jour font 2 500 FCFA par jour… soit 75 000 FCFA sur un mois ! Résultat : le stock dans le téléphone ne correspond plus aux étagères et la caisse ne tombe jamais juste.",
                                ],
                                "highlight": "Enregistrer tout de suite prend 5 secondes et vous évite des heures de recherche à la fin du mois.",
                            },
                            {
                                "step_id": "m2_l1_s2",
                                "kind": "explain",
                                "badge": "Deux cas particuliers",
                                "title": "Et si Internet coupe ou si j'ai vendu sans la caisse ?",
                                "paragraphs": [
                                    "La vraie vie d'une boutique a toujours des imprévus. Voici comment garder vos chiffres justes dans les deux cas :",
                                ],
                                "bullets": [
                                    "Si le réseau tombe : continuez à vendre normalement dans Stockman. Vos ventes sont gardées dans le téléphone et envoyées automatiquement dès qu'Internet revient.",
                                    "Si vous avez dépanné un client vite fait sans passer par l'écran Caisse : quand vous enlevez l'article du stock, choisissez le motif « Vente hors caisse » pour que l'argent soit quand même compté dans vos ventes.",
                                ],
                            },
                            {
                                "step_id": "m2_l1_s3",
                                "kind": "check",
                                "badge": "À vous de jouer",
                                "title": "Quel est le bon réflexe ?",
                                "prompt": "Un voisin passe tôt le matin avant l'ouverture de la caisse, prend 2 bouteilles d'huile et vous paie en liquide. Que faites-vous pour garder un stock et une compta justes ?",
                                "options": [
                                    "Vous ne notez rien car la boutique n'était pas encore ouverte",
                                    "Vous passez la vente en Caisse (ou vous sortez le stock avec le motif « Vente hors caisse »)",
                                    "Vous passez les 2 bouteilles en « Perte ou casse »",
                                ],
                                "correct_index": 1,
                                "feedback_correct": "Très bien ! Ainsi votre stock baisse de 2 bouteilles et l'argent encaissé apparaît bien dans vos ventes du jour.",
                                "feedback_wrong": "Si vous ne l'enregistrez pas en vente (ou « Vente hors caisse »), vous aurez 2 bouteilles manquantes à l'inventaire et de l'argent non expliqué dans votre caisse.",
                            },
                            {
                                "step_id": "m2_l1_s4",
                                "kind": "practice",
                                "badge": "Dans Stockman",
                                "title": "Encaisser vite aux heures de pointe",
                                "paragraphs": [
                                    "Scannez le code-barres avec la caméra du téléphone ou utilisez la recherche rapide dans la Caisse : en deux gestes, le stock, la recette et le bénéfice se mettent à jour ensemble.",
                                ],
                                "memo": [
                                    "Tout enregistrer sur le moment, même les petits montants.",
                                    "Hors ligne : continuez à encaisser, la synchronisation se fait toute seule.",
                                    "Vente faite hors caisse = motif « Vente hors caisse ».",
                                ],
                            },
                        ],
                    },
                    # --- M2 L2 ---
                    {
                        "lesson_id": "m2_l2",
                        "order": 2,
                        "title": "Bien choisir parmi les 4 modes de paiement de la Caisse",
                        "duration_minutes": 6,
                        "summary": "Séparer proprement espèces, Mobile Money, carte et crédit évite de chercher un faux trou dans le tiroir le soir.",
                        "objectives": [
                            "Savoir quand choisir Espèces, Mobile Money, Carte bancaire ou Crédit",
                            "Gérer proprement un client qui paie seulement une partie aujourd'hui",
                        ],
                        "video_url": None,
                        "steps": [
                            {
                                "step_id": "m2_l2_s1",
                                "kind": "story",
                                "badge": "Situation réelle",
                                "title": "Le « trou » de 15 000 FCFA qui n'existait pas",
                                "paragraphs": [
                                    "À 14 h, un client achète pour 15 000 FCFA et paie par Wave. Le vendeur est pressé et valide la vente en « Espèces » par habitude.",
                                    "À 20 h, le propriétaire compte son tiroir-caisse : il manque 15 000 FCFA par rapport au total Espèces affiché dans Stockman ! Panique inutile… alors que l'argent était tranquillement sur le compte Wave.",
                                ],
                                "highlight": "Choisir le bon mode de paiement prend 1 seconde et vous évite tous les malentendus le soir.",
                            },
                            {
                                "step_id": "m2_l2_s2",
                                "kind": "explain",
                                "badge": "Les 4 modes dans Stockman",
                                "title": "À chaque mode de paiement sa « poche » d'argent",
                                "paragraphs": [
                                    "Dans la Caisse Stockman, vous disposez de 4 modes de paiement très clairs :",
                                ],
                                "bullets": [
                                    "Espèces → l'argent qui entre physiquement dans votre tiroir-caisse.",
                                    "Mobile Money → l'argent reçu sur votre téléphone (Wave, Orange Money, MTN…).",
                                    "Carte bancaire → l'argent encaissé sur votre terminal carte.",
                                    "Crédit → le client repart avec la marchandise et paiera plus tard. Stockman vous demande alors obligatoirement de choisir (ou créer) sa fiche client.",
                                ],
                            },
                            {
                                "step_id": "m2_l2_s3",
                                "kind": "explain",
                                "badge": "Cas pratique 1 : l'acompte",
                                "title": "Si un client paie une partie aujourd'hui et le reste plus tard",
                                "paragraphs": [
                                    "Un client prend 20 000 FCFA de marchandise, donne 12 000 FCFA aujourd'hui et promet les 8 000 FCFA restants vendredi. Voici la méthode propre dans Stockman :",
                                ],
                                "bullets": [
                                    "1. Validez la vente en mode « Crédit » en la rattachant à la fiche du client (sa dette passe à 20 000 FCFA).",
                                    "2. Ouvrez aussitôt sa fiche dans l'onglet Clients et enregistrez son paiement partiel de 12 000 FCFA (en Espèces ou Mobile Money).",
                                    "Résultat : les 12 000 FCFA encaissés apparaissent bien dans votre caisse du jour, et sa fiche indique exactement 8 000 FCFA restant à payer !",
                                ],
                            },
                            {
                                "step_id": "m2_l2_s3b",
                                "kind": "explain",
                                "badge": "Cas pratique 2 : deux moyens de paiement",
                                "title": "Si un client paie une partie en billets et l'autre par Wave (paiement mixte)",
                                "paragraphs": [
                                    "En boutique, il arrive souvent qu'un client règle 20 000 FCFA avec 12 000 FCFA en billets et 8 000 FCFA par Wave ou Orange Money. Règle d'or de gestion : ne mettez JAMAIS les 20 000 FCFA d'un seul côté, sinon votre tiroir espèces et votre téléphone seront tous les deux faux le soir !",
                                ],
                                "bullets": [
                                    "Méthode simple avec plusieurs articles : passez les articles payés en billets sur une vente « Espèces » et le reste sur une vente « Mobile Money ».",
                                    "Méthode exacte pour n'importe quel montant : validez la vente en « Crédit » sur la fiche du client, puis enregistrez ses deux règlements séparés sur sa fiche (12 000 FCFA Espèces + 8 000 FCFA Mobile Money) → sa dette retombe aussitôt à 0 et vos deux poches d'argent sont exactes au franc près !",
                                ],
                                "highlight": "Séparer chaque franc encaissé selon son vrai canal (tiroir espèces vs téléphone Mobile Money) est une habitude de gestionnaire professionnel.",
                            },
                            {
                                "step_id": "m2_l2_s4",
                                "kind": "check",
                                "badge": "À vous de jouer",
                                "title": "Vérifiez votre réflexe",
                                "prompt": "Une cliente paie 18 000 FCFA par Orange Money. Quel mode de paiement choisissez-vous dans la Caisse Stockman ?",
                                "options": [
                                    "Espèces, parce que c'est le bouton par défaut",
                                    "Mobile Money, pour que le rapport d'espèces du tiroir reste juste le soir",
                                    "Crédit, même si elle a déjà payé",
                                ],
                                "correct_index": 1,
                                "feedback_correct": "Exact ! En choisissant Mobile Money, votre tiroir espèces et votre solde Mobile Money tomberont tous les deux juste le soir.",
                                "feedback_wrong": "Si vous cliquez sur Espèces alors qu'elle a payé par Orange Money, il manquera 18 000 FCFA dans votre tiroir-caisse ce soir.",
                            },
                            {
                                "step_id": "m2_l2_s5",
                                "kind": "practice",
                                "badge": "Dans Stockman",
                                "title": "Remises sur un article et caisse vocale",
                                "paragraphs": [
                                    "Dans la Caisse Stockman, vous pouvez aussi appliquer une remise en montant fixe ou en pourcentage sur un article du panier, ou utiliser le bouton « Vocal » sur mobile pour dicter vos articles quand il y a du monde.",
                                    "Ensuite, dans la Compta, Stockman vous montre automatiquement la répartition de vos ventes entre Espèces, Mobile Money, Carte et Crédit.",
                                ],
                                "memo": [
                                    "Toujours choisir le vrai mode : Espèces, Mobile Money, Carte ou Crédit.",
                                    "Pour un paiement partiel : passer en Crédit sur la fiche client puis noter l'acompte dans Clients.",
                                    "Jamais de crédit sans fiche client rattachée.",
                                ],
                            },
                        ],
                    },
                    # --- M2 L3 ---
                    {
                        "lesson_id": "m2_l3",
                        "order": 3,
                        "title": "Faire son contrôle de caisse en 5 minutes le soir",
                        "duration_minutes": 7,
                        "summary": "Vérifier votre tiroir physique face aux chiffres Stockman, annuler proprement une erreur et comprendre le registre sécurisé.",
                        "objectives": [
                            "Comparer facilement les billets de votre tiroir avec le total Espèces de Stockman",
                            "Corriger une erreur par une annulation tracée (les ventes ne se suppriment jamais)",
                        ],
                        "video_url": None,
                        "steps": [
                            {
                                "step_id": "m2_l3_s0",
                                "kind": "explain",
                                "badge": "D'abord dans votre tiroir",
                                "title": "1. Mettre de côté sa monnaie du matin (le fond de caisse)",
                                "paragraphs": [
                                    "En boutique, on laisse presque toujours de la petite monnaie dans le tiroir physique à l'ouverture (par exemple 20 000 FCFA en billets de 500, 1 000 et 2 000 FCFA) pour rendre la monnaie aux premiers clients : c'est votre fond de caisse.",
                                    "Cet argent n'est pas une vente du jour : gardez toujours le même montant de départ chaque matin, afin de savoir facilement combien la journée vous a rapporté en espèces.",
                                ],
                                "highlight": "Mettre à part le fond de caisse avant de compter rend le contrôle du soir très simple et rapide.",
                            },
                            {
                                "step_id": "m2_l3_s1",
                                "kind": "explain",
                                "badge": "Rituel du soir",
                                "title": "2. Vérifier son tiroir en 3 gestes simples le soir",
                                "paragraphs": [
                                    "Un écart repéré le soir même se comprend en 2 minutes. Repéré 3 semaines plus tard, personne ne s'en souvient.",
                                ],
                                "bullets": [
                                    "1. Mettez de côté votre fond de caisse du matin (ex. 20 000 FCFA).",
                                    "2. Comptez le reste des billets et pièces dans votre tiroir : c'est votre recette espèces réelle du jour.",
                                    "3. Ouvrez la Compta dans Stockman et comparez avec le total « Espèces » du jour (en tenant compte des petites dépenses payées directement depuis le tiroir). Vérifiez aussi vos paiements reçus sur Wave / Orange Money.",
                                ],
                            },
                            {
                                "step_id": "m2_l3_s2",
                                "kind": "calculator",
                                "badge": "Simulateur interactif",
                                "title": "Testez un contrôle de caisse du soir",
                                "calculator_type": "cash_close",
                                "intro": "Saisissez votre fond de caisse physique du matin, le total des ventes espèces affiché dans Stockman et l'argent compté le soir.",
                            },
                            {
                                "step_id": "m2_l3_s3",
                                "kind": "explain",
                                "badge": "Sécurité Stockman",
                                "title": "Erreur de saisie : annulez proprement (on ne supprime jamais une vente)",
                                "paragraphs": [
                                    "Dans Stockman, pour protéger votre commerce contre les erreurs cachées et les fraudes, une vente validée ne peut jamais être modifiée ni supprimée : chaque vente est inscrite dans un registre sécurisé.",
                                    "Si vous ou un vendeur avez saisi 2 articles au lieu d'1, ouvrez la vente dans Comptabilité ou Activité, annulez-la avec un motif clair (Stockman remet automatiquement le stock en place), puis refaites la bonne vente.",
                                    "Pensez aussi à envoyer ou imprimer le reçu directement depuis la Caisse (WhatsApp, e-mail ou imprimante) : cela rassure le client et évite les litiges.",
                                ],
                            },
                            {
                                "step_id": "m2_l3_s4",
                                "kind": "check",
                                "badge": "À vous de jouer",
                                "title": "Testez votre calcul de caisse",
                                "prompt": "Vous ouvrez le matin avec 20 000 FCFA de monnaie (fond de caisse). Dans la journée, Stockman indique 85 000 FCFA de ventes en espèces et vous n'avez fait aucune dépense depuis le tiroir. Combien devez-vous trouver dans le tiroir le soir ?",
                                "options": ["65 000 FCFA", "85 000 FCFA", "105 000 FCFA"],
                                "correct_index": 2,
                                "feedback_correct": "Exactement ! 20 000 FCFA du matin + 85 000 FCFA encaissés = 105 000 FCFA au total dans le tiroir.",
                                "feedback_wrong": "N'oubliez pas la monnaie déjà présente le matin : 20 000 + 85 000 = 105 000 FCFA.",
                            },
                            {
                                "step_id": "m2_l3_s5",
                                "kind": "practice",
                                "badge": "Dans Stockman",
                                "title": "Clôtures automatiques et 5 minutes de contrôle",
                                "paragraphs": [
                                    "Chaque journée terminée est clôturée automatiquement dans le registre en bas de votre écran Comptabilité (nombre de ventes, total encaissé, annulations et répartition par mode de paiement).",
                                ],
                                "memo": [
                                    "Garder un fond de caisse fixe dans votre tiroir chaque matin.",
                                    "Comparer chaque soir votre tiroir et votre Mobile Money avec la Compta Stockman.",
                                    "En cas d'erreur : annuler la vente avec un motif puis refaire la bonne vente.",
                                ],
                            },
                        ],
                    },
                ],
                "quiz": [
                    {
                        "question_id": "m2_q1",
                        "prompt": "Un client paie 15 000 FCFA par Mobile Money mais la vente est validée en « Espèces ». Que constatez-vous le soir ?",
                        "options": [
                            "Le stock n'a pas bougé",
                            "Le rapport d'espèces attend 15 000 FCFA de plus que ce qu'il y a dans le tiroir",
                            "La vente disparaît",
                            "Le prix d'achat passe à zéro",
                        ],
                        "correct_index": 1,
                        "explanation": "L'argent est sur votre compte Mobile Money, pas dans le tiroir : le rapport d'espèces affiche donc un faux écart de 15 000 FCFA.",
                    },
                    {
                        "question_id": "m2_q2",
                        "prompt": "Sur un produit acheté 8 000 FCFA et vendu 10 000 FCFA, vous accordez 1 000 FCFA de remise. De combien baisse votre gain ?",
                        "options": ["De 10 %", "De 25 %", "De moitié (50 %)", "De 80 %"],
                        "correct_index": 2,
                        "explanation": "Votre gain passe de 2 000 FCFA à 1 000 FCFA : vous avez cédé exactement la moitié de votre gain.",
                    },
                    {
                        "question_id": "m2_q3",
                        "prompt": "Un vendeur s'est trompé et a validé 2 articles au lieu d'1. Quelle est la bonne méthode ?",
                        "options": [
                            "Ne rien faire",
                            "Changer le prix d'achat du produit",
                            "Annuler proprement la vente erronée puis enregistrer la bonne vente",
                            "Supprimer la fiche du produit",
                        ],
                        "correct_index": 2,
                        "explanation": "Annuler la vente erronée remet le stock d'équerre automatiquement et garde un historique propre.",
                    },
                    {
                        "question_id": "m2_q4",
                        "prompt": "Quelle règle est obligatoire pour toute vente à crédit ou payée en partie seulement ?",
                        "options": [
                            "La valider sans nom de client",
                            "La rattacher à la fiche du client concerné",
                            "La valider en Espèces",
                            "La noter uniquement de tête",
                        ],
                        "correct_index": 1,
                        "explanation": "Sans fiche client rattachée, impossible de suivre le reste à payer et les remboursements.",
                    },
                ],
            },
            # ==================================================================
            # MODULE 3
            # ==================================================================
            {
                "module_id": "m3_stock_demarque",
                "order": 3,
                "title": "Garder un stock juste et stopper les pertes",
                "short_title": "Stock & pertes",
                "summary": "Comprenez la valeur de votre stock, évitez les ruptures grâce au stock minimum, notez chaque perte et comptez sans fermer.",
                "estimated_minutes": 45,
                "mission": {
                    "mission_id": "stock_movement_tracked",
                    "title": "Enregistrer au moins 1 mouvement de stock dans Stockman",
                    "description": "Effectuez au moins une entrée de stock, un ajustement d'inventaire ou une sortie motivée dans votre boutique.",
                    "target": 1,
                    "unit_label": "mouvement de stock",
                    "app_hint": "Onglet Produits > Boutons + ou - puis choisissez la raison du changement.",
                },
                "lessons": [
                    # --- M3 L1 ---
                    {
                        "lesson_id": "m3_l1",
                        "order": 1,
                        "title": "Comprendre son stock et savoir où partent les produits",
                        "duration_minutes": 7,
                        "summary": "Voir son stock comme de l'argent posé en rayon, suivre chaque entrée/sortie et éviter les pertes invisibles.",
                        "objectives": [
                            "Comprendre la valeur réelle de son stock et comment il évolue chaque jour",
                            "Choisir la vraie raison quand un produit sort sans être vendu",
                            "Bien ranger les produits périssables pour éviter de jeter",
                        ],
                        "video_url": None,
                        "steps": [
                            {
                                "step_id": "m3_l1_s1",
                                "kind": "explain",
                                "badge": "La base du stock",
                                "title": "1. Votre stock, c'est votre argent posé sur les étagères",
                                "paragraphs": [
                                    "On oublie souvent que les produits en rayon et en réserve sont de l'argent bien réel : 50 articles achetés 2 000 FCFA pièce, ce sont 100 000 FCFA de votre argent qui attendent d'être revendus.",
                                    "Chaque produit qui disparaît (cassé, périmé, oublié ou volé), c'est exactement comme si un billet disparaissait de votre tiroir-caisse.",
                                ],
                                "bullets": [
                                    "Le stock augmente quand vous recevez une livraison ou qu'un client ramène un article intact.",
                                    "Le stock diminue à chaque vente en caisse… mais aussi quand un article est cassé, périmé, pris pour la maison ou volé.",
                                ],
                            },
                            {
                                "step_id": "m3_l1_s2",
                                "kind": "story",
                                "badge": "Situation réelle",
                                "title": "2. Un produit en moins, 4 histoires très différentes",
                                "paragraphs": [
                                    "Une bouteille cassée en réserve, un yaourt périmé, un paquet de sucre pris pour la maison, ou un vol en rayon : sur l'étagère, le résultat est le même (1 article en moins).",
                                    "Pourtant, la solution n'est pas du tout la même ! Si vous perdez beaucoup en produits périmés, vous commandez trop d'un coup. Si vous prenez pour la maison sans le noter, vous risquez de soupçonner un employé à tort.",
                                ],
                                "highlight": "Nommer la vraie raison de chaque sortie de stock est la première étape pour réduire vos pertes.",
                            },
                            {
                                "step_id": "m3_l1_s3",
                                "kind": "explain",
                                "badge": "Astuce rayon",
                                "title": "3. La règle simple pour ne plus jeter de produits périmés",
                                "paragraphs": [
                                    "Quand vous recevez un nouvel arrivage (yaourts, boissons, conserves, produits frais…), ne posez jamais les nouveaux paquets devant les anciens !",
                                ],
                                "bullets": [
                                    "Mettez toujours DEVANT les articles dont la date de péremption est la plus proche.",
                                    "Placez DERRIÈRE les nouveaux lots qui expirent plus tard.",
                                    "Ainsi, vos clients prennent naturellement d'abord ce qui doit partir en premier (« Premier expiré, premier sorti »).",
                                ],
                            },
                            {
                                "step_id": "m3_l1_s4",
                                "kind": "check",
                                "badge": "À vous de jouer",
                                "title": "Quelle raison choisir ?",
                                "prompt": "Vous prenez 2 paquets de thé en rayon pour les consommer à la maison avec votre famille. Quel motif choisissez-vous dans Stockman ?",
                                "options": ["Vente hors caisse", "Usage interne", "Produit périmé"],
                                "correct_index": 1,
                                "feedback_correct": "Exact ! « Usage interne » met votre stock à jour proprement sans inventer une fausse vente ni accuser personne.",
                                "feedback_wrong": "Ce n'est pas une vente (aucun client n'a payé) ni un produit périmé : le bon motif est « Usage interne ».",
                            },
                            {
                                "step_id": "m3_l1_s5",
                                "kind": "practice",
                                "badge": "Dans Stockman",
                                "title": "Chaque mouvement de stock est tracé",
                                "paragraphs": [
                                    "Dès que vous appuyez sur + ou - sur un produit dans Stockman, l'application vous propose des raisons simples (Réapprovisionnement, Retour client, Vente hors caisse, Perte ou casse, Produit périmé, Vol, Usage interne, Inventaire).",
                                ],
                                "memo": [
                                    "Votre stock = votre argent posé en rayon.",
                                    "Toujours indiquer la vraie raison quand un produit sort hors vente.",
                                    "Ranger devant les articles qui expirent le plus tôt.",
                                ],
                            },
                        ],
                    },
                    # --- M3 L2 ---
                    {
                        "lesson_id": "m3_l2",
                        "order": 2,
                        "title": "Éviter les ruptures grâce au stock minimum",
                        "duration_minutes": 6,
                        "summary": "Choisir le bon chiffre d'alerte pour commander au bon moment — ni trop tard, ni trop tôt.",
                        "objectives": [
                            "Savoir combien d'articles garder en réserve avant de recommander",
                            "Éviter à la fois de rater des ventes et de bloquer trop d'argent en rayon",
                        ],
                        "video_url": None,
                        "steps": [
                            {
                                "step_id": "m3_l2_s1",
                                "kind": "story",
                                "badge": "Situation réelle",
                                "title": "« Je n'en ai plus, revenez jeudi »",
                                "paragraphs": [
                                    "Quand un client entre pour acheter un produit essentiel (riz, lait, sucre, boisson) et qu'il n'y en a plus, il va chez le voisin. S'il est bien reçu chez le voisin, il risque de ne plus revenir.",
                                    "À l'inverse, si vous achetez 100 cartons d'un produit qui se vend très lentement, votre argent reste bloqué sur l'étagère pendant des mois.",
                                ],
                                "highlight": "Le secret, c'est d'être prévenu juste assez tôt pour que la livraison arrive avant que la dernière pièce ne parte.",
                            },
                            {
                                "step_id": "m3_l2_s2",
                                "kind": "explain",
                                "badge": "La règle facile",
                                "title": "Comment trouver votre chiffre d'alerte en 10 secondes",
                                "paragraphs": [
                                    "Il suffit de deux informations que vous connaissez déjà sur votre boutique :",
                                ],
                                "bullets": [
                                    "Combien vous vendez par jour en moyenne (ex. 5 sacs de riz par jour).",
                                    "Combien de jours votre fournisseur met pour vous livrer (ex. 3 jours).",
                                    "Multipliez les deux : 5 × 3 = 15 sacs. Ajoutez une petite sécurité (ex. 3 sacs si le fournisseur a un jour de retard) → votre stock minimum est de 18 sacs.",
                                ],
                            },
                            {
                                "step_id": "m3_l2_s3",
                                "kind": "calculator",
                                "badge": "Simulateur interactif",
                                "title": "Calculez le stock minimum d'un de vos produits phares",
                                "calculator_type": "min_stock",
                                "intro": "Choisissez un produit que vous vendez souvent et testez le bon seuil d'alerte à mettre dans Stockman.",
                            },
                            {
                                "step_id": "m3_l2_s4",
                                "kind": "check",
                                "badge": "À vous de jouer",
                                "title": "Calculez le bon seuil d'alerte",
                                "prompt": "Vous vendez 4 bouteilles de gaz par jour. Votre livreur passe tous les 4 jours et vous voulez 4 bouteilles de sécurité en plus. À quel stock devez-vous être alerté ?",
                                "options": ["8 bouteilles", "12 bouteilles", "20 bouteilles"],
                                "correct_index": 2,
                                "feedback_correct": "Parfait ! 4 bouteilles × 4 jours = 16 bouteilles, plus 4 de sécurité = 20 bouteilles.",
                                "feedback_wrong": "Reprenons calmement : pendant les 4 jours d'attente, vous vendez 4 × 4 = 16 bouteilles. Avec 4 bouteilles de sécurité, il faut commander dès qu'il en reste 20.",
                            },
                            {
                                "step_id": "m3_l2_s5",
                                "kind": "practice",
                                "badge": "Dans Stockman",
                                "title": "Laissez Stockman vous prévenir automatiquement",
                                "paragraphs": [
                                    "Dans chaque fiche produit (commencez par vos 10 à 20 produits les plus vendus), remplissez le champ « Stock minimum ». Dès que le stock descend à ce niveau, Stockman affiche automatiquement une alerte « Stock bas ».",
                                ],
                                "memo": [
                                    "Stock minimum = (Ventes par jour × Jours de livraison) + Sécurité.",
                                    "Commencez par vos produits les plus demandés.",
                                    "Augmentez vos seuils avant les grandes périodes (fêtes, Ramadan, rentrée).",
                                ],
                            },
                        ],
                    },
                    # --- M3 L3 ---
                    {
                        "lesson_id": "m3_l3",
                        "order": 3,
                        "title": "Compter son stock petit à petit sans fermer la boutique",
                        "duration_minutes": 6,
                        "summary": "La méthode des 15 minutes par semaine pour garder un stock propre toute l'année et repérer vite les écarts.",
                        "objectives": [
                            "Remplacer le grand inventaire épuisant d'une fois par an par de petits comptages rapides",
                            "Savoir quoi faire quand le stock réel compté est différent du stock affiché",
                        ],
                        "video_url": None,
                        "steps": [
                            {
                                "step_id": "m3_l3_s1",
                                "kind": "explain",
                                "badge": "Pourquoi compter",
                                "title": "1. Même dans une boutique sérieuse, de petits écarts apparaissent",
                                "paragraphs": [
                                    "Une erreur de rendu, un produit abîmé non noté ou un oubli lors d'une heure de pointe : au bout de quelques semaines, le chiffre dans le téléphone finit toujours par s'écarter légèrement de ce qu'il y a sur l'étagère.",
                                    "Vérifier régulièrement vous permet de corriger tôt avant que l'écart ne devienne gros.",
                                ],
                            },
                            {
                                "step_id": "m3_l3_s2",
                                "kind": "explain",
                                "badge": "Méthode pratique",
                                "title": "2. 15 minutes par semaine valent mieux qu'une journée fermée par an",
                                "paragraphs": [
                                    "Compter toute la boutique d'un seul coup est décourageant, donc on le repousse sans cesse. Essayez plutôt le comptage par petits rayons :",
                                ],
                                "bullets": [
                                    "Semaine 1 : comptez uniquement les Boissons (15 minutes).",
                                    "Semaine 2 : comptez l'Épicerie ou les produits les plus chers.",
                                    "Semaine 3 : comptez les produits d'Hygiène, etc.",
                                    "En un mois, vous avez vérifié toute la boutique sans jamais fermer la porte aux clients !",
                                ],
                            },
                            {
                                "step_id": "m3_l3_s3",
                                "kind": "explain",
                                "badge": "Comprendre les écarts",
                                "title": "3. Si le chiffre compté est différent : cherchez le « pourquoi »",
                                "paragraphs": [
                                    "Si Stockman affiche 18 articles et que vous en comptez physiquement 15, corrigez le stock à 15 (l'écart de −3 est enregistré automatiquement).",
                                    "Surtout, si le même produit perd des unités chaque semaine, ne vous contentez pas de corriger : vérifiez s'il y a un oubli en caisse, une erreur d'unité (carton/pièce) ou un vol.",
                                ],
                            },
                            {
                                "step_id": "m3_l3_s4",
                                "kind": "check",
                                "badge": "À vous de jouer",
                                "title": "Quels produits compter le plus souvent ?",
                                "prompt": "Si vous avez seulement 15 minutes cette semaine pour compter du stock, par quels produits commencer ?",
                                "options": [
                                    "Les produits les moins chers qui ne bougent presque jamais",
                                    "Les produits chers, très vendus ou qui périment vite",
                                    "Les produits déjà à zéro en rupture",
                                ],
                                "correct_index": 1,
                                "feedback_correct": "Exactement ! C'est sur les produits chers, très vendus ou périssables que les erreurs coûtent le plus cher.",
                                "feedback_wrong": "Concentrez toujours votre temps là où l'enjeu financier est le plus fort : les articles chers, très vendus ou périssables.",
                            },
                            {
                                "step_id": "m3_l3_s5",
                                "kind": "practice",
                                "badge": "Dans Stockman",
                                "title": "Saisissez directement le stock réel compté",
                                "paragraphs": [
                                    "Avec la modification rapide du stock dans Stockman, pas besoin de faire des soustractions de tête : tapez simplement la quantité que vous avez comptée en rayon, et Stockman enregistre tout seul uniquement la différence.",
                                ],
                                "memo": [
                                    "Compter un petit rayon chaque semaine (15 minutes).",
                                    "Saisir le chiffre réel compté en rayon + réserve.",
                                    "Un écart qui se répète sur le même article = un problème à résoudre.",
                                ],
                            },
                        ],
                    },
                ],
                "quiz": [
                    {
                        "question_id": "m3_q1",
                        "prompt": "Vous vendez 4 articles par jour, le fournisseur livre en 4 jours et vous ajoutez 4 articles de sécurité. Quel stock minimum choisir ?",
                        "options": ["8 articles", "12 articles", "16 articles", "20 articles"],
                        "correct_index": 3,
                        "explanation": "(4 par jour × 4 jours) + 4 de sécurité = 20 articles.",
                    },
                    {
                        "question_id": "m3_q2",
                        "prompt": "Vous prenez 2 paquets de sucre en rayon pour votre usage personnel. Quel motif choisir ?",
                        "options": ["Vente hors caisse", "Usage interne", "Produit périmé", "Retour client"],
                        "correct_index": 1,
                        "explanation": "Le motif « Usage interne » sort l'article proprement sans créer de fausse vente ni de fausse perte.",
                    },
                    {
                        "question_id": "m3_q3",
                        "prompt": "Pourquoi compter son stock par petit rayon chaque semaine plutôt qu'une seule fois par an ?",
                        "options": [
                            "Pour ne plus jamais avoir à compter",
                            "Pour détecter vite les erreurs sans avoir à fermer la boutique",
                            "Pour remplacer la caisse",
                            "Pour augmenter automatiquement les prix",
                        ],
                        "correct_index": 1,
                        "explanation": "Compter 15 minutes par semaine par famille de produits repère les écarts rapidement sans bloquer les ventes.",
                    },
                    {
                        "question_id": "m3_q4",
                        "prompt": "Vous recevez un nouveau lot de yaourts qui expire dans 25 jours alors qu'il reste un lot qui expire dans 5 jours. Où placer le nouveau lot ?",
                        "options": [
                            "Devant l'ancien lot",
                            "Derrière l'ancien lot, pour vendre d'abord celui qui expire dans 5 jours",
                            "Peu importe",
                            "À la poubelle",
                        ],
                        "correct_index": 1,
                        "explanation": "En mettant devant les lots qui expirent le plus tôt (« Premier expiré, premier sorti »), vous évitez les pertes par péremption.",
                    },
                ],
            },
            # ==================================================================
            # MODULE 4
            # ==================================================================
            {
                "module_id": "m4_clients_credit",
                "order": 4,
                "title": "Fidéliser ses clients et maîtriser les crédits",
                "short_title": "Clients & crédit",
                "summary": "Gardez vos meilleurs clients proches et accordez des crédits sans jamais vider votre trésorerie.",
                "estimated_minutes": 45,
                "mission": {
                    "mission_id": "customer_created",
                    "title": "Créer au moins 1 fiche client dans Stockman",
                    "description": "Enregistrez au moins un client (nom et téléphone) dans l'onglet Clients.",
                    "target": 1,
                    "unit_label": "fiche client",
                    "app_hint": "Onglet Clients > Ajouter un client (nom + numéro de téléphone).",
                },
                "lessons": [
                    # --- M4 L1 ---
                    {
                        "lesson_id": "m4_l1",
                        "order": 1,
                        "title": "Pourquoi noter ses clients aide à vendre plus",
                        "duration_minutes": 6,
                        "summary": "Un bon fichier clients ne sert pas qu'aux dettes : il vous aide à chouchouter vos meilleurs acheteurs.",
                        "objectives": [
                            "Noter les clients réguliers sans ralentir le passage en caisse",
                            "Repérer facilement qui achète le plus et qui n'est plus venu depuis longtemps",
                        ],
                        "video_url": None,
                        "steps": [
                            {
                                "step_id": "m4_l1_s0",
                                "kind": "story",
                                "badge": "Situation réelle",
                                "title": "1. Mme Diallo achetait chaque semaine… puis a disparu",
                                "paragraphs": [
                                    "Pendant un an, Mme Diallo achetait ses provisions chaque samedi chez Oumar. Puis un jour, elle ne revient plus pendant deux mois.",
                                    "Comme Oumar n'avait jamais noté son numéro, il n'a pas pu lui envoyer un petit message pour lui dire que son riz préféré était de retour en stock. Il a perdu une excellente cliente sans même savoir pourquoi.",
                                ],
                                "highlight": "Connaître et pouvoir recontacter vos bons clients vaut bien plus cher que n'importe quelle publicité.",
                            },
                            {
                                "step_id": "m4_l1_s1",
                                "kind": "explain",
                                "badge": "Constat terrain",
                                "title": "2. Deux informations suffisent pour un fichier clients efficace",
                                "paragraphs": [
                                    "Dans presque tous les commerces, 20 ou 30 clients fidèles qui reviennent chaque semaine rapportent bien plus que les passants occasionnels.",
                                    "Pourtant, si leurs noms restent seulement dans votre tête, vous ne remarquez pas quand un très bon client arrête soudainement de venir pendant un mois.",
                                ],
                                "bullets": [
                                    "Deux infos suffisent pour démarrer : son nom complet et son téléphone (WhatsApp / SMS).",
                                    "En quelques semaines, vous voyez automatiquement ses produits préférés et son total d'achats.",
                                ],
                            },
                            {
                                "step_id": "m4_l1_s2",
                                "kind": "check",
                                "badge": "À vous de jouer",
                                "title": "Idée reçue sur les fiches clients",
                                "prompt": "Faut-il créer une fiche client uniquement pour les gens qui achètent à crédit ?",
                                "options": [
                                    "Oui, sinon cela ne sert à rien",
                                    "Non : noter aussi ses bons clients au comptant aide à les fidéliser et à les prévenir des nouveaux arrivages",
                                    "Oui, car les clients au comptant ne reviennent jamais",
                                ],
                                "correct_index": 1,
                                "feedback_correct": "Exactement ! Garder le lien avec vos bons clients au comptant est la façon la plus simple et gratuite d'augmenter vos ventes.",
                                "feedback_wrong": "Au contraire ! Vos clients au comptant sont souvent vos meilleurs clients : noter leur contact permet de les remercier ou de les prévenir quand leur produit préféré arrive.",
                            },
                            {
                                "step_id": "m4_l1_s3",
                                "kind": "practice",
                                "badge": "Dans Stockman",
                                "title": "Créez une fiche en 2 secondes depuis la Caisse",
                                "paragraphs": [
                                    "Vous n'avez même pas besoin de quitter la Caisse : touchez « Client » pendant l'encaissement pour créer ou choisir la fiche en un instant.",
                                ],
                                "memo": [
                                    "Nom complet + numéro joignable suffisent pour une bonne fiche.",
                                    "Notez aussi vos bons clients qui paient comptant.",
                                    "Prenez des nouvelles d'un client fidèle absent depuis plus de 30 jours.",
                                ],
                            },
                        ],
                    },
                    # --- M4 L2 ---
                    {
                        "lesson_id": "m4_l2",
                        "order": 2,
                        "title": "Accorder du crédit sans vider sa caisse",
                        "duration_minutes": 7,
                        "summary": "Les 3 règles très simples qui empêchent les dettes clients de bloquer votre boutique.",
                        "objectives": [
                            "Mesurer combien d'argent dort dehors chez les clients à crédit",
                            "Appliquer les 3 règles d'or : limite par client, date claire, versements notés tout de suite",
                        ],
                        "video_url": None,
                        "steps": [
                            {
                                "step_id": "m4_l2_s1",
                                "kind": "story",
                                "badge": "Situation réelle",
                                "title": "La boutique qui vend bien… mais ne peut plus racheter de marchandise",
                                "paragraphs": [
                                    "Ibrahima fait confiance à ses voisins et accorde des crédits facilement. Sur son cahier, il a « beaucoup vendu » ce mois-ci.",
                                    "Mais quand son grossiste passe pour la livraison, Ibrahima n'a pas assez d'argent liquide : 600 000 FCFA sont partis en marchandise chez 15 clients qui n'ont pas encore payé.",
                                ],
                                "highlight": "Une vente à crédit fait sortir votre marchandise aujourd'hui, mais ne met PAS encore d'argent dans votre caisse.",
                            },
                            {
                                "step_id": "m4_l2_s2",
                                "kind": "calculator",
                                "badge": "Simulateur interactif",
                                "title": "Combien d'argent dort dehors avec vos crédits ?",
                                "calculator_type": "credit_impact",
                                "intro": "Testez combien représente l'accumulation de plusieurs petits crédits clients en même temps.",
                            },
                            {
                                "step_id": "m4_l2_s3",
                                "kind": "explain",
                                "badge": "Les 3 règles d'or",
                                "title": "Comment encadrer le crédit proprement",
                                "paragraphs": [
                                    "Vous n'êtes pas obligé de refuser tout crédit, mais fixez trois règles claires dès le départ :",
                                ],
                                "bullets": [
                                    "1. Une limite par client : décidez du montant maximum que vous acceptez de lui prêter (ex. pas plus de 30 000 FCFA).",
                                    "2. Une date précise : demandez toujours « Quel jour passez-vous régler ? » avant de donner la marchandise.",
                                    "3. Noter chaque versement tout de suite : si le client paie 10 000 FCFA sur 25 000 FCFA, enregistrez-le devant lui pour qu'il n'y ait jamais de dispute.",
                                ],
                            },
                            {
                                "step_id": "m4_l2_s4",
                                "kind": "check",
                                "badge": "À vous de jouer",
                                "title": "Combien entre réellement en caisse ?",
                                "prompt": "Un client achète pour 50 000 FCFA. Il paie 20 000 FCFA tout de suite et promet de payer le reste la semaine prochaine. Combien d'argent réel est entré dans votre caisse aujourd'hui ?",
                                "options": ["50 000 FCFA", "30 000 FCFA", "20 000 FCFA"],
                                "correct_index": 2,
                                "feedback_correct": "Exact ! Seuls les 20 000 FCFA encaissés sont dans votre caisse ; les 30 000 FCFA restants sont une dette client à suivre.",
                                "feedback_wrong": "La vente fait 50 000 FCFA, mais seul l'acompte de 20 000 FCFA est entré en argent réel dans votre caisse aujourd'hui.",
                            },
                            {
                                "step_id": "m4_l2_s5",
                                "kind": "practice",
                                "badge": "Dans Stockman",
                                "title": "Tout suivre en un coup d'œil",
                                "paragraphs": [
                                    "Dans l'onglet Clients, affichez la liste des clients avec dette : vous voyez le total à récupérer et vous enregistrez chaque remboursement (partiel ou total) en deux clics.",
                                ],
                                "memo": [
                                    "Crédit = marchandise sortie sans argent entré.",
                                    "Toujours fixer un plafond et une date de paiement.",
                                    "Noter chaque acompte ou remboursement le jour même.",
                                ],
                            },
                        ],
                    },
                    # --- M4 L3 ---
                    {
                        "lesson_id": "m4_l3",
                        "order": 3,
                        "title": "Relancer poliment et récupérer son argent plus vite",
                        "duration_minutes": 6,
                        "summary": "Comment rappeler une dette sans gêne, avec des chiffres exacts, et protéger sa boutique en cas de retard.",
                        "objectives": [
                            "Envoyer un rappel courtois et précis dès les premiers jours de retard",
                            "Savoir quoi répondre quand un client déjà en retard demande un nouveau crédit",
                        ],
                        "video_url": None,
                        "steps": [
                            {
                                "step_id": "m4_l3_s1",
                                "kind": "explain",
                                "badge": "Méthode respectueuse",
                                "title": "Plus vous attendez, plus c'est difficile à récupérer",
                                "paragraphs": [
                                    "Beaucoup de commerçants hésitent à relancer par politesse. Pourtant, un message calme et précis envoyé 2 ou 3 jours après la date prévue est beaucoup mieux accepté qu'un rappel tendu deux mois plus tard.",
                                ],
                                "bullets": [
                                    "Exemple de message simple : « Bonjour M. Diop, j'espère que vous allez bien. Sauf erreur de ma part, il reste 15 000 FCFA sur votre achat du 12 (après votre acompte de 10 000 FCFA). Pouvez-vous me dire quand vous pourrez passer ou régler par Wave ? Merci beaucoup ! »",
                                    "En donnant la date et les montants exacts, il n'y a aucune discussion possible.",
                                ],
                            },
                            {
                                "step_id": "m4_l3_s2",
                                "kind": "explain",
                                "badge": "Règle ferme mais polie",
                                "title": "Et s'il demande un nouveau crédit alors qu'il est déjà en retard ?",
                                "paragraphs": [
                                    "Ne rajoutez jamais une nouvelle dette par-dessus une dette en retard. Dites-lui calmement : « Je suis toujours ravi de vous servir au comptant, mais pour un nouveau crédit je dois d'abord clôturer le solde précédent. »",
                                ],
                                "highlight": "Ferme sur la règle, toujours respectueux avec la personne.",
                            },
                            {
                                "step_id": "m4_l3_s3",
                                "kind": "check",
                                "badge": "À vous de jouer",
                                "title": "Quelle réaction protège le mieux votre boutique ?",
                                "prompt": "Un client vous doit 25 000 FCFA depuis 3 semaines malgré deux promesses. Il revient demander 15 000 FCFA de marchandise à crédit. Que faites-vous ?",
                                "options": [
                                    "Vous acceptez pour ne pas le froisser",
                                    "Vous refusez poliment un nouveau crédit tant que l'ancien n'est pas réglé, tout en l'accueillant pour des achats payés comptant",
                                    "Vous effacez sa dette",
                                ],
                                "correct_index": 1,
                                "feedback_correct": "Parfait ! Vous protégez votre caisse sans casser la relation ni fermer la porte aux achats au comptant.",
                                "feedback_wrong": "Rajouter 15 000 FCFA de crédit à quelqu'un qui ne règle déjà pas ses 25 000 FCFA met votre propre boutique en danger.",
                            },
                            {
                                "step_id": "m4_l3_s4",
                                "kind": "practice",
                                "badge": "Dans Stockman",
                                "title": "Partagez le relevé clair depuis la fiche client",
                                "paragraphs": [
                                    "La fiche client Stockman garde tout l'historique (achats, acomptes, remboursements, reste dû) : en cas de doute, vous avez les faits exacts sous les yeux.",
                                ],
                                "memo": [
                                    "Relancer calmement 2 à 3 jours après l'échéance avec les chiffres exacts.",
                                    "Pas de nouveau crédit tant qu'un retard n'est pas réglé.",
                                    "Les clients ponctuels méritent toute votre attention : fidélisez-les !",
                                ],
                            },
                        ],
                    },
                ],
                "quiz": [
                    {
                        "question_id": "m4_q1",
                        "prompt": "Un client achète 50 000 FCFA à crédit et verse 20 000 FCFA d'acompte. Combien entre réellement dans votre caisse ce jour-là ?",
                        "options": ["50 000 FCFA", "30 000 FCFA", "20 000 FCFA", "0 FCFA"],
                        "correct_index": 2,
                        "explanation": "Seuls les 20 000 FCFA encaissés entrent en caisse ; les 30 000 FCFA restants sont une dette client.",
                    },
                    {
                        "question_id": "m4_q2",
                        "prompt": "Un client déjà en retard sur un crédit demande encore de la marchandise à crédit. Quelle est la meilleure réaction ?",
                        "options": [
                            "Accepter pour lui faire plaisir",
                            "Refuser poliment un nouveau crédit tant que le retard n'est pas réglé, tout en acceptant les achats comptant",
                            "Effacer l'ancienne dette",
                            "Augmenter ses prix en cachette",
                        ],
                        "correct_index": 1,
                        "explanation": "Ne jamais empiler une nouvelle dette sur un impayé, tout en restant accueillant pour le paiement comptant.",
                    },
                    {
                        "question_id": "m4_q3",
                        "prompt": "Qu'est-ce qui rend une relance de dette la plus efficace ?",
                        "options": [
                            "Attendre 6 mois",
                            "Un message courtois peu après la date prévue avec le détail exact des dates et montants",
                            "Réclamer une somme au hasard de mémoire",
                            "Ne jamais relancer",
                        ],
                        "correct_index": 1,
                        "explanation": "Un rappel rapide, poli et chiffré évite toute contestation et accélère le paiement.",
                    },
                    {
                        "question_id": "m4_q4",
                        "prompt": "Pourquoi créer des fiches même pour des clients qui paient comptant ?",
                        "options": [
                            "Pour repérer vos meilleurs clients, connaître leurs goûts et les fidéliser",
                            "Parce que le crédit est obligatoire",
                            "Pour gonfler le stock",
                            "Cela ne sert à rien",
                        ],
                        "correct_index": 0,
                        "explanation": "Votre fichier clients vous permet de fidéliser vos meilleurs acheteurs et de réactiver ceux qui ne viennent plus.",
                    },
                ],
            },
            # ==================================================================
            # MODULE 5
            # ==================================================================
            {
                "module_id": "m5_rentabilite_tresorerie",
                "order": 5,
                "title": "Savoir si votre boutique gagne vraiment de l'argent",
                "short_title": "Bénéfice & trésorerie",
                "summary": "Ne confondez plus jamais argent en caisse et vrai bénéfice, séparez vos dépenses et suivez votre argent disponible.",
                "estimated_minutes": 45,
                "mission": {
                    "mission_id": "finance_initialized",
                    "title": "Démarrer votre suivi financier en Compta",
                    "description": "Définissez votre solde de départ (Argent disponible) ou enregistrez au moins une dépense réelle dans la Compta Stockman.",
                    "target": 1,
                    "unit_label": "action comptable",
                    "app_hint": "Onglet Compta > Définir le solde de départ ou Ajouter une dépense.",
                },
                "lessons": [
                    # --- M5 L1 ---
                    {
                        "lesson_id": "m5_l1",
                        "order": 1,
                        "title": "Argent en caisse ≠ Bénéfice : l'erreur qui piège le plus",
                        "duration_minutes": 7,
                        "summary": "Comprendre la différence entre tout ce que vous avez vendu, ce qui sert à racheter du stock et ce que vous avez vraiment gagné.",
                        "objectives": [
                            "Faire clairement la différence entre total des ventes, vrai bénéfice et argent en caisse",
                            "Savoir combien vous pouvez retirer pour vous sans mettre la boutique en difficulté",
                        ],
                        "video_url": None,
                        "steps": [
                            {
                                "step_id": "m5_l1_s0",
                                "kind": "explain",
                                "badge": "Les 3 chiffres clés",
                                "title": "1. Tout l'argent qui entre dans votre caisse ne vous appartient pas",
                                "paragraphs": [
                                    "Quand un client vous paie 10 000 FCFA, cet argent se divise en réalité en trois parts très différentes :",
                                ],
                                "bullets": [
                                    "Part 1 — L'argent du stock : ce qu'il faudra redonner au fournisseur pour remplacer les articles vendus.",
                                    "Part 2 — L'argent des charges : ce qui paie le loyer, l'électricité, les salaires et le transport de la boutique.",
                                    "Part 3 — Votre vrai bénéfice : uniquement ce qui reste une fois les deux premières parts payées.",
                                ],
                            },
                            {
                                "step_id": "m5_l1_s1",
                                "kind": "story",
                                "badge": "Exemple chiffré",
                                "title": "2. Exemple réel : 1 000 000 FCFA vendus… mais 100 000 FCFA gagnés",
                                "paragraphs": [
                                    "Ce mois-ci, Fatou a vendu pour 1 000 000 FCFA. En voyant tout cet argent passer, elle retire 300 000 FCFA pour des dépenses familiales.",
                                    "Regardons pourtant les vrais chiffres de son mois :",
                                ],
                                "bullets": [
                                    "Total vendu (chiffre d'affaires) : 1 000 000 FCFA.",
                                    "Argent nécessaire pour racheter la marchandise vendue : 750 000 FCFA (cet argent appartient au stock, pas à votre poche !).",
                                    "Reste après le coût des produits (marge) : 250 000 FCFA.",
                                    "Charges du mois (loyer, électricité, salaire) : 150 000 FCFA.",
                                    "Vrai bénéfice qui reste à la fin : 100 000 FCFA seulement !",
                                ],
                                "highlight": "En prenant 300 000 FCFA alors que son vrai bénéfice était de 100 000 FCFA, Fatou a mangé 200 000 FCFA de son stock sans le voir.",
                            },
                            {
                                "step_id": "m5_l1_s2",
                                "kind": "calculator",
                                "badge": "Simulateur interactif",
                                "title": "Calculez le vrai bénéfice d'un mois de boutique",
                                "calculator_type": "profit_cash",
                                "intro": "Testez avec les chiffres de votre mois pour voir tout de suite la différence entre total des ventes et vrai bénéfice.",
                            },
                            {
                                "step_id": "m5_l1_s3",
                                "kind": "check",
                                "badge": "À vous de jouer",
                                "title": "Trouvez le vrai bénéfice",
                                "prompt": "Ce mois-ci : 2 000 000 FCFA de ventes, 1 500 000 FCFA de coût des produits vendus et 300 000 FCFA de charges (loyer, électricité, salaires). Quel est votre vrai bénéfice ?",
                                "options": ["2 000 000 FCFA", "500 000 FCFA", "200 000 FCFA"],
                                "correct_index": 2,
                                "feedback_correct": "Bravo ! 2 000 000 − 1 500 000 = 500 000 FCFA de marge, moins 300 000 FCFA de charges = 200 000 FCFA de vrai bénéfice.",
                                "feedback_wrong": "Attention : il faut d'abord retirer le coût des produits vendus (1 500 000), puis retirer les charges (300 000) → il reste 200 000 FCFA.",
                            },
                            {
                                "step_id": "m5_l1_s4",
                                "kind": "practice",
                                "badge": "Bonne habitude",
                                "title": "Versez-vous un salaire fixe",
                                "paragraphs": [
                                    "Plutôt que de prendre dans la caisse au jour le jour, fixez-vous une somme raisonnable par mois et enregistrez-la. La Compta Stockman vous affiche ensuite clairement votre vrai bénéfice.",
                                ],
                                "memo": [
                                    "Total vendu ≠ Vrai bénéfice.",
                                    "Toujours garder de côté le coût des produits vendus pour racheter du stock.",
                                    "Séparer les dépenses personnelles de la caisse de la boutique.",
                                ],
                            },
                        ],
                    },
                    # --- M5 L2 ---
                    {
                        "lesson_id": "m5_l2",
                        "order": 2,
                        "title": "Dépenses du mois vs achats de marchandise",
                        "duration_minutes": 6,
                        "summary": "Pourquoi payer son loyer réduit le bénéfice, alors qu'acheter de la marchandise transforme simplement votre argent en stock.",
                        "objectives": [
                            "Classer ses sorties d'argent dans la bonne catégorie",
                            "Comprendre pourquoi Stockman ne retire pas deux fois les achats de marchandise du bénéfice",
                        ],
                        "video_url": None,
                        "steps": [
                            {
                                "step_id": "m5_l2_s1",
                                "kind": "explain",
                                "badge": "Explication visuelle",
                                "title": "Deux sorties d'argent qui n'ont pas le même sens",
                                "paragraphs": [
                                    "Quand vous sortez de l'argent de votre caisse, demandez-vous : « Est-ce que cet argent est consommé pour toujours, ou est-ce qu'il s'est transformé en marchandise à revendre ? »",
                                ],
                                "comparison": {
                                    "bad_label": "Dépenses de fonctionnement (réduisent le bénéfice)",
                                    "bad_items": [
                                        "Loyer de la boutique",
                                        "Électricité, eau, Internet",
                                        "Salaires, sachets, entretien",
                                    ],
                                    "good_label": "Achats de marchandise (transformés en stock)",
                                    "good_items": [
                                        "Sacs de riz, cartons de boissons, vêtements à revendre",
                                        "Sort de la caisse aujourd'hui, mais reste de la valeur en rayon",
                                        "Le coût est retiré du bénéfice au moment où chaque article est vendu",
                                    ],
                                },
                            },
                            {
                                "step_id": "m5_l2_s2",
                                "kind": "explain",
                                "badge": "Pourquoi c'est important",
                                "title": "Ne jamais compter le coût de la marchandise deux fois",
                                "paragraphs": [
                                    "Si vous achetez 500 000 FCFA de riz aujourd'hui, vous avez 500 000 FCFA de moins en caisse, mais vous avez 500 000 FCFA de riz en rayon : vous n'avez pas perdu d'argent !",
                                    "À chaque sac de riz vendu, Stockman retire déjà le prix d'achat du sac pour calculer votre gain. Si l'on retirait encore les 500 000 FCFA dans le bénéfice, on compterait le coût deux fois !",
                                ],
                            },
                            {
                                "step_id": "m5_l2_s3",
                                "kind": "check",
                                "badge": "À vous de jouer",
                                "title": "Faites la différence",
                                "prompt": "Parmi ces opérations, laquelle réduit directement votre bénéfice du mois ?",
                                "options": [
                                    "Payer le loyer et la facture d'électricité de la boutique",
                                    "Acheter 30 cartons d'eau à revendre",
                                    "Déposer vos billets de la caisse vers votre compte bancaire",
                                ],
                                "correct_index": 0,
                                "feedback_correct": "Exact ! Le loyer et l'électricité sont des dépenses de fonctionnement qui réduisent le bénéfice.",
                                "feedback_wrong": "Acheter des cartons d'eau les transforme en stock à revendre, et déposer à la banque ne fait que déplacer votre argent. Seuls le loyer et l'électricité sont des charges qui réduisent le bénéfice.",
                            },
                            {
                                "step_id": "m5_l2_s4",
                                "kind": "practice",
                                "badge": "Dans Stockman",
                                "title": "Stockman gère cette séparation pour vous",
                                "paragraphs": [
                                    "Dans la Compta Stockman, vos achats de marchandise restent visibles et diminuent bien votre « Argent disponible », sans jamais fausser votre bénéfice par une double déduction.",
                                ],
                                "memo": [
                                    "Toujours noter ses charges (loyer, énergie, salaires, transport).",
                                    "Achat de marchandise = argent en moins, mais stock en plus.",
                                    "Comparer chaque mois ses charges face à sa marge.",
                                ],
                            },
                        ],
                    },
                    # --- M5 L3 ---
                    {
                        "lesson_id": "m5_l3",
                        "order": 3,
                        "title": "Suivre son argent disponible jour après jour",
                        "duration_minutes": 6,
                        "summary": "Savoir exactement combien d'argent vous avez pour payer vos fournisseurs grâce au solde de départ.",
                        "objectives": [
                            "Saisir correctement le solde de départ de sa boutique",
                            "Comprendre comment Stockman estime l'argent disponible au fil des jours",
                        ],
                        "video_url": None,
                        "steps": [
                            {
                                "step_id": "m5_l3_s1",
                                "kind": "explain",
                                "badge": "Point de départ",
                                "title": "Comment démarrer un vrai suivi de trésorerie",
                                "paragraphs": [
                                    "Un jour choisi (par exemple aujourd'hui), additionnez tout l'argent réellement disponible pour votre boutique :",
                                ],
                                "bullets": [
                                    "L'argent liquide en caisse / réserve pour la boutique",
                                    "+ Le solde Mobile Money de la boutique (Wave, Orange Money…)",
                                    "+ Le solde du compte bancaire de la boutique",
                                    "= Votre « Solde de départ » !",
                                ],
                                "highlight": "À partir de là, Stockman ajoute automatiquement chaque argent encaissé (ventes payées + remboursements de dettes) et retire chaque sortie (dépenses, achats payés, commandes fournisseurs reçues).",
                            },
                            {
                                "step_id": "m5_l3_s2",
                                "kind": "check",
                                "badge": "À vous de jouer",
                                "title": "Vérifiez le calcul d'argent disponible",
                                "prompt": "Lundi matin, vous partez avec 100 000 FCFA. Dans la semaine, vous encaissez 300 000 FCFA et vous payez 220 000 FCFA (dépenses et réapprovisionnement). Combien doit-il vous rester ?",
                                "options": ["80 000 FCFA", "180 000 FCFA", "400 000 FCFA"],
                                "correct_index": 1,
                                "feedback_correct": "Exactement ! 100 000 + 300 000 − 220 000 = 180 000 FCFA d'argent disponible.",
                                "feedback_wrong": "Reprenons : 100 000 (départ) + 300 000 (entrées) = 400 000, moins 220 000 (sorties) = 180 000 FCFA.",
                            },
                            {
                                "step_id": "m5_l3_s3",
                                "kind": "practice",
                                "badge": "Votre passeport bancaire",
                                "title": "Des chiffres propres ouvrent les portes du financement",
                                "paragraphs": [
                                    "Dans la Compta Stockman, ouvrez la carte « Argent disponible » et cliquez sur « Définir le solde de départ ».",
                                    "Une boutique qui tient proprement ses ventes, ses marges, son stock et sa trésorerie sur Stockman inspire immédiatement confiance aux banques, aux institutions de microfinance et aux fournisseurs grossistes.",
                                ],
                                "memo": [
                                    "Solde de départ = Espèces + Mobile Money + Banque de la boutique.",
                                    "Vérifier une fois par semaine que l'argent estimé correspond à vos vrais soldes.",
                                    "Une comptabilité propre est votre meilleur dossier pour grandir.",
                                ],
                            },
                        ],
                    },
                ],
                "quiz": [
                    {
                        "question_id": "m5_q1",
                        "prompt": "Ce mois-ci : 2 000 000 FCFA de ventes, 1 500 000 FCFA de coût des produits vendus et 300 000 FCFA de charges (loyer, électricité, salaires). Quel est votre vrai bénéfice ?",
                        "options": ["2 000 000 FCFA", "500 000 FCFA", "200 000 FCFA", "1 700 000 FCFA"],
                        "correct_index": 2,
                        "explanation": "Marge = 2 000 000 − 1 500 000 = 500 000 FCFA. Moins 300 000 FCFA de charges = 200 000 FCFA de vrai bénéfice.",
                    },
                    {
                        "question_id": "m5_q2",
                        "prompt": "Pourquoi un achat de marchandise payé comptant n'est-il pas retiré une seconde fois du bénéfice ?",
                        "options": [
                            "Parce qu'il est gratuit",
                            "Parce que son coût est déjà retiré au fur et à mesure que les articles sont vendus",
                            "Parce qu'il ne sort pas de la caisse",
                            "Parce que le fournisseur paie la marge",
                        ],
                        "correct_index": 1,
                        "explanation": "L'achat sort bien de votre argent disponible aujourd'hui, mais son coût n'entre dans le bénéfice qu'au moment de la vente.",
                    },
                    {
                        "question_id": "m5_q3",
                        "prompt": "Départ : 100 000 FCFA. Encaissements : +300 000 FCFA. Dépenses et achats payés : −220 000 FCFA. Combien reste-t-il en argent disponible ?",
                        "options": ["80 000 FCFA", "180 000 FCFA", "220 000 FCFA", "400 000 FCFA"],
                        "correct_index": 1,
                        "explanation": "100 000 + 300 000 − 220 000 = 180 000 FCFA.",
                    },
                    {
                        "question_id": "m5_q4",
                        "prompt": "Que faut-il additionner pour saisir un solde de départ juste ?",
                        "options": [
                            "Uniquement les pièces de monnaie du tiroir",
                            "Tout l'argent réellement disponible pour la boutique (caisse, Mobile Money, compte bancaire)",
                            "Les dettes clients non encore payées",
                            "La valeur des meubles de la boutique",
                        ],
                        "correct_index": 1,
                        "explanation": "Le solde de départ représente l'argent liquide immédiatement disponible pour la boutique à la date choisie.",
                    },
                ],
            },
        ],
        # ======================================================================
        # BANQUE D'EXAMEN FINAL — 60 QUESTIONS CLAIRES ET CONCRÈTES (12 PAR MODULE)
        # ======================================================================
        "exam_bank": [
            # --- MODULE 1 (12 questions) ---
            {
                "question_id": "ex_m1_01",
                "module_id": "m1_catalogue_marges",
                "prompt": "Un produit acheté 1 600 FCFA est vendu 2 000 FCFA. Combien gagnez-vous sur chaque pièce vendue (avant charges de la boutique) ?",
                "options": ["200 FCFA", "400 FCFA", "800 FCFA", "3 600 FCFA"],
                "correct_index": 1,
                "explanation": "2 000 − 1 600 = 400 FCFA de gain par pièce.",
            },
            {
                "question_id": "ex_m1_02",
                "module_id": "m1_catalogue_marges",
                "prompt": "Un article coûte 750 FCFA à l'achat et se vend 1 000 FCFA. Quelle part du prix de vente constitue votre gain ?",
                "options": ["20 %", "25 % (un quart)", "50 % (la moitié)", "75 %"],
                "correct_index": 1,
                "explanation": "Vous gagnez 250 FCFA sur 1 000 FCFA, soit un quart (25 %) du prix de vente.",
            },
            {
                "question_id": "ex_m1_03",
                "module_id": "m1_catalogue_marges",
                "prompt": "Vous achetez un paquet de 20 cahiers à 5 000 FCFA et vous vendez les cahiers à l'unité. Quel prix d'achat unitaire devez-vous saisir ?",
                "options": ["5 000 FCFA", "500 FCFA", "250 FCFA", "200 FCFA"],
                "correct_index": 2,
                "explanation": "5 000 ÷ 20 = 250 FCFA par cahier.",
            },
            {
                "question_id": "ex_m1_04",
                "module_id": "m1_catalogue_marges",
                "prompt": "Quel nom de produit évite le mieux les confusions entre vendeurs ?",
                "options": ["Lait", "Boîte bleue 1500", "Lait en poudre Nido 400 g", "Article divers 04"],
                "correct_index": 2,
                "explanation": "Produit + Marque + Format évite tout doublon et toute erreur de prix en caisse.",
            },
            {
                "question_id": "ex_m1_05",
                "module_id": "m1_catalogue_marges",
                "prompt": "Il vous reste 20 pièces en stock achetées 500 FCFA. Vous recevez 30 nouvelles pièces achetées 1 000 FCFA. Quel est votre nouveau prix d'achat moyen (CMP) ?",
                "options": ["750 FCFA", "800 FCFA", "850 FCFA", "1 000 FCFA"],
                "correct_index": 1,
                "explanation": "(20 × 500 + 30 × 1 000) ÷ 50 = 40 000 ÷ 50 = 800 FCFA.",
            },
            {
                "question_id": "ex_m1_06",
                "module_id": "m1_catalogue_marges",
                "prompt": "Pourquoi éviter de créer deux fiches différentes pour le même produit dans une boutique ?",
                "options": [
                    "Cela divise le stock sur deux fiches et fausse les alertes et les chiffres de vente",
                    "Cela empêche d'utiliser des catégories",
                    "Cela double votre bénéfice",
                    "Cela bloque l'accès à la caisse",
                ],
                "correct_index": 0,
                "explanation": "Un article réel doit toujours correspondre à une seule fiche active pour un suivi juste.",
            },
            {
                "question_id": "ex_m1_07",
                "module_id": "m1_catalogue_marges",
                "prompt": "Vous achetez 100 articles à 900 FCFA pièce et vous payez 10 000 FCFA de transport jusqu'à la boutique. Combien vous revient réellement 1 article ?",
                "options": ["900 FCFA", "910 FCFA", "1 000 FCFA", "1 100 FCFA"],
                "correct_index": 2,
                "explanation": "90 000 + 10 000 = 100 000 FCFA pour 100 articles, soit 1 000 FCFA par article.",
            },
            {
                "question_id": "ex_m1_08",
                "module_id": "m1_catalogue_marges",
                "prompt": "Sur un article acheté 800 FCFA et vendu 1 000 FCFA (gain de 200 FCFA, soit 20 % du prix), vous faites 20 % de remise (200 FCFA). Que reste-t-il dans votre poche ?",
                "options": ["200 FCFA", "100 FCFA", "0 FCFA", "400 FCFA"],
                "correct_index": 2,
                "explanation": "Le prix tombe à 800 FCFA, exactement votre prix d'achat : votre gain tombe à 0 FCFA.",
            },
            {
                "question_id": "ex_m1_09",
                "module_id": "m1_catalogue_marges",
                "prompt": "Quel est le principal risque quand on achète trop grande quantité d'un produit qui se vend lentement ?",
                "options": [
                    "Vendre trop vite",
                    "Bloquer son argent sur l'étagère et risquer la casse ou la péremption",
                    "Augmenter son bénéfice tout de suite",
                    "Ne plus pouvoir scanner",
                ],
                "correct_index": 1,
                "explanation": "L'argent bloqué dans des articles lents vous manque pour acheter les articles qui tournent vite.",
            },
            {
                "question_id": "ex_m1_10",
                "module_id": "m1_catalogue_marges",
                "prompt": "À quoi servent surtout les catégories dans Stockman ?",
                "options": [
                    "Uniquement à décorer",
                    "À retrouver vite un article, compter par rayon et voir quelles familles rapportent le plus",
                    "À supprimer le prix d'achat",
                    "À fixer un prix unique",
                ],
                "correct_index": 1,
                "explanation": "Les catégories font gagner du temps en caisse, facilitent l'inventaire et éclairent vos ventes.",
            },
            {
                "question_id": "ex_m1_11",
                "module_id": "m1_catalogue_marges",
                "prompt": "Un produit acheté 2 400 FCFA est vendu 3 000 FCFA. Si vous faites 300 FCFA de remise, combien gagnez-vous encore ?",
                "options": ["600 FCFA", "300 FCFA", "0 FCFA", "900 FCFA"],
                "correct_index": 1,
                "explanation": "Prix après remise = 2 700 FCFA. Moins le coût d'achat (2 400 FCFA) = 300 FCFA.",
            },
            {
                "question_id": "ex_m1_12",
                "module_id": "m1_catalogue_marges",
                "prompt": "Dans Stockman, que se passe-t-il si vous essayez de mettre le même code-barres sur deux produits actifs dans la même boutique ?",
                "options": [
                    "Stockman refuse le doublon pour protéger la fiabilité du scan",
                    "Stockman mélange les deux prix",
                    "Les deux produits se vendent en même temps",
                    "Le code-barres est effacé",
                ],
                "correct_index": 0,
                "explanation": "Un code-barres unique par produit dans une boutique évite toute erreur en caisse.",
            },
            # --- MODULE 2 (12 questions) ---
            {
                "question_id": "ex_m2_01",
                "module_id": "m2_caisse_encaissements",
                "prompt": "Pourquoi faut-il enregistrer même les petites ventes de 200 ou 500 FCFA ?",
                "options": [
                    "Parce que cumulées sur un mois, elles créent de gros écarts de stock et de caisse si on les oublie",
                    "Uniquement quand le client paie par carte",
                    "Pour ralentir la file",
                    "Uniquement pour le crédit",
                ],
                "correct_index": 0,
                "explanation": "Enregistrer 100 % des ventes garde votre stock et votre caisse exacts.",
            },
            {
                "question_id": "ex_m2_02",
                "module_id": "m2_caisse_encaissements",
                "prompt": "Un client achète 25 000 FCFA, paie 15 000 FCFA aujourd'hui et promet les 10 000 FCFA restants vendredi. Quelle est la bonne procédure dans Stockman ?",
                "options": [
                    "Valider toute la vente en Espèces et retenir les 10 000 FCFA de tête",
                    "Ne rien enregistrer avant vendredi",
                    "Valider la vente en Crédit sur la fiche du client, puis enregistrer tout de suite son paiement partiel de 15 000 FCFA dans Clients",
                    "Mettre le prix de vente à 15 000 FCFA",
                ],
                "correct_index": 2,
                "explanation": "Passer la vente en Crédit puis enregistrer l'acompte de 15 000 FCFA sur la fiche client garde à la fois la caisse du jour et le reste dû (10 000 FCFA) exacts.",
            },
            {
                "question_id": "ex_m2_03",
                "module_id": "m2_caisse_encaissements",
                "prompt": "Que devez-vous vérifier lors du petit contrôle de fin de journée ?",
                "options": [
                    "Uniquement le nombre de produits",
                    "Les billets du tiroir (hors fond de caisse) face aux ventes espèces, et les paiements Mobile Money reçus sur téléphone",
                    "Uniquement le loyer",
                    "Rien avant la fin de l'année",
                ],
                "correct_index": 1,
                "explanation": "Comparer chaque moyen de paiement chaque soir repère immédiatement la moindre erreur.",
            },
            {
                "question_id": "ex_m2_04",
                "module_id": "m2_caisse_encaissements",
                "prompt": "Qu'est-ce que le fond de caisse du matin ?",
                "options": [
                    "Le bénéfice de la veille",
                    "La monnaie laissée dans le tiroir à l'ouverture pour rendre la monnaie aux clients",
                    "Le total des dettes clients",
                    "Le loyer du mois",
                ],
                "correct_index": 1,
                "explanation": "Le fond de caisse est une somme fixe mise à part avant de compter la recette espèces du jour.",
            },
            {
                "question_id": "ex_m2_05",
                "module_id": "m2_caisse_encaissements",
                "prompt": "Vous ouvrez avec 20 000 FCFA de fond de caisse. Vos ventes espèces du jour font 85 000 FCFA (aucune sortie). Combien doit contenir le tiroir le soir ?",
                "options": ["65 000 FCFA", "85 000 FCFA", "105 000 FCFA", "120 000 FCFA"],
                "correct_index": 2,
                "explanation": "20 000 + 85 000 = 105 000 FCFA.",
            },
            {
                "question_id": "ex_m2_06",
                "module_id": "m2_caisse_encaissements",
                "prompt": "Si Internet coupe pendant la journée, que faites-vous avec Stockman ?",
                "options": [
                    "Arrêter de vendre",
                    "Continuer à enregistrer les ventes hors ligne ; elles se synchroniseront dès le retour du réseau",
                    "Tout effacer le soir",
                    "Tout passer en crédit",
                ],
                "correct_index": 1,
                "explanation": "Stockman garde vos ventes dans l'appareil hors ligne puis les synchronise automatiquement.",
            },
            {
                "question_id": "ex_m2_07",
                "module_id": "m2_caisse_encaissements",
                "prompt": "Un produit acheté 4 000 FCFA est vendu 5 000 FCFA. Si vous faites 500 FCFA de remise, quelle part de votre gain venez-vous de céder ?",
                "options": ["10 %", "25 %", "La moitié (50 %)", "75 %"],
                "correct_index": 2,
                "explanation": "Votre gain normal est de 1 000 FCFA ; en cédant 500 FCFA, vous donnez exactement la moitié de votre gain.",
            },
            {
                "question_id": "ex_m2_08",
                "module_id": "m2_caisse_encaissements",
                "prompt": "Comment enregistrer une vente faite rapidement sans ouvrir l'écran Caisse ?",
                "options": [
                    "Ne pas la noter",
                    "Choisir le motif « Vente hors caisse » en diminuant le stock pour qu'elle soit bien comptée dans les ventes",
                    "La passer en « Perte ou casse »",
                    "La passer en « Usage interne »",
                ],
                "correct_index": 1,
                "explanation": "« Vente hors caisse » met à jour le stock ET compte la vente dans votre chiffre d'affaires.",
            },
            {
                "question_id": "ex_m2_09",
                "module_id": "m2_caisse_encaissements",
                "prompt": "Quel avantage donne le fait de remettre un reçu (papier ou WhatsApp) au client ?",
                "options": [
                    "Augmenter les prix",
                    "Éviter les disputes sur les retours ou paiements et renforcer la confiance",
                    "Remplacer l'inventaire",
                    "Éviter d'enregistrer la vente",
                ],
                "correct_index": 1,
                "explanation": "Le reçu est une preuve claire qui professionnalise votre commerce.",
            },
            {
                "question_id": "ex_m2_10",
                "module_id": "m2_caisse_encaissements",
                "prompt": "Un vendeur annule très souvent des ventes juste après le départ des clients. Que faites-vous ?",
                "options": [
                    "Ne pas y prêter attention",
                    "Vérifier le journal des annulations et contrôler les écarts de caisse et de stock",
                    "Supprimer l'historique",
                    "Désactiver les reçus",
                ],
                "correct_index": 1,
                "explanation": "Des annulations répétées doivent toujours être vérifiées dans l'historique.",
            },
            {
                "question_id": "ex_m2_11",
                "module_id": "m2_caisse_encaissements",
                "prompt": "Avant d'accorder une remise à un client, quel est le bon réflexe ?",
                "options": [
                    "Toujours faire 30 %",
                    "Vérifier son gain sur le produit pour rester rentable après la remise",
                    "Mettre le prix d'achat à 0",
                    "Ne pas passer la vente en caisse",
                ],
                "correct_index": 1,
                "explanation": "Vérifier votre gain évite de vendre à perte sans vous en rendre compte.",
            },
            {
                "question_id": "ex_m2_12",
                "module_id": "m2_caisse_encaissements",
                "prompt": "Un client ramène un article neuf pour remboursement. Comment agir proprement ?",
                "options": [
                    "Rendre l'argent sans rien noter",
                    "Faire une annulation ou un retour client tracé afin que le stock et la caisse restent justes",
                    "Jeter le produit",
                    "Noter le remboursement comme un loyer",
                ],
                "correct_index": 1,
                "explanation": "Un retour ou une annulation tracée ajuste proprement le stock et les encaissements.",
            },
            # --- MODULE 3 (12 questions) ---
            {
                "question_id": "ex_m3_01",
                "module_id": "m3_stock_demarque",
                "prompt": "Vous vendez 6 bouteilles d'huile par jour, votre fournisseur livre en 5 jours et vous ajoutez 5 bouteilles de sécurité. Quel stock minimum paramétrer ?",
                "options": ["11 bouteilles", "25 bouteilles", "30 bouteilles", "35 bouteilles"],
                "correct_index": 3,
                "explanation": "(6 × 5) + 5 = 35 bouteilles.",
            },
            {
                "question_id": "ex_m3_02",
                "module_id": "m3_stock_demarque",
                "prompt": "Vous comptez votre stock et il manque des produits sans qu'aucune casse ni péremption n'ait été notée. Qu'est-ce que cela révèle ?",
                "options": [
                    "Un gain supplémentaire",
                    "Des pertes non expliquées (oublis en caisse, erreurs de comptage ou vols) à investiguer",
                    "Une livraison en avance",
                    "Une remise client",
                ],
                "correct_index": 1,
                "explanation": "Un manquant sans raison notée indique des oublis en caisse, une erreur d'unité ou un vol.",
            },
            {
                "question_id": "ex_m3_03",
                "module_id": "m3_stock_demarque",
                "prompt": "Un bidon d'huile tombe et se casse dans la réserve. Quel motif enregistrer ?",
                "options": ["Réapprovisionnement", "Vente hors caisse", "Perte ou casse", "Retour client"],
                "correct_index": 2,
                "explanation": "Noter « Perte ou casse » met le stock à jour et mesure le coût réel des accidents.",
            },
            {
                "question_id": "ex_m3_04",
                "module_id": "m3_stock_demarque",
                "prompt": "Stockman affiche 18 pièces mais vous en comptez 15 en rayon. Si vous tapez 15 dans la modification rapide de stock, que fait Stockman ?",
                "options": [
                    "Il additionne 18 + 15",
                    "Il enregistre uniquement un ajustement d'écart de −3 pièces",
                    "Il crée une vente de 3 pièces",
                    "Il supprime la fiche",
                ],
                "correct_index": 1,
                "explanation": "Stockman calcule la différence (−3) et enregistre un mouvement d'inventaire automatiquement.",
            },
            {
                "question_id": "ex_m3_05",
                "module_id": "m3_stock_demarque",
                "prompt": "Vous recevez des yaourts expirant dans 25 jours alors qu'il en reste qui expirent dans 6 jours. Où placer les nouveaux ?",
                "options": [
                    "Devant les anciens",
                    "Derrière les anciens, pour que ceux qui expirent dans 6 jours partent d'abord",
                    "Dans le rayon entretien",
                    "Peu importe",
                ],
                "correct_index": 1,
                "explanation": "Toujours vendre en premier les lots dont la date de péremption est la plus proche.",
            },
            {
                "question_id": "ex_m3_06",
                "module_id": "m3_stock_demarque",
                "prompt": "Pourquoi vérifier les quantités livrées avant de signer le bon du fournisseur ?",
                "options": [
                    "Pour repérer tout de suite les manquants ou articles abîmés avant de les payer et de les rentrer en stock",
                    "Uniquement pour les nouveaux clients",
                    "Pour ralentir la mise en rayon",
                    "Cela n'a aucun intérêt",
                ],
                "correct_index": 0,
                "explanation": "Un manquant non vu à la livraison devient une perte directe pour votre boutique.",
            },
            {
                "question_id": "ex_m3_07",
                "module_id": "m3_stock_demarque",
                "prompt": "Certains articles dorment sur vos étagères depuis 4 mois sans se vendre. Quelle est la meilleure décision ?",
                "options": [
                    "En recommander encore plus",
                    "Les mettre en avant ou faire une offre ciblée pour récupérer votre argent et racheter des produits qui tournent vite",
                    "Doubler leur prix",
                    "Supprimer le prix d'achat",
                ],
                "correct_index": 1,
                "explanation": "Écouler les produits dormants libère de la trésorerie pour vos meilleures ventes.",
            },
            {
                "question_id": "ex_m3_08",
                "module_id": "m3_stock_demarque",
                "prompt": "Quels produits faut-il compter le plus régulièrement ?",
                "options": [
                    "Uniquement les moins chers",
                    "Les produits chers, très vendus ou qui périment vite",
                    "Uniquement les produits à zéro",
                    "Les produits dans la corbeille",
                ],
                "correct_index": 1,
                "explanation": "C'est sur les produits chers, rapides ou périssables que les écarts coûtent le plus.",
            },
            {
                "question_id": "ex_m3_09",
                "module_id": "m3_stock_demarque",
                "prompt": "Vous avez 10 articles en stock avec un prix d'achat moyen de 2 000 FCFA (vendus 2 600 FCFA). Combien vaut ce stock au prix d'achat ?",
                "options": ["26 000 FCFA", "20 000 FCFA", "6 000 FCFA", "46 000 FCFA"],
                "correct_index": 1,
                "explanation": "10 × 2 000 = 20 000 FCFA.",
            },
            {
                "question_id": "ex_m3_10",
                "module_id": "m3_stock_demarque",
                "prompt": "Si beaucoup de produits périment avant d'être vendus, quelle cause vérifier en premier ?",
                "options": [
                    "Des commandes trop grosses par rapport aux ventes réelles ou un mauvais rangement des dates",
                    "Un prix de vente trop bas",
                    "Les reçus numériques",
                    "Le solde de départ",
                ],
                "correct_index": 0,
                "explanation": "Commander des quantités adaptées et placer devant les dates les plus proches réduit vite ces pertes.",
            },
            {
                "question_id": "ex_m3_11",
                "module_id": "m3_stock_demarque",
                "prompt": "Un client ramène un article intact et vous le remettez en rayon. Quel motif d'entrée choisir ?",
                "options": ["Réapprovisionnement", "Retour client", "Vol", "Produit périmé"],
                "correct_index": 1,
                "explanation": "« Retour client » indique exactement pourquoi l'article revient dans votre stock.",
            },
            {
                "question_id": "ex_m3_12",
                "module_id": "m3_stock_demarque",
                "prompt": "Pourquoi l'historique des mouvements de stock est-il utile quand vous avez des employés ?",
                "options": [
                    "Il montre qui a changé le stock, quand, de combien et pour quelle raison",
                    "Il bloque les ventes",
                    "Il cache les pertes",
                    "Il remplace le salaire",
                ],
                "correct_index": 0,
                "explanation": "Savoir qui a fait quoi et pourquoi responsabilise toute l'équipe.",
            },
            # --- MODULE 4 (12 questions) ---
            {
                "question_id": "ex_m4_01",
                "module_id": "m4_clients_credit",
                "prompt": "Un client prend 60 000 FCFA à crédit, paie 25 000 FCFA le jour même puis rembourse 15 000 FCFA une semaine après. Combien lui reste-t-il à payer ?",
                "options": ["35 000 FCFA", "20 000 FCFA", "15 000 FCFA", "40 000 FCFA"],
                "correct_index": 1,
                "explanation": "60 000 − 25 000 − 15 000 = 20 000 FCFA.",
            },
            {
                "question_id": "ex_m4_02",
                "module_id": "m4_clients_credit",
                "prompt": "Pourquoi fixer une limite maximale de crédit par client ?",
                "options": [
                    "Pour éviter qu'un seul impayé ne vide la caisse de votre boutique",
                    "Pour interdire au client de payer comptant",
                    "Pour augmenter le stock minimum",
                    "Pour éviter les reçus",
                ],
                "correct_index": 0,
                "explanation": "Un plafond clair protège la survie financière de votre boutique.",
            },
            {
                "question_id": "ex_m4_03",
                "module_id": "m4_clients_credit",
                "prompt": "Que risque-t-il d'arriver si vous oubliez de noter un remboursement partiel d'un client ?",
                "options": [
                    "Une dispute sur le montant restant et une perte de confiance",
                    "Le stock baisse une deuxième fois",
                    "Le client est effacé",
                    "Rien du tout",
                ],
                "correct_index": 0,
                "explanation": "Noter chaque versement devant le client garantit une relation claire et sereine.",
            },
            {
                "question_id": "ex_m4_04",
                "module_id": "m4_clients_credit",
                "prompt": "Comment calcule-t-on le montant moyen dépensé par un client à chaque passage (panier moyen) ?",
                "options": [
                    "Chiffre d'affaires ÷ Nombre de ventes",
                    "Stock × Prix d'achat",
                    "Total des dettes − Loyer",
                    "Nombre de produits × 10",
                ],
                "correct_index": 0,
                "explanation": "Panier moyen = Total des ventes ÷ Nombre de ventes.",
            },
            {
                "question_id": "ex_m4_05",
                "module_id": "m4_clients_credit",
                "prompt": "Votre boutique encaisse 400 000 FCFA sur 50 ventes dans la journée. Quel est le panier moyen ?",
                "options": ["4 000 FCFA", "8 000 FCFA", "10 000 FCFA", "20 000 FCFA"],
                "correct_index": 1,
                "explanation": "400 000 ÷ 50 = 8 000 FCFA par vente en moyenne.",
            },
            {
                "question_id": "ex_m4_06",
                "module_id": "m4_clients_credit",
                "prompt": "Quand envoyer le premier rappel poli à un client qui n'a pas réglé à la date prévue ?",
                "options": [
                    "Dès 2 ou 3 jours après la date prévue, avec les montants exacts",
                    "Au bout de 6 mois seulement",
                    "Jamais",
                    "Avant même qu'il achète",
                ],
                "correct_index": 0,
                "explanation": "Un rappel rapide, poli et précis est le plus efficace.",
            },
            {
                "question_id": "ex_m4_07",
                "module_id": "m4_clients_credit",
                "prompt": "Dans Stockman, quand un client rembourse sa dette sur sa fiche, quel effet cela a-t-il sur votre argent disponible ?",
                "options": [
                    "Cela diminue votre argent disponible",
                    "Cela augmente votre argent disponible, sans compter la vente une deuxième fois",
                    "Cela change votre stock",
                    "Cela crée une dépense",
                ],
                "correct_index": 1,
                "explanation": "De l'argent réel entre en caisse et la dette baisse, sans doubler le chiffre d'affaires.",
            },
            {
                "question_id": "ex_m4_08",
                "module_id": "m4_clients_credit",
                "prompt": "Comment fidéliser un bon client sans casser vos prix sur tout le magasin ?",
                "options": [
                    "Baisser tous les prix de 30 %",
                    "Soigner l'accueil, retenir ses produits habituels et proposer de temps en temps une offre ciblée",
                    "Donner un crédit illimité sans date",
                    "Ne jamais créer sa fiche",
                ],
                "correct_index": 1,
                "explanation": "L'attention personnalisée et des offres ciblées fidélisent sans détruire votre rentabilité.",
            },
            {
                "question_id": "ex_m4_09",
                "module_id": "m4_clients_credit",
                "prompt": "Dans votre ancien cahier, « Moussa Diop » apparaît 3 fois (10 000, 15 000 et 5 000 FCFA). Comment le suivre dans Stockman ?",
                "options": [
                    "Créer 3 fiches différentes",
                    "Une seule fiche « Moussa Diop » avec 30 000 FCFA au total",
                    "Garder seulement 5 000 FCFA",
                    "Saisir 30 000 FCFA en dépense",
                ],
                "correct_index": 1,
                "explanation": "Une seule fiche par client regroupe tout et évite les oublis.",
            },
            {
                "question_id": "ex_m4_10",
                "module_id": "m4_clients_credit",
                "prompt": "Quel signe montre que vous accordez trop de crédits ?",
                "options": [
                    "Les dettes clients montent chaque mois et vous avez du mal à payer vos fournisseurs",
                    "Les clients paient par Wave",
                    "Votre panier moyen augmente",
                    "Les clients demandent un reçu",
                ],
                "correct_index": 0,
                "explanation": "Si vos créances gonflent alors que votre caisse se vide, il faut resserrer tout de suite vos règles de crédit.",
            },
            {
                "question_id": "ex_m4_11",
                "module_id": "m4_clients_credit",
                "prompt": "Quelles deux informations minimum faut-il sur une fiche client pour bien le suivre ?",
                "options": [
                    "Uniquement un surnom",
                    "Son nom complet et un numéro de téléphone joignable",
                    "Uniquement son quartier",
                    "Uniquement la couleur de son sac",
                ],
                "correct_index": 1,
                "explanation": "Nom complet + numéro permettent d'éviter les homonymes et de contacter le client facilement.",
            },
            {
                "question_id": "ex_m4_12",
                "module_id": "m4_clients_credit",
                "prompt": "Un client fidèle n'est pas revenu depuis 45 jours. Que pouvez-vous faire ?",
                "options": [
                    "Supprimer sa fiche",
                    "Lui envoyer un message amical pour lui signaler un nouvel arrivage ou une offre",
                    "Lui facturer des frais",
                    "Rien",
                ],
                "correct_index": 1,
                "explanation": "Un simple message courtois fait souvent revenir un client fidèle qui vous avait un peu oublié.",
            },
            # --- MODULE 5 (12 questions) ---
            {
                "question_id": "ex_m5_01",
                "module_id": "m5_rentabilite_tresorerie",
                "prompt": "Sur un mois : 3 000 000 FCFA de ventes, 2 250 000 FCFA de coût des produits vendus et 450 000 FCFA de charges. Quel est le vrai bénéfice ?",
                "options": ["750 000 FCFA", "300 000 FCFA", "2 550 000 FCFA", "450 000 FCFA"],
                "correct_index": 1,
                "explanation": "Marge = 750 000 FCFA, moins 450 000 FCFA de charges = 300 000 FCFA.",
            },
            {
                "question_id": "ex_m5_02",
                "module_id": "m5_rentabilite_tresorerie",
                "prompt": "Parmi ces sorties d'argent, laquelle est une dépense de fonctionnement (retirée du bénéfice) ?",
                "options": [
                    "Le loyer mensuel de la boutique",
                    "L'achat de 50 cartons de marchandise à revendre",
                    "Le remboursement d'une dette client",
                    "Un transfert de votre caisse vers votre banque",
                ],
                "correct_index": 0,
                "explanation": "Le loyer est une charge de fonctionnement qui réduit directement le bénéfice.",
            },
            {
                "question_id": "ex_m5_03",
                "module_id": "m5_rentabilite_tresorerie",
                "prompt": "Solde de départ : 250 000 FCFA. Ventes encaissées : +600 000 FCFA. Remboursements clients : +80 000 FCFA. Dépenses et achats payés : −530 000 FCFA. Quel est l'argent disponible ?",
                "options": ["320 000 FCFA", "400 000 FCFA", "480 000 FCFA", "150 000 FCFA"],
                "correct_index": 1,
                "explanation": "250 000 + 600 000 + 80 000 − 530 000 = 400 000 FCFA.",
            },
            {
                "question_id": "ex_m5_04",
                "module_id": "m5_rentabilite_tresorerie",
                "prompt": "Si vous prenez 150 000 FCFA dans la caisse pour une dépense personnelle sans le noter, que se passe-t-il ?",
                "options": [
                    "Rien",
                    "Votre suivi de trésorerie devient faux et vous risquez de manquer d'argent pour racheter du stock",
                    "Votre bénéfice augmente",
                    "Votre stock augmente",
                ],
                "correct_index": 1,
                "explanation": "Mélanger dépenses personnelles et caisse sans suivi fausse vos chiffres et fragilise la boutique.",
            },
            {
                "question_id": "ex_m5_05",
                "module_id": "m5_rentabilite_tresorerie",
                "prompt": "Une boutique a fait du bénéfice ce mois-ci, mais a très peu d'argent en caisse. Quelle raison est la plus probable ?",
                "options": [
                    "Beaucoup de ventes sont encore en crédit chez les clients ou l'argent a servi à acheter un gros stock",
                    "C'est impossible",
                    "Le loyer était à 0",
                    "Les prix d'achat étaient à 0",
                ],
                "correct_index": 0,
                "explanation": "Le bénéfice peut être bon tandis que le cash est bloqué en crédits clients ou en stock neuf.",
            },
            {
                "question_id": "ex_m5_06",
                "module_id": "m5_rentabilite_tresorerie",
                "prompt": "Que faut-il vendre au minimum chaque mois pour que votre boutique ne perde pas d'argent ?",
                "options": [
                    "Assez pour que la marge sur vos ventes couvre toutes vos charges fixes (loyer, électricité, salaires…)",
                    "Un seul produit par jour",
                    "Exactement le montant du fond de caisse",
                    "Moins que le loyer",
                ],
                "correct_index": 0,
                "explanation": "Tant que la marge ne couvre pas les charges fixes, la boutique perd de l'argent ; au-delà, elle dégage du bénéfice.",
            },
            {
                "question_id": "ex_m5_07",
                "module_id": "m5_rentabilite_tresorerie",
                "prompt": "Vos charges mensuelles sont de 300 000 FCFA. En moyenne, sur chaque 1 000 FCFA vendus, il vous reste 250 FCFA de marge (un quart). Combien devez-vous vendre pour couvrir vos 300 000 FCFA de charges ?",
                "options": ["600 000 FCFA", "900 000 FCFA", "1 200 000 FCFA", "1 500 000 FCFA"],
                "correct_index": 2,
                "explanation": "Un quart de 1 200 000 FCFA = 300 000 FCFA de marge, juste de quoi payer vos charges.",
            },
            {
                "question_id": "ex_m5_08",
                "module_id": "m5_rentabilite_tresorerie",
                "prompt": "Pourquoi les banques et microfinances apprécient-elles une boutique qui tient bien ses comptes sur Stockman ?",
                "options": [
                    "Parce qu'elles voient des preuves réelles et claires des ventes, des marges, du stock et de la trésorerie",
                    "Parce que cela supprime les intérêts",
                    "Parce qu'elles n'ont plus besoin de connaître le gérant",
                    "Uniquement pour le logo",
                ],
                "correct_index": 0,
                "explanation": "Des chiffres clairs et réguliers prouvent votre sérieux et facilitent l'accès au financement.",
            },
            {
                "question_id": "ex_m5_09",
                "module_id": "m5_rentabilite_tresorerie",
                "prompt": "Dans Stockman, quel effet a une sortie enregistrée comme « Achat de marchandise » ?",
                "options": [
                    "Elle réduit votre argent disponible (cash), mais n'est pas retirée une deuxième fois du bénéfice",
                    "Elle augmente votre argent disponible",
                    "Elle efface votre solde de départ",
                    "Elle disparaît de la Compta",
                ],
                "correct_index": 0,
                "explanation": "Le cash sort aujourd'hui, mais le coût impacte le bénéfice au moment où chaque article est vendu.",
            },
            {
                "question_id": "ex_m5_10",
                "module_id": "m5_rentabilite_tresorerie",
                "prompt": "À quel rythme est-il conseillé de regarder sa trésorerie et son bénéfice ?",
                "options": [
                    "Une fois tous les 2 ans",
                    "Chaque semaine pour l'argent disponible et chaque mois pour le bilan complet",
                    "Uniquement en cas de problème grave",
                    "Jamais",
                ],
                "correct_index": 1,
                "explanation": "Un suivi hebdomadaire du cash et un bilan mensuel permettent de réagir tôt.",
            },
            {
                "question_id": "ex_m5_11",
                "module_id": "m5_rentabilite_tresorerie",
                "prompt": "Pourquoi vaut-il mieux vous verser un salaire fixe mensuel plutôt que de piocher au hasard dans la caisse ?",
                "options": [
                    "Pour protéger l'argent du stock et savoir si la boutique reste rentable après vous avoir payé",
                    "Pour payer plus cher les fournisseurs",
                    "Pour empêcher de vendre",
                    "Cela ne change rien",
                ],
                "correct_index": 0,
                "explanation": "Un salaire fixe discipline les retraits personnels et protège votre fonds de roulement.",
            },
            {
                "question_id": "ex_m5_12",
                "module_id": "m5_rentabilite_tresorerie",
                "prompt": "Si votre argent disponible estimé dans Stockman est très différent de ce que vous avez vraiment (caisse + Mobile Money + banque), que faire ?",
                "options": [
                    "Ignorer complètement",
                    "Chercher les dépenses non notées, retraits personnels ou erreurs de mode de paiement, puis régulariser",
                    "Doubler les prix de vente",
                    "Supprimer toutes les ventes",
                ],
                "correct_index": 1,
                "explanation": "Un gros écart vient presque toujours d'une sortie d'argent oubliée ou d'un paiement saisi dans la mauvaise catégorie.",
            },
        ],
    },
    LEVEL2_TRACK,
    LEVEL3_TRACK,
]


def get_track(track_id: str) -> Dict[str, Any] | None:
    for track in ACADEMY_TRACKS:
        if track["track_id"] == track_id:
            return track
    return None


def find_module(module_id: str) -> tuple[Dict[str, Any] | None, Dict[str, Any] | None]:
    for track in ACADEMY_TRACKS:
        for mod in track["modules"]:
            if mod["module_id"] == module_id:
                return track, mod
    return None, None


def find_lesson(lesson_id: str) -> tuple[Dict[str, Any] | None, Dict[str, Any] | None, Dict[str, Any] | None]:
    for track in ACADEMY_TRACKS:
        for mod in track["modules"]:
            for lesson in mod["lessons"]:
                if lesson["lesson_id"] == lesson_id:
                    return track, mod, lesson
    return None, None, None
