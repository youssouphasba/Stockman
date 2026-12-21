# ─── Secteurs d'activité pour le Catalogue Global ────────────────────────────

BUSINESS_SECTORS = {
    "epicerie": {"label": "Épicerie / Supérette / Supermarché", "icon": "🛒"},
    "pharmacie": {"label": "Pharmacie / Parapharmacie", "icon": "💊"},
    "vetements": {"label": "Vêtements / Mode / Couture", "icon": "👗"},
    "bambinerie": {"label": "Bambinerie / Enfants", "icon": "🍼"},
    "cosmetiques": {"label": "Cosmétiques / Beauté / Savonnerie", "icon": "💄"},
    "electronique": {"label": "Électronique / Téléphonie", "icon": "📱"},
    "quincaillerie": {"label": "Quincaillerie / Matériaux", "icon": "🔧"},
    "automobile": {"label": "Pièces Auto / Garage", "icon": "🚗"},
    "papeterie": {"label": "Papeterie / Imprimerie / Bureautique", "icon": "📎"},
    "artisanat": {"label": "Artisanat / Atelier / Fabrication", "icon": "🧶"},
    "restaurant": {"label": "Restaurant", "icon": "🍽️"},
    "fast_food": {"label": "Fast-food / Snack", "icon": "🍔"},
    "boulangerie": {"label": "Boulangerie / Pâtisserie", "icon": "🥖"},
    "traiteur": {"label": "Traiteur / Événementiel", "icon": "🍰"},
    "autre": {"label": "Autre", "icon": "🔀"},
    # Clés historiques conservées pour compatibilité des comptes existants
    "supermarche": {"label": "Épicerie / Supérette / Supermarché", "icon": "🏪"},
    "grossiste": {"label": "Fournisseur / Grossiste", "icon": "📦"},
    "boissons": {"label": "Artisanat / Atelier / Fabrication", "icon": "🧃"},
    "couture": {"label": "Vêtements / Mode / Couture", "icon": "🧵"},
    "savonnerie": {"label": "Cosmétiques / Beauté / Savonnerie", "icon": "🧼"},
    "menuiserie": {"label": "Artisanat / Atelier / Fabrication", "icon": "🪑"},
    "imprimerie": {"label": "Papeterie / Imprimerie / Bureautique", "icon": "🖨️"},
    "forge": {"label": "Artisanat / Atelier / Fabrication", "icon": "⚒️"},
}

# Secteurs qui activent le module Production
PRODUCTION_SECTORS = {
    "boulangerie", "restaurant", "fast_food", "traiteur", "boissons",
    "couture", "savonnerie", "menuiserie", "imprimerie",
    "forge", "artisanat"
}

# Secteurs restaurant (interface complète restaurant)
# Secteurs metiers de bouche (regroupes dans le profil Restauration & Boulangerie a l'inscription)
FOOD_HOSPITALITY_SECTORS = {"restaurant", "fast_food", "boulangerie", "traiteur"}

# Secteurs utilisant l'interface Caisse/Cuisine restauration (la boulangerie utilise le mode Production + Comptoir)
RESTAURANT_SECTORS = {"restaurant", "fast_food", "traiteur"}

# Capacites par defaut adaptees a chaque metier de bouche
FOOD_PROFILE_DEFAULTS = {
    "restaurant": {
        "food_profile": "restaurant",
        "default_service_mode": "table",
        "default_urgency_minutes": 15,
        "uses_tables": True,
        "uses_reservations": True,
        "uses_kitchen": True,
        "shows_stock_alerts": True,
        "shows_crm": True,
        "shows_stock_inventory": True,
    },
    "fast_food": {
        "food_profile": "fast_food",
        "default_service_mode": "counter",
        "default_urgency_minutes": 7,
        "uses_tables": False,
        "uses_reservations": False,
        "uses_kitchen": True,
        "shows_stock_alerts": True,
        "shows_crm": True,
        "shows_stock_inventory": True,
    },
    "boulangerie": {
        "food_profile": "boulangerie",
        "default_service_mode": None,
        "default_urgency_minutes": None,
        "uses_tables": False,
        "uses_reservations": False,
        "uses_kitchen": False,
        "shows_stock_alerts": True,
        "shows_crm": True,
        "shows_stock_inventory": True,
    },
    "traiteur": {
        "food_profile": "traiteur",
        "default_service_mode": "counter",
        "default_urgency_minutes": 30,
        "uses_tables": False,
        "uses_reservations": False,
        "uses_kitchen": True,
        "shows_stock_alerts": True,
        "shows_crm": True,
        "shows_stock_inventory": True,
    },
}


def get_food_profile_capabilities(sector: str) -> dict:
    return dict(FOOD_PROFILE_DEFAULTS.get(sector, {}))

# Mapping flexible : normalise les valeurs saisies par les utilisateurs
# vers les clés du dictionnaire ci-dessus
SECTOR_ALIASES = {
    "boutique": "epicerie",
    "alimentation": "epicerie",
    "alimentaire": "epicerie",
    "supérette": "supermarche",
    "superette": "supermarche",
    "mini market": "supermarche",
    "mini-market": "supermarche",
    "pharma": "pharmacie",
    "parapharmacie": "pharmacie",
    "habits": "vetements",
    "vêtements": "vetements",
    "friperie": "vetements",
    "bambinerie": "bambinerie",
    "bébé": "bambinerie",
    "bebe": "bambinerie",
    "enfants": "bambinerie",
    "enfant": "bambinerie",
    "puériculture": "bambinerie",
    "puericulture": "bambinerie",
    "jouets": "bambinerie",
    "bricolage": "quincaillerie",
    "matériaux": "quincaillerie",
    "téléphone": "electronique",
    "telephone": "electronique",
    "high-tech": "electronique",
    "resto": "restaurant",
    "fast food": "fast_food",
    "fast-food": "fast_food",
    "fastfood": "fast_food",
    "snack": "fast_food",
    "dibiterie": "fast_food",
    "sandwicherie": "fast_food",
    "pizzeria": "fast_food",
    "burger": "fast_food",
    "tacos": "fast_food",
    "food truck": "fast_food",
    "food-truck": "fast_food",
    "food_truck": "fast_food",
    "foodtruck": "fast_food",
    "maquis": "restaurant",
    "gargote": "restaurant",
    "cafe": "restaurant",
    "café": "restaurant",
    "bar": "restaurant",
    "brasserie": "restaurant",
    "cantine": "restaurant",
    "grillade": "restaurant",
    "rotisserie": "restaurant",
    "rôtisserie": "restaurant",
    "beauté": "cosmetiques",
    "beaute": "cosmetiques",
    "coiffure": "cosmetiques",
    "salon": "cosmetiques",
    "boulanger": "boulangerie",
    "patisserie": "boulangerie",
    "pâtisserie": "boulangerie",
    "confiserie": "boulangerie",
    "garage": "automobile",
    "pièces auto": "automobile",
    "pieces auto": "automobile",
    "mécanique": "automobile",
    "grossiste": "grossiste",
    "demi-gros": "grossiste",
    "traiteur": "traiteur",
    "catering": "traiteur",
    "événementiel": "traiteur",
    "jus": "boissons",
    "glacerie": "boissons",
    "brasserie": "boissons",
    "tailleur": "couture",
    "styliste": "couture",
    "confection": "couture",
    "textile": "couture",
    "savon": "savonnerie",
    "cosmétiques artisanaux": "savonnerie",
    "ébénisterie": "menuiserie",
    "ebenisterie": "menuiserie",
    "meubles": "menuiserie",
    "sérigraphie": "imprimerie",
    "serigraphie": "imprimerie",
    "soudure": "forge",
    "métallurgie": "forge",
    "metallurgie": "forge",
    "portails": "forge",
    "bijoux": "artisanat",
    "maroquinerie": "artisanat",
    "vannerie": "artisanat",
}


def normalize_sector(raw: str) -> str:
    """Normalise un type de commerce saisi librement vers une clé de secteur."""
    if not raw:
        return "autre"
    key = raw.strip().lower()
    if key in BUSINESS_SECTORS:
        return key
    return SECTOR_ALIASES.get(key, "autre")


def is_production_sector(raw: str) -> bool:
    """Vérifie si un type de commerce nécessite le module Production."""
    return normalize_sector(raw) in PRODUCTION_SECTORS
