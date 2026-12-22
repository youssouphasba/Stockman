"""Produits de démonstration de l'aperçu privé du Studio Stockman.

Règle validée par Youssoupha : l'aperçu utilise d'abord les vrais produits du
commerçant. S'il y en a moins de huit visibles, le complément est fictif,
adapté au métier du modèle ou au type de commerce, clairement signalé comme
démonstration et jamais commandable ni publié. Ces produits n'existent que
dans la réponse de l'aperçu privé : rien n'est écrit en base.
"""

from typing import Any, Dict, Iterable, List, Mapping, Optional

from constants.sectors import normalize_sector

# Seuil clair : huit produits visibles suffisent pour juger hero, signatures,
# carte/catalogue, catégories et grille sans inventer de contenu.
STUDIO_PREVIEW_MIN_REAL_PRODUCTS = 8

# Nom, catégorie, prix de démonstration en euros (converti seulement pour
# l'affichage XOF/XAF). Le badge « Démonstration » signale ces produits.
DEMO_SETS: Dict[str, List[tuple]] = {
    "restaurant": [
        ("Burger signature", "Burgers", 14.90), ("Poulet grillé", "Grillades", 16.50),
        ("Salade fraîche", "Entrées", 9.90), ("Frites maison", "Accompagnements", 5.50),
        ("Pâtes crémeuses", "Plats", 13.90), ("Poisson du jour", "Plats", 18.90),
        ("Tiramisu", "Desserts", 7.90), ("Café gourmand", "Boissons", 4.50),
        ("Brochettes marinées", "Grillades", 15.90), ("Riz parfumé", "Accompagnements", 6.90),
        ("Soupe du moment", "Entrées", 8.90), ("Gâteau au chocolat", "Desserts", 8.50),
    ],
    "fast_food": [
        ("Burger classique", "Burgers", 9.90), ("Tacos poulet", "Tacos", 10.90),
        ("Pizza fromage", "Pizzas", 11.90), ("Sandwich grillé", "Sandwichs", 7.90),
        ("Frites", "Accompagnements", 3.90), ("Nuggets", "Snacks", 6.90),
        ("Milkshake", "Boissons", 5.90), ("Soda", "Boissons", 2.50),
    ],
    "electronique": [
        ("Smartphone", "Téléphones", 299.00), ("Casque audio", "Audio", 79.90),
        ("Écouteurs sans fil", "Audio", 49.90), ("Montre connectée", "Objets connectés", 129.00),
        ("Enceinte portable", "Audio", 59.90), ("Tablette", "Informatique", 249.00),
        ("Ordinateur portable", "Informatique", 649.00), ("Appareil photo", "Photo", 399.00),
        ("Console de jeu", "Gaming", 449.00), ("Clavier sans fil", "Informatique", 39.90),
        ("Drone caméra", "Photo", 349.00), ("Téléviseur connecté", "Image et son", 499.00),
    ],
    "epicerie": [
        ("Panier de légumes", "Frais", 9.90), ("Pain de campagne", "Boulangerie", 2.40),
        ("Fromage affiné", "Frais", 6.90), ("Café en grains", "Boissons", 8.90),
        ("Pastèque", "Fruits", 4.90), ("Huile d'olive", "Épicerie fine", 9.90),
        ("Fruits de saison", "Fruits", 7.90), ("Œufs fermiers", "Frais", 3.90),
        ("Lait frais", "Frais", 1.50), ("Pâtes artisanales", "Alimentation", 2.90),
        ("Riz premium", "Alimentation", 4.90), ("Épices du marché", "Épicerie fine", 5.90),
    ],
    "supermarche": [
        ("Panier de légumes", "Frais", 9.90), ("Pain", "Boulangerie", 1.40),
        ("Fromage", "Frais", 4.90), ("Jus de fruits", "Boissons", 2.90),
        ("Riz", "Épicerie", 4.90), ("Yaourts", "Frais", 3.50),
        ("Café", "Boissons", 6.90), ("Chocolat", "Douceurs", 2.90),
    ],
    "vetements": [
        ("Robe longue", "Robes", 59.90), ("Jean slim", "Bas", 54.90),
        ("Veste en cuir", "Vestes", 129.00), ("T-shirt essentiel", "Hauts", 19.90),
        ("Hoodie", "Hauts", 49.90), ("Sneakers", "Chaussures", 89.90),
        ("Sac bandoulière", "Accessoires", 44.90), ("Casquette", "Accessoires", 24.90),
        ("Sweat à col rond", "Hauts", 39.90), ("Bomber", "Vestes", 79.90),
        ("Poncho tricoté", "Hauts", 64.90), ("Baskets montantes", "Chaussures", 109.00),
    ],
    "cosmetiques": [
        ("Crème hydratante", "Visage", 18.90), ("Huile corporelle", "Corps", 14.90),
        ("Shampooing", "Cheveux", 9.90), ("Masque capillaire", "Cheveux", 12.90),
        ("Savon doux", "Corps", 6.90), ("Sérum", "Visage", 24.90),
        ("Savon au karité", "Savonnerie", 7.90), ("Coffret cadeau", "Savonnerie · Coffrets", 24.90),
    ],
    "boulangerie": [
        ("Baguette", "Pains", 1.40), ("Croissant", "Viennoiseries", 1.60),
        ("Pain au chocolat", "Viennoiseries", 1.80), ("Gâteau du jour", "Pâtisseries", 24.00),
        ("Tarte aux fruits", "Pâtisseries", 18.00), ("Brioche", "Viennoiseries", 6.90),
        ("Sandwich", "Salé", 5.90), ("Café", "Boissons", 2.50),
    ],
    "pharmacie": [
        ("Vitamine C", "Compléments", 9.90), ("Crème apaisante", "Soin", 12.90),
        ("Thermomètre", "Santé", 14.90), ("Pansements", "Premiers soins", 5.90),
        ("Gel désinfectant", "Hygiène", 4.90), ("Huile essentielle", "Bien-être", 11.90),
        ("Brosse à dents", "Hygiène", 3.90), ("Tisane", "Bien-être", 6.90),
    ],
    "quincaillerie": [
        ("Perceuse", "Outillage", 79.90), ("Marteau", "Outillage", 14.90),
        ("Peinture blanche", "Peinture", 24.90), ("Vis et chevilles", "Fixation", 7.90),
        ("Niveau", "Mesure", 16.90), ("Ruban adhésif", "Consommables", 5.90),
        ("Gants de travail", "Protection", 9.90), ("Ampoule LED", "Électricité", 6.90),
    ],
    "papeterie": [
        ("Cahier", "Papier", 4.90), ("Stylos", "Écriture", 6.90),
        ("Classeur", "Classement", 8.90), ("Feuilles A4", "Papier", 7.90),
        ("Trousse", "Écriture", 9.90), ("Surligneurs", "Écriture", 5.90),
        ("Cartes de visite", "Imprimerie", 29.90), ("Flyers", "Imprimerie", 49.90),
    ],
    "automobile": [
        ("Huile moteur", "Entretien", 34.90), ("Filtre à air", "Pièces", 18.90),
        ("Batterie", "Électricité", 89.90), ("Essuie-glaces", "Visibilité", 19.90),
        ("Pneu", "Pneus", 79.90), ("Ampoule phare", "Électricité", 12.90),
        ("Liquide de refroidissement", "Entretien", 14.90), ("Kit de nettoyage", "Accessoires", 24.90),
    ],
    "boissons": [
        ("Jus de bissap", "Jus", 3.90), ("Jus de gingembre", "Jus", 3.90),
        ("Jus de mangue", "Jus", 4.50), ("Smoothie", "Smoothies", 5.90),
        ("Eau minérale", "Eaux", 1.20), ("Thé glacé", "Boissons fraîches", 2.90),
        ("Café", "Boissons chaudes", 2.50), ("Chocolat chaud", "Boissons chaudes", 3.50),
    ],
    "traiteur": [
        ("Plateau de bouchées", "Apéritif", 39.00), ("Plat en sauce", "Plats", 18.90),
        ("Grillades assorties", "Grillades", 24.90), ("Salade composée", "Entrées", 9.90),
        ("Dessert assorti", "Desserts", 12.90), ("Jus frais", "Boissons", 4.50),
        ("Menu événement", "Menus", 29.90), ("Accompagnement", "Accompagnements", 6.90),
    ],
    "grossiste": [
        ("Carton de boissons", "Boissons", 24.90), ("Sac de riz", "Alimentation", 39.90),
        ("Lot de conserves", "Alimentation", 29.90), ("Pack d'hygiène", "Hygiène", 19.90),
        ("Carton de biscuits", "Douceurs", 21.90), ("Lot de papeterie", "Fournitures", 17.90),
        ("Pack de nettoyage", "Entretien", 22.90), ("Lot d'accessoires", "Divers", 15.90),
    ],
    "couture": [
        ("Robe sur mesure", "Confection", 89.00), ("Chemise", "Confection", 49.00),
        ("Pantalon", "Confection", 54.00), ("Tissu wax", "Tissus", 14.90),
        ("Retouche", "Services", 12.00), ("Ensemble", "Confection", 79.00),
        ("Foulard", "Accessoires", 19.90), ("Sac en tissu", "Accessoires", 29.90),
    ],
    "savonnerie": [
        ("Savon naturel", "Savons", 6.90), ("Savon au karité", "Savons", 7.90),
        ("Huile corporelle", "Soins", 14.90), ("Beurre de karité", "Soins", 12.90),
        ("Coffret cadeau", "Coffrets", 24.90), ("Gommage", "Soins", 11.90),
        ("Baume", "Soins", 8.90), ("Shampooing solide", "Cheveux", 9.90),
    ],
    "menuiserie": [
        ("Table en bois", "Tables", 299.00), ("Chaise", "Assises", 89.00),
        ("Étagère", "Rangement", 129.00), ("Armoire", "Rangement", 499.00),
        ("Bureau", "Bureaux", 249.00), ("Tabouret", "Assises", 59.00),
        ("Planche à découper", "Accessoires", 24.90), ("Cadre en bois", "Décoration", 39.90),
    ],
    "imprimerie": [
        ("Cartes de visite", "Cartes", 29.90), ("Flyers", "Flyers", 49.90),
        ("Affiche", "Affiches", 19.90), ("Banderole", "Grand format", 79.90),
        ("Autocollants", "Stickers", 24.90), ("Brochures", "Brochures", 89.90),
        ("T-shirt imprimé", "Textile", 19.90), ("Tampon", "Tampons", 34.90),
    ],
    "forge": [
        ("Portail métallique", "Portails", 899.00), ("Grille de fenêtre", "Grilles", 249.00),
        ("Rampe d'escalier", "Escaliers", 399.00), ("Table métal et bois", "Mobilier", 349.00),
        ("Support sur mesure", "Sur mesure", 129.00), ("Porte métallique", "Portes", 549.00),
        ("Clôture", "Extérieur", 199.00), ("Réparation soudure", "Services", 59.00),
    ],
    "artisanat": [
        ("Sac artisanal", "Maroquinerie", 59.90), ("Table en bois", "Menuiserie", 299.00),
        ("Portail métallique", "Forge", 899.00), ("Jus de bissap", "Boissons artisanales", 3.90),
        ("Bijou fait main", "Bijoux", 34.90), ("Panier tressé", "Décoration", 29.90),
        ("Sculpture", "Décoration", 79.90), ("Coffret cadeau", "Coffrets", 44.90),
    ],
    "bambinerie": [
        ("Combinaison bébé", "Naissance · 0-3 mois", 24.90), ("Ensemble enfant", "Vêtements · 2-4 ans", 29.90),
        ("Peluche douce", "Cadeaux de naissance", 19.90), ("Circuit train en bois", "Éveil", 39.90),
        ("Briques de construction", "Éveil", 24.90), ("Body naissance", "Naissance · 0-3 mois", 12.90),
        ("Doudou", "Cadeaux de naissance", 14.90), ("Tapis d'éveil", "Éveil", 39.90),
        ("Pyjama bébé", "Vêtements · 3-6 mois", 16.90), ("Gigoteuse", "Sommeil", 34.90),
        ("Livre illustré", "Enfants · Lecture", 12.90), ("Sac à dos enfant", "Enfants · École", 24.90),
    ],
    "enfants": [
        ("Puzzle en bois", "Jouets · 3 ans et plus", 18.90), ("Voiture miniature", "Jouets", 9.90),
        ("Livre illustré", "Lecture", 12.90), ("Sac à dos enfant", "École", 24.90),
        ("Jeu de construction", "Éveil", 29.90), ("Peluche", "Cadeaux", 19.90),
        ("Kit créatif", "Créativité", 16.90), ("Ballon", "Plein air", 14.90),
    ],
    "sport": [
        ("Chaussures de course", "Course", 79.90), ("Tapis de yoga", "Fitness", 29.90),
        ("Haltères", "Musculation", 39.90), ("Ballon de football", "Sports collectifs", 24.90),
        ("Sac de sport", "Accessoires", 34.90), ("Gourde isotherme", "Accessoires", 16.90),
        ("Veste de pluie", "Plein air", 59.90), ("Corde à sauter", "Fitness", 12.90),
    ],
    "bijouterie": [
        ("Collier pendentif", "Colliers", 89.00), ("Bracelet fin", "Bracelets", 59.00),
        ("Boucles d'oreilles", "Boucles", 49.00), ("Bague", "Bagues", 79.00),
        ("Montre", "Montres", 129.00), ("Coffret cadeau", "Cadeaux", 99.00),
        ("Chaîne", "Colliers", 69.00), ("Bracelet personnalisable", "Personnalisation", 74.00),
    ],
    "fleuriste": [
        ("Bouquet du jour", "Bouquets", 34.90), ("Roses", "Fleurs fraîches", 29.90),
        ("Plante d'intérieur", "Plantes", 24.90), ("Composition mariage", "Événements", 79.90),
        ("Fleurs séchées", "Décoration", 19.90), ("Vase", "Accessoires", 16.90),
        ("Couronne florale", "Événements", 44.90), ("Abonnement fleurs", "Abonnements", 39.90),
    ],
    "boucherie": [
        ("Bœuf à griller", "Bœuf", 18.90), ("Poulet fermier", "Volaille", 12.90),
        ("Agneau", "Agneau", 21.90), ("Brochettes marinées", "Préparations", 14.90),
        ("Poisson du jour", "Poissonnerie", 16.90), ("Crevettes", "Fruits de mer", 19.90),
        ("Merguez", "Préparations", 11.90), ("Plateau barbecue", "Plateaux", 34.90),
    ],
    "cafe": [
        ("Café en grains", "Cafés", 14.90), ("Espresso", "Boissons", 2.50),
        ("Cappuccino", "Boissons", 4.50), ("Thé en vrac", "Thés", 9.90),
        ("Croissant", "Douceurs", 1.60), ("Gâteau du jour", "Douceurs", 5.90),
        ("Tasse artisanale", "Accessoires", 12.90), ("Abonnement café", "Abonnements", 24.90),
    ],
    "librairie": [
        ("Roman nouveauté", "Livres", 19.90), ("Bande dessinée", "Bandes dessinées", 14.90),
        ("Carnet", "Papeterie", 9.90), ("Stylo", "Écriture", 6.90),
        ("Livre jeunesse", "Jeunesse", 12.90), ("Agenda", "Papeterie", 16.90),
        ("Marque-page", "Accessoires", 4.90), ("Coffret lecture", "Cadeaux", 34.90),
    ],
    "animalerie": [
        ("Croquettes chien", "Chien", 34.90), ("Alimentation chat", "Chat", 24.90),
        ("Laisse", "Accessoires", 14.90), ("Jouet pour chien", "Jouets", 9.90),
        ("Litière", "Chat", 12.90), ("Aquarium", "Poissons", 79.90),
        ("Graines oiseaux", "Oiseaux", 8.90), ("Panier animal", "Confort", 29.90),
    ],
    "autre": [
        ("Produit signature", "Sélection", 24.90), ("Produit essentiel", "Sélection", 14.90),
        ("Accessoire", "Accessoires", 9.90), ("Coffret", "Coffrets", 39.90),
        ("Nouveauté", "Nouveautés", 19.90), ("Classique", "Sélection", 16.90),
        ("Édition limitée", "Nouveautés", 29.90), ("Petit prix", "Sélection", 7.90),
    ],
}


# Catégorie Studio -> jeu de démonstration. Les catégories suivent les
# secteurs regroupés de l'inscription (14 types, hors « autre ») : le métier
# du modèle choisi prime toujours sur le type du compte.
MODEL_CATEGORY_DEMO_SECTORS: Dict[str, str] = {
    "epicerie": "epicerie", "pharmacie": "pharmacie", "vetements": "vetements",
    "bambinerie": "bambinerie", "cosmetiques": "cosmetiques",
    "electronique": "electronique", "quincaillerie": "quincaillerie",
    "automobile": "automobile", "papeterie": "papeterie", "artisanat": "artisanat",
    "restaurant": "restaurant", "fast_food": "fast_food",
    "boulangerie": "boulangerie", "traiteur": "traiteur",
}

# Anciens secteurs et anciennes catégories Studio : ils retombent sur le
# groupe actuel, sans casser les comptes existants.
LEGACY_SECTOR_GROUPS: Dict[str, str] = {
    "supermarche": "epicerie", "couture": "vetements", "mode": "vetements",
    "savonnerie": "cosmetiques", "cosmetique": "cosmetiques",
    "imprimerie": "papeterie", "menuiserie": "artisanat", "forge": "artisanat",
    "boissons": "artisanat", "enfants": "bambinerie", "enfants_jouets": "bambinerie",
    "auto": "automobile",
}


def preview_sector(business_type: Any, model_category: Optional[str] = None) -> str:
    """Métier du modèle premium d'abord, sinon type de commerce du compte."""
    category = str(model_category or "")
    sector = MODEL_CATEGORY_DEMO_SECTORS.get(category) or LEGACY_SECTOR_GROUPS.get(category)
    if sector:
        return sector
    normalized = normalize_sector(str(business_type or ""))
    return LEGACY_SECTOR_GROUPS.get(normalized, normalized)


def _demo_price(eur_price: float, currency: str) -> float:
    if currency in ("XOF", "XAF"):
        return float(round(eur_price * 650 / 50) * 50)
    return float(eur_price)


def demo_products(sector: str, currency: str, count: int) -> List[Dict[str, Any]]:
    items = DEMO_SETS.get(sector) or DEMO_SETS["autre"]
    result = []
    for index in range(max(0, count)):
        name, category, price = items[index % len(items)]
        if index >= len(items):
            name = f"{name} · sélection"
        result.append({
            "product_id": f"studio-demo-{sector}-{index + 1}",
            "name": name,
            "selling_price": _demo_price(price, currency),
            "compare_at_price": None,
            # Aucun faux stock : quantité nulle, indisponible, non commandable.
            "quantity": 0,
            "available": False,
            "orderable": False,
            "is_demo": True,
            "demo_price": True,
            "demo_stock": True,
            "unit": "piece",
            "description": "Produit de démonstration : votre vraie description s'affichera ici.",
            "image": None,
            "category": category,
            "reviews": {"count": 0, "average": None},
            "sales_count": 0,
        })
    return result


def supplement_preview_products(
    real_products: Iterable[Mapping[str, Any]],
    *,
    business_type: Any = None,
    model_category: Optional[str] = None,
    currency: str = "EUR",
) -> Dict[str, Any]:
    """Vrais produits d'abord ; complément fictif seulement sous le seuil."""
    real = [dict(product) for product in real_products]
    sector = preview_sector(business_type, model_category)
    # Aperçu plein comme un vrai site : douze produits au total sous le seuil.
    missing = max(0, 12 - len(real)) if len(real) < STUDIO_PREVIEW_MIN_REAL_PRODUCTS else 0
    demo = demo_products(sector, (currency or "EUR").upper(), missing)
    return {
        "products": real + demo,
        "demo_products": {
            "threshold": STUDIO_PREVIEW_MIN_REAL_PRODUCTS,
            "real_count": len(real),
            "demo_count": len(demo),
            "sector": sector,
            "source": "real_only" if not demo else "real_plus_demo" if real else "demo_only",
            "message": (
                "Aperçu avec vos vrais produits."
                if not demo else
"Produits de démonstration : ni publiés ni commandables."
            ),
        },
    }


# Photos de démonstration par métier (Unsplash), uniquement dans l'aperçu
# privé quand le commerçant n'a pas encore ses photos. Jamais publiées.
def _unsplash(photo_id: str, width: int = 1200) -> str:
    # Photos Unsplash servies par leur CDN stable, uniquement dans
    # l'aperçu privé de démonstration.
    return f"https://images.unsplash.com/photo-{photo_id}?auto=format&fit=crop&w={width}&q=80"


DEMO_IMAGES: Dict[str, List[str]] = {
    "restaurant": ["1517248135467-4c7edcad34c4", "1546833999-b9f581a1996d", "1568901346375-23c9450c58cd", "1512621776951-a57141f2eefd", "1473093295043-cdd812d0e601", "1555939594-58d7cb561ad1", "1551024506-0bccd828d307", "1414235077428-338989a2e8c0"],
    "fast_food": ["1568901346375-23c9450c58cd", "1565299624946-b28f40a0ae38", "1504674900247-0877df9cc836"],
    "electronique": ["1511707171634-5f897ff02aa9", "1505740420928-5e560c06d30e", "1546868871-7041f2a55e12", "1608043152269-423dbba4e7e1", "1544244015-0df4b3ffc6b0", "1526170375885-4d8ecf77b99f", "1496181133206-80ce9b88a853", "1473968512647-3e447244af8f"],
    "epicerie": ["1542838132-92c53300491e", "1610348725531-843dff563e2c", "1540420773420-3366772f4999", "1610832958506-aa56368176cf", "1509440159596-0249088772ff", "1596040033229-a9821ebd058d", "1486297678162-eb2a19b0a32d", "1474979266404-7eaacbcd87c5"],
    "vetements": ["1445205170230-053b83016050", "1441986300917-64674bd600d8", "1595777457583-95e059d581b8", "1551028719-00167b16eac5", "1542272604-787c3835535d", "1549298916-b41d501d3772", "1521572163474-6864f9cf17ab", "1576871337622-98d48d1cf531"],
    "bambinerie": ["1604467794349-0b74285de7e7", "1559454403-b8fb88521f11", "1515488042361-ee00e0ddd4e4", "1522771930-78848d9293e8", "1596461404969-9ae70f2830c1", "1519238263530-99bdd11df2ea", "1587654780291-39c9404d746b", "1519689680058-324335c77eba"],
    "cosmetiques": ["1596462502278-27bfdc403348", "1556228720-195a672e8a03", "1571781926291-c477ebfd024b"],
    "pharmacie": ["1576091160399-112ba8d25d1d", "1556228720-195a672e8a03", "1585435557343-3b092031a831", "1628771065518-0d82f1938462", "1587854692152-cbe660dbde88", "1631549916768-4119b2e5f926", "1471864190281-a93a3070b6de", "1584362917165-526a968579e8"],
    "quincaillerie": ["1504148455328-c376907d081c", "1530124566582-a618bc2615dc"],
    "automobile": ["1486262715619-67b85e0b08d3", "1487754180451-c456f719a1fc"],
    "papeterie": ["1456735190827-d1262f71b8a3"],
    "artisanat": ["1452860606245-08befc0ff44b", "1504148455328-c376907d081c"],
    "boulangerie": ["1509440159596-0249088772ff", "1555507036-ab1f4038808a"],
    "traiteur": ["1555244162-803834f70033", "1414235077428-338989a2e8c0", "1517248135467-4c7edcad34c4"],
}
DEMO_IMAGES["autre"] = DEMO_IMAGES["epicerie"]

# Photo cohérente avec le produit de démonstration, par nom exact.
DEMO_PRODUCT_IMAGES: Dict[str, Dict[str, str]] = {
    "restaurant": {
        "Burger signature": "1568901346375-23c9450c58cd",
        "Poulet grillé": "1555939594-58d7cb561ad1",
        "Brochettes marinées": "1555939594-58d7cb561ad1",
        "Salade fraîche": "1512621776951-a57141f2eefd",
        "Pâtes crémeuses": "1473093295043-cdd812d0e601",
        "Poisson du jour": "1546833999-b9f581a1996d",
        "Tiramisu": "1551024506-0bccd828d307",
        "Gâteau au chocolat": "1551024506-0bccd828d307",
        "Frites maison": "1504674900247-0877df9cc836",
        "Riz parfumé": "1504674900247-0877df9cc836",
        "Soupe du moment": "1512621776951-a57141f2eefd",
        "Café gourmand": "1551024506-0bccd828d307",
    },
    "fast_food": {
        "Burger classique": "1568901346375-23c9450c58cd",
        "Pizza fromage": "1565299624946-b28f40a0ae38",
    },
    "pharmacie": {
        "Vitamine C": "1471864190281-a93a3070b6de",
        "Crème apaisante": "1556228720-195a672e8a03",
        "Thermomètre": "1585435557343-3b092031a831",
        "Pansements": "1631549916768-4119b2e5f926",
        "Gel désinfectant": "1584362917165-526a968579e8",
        "Huile essentielle": "1556228720-195a672e8a03",
        "Brosse à dents": "1628771065518-0d82f1938462",
        "Tisane": "1587854692152-cbe660dbde88",
    },
    "electronique": {
        "Smartphone": "1511707171634-5f897ff02aa9", "Casque audio": "1505740420928-5e560c06d30e",
        "Écouteurs sans fil": "1590658268037-6bf12165a8df", "Montre connectée": "1546868871-7041f2a55e12",
        "Enceinte portable": "1608043152269-423dbba4e7e1", "Tablette": "1544244015-0df4b3ffc6b0",
        "Ordinateur portable": "1496181133206-80ce9b88a853", "Appareil photo": "1526170375885-4d8ecf77b99f",
        "Console de jeu": "1606813907291-d86efa9b94db", "Clavier sans fil": "1587829741301-dc798b83add3",
        "Drone caméra": "1473968512647-3e447244af8f", "Téléviseur connecté": "1593359677879-a4bb92f829d1",
    },
    "epicerie": {
        "Panier de légumes": "1610348725531-843dff563e2c", "Pain de campagne": "1509440159596-0249088772ff",
        "Fromage affiné": "1486297678162-eb2a19b0a32d", "Café en grains": "1447933601403-0c6688de566e",
        "Pastèque": "1587049352846-4a222e784d38", "Huile d'olive": "1474979266404-7eaacbcd87c5",
        "Fruits de saison": "1610832958506-aa56368176cf", "Œufs fermiers": "1582722872445-44dc5f7e3c8f",
        "Lait frais": "1550583724-b2692b85b150", "Pâtes artisanales": "1621996346565-e3dbc646d9a9",
        "Riz premium": "1586201375761-83865001e31c", "Épices du marché": "1596040033229-a9821ebd058d",
    },
    "vetements": {
        "Robe longue": "1595777457583-95e059d581b8", "Jean slim": "1542272604-787c3835535d",
        "Veste en cuir": "1551028719-00167b16eac5", "T-shirt essentiel": "1521572163474-6864f9cf17ab",
        "Hoodie": "1556821840-3a63f95609a7", "Sneakers": "1549298916-b41d501d3772",
        "Sac bandoulière": "1548036328-c9fa89d128fa", "Casquette": "1521369909029-2afed882baee",
        "Sweat à col rond": "1620799140408-edc6dcb6d633", "Bomber": "1591047139829-d91aecb6caea",
        "Poncho tricoté": "1434389677669-e08b4cac3105", "Baskets montantes": "1620138546344-7b2c38516edf",
    },
    "bambinerie": {
        "Combinaison bébé": "1522771930-78848d9293e8", "Ensemble enfant": "1519238263530-99bdd11df2ea",
        "Peluche douce": "1559454403-b8fb88521f11", "Circuit train en bois": "1596461404969-9ae70f2830c1",
        "Briques de construction": "1587654780291-39c9404d746b", "Body naissance": "1604467794349-0b74285de7e7",
        "Doudou": "1559454403-b8fb88521f11", "Tapis d'éveil": "1515488042361-ee00e0ddd4e4",
        "Pyjama bébé": "1604467794349-0b74285de7e7", "Gigoteuse": "1522771930-78848d9293e8",
        "Livre illustré": "1515488042361-ee00e0ddd4e4", "Sac à dos enfant": "1503919545889-aef636e10ad4",
    },
}


DEMO_HERO_TEXT: Dict[str, tuple] = {
    "restaurant": ("Bienvenue à table", "Nos plats du moment, préparés avec soin."),
    "fast_food": ("Commandez, c'est prêt", "Vos favoris, chauds et rapides."),
    "electronique": ("La tech qui vous simplifie la vie", "Téléphones, audio et accessoires sélectionnés."),
    "epicerie": ("Le marché près de chez vous", "Frais, essentiel et prix justes, tous les jours."),
    "vetements": ("La nouvelle collection", "Des pièces à porter tous les jours."),
    "bambinerie": ("Tout pour bébé et les enfants", "Naissance, éveil et cadeaux, en douceur."),
    "cosmetiques": ("Prenez soin de vous", "Soins et beauté, choisis avec soin."),
    "pharmacie": ("Votre santé au quotidien", "Soins, hygiène et bien-être."),
    "quincaillerie": ("Tout pour vos travaux", "Outillage et matériaux, prêts à partir."),
    "automobile": ("Votre auto entre de bonnes mains", "Pièces et entretien, sans attente."),
    "papeterie": ("Prêt pour la rentrée et le bureau", "Papier, écriture et impression."),
    "artisanat": ("Fait main, fait pour durer", "Des pièces uniques, créées dans l'atelier."),
    "boulangerie": ("Le pain chaud du matin", "Fournées fraîches et douceurs du jour."),
    "traiteur": ("Vos événements, notre cuisine", "Plateaux, menus et plats à partager."),
}
DEMO_HERO_TEXT["autre"] = ("Bienvenue dans notre boutique", "Découvrez notre sélection.")


# Textes de démonstration par métier : l'aperçu parle le langage du commerce
# (garantie tech, fraîcheur du marché, tailles, âges), pas un texte générique.
DEMO_MARQUEE: Dict[str, List[str]] = {
    "electronique": ["Garantie incluse", "Retrait en boutique", "Paiement en plusieurs fois", "Nouveautés chaque semaine"],
    "epicerie": ["Frais du marché", "Retrait en boutique", "Livraison de proximité", "Prix justes tous les jours"],
    "vetements": ["Nouvelle collection", "Échange de taille", "Retrait en boutique", "Soldes en cours"],
    "bambinerie": ["Naissance et éveil", "Cadeaux de naissance", "Échange facile", "Retrait en boutique"],
}
DEMO_FEATURES: Dict[str, List[tuple]] = {
    "electronique": [("Garantie et SAV", "Vos appareils suivis après l'achat, en boutique."),
                     ("Retrait rapide", "Commandez en ligne, retirez le jour même."),
                     ("Conseil d'expert", "On vous aide à choisir selon votre usage.")],
    "epicerie": [("Frais chaque matin", "Fruits, légumes et pain du jour."),
                 ("Retrait ou livraison", "Vos courses prêtes quand vous arrivez."),
                 ("Produits du coin", "Une sélection de producteurs proches.")],
    "vetements": [("Échange de taille", "La taille ne va pas ? Échangez-la en boutique."),
                  ("Retrait en boutique", "Commandez en ligne, essayez sur place."),
                  ("Nouvelles pièces", "La collection se renouvelle chaque saison.")],
    "bambinerie": [("Choisi pour les petits", "Matières douces et sûres, dès la naissance."),
                   ("Liste de naissance", "Préparez vos cadeaux en toute simplicité."),
                   ("Échange facile", "La taille grandit vite : échangez sans souci.")],
}
DEMO_FAQ: Dict[str, List[tuple]] = {
    "electronique": [("La garantie est-elle incluse ?", "Oui, la durée réelle de garantie s'affichera ici. (Démonstration)"),
                     ("Puis-je retirer en boutique ?", "Oui, dès que votre commande est prête. (Démonstration)")],
    "epicerie": [("Les produits frais sont-ils du jour ?", "Oui, l'arrivage réel s'affichera ici. (Démonstration)"),
                 ("Livrez-vous à domicile ?", "Selon la zone réelle de la boutique. (Démonstration)")],
    "vetements": [("Puis-je échanger la taille ?", "Oui, selon les conditions réelles de la boutique. (Démonstration)"),
                  ("Comment choisir ma taille ?", "Le guide des tailles réel s'affichera ici. (Démonstration)")],
    "bambinerie": [("À partir de quel âge ?", "L'âge conseillé réel s'affichera sur chaque produit. (Démonstration)"),
                   ("Puis-je faire une liste de naissance ?", "Oui, vos proches pourront réserver vos cadeaux. (Démonstration)")],
}
DEMO_HEADINGS: Dict[str, Dict[str, str]] = {
    "electronique": {"category-list": "Nos univers", "featured-collection": "Les incontournables",
                     "product-grid": "Le catalogue tech", "image-gallery": "La boutique en images",
                     "features": "Garantie, retrait, conseil", "faq": "Questions fréquentes",
                     "testimonials": "Ils ont acheté ici", "contact": "Nous trouver"},
    "epicerie": {"category-list": "Nos rayons", "featured-collection": "Le marché du jour",
                 "product-grid": "Tout le marché", "image-gallery": "L'étal en images",
                 "features": "Frais, proche, juste", "faq": "Questions fréquentes",
                 "testimonials": "Nos clients du quartier", "contact": "Nous trouver"},
    "vetements": {"category-list": "Shopper par style", "featured-collection": "Les pièces du moment",
                  "product-grid": "La collection", "image-gallery": "Lookbook",
                  "features": "Essayage, échange, retrait", "faq": "Tailles et échanges",
                  "testimonials": "Elles et ils portent la boutique", "contact": "Nous trouver"},
    "bambinerie": {"category-list": "Par âge et par envie", "featured-collection": "Les préférés des parents",
                   "product-grid": "Tout pour les petits", "image-gallery": "En images",
                   "features": "Doux, sûr, pratique", "faq": "Questions des parents",
                   "testimonials": "Les parents nous font confiance", "contact": "Nous trouver"},
}


def studio_thumbnail_demo(sector: str, variant_index: int = 0) -> Dict[str, Any]:
    """Contenu de démonstration de la miniature Studio d'un modèle.

    La carte de la galerie montre un vrai aperçu du haut de la page : photo
    hero du métier, titre, rayons et produits de démonstration avec photos,
    comme l'aperçu plein. ``variant_index`` fait tourner les photos entre les
    styles d'un même métier pour que les cinq cartes ne se ressemblent pas.
    Images légères (hero 640 px, produits 320 px), servies par le CDN
    Unsplash déjà utilisé par l'aperçu privé ; rien n'est publié.
    """
    images = DEMO_IMAGES.get(sector) or DEMO_IMAGES["autre"]
    items = DEMO_SETS.get(sector) or DEMO_SETS["autre"]
    heading, subheading = DEMO_HERO_TEXT.get(sector, DEMO_HERO_TEXT["autre"])
    categories: List[str] = []
    for _name, category, _price in items:
        short = category.split(" · ")[0]
        if short not in categories:
            categories.append(short)
    products = []
    for offset in range(4):
        name, category, _price = items[(variant_index + offset) % len(items)]
        named = DEMO_PRODUCT_IMAGES.get(sector, {}).get(name)
        photo = named or images[(variant_index + offset) % len(images)]
        products.append({
            "name": name,
            "category": category.split(" · ")[0],
            "image": _unsplash(photo, 320),
        })
    return {
        "sector": sector,
        "hero_image": _unsplash(images[variant_index % len(images)], 640),
        "heading": heading,
        "subheading": subheading,
        "categories": categories[:4],
        "products": products,
    }


def _demo_media(photo_id: str, alt: str) -> Dict[str, Any]:
    return {
        "alt": alt, "width": 1600, "height": 1067,
        "urls": {str(w): _unsplash(photo_id, w) for w in (640, 960, 1600)},
    }


def enrich_preview_payload(payload: Dict[str, Any], *, business_type: Any = None,
                           model_category: Optional[str] = None) -> Dict[str, Any]:
    """Rend l'aperçu privé riche comme un vrai site, même compte vide.

    Complète uniquement ce qui est vide : photos des produits sans image,
    hero, bandeau, galerie, points forts, questions et avis de démonstration
    clairement marqués. Rien n'est écrit en base ni publié ; les vrais
    produits et textes du commerçant restent prioritaires.
    """
    sector = preview_sector(business_type, model_category)
    images = DEMO_IMAGES.get(sector) or DEMO_IMAGES["autre"]
    # Chaque style du métier montre une photo d'accueil différente dans
    # l'aperçu : les cinq cartes ne se ressemblent pas.
    model_id = str((payload.get("theme") or {}).get("model_id") or "")
    # Rang du style dans son métier : les cinq styles ont cinq photos distinctes.
    from ecommerce_themes import CONTRACT as _CONTRACT
    _siblings = [mid for mid, m in _CONTRACT["models"].items()
                 if (m.get("studio") or {}).get("category") == model_category]
    offset = _siblings.index(model_id) % len(images) if model_id in _siblings else 0
    images = images[offset:] + images[:offset]
    products = payload.get("products") or []
    demo_used = False
    for index, product in enumerate(products):
        if not product.get("image"):
            named = DEMO_PRODUCT_IMAGES.get(sector, {}).get(str(product.get("name") or ""))
            product["image"] = _unsplash(named or images[index % len(images)], 800)
            product["image_demo"] = True
            demo_used = True
    theme = payload.get("theme") or {}
    document = theme.get("document") or {}
    media = theme.setdefault("media", {}) if theme else {}
    heading, subheading = DEMO_HERO_TEXT.get(sector, DEMO_HERO_TEXT["autre"])
    site_name = (payload.get("site") or {}).get("name")
    for page in document.get("pages", []):
        for section in page.get("sections", []):
            settings = section.setdefault("settings", {})
            blocks = section.setdefault("blocks", [])
            kind = section.get("type")
            if kind == "hero":
                if not settings.get("heading"):
                    settings["heading"] = site_name or heading
                    demo_used = True
                if not settings.get("subheading"):
                    settings["subheading"] = subheading
                    demo_used = True
                if not settings.get("eyebrow"):
                    settings["eyebrow"] = "Démonstration" if not site_name else ""
                if not settings.get("button_label"):
                    settings["button_label"] = "Découvrir"
                    settings.setdefault("button_target", "catalog")
                if not settings.get("image_asset_id"):
                    media["demo-hero"] = _demo_media(images[0], "Photo de démonstration")
                    settings["image_asset_id"] = "demo-hero"
                    if settings.get("layout") is None:
                        settings["layout"] = "overlay"
                    demo_used = True
            elif kind == "marquee":
                texts = DEMO_MARQUEE.get(sector) or ["Démonstration", "Vos produits ici", "Commande en ligne", "Retrait en boutique"]
                for i, block in enumerate(blocks):
                    block_settings = block.setdefault("settings", {})
                    if not block_settings.get("text"):
                        block_settings["text"] = texts[i % len(texts)]
                        demo_used = True
            elif kind in ("image-banner", "image-gallery"):
                if kind == "image-banner" and not settings.get("image_asset_id"):
                    media["demo-banner"] = _demo_media(images[-1], "Photo de démonstration")
                    settings["image_asset_id"] = "demo-banner"
                    demo_used = True
                for i, block in enumerate(blocks):
                    block_settings = block.setdefault("settings", {})
                    if not block_settings.get("image_asset_id"):
                        media_id = f"demo-gallery-{i}"
                        media[media_id] = _demo_media(images[i % len(images)], "Photo de démonstration")
                        block_settings["image_asset_id"] = media_id
                        demo_used = True
            elif kind == "image-with-text":
                if not settings.get("image_asset_id"):
                    media["demo-story"] = _demo_media(images[1 % len(images)], "Photo de démonstration")
                    settings["image_asset_id"] = "demo-story"
                    demo_used = True
                if not settings.get("heading"):
                    settings["heading"] = heading
                    demo_used = True
                if not settings.get("text"):
                    settings["text"] = subheading + " (Texte de démonstration, à personnaliser.)"
                    demo_used = True
            elif kind in ("features", "trust-bar"):
                if not blocks:
                    block_type = "feature" if kind == "features" else "trust-item"
                    blocks.extend({"id": f"demo-{kind}-{i}", "type": block_type, "settings": {}} for i in range(3))
                defaults = DEMO_FEATURES.get(sector) or [("Qualité choisie", "Des produits sélectionnés avec soin."),
                            ("Commande simple", "Commandez en ligne en quelques gestes."),
                            ("Retrait ou livraison", "Selon les options de la boutique.")]
                for i, block in enumerate(blocks):
                    block_settings = block.setdefault("settings", {})
                    if not block_settings.get("title"):
                        block_settings["title"], block_settings["text"] = defaults[i % len(defaults)]
                        demo_used = True
            elif kind == "faq":
                defaults = DEMO_FAQ.get(sector) or [("Comment commander ?", "Choisissez vos produits, puis validez votre commande. (Démonstration)"),
                            ("Quels sont les délais ?", "Les délais réels s'afficheront ici. (Démonstration)")]
                for i, block in enumerate(blocks):
                    block_settings = block.setdefault("settings", {})
                    if not block_settings.get("question"):
                        block_settings["question"], block_settings["answer"] = defaults[i % len(defaults)]
                        demo_used = True
            elif kind == "testimonials":
                for block in blocks:
                    block_settings = block.setdefault("settings", {})
                    if not block_settings.get("quote"):
                        block_settings["quote"] = "Avis de démonstration : remplacez-le par vos vrais avis clients."
                        block_settings["author"] = "Cliente de démonstration"
                        demo_used = True
            elif kind == "rich-text":
                if not settings.get("heading"):
                    settings["heading"] = heading
                    demo_used = True
                if not settings.get("text"):
                    settings["text"] = subheading + " (Texte de démonstration, à personnaliser.)"
                    demo_used = True
            if kind in ("category-list", "featured-collection", "product-grid", "restaurant-menu", "clothing-rack",
                        "image-gallery", "features", "faq", "testimonials", "contact") and not settings.get("heading"):
                settings["heading"] = DEMO_HEADINGS.get(sector, {}).get(kind) or {
                    "category-list": "Nos rayons", "featured-collection": "Nos signatures",
                    "product-grid": "Le catalogue", "restaurant-menu": "La carte",
                    "image-gallery": "En images", "features": "Pourquoi nous choisir",
                    "faq": "Questions fréquentes", "testimonials": "Ils nous font confiance",
                    "contact": "Nous trouver", "clothing-rack": "Le portant",
                }[kind]
                demo_used = True
            if kind == "image-banner":
                if not settings.get("heading"):
                    settings["heading"] = heading
                    demo_used = True
                if not settings.get("text"):
                    settings["text"] = subheading
                    demo_used = True
            if kind == "contact" and not settings.get("text"):
                settings["text"] = "Adresse, horaires et téléphone de votre boutique s'afficheront ici. (Démonstration)"
                demo_used = True
    return {"demo_content": demo_used, "sector": sector}
