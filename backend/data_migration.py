"""Reprise des données d'un ancien logiciel, d'un fichier tableur ou d'un cahier vers Stockman.

Le commerçant dépose un ou plusieurs fichiers (CSV, Excel .xlsx/.xlsm/.xls, OpenDocument .ods,
PDF ou photos) ou dicte/colle un texte libre. Le module :
1. lit les tableaux qu'ils contiennent (une feuille Excel/ODS = un tableau ; .xls BIFF8,
   HTML ou SpreadsheetML XML lus nativement) ;
2. détecte automatiquement le logiciel d'origine (Loyverse, SumUp, Zettle, Square, Hiboutik,
   Shopify, Odoo, WooCommerce, Wave Business / Orange Money) et associe les colonnes ;
3. stocke les gros tableaux par blocs (`migration_draft_chunks`) sans plafond de 12 Mo ;
4. prépare un aperçu chiffré avec mode ignorer/mettre à jour les doublons, reprise des
   variantes, photos, TVA, PLU balance, fournisseurs, points de fidélité et avances clients ;
5. enregistre l'import sous un numéro de lot annulable pendant 30 jours (avec restauration
   des fiches mises à jour).
"""

import csv
import hashlib
import io
import json
import logging
import re
import unicodedata
import uuid
import zipfile
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from product_name_matching import product_name_similarity

logger = logging.getLogger(__name__)

IMPORT_SOURCE = "import"
KIND_PRODUCTS = "products"
KIND_SALES = "sales"
KIND_EXPENSES = "expenses"
KIND_CUSTOMERS = "customers"
KIND_SUPPLIERS = "suppliers"
KIND_IGNORE = "ignore"
DATA_KINDS = (KIND_PRODUCTS, KIND_SALES, KIND_EXPENSES, KIND_CUSTOMERS, KIND_SUPPLIERS)
KINDS = DATA_KINDS + (KIND_IGNORE,)
# Ordre d'enregistrement : les ventes se rattachent aux produits et aux clients créés juste avant.
IMPORT_ORDER = {
    KIND_PRODUCTS: 0,
    KIND_SUPPLIERS: 1,
    KIND_CUSTOMERS: 2,
    KIND_SALES: 3,
    KIND_EXPENSES: 4,
}

MAX_FILE_SIZE = 25 * 1024 * 1024
MAX_ROWS_PER_TABLE = 50000
MAX_REPORTED_ERRORS = 200
MAX_ERROR_ROWS = 100
PREVIEW_ROWS = 5
EDITABLE_PREVIEW_ROWS = 100
MAX_FILES_PER_BATCH = 10
CHUNK_THRESHOLD = 1000
CHUNK_SIZE = 2000
# Un produit dont le nom ressemble à ce point à un produit existant est considéré comme le même.
PRODUCT_MATCH_THRESHOLD = 0.84
DRAFT_TTL = timedelta(days=2)
# Délai pendant lequel un import peut être annulé.
UNDO_WINDOW = timedelta(days=30)

SPREADSHEET_EXTENSIONS = (".xlsx", ".xlsm", ".xlsb", ".xls", ".ods")
TEXT_EXTENSIONS = (".csv", ".txt", ".tsv")
DOCUMENT_MIME_TYPES = {
    ".pdf": "application/pdf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".heic": "image/heic",
}

PAYMENT_METHODS = ("cash", "mobile_money", "card", "transfer", "credit")

# Champs Stockman et intitulés de colonnes courants (déjà normalisés : minuscules, sans accents).
PRODUCT_ALIASES: Dict[str, List[str]] = {
    "name": [
        "nom", "nom produit", "nom du produit", "produit", "article", "designation", "libelle",
        "product", "product name", "name", "title", "item", "item name", "intitule", "product model",
    ],
    "sku": [
        "code", "code article", "reference", "ref", "sku", "reference interne",
        "internal reference", "variant sku", "ugs", "default code",
    ],
    "barcode": [
        "code barre", "code barres", "barcode", "ean", "ean13", "ean 13", "gtin", "upc",
        "variant barcode", "product barcode",
    ],
    "quantity": [
        "stock", "quantite", "quantite en stock", "qte", "qte stock", "qty", "quantity",
        "stock actuel", "en stock", "on hand", "quantity on hand", "stock disponible",
        "current quantity", "variant inventory qty", "in stock", "inventory quantity",
    ],
    "purchase_price": [
        "prix achat", "prix d achat", "cout", "cout unitaire", "cost", "prix de revient",
        "pa", "purchase price", "cost price", "prix d achat unitaire", "cost per item",
        "product supply price", "standard price", "default purchase cost",
    ],
    "selling_price": [
        "prix vente", "prix de vente", "prix", "pv", "price", "sale price", "selling price",
        "tarif", "prix unitaire", "prix ttc", "sales price", "variant price", "regular price",
        "default price", "product price", "price gross", "tarif regulier",
    ],
    "category_name": [
        "categorie", "categories", "famille", "rayon", "category", "type", "groupe",
        "product category", "custom product type",
    ],
    "unit": ["unite", "unit", "uom", "unite de mesure", "unit of measure", "sold by"],
    "min_stock": [
        "stock min", "stock minimum", "seuil", "seuil d alerte", "min stock", "alerte",
        "low stock", "low stock threshold", "alert stock",
    ],
    "description": ["description", "details", "commentaire", "body html", "short description", "notes"],
    "image_url": [
        "image", "photo", "image url", "image src", "images", "image 1", "photo url",
        "lien photo", "product image",
    ],
    "gallery_urls": ["gallery urls", "galerie", "galerie photos", "images urls", "all images"],
    "variant_image_url": ["variant image", "variant image url", "photo variante", "image variante"],
    "compare_at_price": ["compare at price", "variant compare at price", "prix barre", "prix barré", "regular price", "ancien prix"],
    "weight_kg": ["weight kg", "poids", "poids kg", "weight"],
    "subcategory": ["subcategory", "sous categorie", "sous-categorie", "sub category"],
    "collections": ["collections", "collection"],
    "online_status": ["online status", "statut en ligne", "visibilite"],
    "tax_rate": [
        "tva", "taux tva", "tva pct", "tax", "tax rate", "tax rate pct", "vat", "vat pct",
        "product vat", "taux de tva",
    ],
    "plu_code": ["plu", "code plu", "code balance", "plu balance"],
    "handle": ["handle", "identifiant parent", "parent sku", "parent"],
    "variant_name": [
        "variante", "variant", "variant name", "variation name", "variations",
        "variant title", "product size", "taille couleur",
    ],
    "option1_name": ["option1 name", "option 1 name", "option set 1", "nom option 1"],
    "option1_value": ["option1 value", "option 1 value", "option 1", "valeur option 1", "taille"],
    "option2_name": ["option2 name", "option 2 name", "option set 2", "nom option 2"],
    "option2_value": ["option2 value", "option 2 value", "option 2", "valeur option 2", "couleur"],
    "option3_name": ["option3 name", "option 3 name", "option set 3", "nom option 3"],
    "option3_value": ["option3 value", "option 3 value", "option 3", "valeur option 3"],
}

SALE_ALIASES: Dict[str, List[str]] = {
    "date": [
        "date", "jour", "date vente", "date de vente", "date ticket", "date facture", "sale date",
        "order date", "created at", "date heure", "datetime", "date operation", "date de la vente",
        "timestamp",
    ],
    "time": ["heure", "time", "hour", "heure vente"],
    "product_name": [
        "produit", "article", "designation", "libelle", "nom produit", "nom du produit",
        "item", "product", "product name", "nom article", "description article", "item name",
    ],
    "quantity": ["quantite", "qte", "qty", "quantity", "nombre", "nb", "quantite vendue", "qte vendue"],
    "unit_price": [
        "prix", "prix unitaire", "pu", "p u", "unit price", "price", "prix de vente",
        "prix vente", "pv", "price gross",
    ],
    "total": [
        "total", "montant", "montant total", "total ttc", "ttc", "amount", "total amount",
        "chiffre d affaires", "ca", "recette", "recettes", "montant vente", "total vente",
        "montant ttc", "net a payer", "vente", "ventes", "gross sales", "net sales", "net",
    ],
    "purchase_price": ["prix achat", "prix d achat", "cout", "cost", "prix de revient", "cost of goods"],
    "payment_method": [
        "mode de paiement", "paiement", "payment", "payment method", "moyen de paiement",
        "reglement", "mode reglement", "mode de reglement", "type paiement", "payment type",
    ],
    "customer_name": ["client", "nom client", "nom du client", "customer", "customer name", "expediteur"],
    "reference": [
        "ticket", "n ticket", "no ticket", "numero ticket", "num ticket", "facture",
        "n facture", "no facture", "numero facture", "numero", "reference vente", "receipt",
        "receipt number", "order id", "order number", "invoice", "invoice number",
        "transaction", "transaction id", "id transaction", "id vente", "n vente", "numero de vente",
    ],
}

EXPENSE_ALIASES: Dict[str, List[str]] = {
    "date": [
        "date", "jour", "date depense", "date de la depense", "date operation", "date paiement",
        "date facture", "expense date", "payment date",
    ],
    "category": [
        "categorie", "nature", "type", "type de depense", "poste", "rubrique", "compte", "category",
        "expense type", "famille", "nature de la depense", "type de charge",
    ],
    "amount": [
        "montant", "somme", "total", "montant ttc", "debit", "depense", "depenses", "sortie", "sorties",
        "cout", "amount", "montant paye", "prix", "valeur", "charge", "charges", "frais",
    ],
    "description": [
        "libelle", "description", "motif", "designation", "details", "objet", "commentaire",
        "beneficiaire", "fournisseur", "note", "notes", "label", "memo",
    ],
    "reference": ["reference", "ref", "piece", "n piece", "numero", "n facture", "facture", "recu", "n recu"],
}

CUSTOMER_ALIASES: Dict[str, List[str]] = {
    "name": [
        "nom", "client", "nom client", "nom du client", "clients", "customer", "customer name", "name",
        "nom et prenom", "nom complet", "prenom et nom", "raison sociale", "debiteur", "nom prenom",
    ],
    "phone": [
        "telephone", "tel", "tel portable", "portable", "mobile", "phone", "numero", "numero de telephone",
        "contact", "whatsapp", "cellulaire", "n telephone", "phone number",
    ],
    "email": ["email", "e mail", "mail", "adresse email", "courriel"],
    "address": ["adresse", "ville", "quartier", "address", "city"],
    "debt": [
        "dette", "dettes", "solde", "solde du", "reste", "reste a payer", "montant du", "du", "credit",
        "encours", "impaye", "impayes", "balance", "montant restant", "a payer", "debt", "amount due",
        "outstanding", "doit",
    ],
    "debt_date": ["date", "date dette", "date credit", "date du credit", "depuis", "date derniere dette", "date achat"],
    "loyalty_points": [
        "points", "points fidelite", "fidelite", "solde points", "points balance", "loyalty points",
    ],
    "credit_balance": [
        "avoir", "avance", "avance client", "credit client", "solde crediteur", "deposit", "store credit",
    ],
    "notes": ["notes", "note", "commentaire", "commentaires", "observation", "observations", "remarque"],
    "category": ["categorie", "type", "type client", "segment", "groupe"],
}

SUPPLIER_ALIASES: Dict[str, List[str]] = {
    "name": [
        "nom", "fournisseur", "nom fournisseur", "raison sociale", "societe", "entreprise",
        "supplier", "supplier name", "vendor", "vendor name", "grossiste", "name",
    ],
    "contact_name": [
        "contact", "interlocuteur", "nom contact", "responsable", "contact name", "commercial",
    ],
    "phone": [
        "telephone", "tel", "tel portable", "portable", "mobile", "phone", "whatsapp",
        "numero", "phone number", "n telephone",
    ],
    "email": ["email", "e mail", "mail", "adresse email", "courriel"],
    "address": ["adresse", "ville", "address", "city", "localisation"],
    "products_supplied": [
        "produits", "produits fournis", "articles", "gamme", "specialite", "products supplied",
    ],
    "payment_conditions": [
        "conditions paiement", "conditions de paiement", "modalites paiement", "delai paiement",
        "payment terms", "payment conditions", "reglement",
    ],
    "delivery_delay": [
        "delai", "delai livraison", "delai de livraison", "lead time", "delivery delay",
    ],
    "balance_due": [
        "dette", "solde", "reste a payer", "montant du", "encours", "solde fournisseur",
        "due", "balance", "balance due", "dette fournisseur",
    ],
    "notes": ["notes", "note", "commentaire", "commentaires", "observation", "remarque"],
}

ALIASES_BY_KIND: Dict[str, Dict[str, List[str]]] = {
    KIND_PRODUCTS: PRODUCT_ALIASES,
    KIND_SALES: SALE_ALIASES,
    KIND_EXPENSES: EXPENSE_ALIASES,
    KIND_CUSTOMERS: CUSTOMER_ALIASES,
    KIND_SUPPLIERS: SUPPLIER_ALIASES,
}

# Catégories de dépenses par défaut de l'application (écran Compta) et mots qui les désignent.
EXPENSE_CATEGORY_KEYWORDS: Dict[str, List[str]] = {
    "rent": ["loyer", "location local", "bail", "rent"],
    "salary": [
        "salaire", "salaires", "paie", "personnel", "employe", "employes", "prime", "gardien",
        "vendeuse", "vendeur", "main d oeuvre", "salary", "wages",
    ],
    "transport": [
        "transport", "carburant", "essence", "gasoil", "taxi", "livraison", "deplacement",
        "moto", "fret", "fuel",
    ],
    "merchandise": [
        "marchandise", "marchandises", "achat", "achats", "approvisionnement", "stock",
        "fournisseur", "grossiste", "merchandise", "purchase",
    ],
    "electricity": ["electricite", "courant", "senelec", "cie", "edf", "eneo", "electricity", "lumiere"],
    "water": ["eau", "sde", "sodeci", "seneau", "water"],
    "internet": ["internet", "wifi", "telephone", "credit telephone", "forfait", "box", "fibre", "mobile data"],
}
DEFAULT_EXPENSE_CATEGORIES = tuple(EXPENSE_CATEGORY_KEYWORDS) + ("other",)

REQUIRED_FIELDS = {
    KIND_PRODUCTS: ("name",),
    KIND_SALES: ("date",),
    KIND_EXPENSES: ("date", "amount"),
    KIND_CUSTOMERS: ("name",),
    KIND_SUPPLIERS: ("name",),
}
SKIPPED_NAMES = {"total", "sous total", "total general", "totaux", "grand total"}


# ----------------------------------------------------------------------------- utilitaires


def normalize_label(value: Any) -> str:
    text = unicodedata.normalize("NFKD", str(value or "").casefold())
    text = "".join(char for char in text if not unicodedata.combining(char))
    text = re.sub(r"[^a-z0-9]+", " ", text)
    return " ".join(text.split())


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _cell_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def _clean_image_url(value: Any) -> Optional[str]:
    text = _cell_text(value)
    if not text:
        return None
    if "," in text and not text.startswith("data:image/"):
        text = text.split(",", 1)[0].strip()
    if text.startswith(("https://", "http://", "data:image/")):
        return text
    return None


def _clean_tax_rate(value: Any) -> Optional[float]:
    number = parse_number(value)
    if number is None:
        return None
    if 0.0 <= number <= 30.0:
        return round(number, 2)
    return None


def parse_number(value: Any) -> Optional[float]:
    """Lit un montant ou une quantité écrits à la française, à l'anglaise ou avec une devise."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().replace("\u00a0", "").replace("\u202f", "").replace(" ", "")
    if not text:
        return None
    negative = text.startswith("-") or (text.startswith("(") and text.endswith(")"))
    text = re.sub(r"[^0-9,.]", "", text)
    if not text or not re.search(r"\d", text):
        return None
    if "," in text and "." in text:
        decimal = "," if text.rfind(",") > text.rfind(".") else "."
        thousands = "." if decimal == "," else ","
        text = text.replace(thousands, "").replace(decimal, ".")
    elif "," in text:
        text = text.replace(",", "") if re.fullmatch(r"\d{1,3}(,\d{3})+", text) else text.replace(",", ".")
    elif "." in text and re.fullmatch(r"\d{1,3}(\.\d{3})+", text):
        text = text.replace(".", "")
    try:
        number = float(text)
    except ValueError:
        return None
    return -number if negative else number


_DATE_PATTERN = re.compile(
    r"^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})(?:[ T,]+(\d{1,2})[:hH](\d{2})(?::(\d{2}))?)?"
)


def parse_date(value: Any) -> Tuple[Optional[datetime], bool]:
    """Renvoie (date en UTC, heure connue). Les dates sans heure sont placées à midi, pour ne
    jamais glisser d'un jour à l'autre selon le fuseau."""
    if value is None or value == "":
        return None, False
    if isinstance(value, datetime):
        has_time = value.time() != time(0, 0)
        return _as_utc(value if has_time else value.replace(hour=12)), has_time
    if isinstance(value, date):
        return datetime(value.year, value.month, value.day, 12, tzinfo=timezone.utc), False
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if 20000 <= float(value) <= 80000:  # numéro de série Excel
            moment = datetime(1899, 12, 30) + timedelta(days=float(value))
            has_time = moment.time() != time(0, 0)
            return _as_utc(moment if has_time else moment.replace(hour=12)), has_time
        return None, False
    text = str(value).strip()
    if not text:
        return None, False
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
        has_time = bool(re.search(r"\d[T ]\d{1,2}:\d{2}", text))
        if not has_time:
            parsed = parsed.replace(hour=12)
        return _as_utc(parsed), has_time
    except ValueError:
        pass
    match = _DATE_PATTERN.match(text)
    if not match:
        number = parse_number(text)
        return parse_date(number) if number and re.fullmatch(r"\d{5}(\.\d+)?", text) else (None, False)
    first, second, year = int(match.group(1)), int(match.group(2)), int(match.group(3))
    day, month = (first, second)
    if second > 12 and first <= 12:
        day, month = second, first  # écriture américaine : mois / jour
    if year < 100:
        year += 2000
    has_time = match.group(4) is not None
    hour = int(match.group(4)) if has_time else 12
    minute = int(match.group(5)) if has_time else 0
    second_value = int(match.group(6)) if match.group(6) else 0
    try:
        return datetime(year, month, day, hour, minute, second_value, tzinfo=timezone.utc), has_time
    except ValueError:
        return None, False


def parse_time(value: Any) -> Optional[time]:
    if isinstance(value, time):
        return value
    if isinstance(value, datetime):
        return value.time()
    match = re.match(r"^\s*(\d{1,2})[:hH](\d{2})", str(value or ""))
    if not match:
        return None
    hour, minute = int(match.group(1)), int(match.group(2))
    return time(hour, minute) if hour < 24 and minute < 60 else None


def normalize_payment_method(value: Any) -> str:
    text = normalize_label(value)
    if not text:
        return "cash"
    if any(word in text for word in ("credit", "dette", "a terme", "differe")):
        return "credit"
    if any(word in text for word in (
        "mobile", "momo", "orange", "wave", "mtn", "moov", "free money",
        "airtel", "mpesa", "m pesa", "flooz", "t money",
    )):
        return "mobile_money"
    if any(word in text for word in ("carte", "card", "cb", "visa", "mastercard", "tpe")):
        return "card"
    if any(word in text for word in ("virement", "transfer", "banque", "bank", "cheque", "check")):
        return "transfer"
    return "cash"


# ----------------------------------------------------------------------------- lecture des fichiers


def file_extension(filename: str) -> str:
    match = re.search(r"\.[A-Za-z0-9]+$", filename or "")
    return match.group(0).lower() if match else ""


def is_document(filename: str, content_type: Optional[str] = None) -> bool:
    """PDF ou photo : lus par l'IA plutôt que par un tableur."""
    if file_extension(filename) in DOCUMENT_MIME_TYPES:
        return True
    return bool(content_type and (content_type.startswith("image/") or content_type == "application/pdf"))


def document_mime_type(filename: str, content_type: Optional[str] = None) -> str:
    return DOCUMENT_MIME_TYPES.get(file_extension(filename)) or content_type or "application/octet-stream"


def _decode_text(content: bytes) -> str:
    for encoding in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            return content.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise ValueError("Impossible de lire le texte de ce fichier.")


def _matrix_from_csv(content: bytes) -> List[List[Any]]:
    text = _decode_text(content)
    sample = text[:4000]
    delimiter = max((";", ",", "\t", "|"), key=sample.count)
    if sample.count(delimiter) == 0:
        delimiter = ","
    return [row for row in csv.reader(io.StringIO(text), delimiter=delimiter)]


def _col_letters_to_idx(letters: str) -> int:
    idx = 0
    for ch in letters.upper():
        if "A" <= ch <= "Z":
            idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return max(0, idx - 1)


_A1_RANGE_RE = re.compile(r"^([A-Za-z]+)(\d+):([A-Za-z]+)(\d+)$")


def _parse_a1_range(ref: str) -> Optional[Tuple[int, int, int, int]]:
    match = _A1_RANGE_RE.match((ref or "").strip())
    if not match:
        return None
    c1 = _col_letters_to_idx(match.group(1))
    r1 = int(match.group(2)) - 1
    c2 = _col_letters_to_idx(match.group(3))
    r2 = int(match.group(4)) - 1
    if r1 < 0 or c1 < 0 or r2 < r1 or c2 < c1:
        return None
    return r1, c1, r2, c2


def _xlsx_merges_by_sheet(content: bytes) -> Dict[str, List[Tuple[int, int, int, int]]]:
    """Extrait les plages de cellules fusionnées par feuille directement depuis le XML du classeur."""
    from lxml import etree

    merges_by_sheet: Dict[str, List[Tuple[int, int, int, int]]] = {}
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            names = set(archive.namelist())
            if "xl/workbook.xml" not in names or "xl/_rels/workbook.xml.rels" not in names:
                return merges_by_sheet
            parser = etree.XMLParser(resolve_entities=False, no_network=True, recover=True)
            rels_root = etree.fromstring(archive.read("xl/_rels/workbook.xml.rels"), parser=parser)
            rid_to_target: Dict[str, str] = {}
            for rel in rels_root:
                rid = rel.get("Id")
                target = rel.get("Target")
                if not rid or not target:
                    continue
                norm = target.lstrip("/")
                if not norm.startswith("xl/"):
                    norm = f"xl/{norm}"
                rid_to_target[rid] = norm
            wb_root = etree.fromstring(archive.read("xl/workbook.xml"), parser=parser)
            for el in wb_root.iter():
                if etree.QName(el).localname != "sheet":
                    continue
                sheet_name = el.get("name")
                rid = next((v for k, v in el.attrib.items() if k.endswith("}id") or k == "r:id"), None)
                if not sheet_name or not rid:
                    continue
                target_path = rid_to_target.get(rid)
                if not target_path or target_path not in names:
                    continue
                xml_bytes = archive.read(target_path)
                found: List[Tuple[int, int, int, int]] = []
                for ref_bytes in re.findall(rb'mergeCell[^>]*\bref="([A-Za-z]+\d+:[A-Za-z]+\d+)"', xml_bytes):
                    parsed = _parse_a1_range(ref_bytes.decode("ascii", errors="ignore"))
                    if parsed:
                        found.append(parsed)
                if found:
                    merges_by_sheet[sheet_name] = found
    except Exception:
        return {}
    return merges_by_sheet


def _apply_merged_cells(
    rows: List[List[Any]],
    merges: List[Tuple[int, int, int, int]],
    header_row_limit: int = 30,
) -> set:
    """Propage les valeurs des cellules fusionnées (en protégeant les bandeaux de titre pleine largeur)."""
    merged_rows: set = set()
    if not rows or not merges:
        return merged_rows
    total_rows = len(rows)
    for r1, c1, r2, c2 in merges:
        if r1 >= total_rows:
            continue
        is_header_zone = r1 < header_row_limit
        is_small_vertical = c1 == c2 and (r2 - r1) <= 10
        if not (is_header_zone or is_small_vertical):
            continue
        anchor_row = rows[r1]
        anchor_val = anchor_row[c1] if c1 < len(anchor_row) else None
        if not _cell_text(anchor_val):
            continue
        # Garde-fou bandeau de titre pleine largeur : ne jamais étendre si c'est le seul texte de la ligne.
        if r1 == r2 and c2 > c1:
            has_other_text = any(
                (col_idx < c1 or col_idx > c2) and _cell_text(val)
                for col_idx, val in enumerate(anchor_row)
            )
            if not has_other_text:
                continue
        end_r = min(r2, total_rows - 1)
        end_c = min(c2, 255)
        for r_idx in range(r1, end_r + 1):
            row = rows[r_idx]
            if len(row) <= end_c:
                row.extend([None] * (end_c + 1 - len(row)))
            for c_idx in range(c1, end_c + 1):
                if r_idx == r1 and c_idx == c1:
                    continue
                if not _cell_text(row[c_idx]):
                    row[c_idx] = anchor_val
            if r_idx <= header_row_limit:
                merged_rows.add(r_idx)
    return merged_rows


def _matrices_from_xlsx(content: bytes) -> List[Tuple[str, List[List[Any]]]]:
    try:
        from openpyxl import load_workbook
    except ImportError as exc:  # pragma: no cover - dépendance installée en production
        raise ValueError("La lecture des fichiers Excel n'est pas disponible sur le serveur.") from exc
    merges_by_sheet = _xlsx_merges_by_sheet(content)
    try:
        workbook = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    except Exception as exc:
        raise ValueError("Ce fichier Excel est illisible ou protégé par un mot de passe.") from exc
    sheets = []
    try:
        for sheet in workbook.worksheets:
            rows = []
            for row in sheet.iter_rows(values_only=True):
                rows.append(list(row))
                if len(rows) > MAX_ROWS_PER_TABLE + 50:
                    break
            sheet_merges = merges_by_sheet.get(sheet.title)
            if sheet_merges:
                _apply_merged_cells(rows, sheet_merges)
            sheets.append((sheet.title, rows))
    finally:
        workbook.close()
    return sheets


def _matrices_from_xlsb(content: bytes) -> List[Tuple[str, List[List[Any]]]]:
    """Lit un classeur binaire Excel (.xlsb) via pyxlsb."""
    try:
        from pyxlsb import open_workbook
    except ImportError as exc:  # pragma: no cover - dépendance installée en production
        raise ValueError("La lecture des fichiers Excel binaires (.xlsb) n'est pas disponible sur le serveur.") from exc
    sheets: List[Tuple[str, List[List[Any]]]] = []
    try:
        with open_workbook(io.BytesIO(content)) as wb:
            for sheet_name in wb.sheets:
                rows: List[List[Any]] = []
                with wb.get_sheet(sheet_name) as ws:
                    for row in ws.rows():
                        vals: List[Any] = []
                        for cell in row:
                            v = getattr(cell, "v", None)
                            if isinstance(v, float) and v.is_integer():
                                vals.append(int(v))
                            else:
                                vals.append(v)
                        rows.append(vals)
                        if len(rows) > MAX_ROWS_PER_TABLE + 50:
                            break
                if rows:
                    sheets.append((sheet_name, rows))
    except Exception as exc:
        raise ValueError("Ce fichier Excel binaire (.xlsb) est illisible ou protégé par un mot de passe.") from exc
    if not sheets:
        raise ValueError("Aucune feuille lisible dans ce fichier .xlsb.")
    return sheets


def _matrices_from_ods(content: bytes) -> List[Tuple[str, List[List[Any]]]]:
    """Lit un tableur OpenDocument (.ods) directement depuis son archive XML (en-têtes fusionnés inclus)."""
    from lxml import etree

    ns = {
        "table": "urn:oasis:names:tc:opendocument:xmlns:table:1.0",
        "text": "urn:oasis:names:tc:opendocument:xmlns:text:1.0",
        "office": "urn:oasis:names:tc:opendocument:xmlns:office:1.0",
    }
    table_cell_tag = f"{{{ns['table']}}}table-cell"
    covered_cell_tag = f"{{{ns['table']}}}covered-table-cell"
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            xml_bytes = archive.read("content.xml")
    except Exception as exc:
        raise ValueError("Ce fichier OpenDocument (.ods) est illisible ou endommagé.") from exc
    try:
        parser = etree.XMLParser(resolve_entities=False, no_network=True, recover=True)
        root = etree.fromstring(xml_bytes, parser=parser)
    except Exception as exc:
        raise ValueError("Contenu XML illisible dans ce fichier .ods.") from exc

    sheets: List[Tuple[str, List[List[Any]]]] = []
    for table_el in root.findall(".//table:table", namespaces=ns):
        name = table_el.get(f"{{{ns['table']}}}name") or f"Feuille {len(sheets) + 1}"
        rows: List[List[Any]] = []
        merges: List[Tuple[int, int, int, int]] = []
        for row_el in table_el.findall("./table:table-row", namespaces=ns):
            repeat_row = min(50, max(1, int(row_el.get(f"{{{ns['table']}}}number-rows-repeated") or 1)))
            r_idx = len(rows)
            cells: List[Any] = []
            for child in row_el:
                if child.tag not in (table_cell_tag, covered_cell_tag):
                    continue
                repeat_col = min(64, max(1, int(child.get(f"{{{ns['table']}}}number-columns-repeated") or 1)))
                if child.tag == covered_cell_tag:
                    cells.extend([None] * repeat_col)
                    continue
                c_idx = len(cells)
                cspan = min(32, max(1, int(child.get(f"{{{ns['table']}}}number-columns-spanned") or 1)))
                rspan = min(32, max(1, int(child.get(f"{{{ns['table']}}}number-rows-spanned") or 1)))
                text_parts = ["".join(p.itertext()).strip() for p in child.findall("./text:p", namespaces=ns)]
                text_val = " ".join(part for part in text_parts if part)
                date_val = child.get(f"{{{ns['office']}}}date-value")
                num_val = child.get(f"{{{ns['office']}}}value")
                val: Any = text_val
                if not val and date_val:
                    val = date_val
                elif not val and num_val:
                    val = num_val
                if r_idx < 30 and (cspan > 1 or rspan > 1) and _cell_text(val):
                    merges.append((r_idx, c_idx, r_idx + rspan - 1, c_idx + cspan - 1))
                cells.extend([val] * repeat_col)
            # Retirer les cellules vides de fin pour éviter les lignes parasites.
            while cells and not _cell_text(cells[-1]):
                cells.pop()
            if not cells:
                continue
            for _ in range(repeat_row):
                rows.append(list(cells))
                if len(rows) > MAX_ROWS_PER_TABLE + 50:
                    break
            if len(rows) > MAX_ROWS_PER_TABLE + 50:
                break
        if rows:
            if merges:
                _apply_merged_cells(rows, merges)
            sheets.append((name, rows))
    if not sheets:
        raise ValueError("Aucune feuille lisible dans ce fichier .ods.")
    return sheets


def _matrices_from_xls_xml_or_html(content: bytes, default_name: str) -> List[Tuple[str, List[List[Any]]]]:
    """Lit les exports HTML ou SpreadsheetML XML nommés .xls (Sage, EBP, Hiboutik, etc.)."""
    from lxml import etree, html as lxml_html

    text = _decode_text(content)
    lower_head = text[:2048].lower()
    sheets: List[Tuple[str, List[List[Any]]]] = []

    if "workbook" in lower_head and ("schemas-microsoft-com" in lower_head or "<ss:workbook" in lower_head or "<worksheet" in lower_head):
        parser = etree.XMLParser(resolve_entities=False, no_network=True, recover=True)
        root = etree.fromstring(text.encode("utf-8"), parser=parser)
        for ws in root.iter():
            if etree.QName(ws).localname != "Worksheet":
                continue
            sheet_name = next((v for k, v in ws.attrib.items() if k.endswith("Name")), None) or f"Feuille {len(sheets) + 1}"
            rows: List[List[Any]] = []
            for row_el in ws.iter():
                if etree.QName(row_el).localname != "Row":
                    continue
                row_vals: List[Any] = []
                for cell_el in row_el:
                    if etree.QName(cell_el).localname != "Cell":
                        continue
                    idx_attr = next((v for k, v in cell_el.attrib.items() if k.endswith("Index")), None)
                    if idx_attr and str(idx_attr).isdigit():
                        target_idx = int(idx_attr) - 1
                        while len(row_vals) < target_idx:
                            row_vals.append("")
                    data_text = ""
                    for child in cell_el:
                        if etree.QName(child).localname == "Data":
                            data_text = (child.text or "").strip()
                            break
                    row_vals.append(data_text)
                if any(_cell_text(c) for c in row_vals):
                    rows.append(row_vals)
                if len(rows) > MAX_ROWS_PER_TABLE + 50:
                    break
            if rows:
                sheets.append((sheet_name, rows))
        if sheets:
            return sheets

    if "<table" in text.lower():
        doc = lxml_html.fromstring(text)
        for idx, table_el in enumerate(doc.xpath("//table")):
            rows = []
            merges: List[Tuple[int, int, int, int]] = []
            occupied: Dict[Tuple[int, int], Any] = {}
            for r_idx, tr in enumerate(table_el.xpath(".//tr")):
                if r_idx > MAX_ROWS_PER_TABLE + 50:
                    break
                row_vals: List[Any] = []
                col_idx = 0
                for td in tr.xpath("./th|./td"):
                    while (r_idx, col_idx) in occupied:
                        while len(row_vals) <= col_idx:
                            row_vals.append(None)
                        row_vals[col_idx] = occupied.pop((r_idx, col_idx))
                        col_idx += 1
                    cell_text = " ".join(td.text_content().split())
                    try:
                        cspan = min(32, max(1, int(td.get("colspan") or 1)))
                    except ValueError:
                        cspan = 1
                    try:
                        rspan = min(32, max(1, int(td.get("rowspan") or 1)))
                    except ValueError:
                        rspan = 1
                    while len(row_vals) < col_idx + cspan:
                        row_vals.append(None)
                    row_vals[col_idx] = cell_text
                    if r_idx < 30 and (cspan > 1 or rspan > 1) and _cell_text(cell_text):
                        merges.append((r_idx, col_idx, r_idx + rspan - 1, col_idx + cspan - 1))
                    if rspan > 1 or cspan > 1:
                        for rr in range(r_idx, min(r_idx + rspan, MAX_ROWS_PER_TABLE + 50)):
                            for cc in range(col_idx, col_idx + cspan):
                                if rr == r_idx and cc == col_idx:
                                    continue
                                if rr == r_idx:
                                    row_vals[cc] = None
                                else:
                                    occupied[(rr, cc)] = None
                    col_idx += cspan
                pending_cols = sorted(cc for (rr, cc) in occupied if rr == r_idx)
                for cc in pending_cols:
                    while len(row_vals) <= cc:
                        row_vals.append(None)
                    row_vals[cc] = occupied.pop((r_idx, cc))
                if any(_cell_text(c) for c in row_vals):
                    rows.append(row_vals)
            if len(rows) >= 2:
                if merges:
                    _apply_merged_cells(rows, merges)
                sheets.append((default_name if idx == 0 else f"{default_name} ({idx + 1})", rows))
        if sheets:
            return sheets

    raise ValueError("Fichier Excel (.xls) illisible ou ancien format endommagé : ouvrez le fichier et enregistrez-le au format .xlsx, puis réessayez.")


def _matrices_from_xls(content: bytes, default_name: str = "Feuille 1") -> List[Tuple[str, List[List[Any]]]]:
    """Lit un vrai .xls BIFF8 via xlrd, ou un export HTML/SpreadsheetML nommé .xls."""
    head = content.lstrip()[:512]
    head_lower = head.lower()
    if head.startswith(b"<") or b"<table" in head_lower or b"<workbook" in head_lower or b"<ss:workbook" in head_lower:
        return _matrices_from_xls_xml_or_html(content, default_name)

    try:
        import xlrd

        try:
            book = xlrd.open_workbook(file_contents=content, formatting_info=True)
        except (NotImplementedError, xlrd.biffh.XLRDError):
            book = xlrd.open_workbook(file_contents=content)
        sheets: List[Tuple[str, List[List[Any]]]] = []
        for sheet in book.sheets():
            rows: List[List[Any]] = []
            max_r = min(sheet.nrows, MAX_ROWS_PER_TABLE + 50)
            for r_idx in range(max_r):
                row_vals: List[Any] = []
                for c_idx in range(sheet.ncols):
                    cell = sheet.cell(r_idx, c_idx)
                    if cell.ctype == xlrd.XL_CELL_DATE:
                        try:
                            dt = xlrd.xldate_as_datetime(cell.value, book.datemode)
                            row_vals.append(dt.isoformat())
                        except Exception:
                            row_vals.append(str(cell.value))
                    elif cell.ctype == xlrd.XL_CELL_NUMBER:
                        val = float(cell.value)
                        row_vals.append(int(val) if val.is_integer() else val)
                    elif cell.ctype == xlrd.XL_CELL_BOOLEAN:
                        row_vals.append(bool(cell.value))
                    elif cell.ctype in (xlrd.XL_CELL_EMPTY, xlrd.XL_CELL_BLANK):
                        row_vals.append(None)
                    else:
                        row_vals.append(str(cell.value).strip())
                rows.append(row_vals)
            raw_merges = getattr(sheet, "merged_cells", None) or []
            if raw_merges:
                merges = [(rlo, clo, rhi - 1, chi - 1) for (rlo, rhi, clo, chi) in raw_merges if rhi > rlo and chi > clo]
                _apply_merged_cells(rows, merges)
            sheets.append((sheet.name, rows))
        return sheets
    except Exception as exc:
        raise ValueError(
            "Fichier Excel (.xls) illisible ou ancien format endommagé : ouvrez le fichier et enregistrez-le au format .xlsx, puis réessayez."
        ) from exc


def _is_text_cell(value: Any) -> bool:
    return isinstance(value, str) and bool(value.strip()) and parse_number(value) is None and parse_date(value)[0] is None


_AMBIGUOUS_SUBHEADERS = frozenset({
    "achat", "vente", "min", "mini", "minimum", "max", "maximum",
    "actuel", "actuelle", "initial", "initiale", "final", "finale",
    "ht", "ttc", "unitaire", "net", "brut", "du", "due",
})


def _all_known_aliases() -> set:
    aliases: set = set()
    for group in (PRODUCT_ALIASES, SALE_ALIASES, EXPENSE_ALIASES, CUSTOMER_ALIASES, SUPPLIER_ALIASES):
        for names in group.values():
            aliases.update(names)
    return aliases


def _is_known_alias_label(label: str, known: set) -> bool:
    norm = normalize_label(label)
    if not norm:
        return False
    if norm in known:
        return True
    return any(norm.startswith(name + " ") for name in known if len(name) > 2)


def _combine_header_cells(parent: str, child: str, known: set) -> str:
    p_text = _cell_text(parent)
    c_text = _cell_text(child)
    if not p_text:
        return c_text
    if not c_text:
        return p_text
    p_norm = normalize_label(p_text)
    c_norm = normalize_label(c_text)
    if p_norm == c_norm:
        return c_text
    if c_norm.startswith(p_norm + " "):
        return c_text
    combined = f"{p_text} {c_text}"
    if normalize_label(combined) in known:
        return combined
    if c_norm in known and c_norm not in _AMBIGUOUS_SUBHEADERS:
        return c_text
    if _is_known_alias_label(combined, known):
        return combined
    return combined


def _count_alias_hits(row_labels: List[str]) -> int:
    clean = [lbl for lbl in row_labels if lbl]
    if not clean:
        return 0
    return max(
        len(_match_columns(clean, aliases))
        for aliases in (PRODUCT_ALIASES, SALE_ALIASES, EXPENSE_ALIASES, CUSTOMER_ALIASES, SUPPLIER_ALIASES)
    )


def _is_valid_header_candidate(row: List[Any]) -> bool:
    filled = [cell for cell in row if _cell_text(cell)]
    if len(filled) < 2 or not all(_is_text_cell(cell) for cell in filled):
        return False
    return len({normalize_label(cell) for cell in filled}) >= 2


def _has_adjacent_duplicates(row: List[Any]) -> bool:
    prev = ""
    for cell in row:
        norm = normalize_label(cell)
        if norm and norm == prev:
            return True
        if norm:
            prev = norm
    return False


def _merge_two_header_rows(parent_row: List[Any], child_row: List[Any]) -> List[str]:
    known = _all_known_aliases()
    width = max(len(parent_row), len(child_row))
    expanded_parent: List[str] = []
    last_parent = ""
    for col in range(width):
        p_val = _cell_text(parent_row[col]) if col < len(parent_row) else ""
        c_val = _cell_text(child_row[col]) if col < len(child_row) else ""
        if p_val:
            last_parent = p_val
            expanded_parent.append(p_val)
        elif last_parent and c_val:
            expanded_parent.append(last_parent)
        else:
            expanded_parent.append("")
    return [
        _combine_header_cells(
            expanded_parent[col],
            _cell_text(child_row[col]) if col < len(child_row) else "",
            known,
        )
        for col in range(width)
    ]


def table_from_matrix(name: str, matrix: List[List[Any]]) -> Optional[Dict[str, Any]]:
    """Repère la ligne des intitulés (titre au-dessus et en-têtes fusionnés sur 2 lignes inclus) et renvoie le tableau."""
    rows = [row for row in matrix if any(_cell_text(cell) for cell in row)]
    if not rows:
        return None
    head = rows[:25]
    widest = max(sum(1 for cell in row if _cell_text(cell)) for row in head)
    header_row_labels: Optional[List[Any]] = None
    data_start = 0

    for index, row in enumerate(head):
        if not _is_valid_header_candidate(row):
            continue
        filled_count = sum(1 for cell in row if _cell_text(cell))

        # Cas 1 : bandeau parent avec cellules vides (ou fusionnées) au-dessus d'une ligne de sous-colonnes plus large.
        if index + 2 < len(rows):
            next_row = rows[index + 1]
            if _is_valid_header_candidate(next_row):
                filled_next = sum(1 for cell in next_row if _cell_text(cell))
                if filled_next >= 0.6 * widest and filled_next > filled_count:
                    header_row_labels = _merge_two_header_rows(row, next_row)
                    data_start = index + 2
                    break

        # Cas 2 : ligne d'en-têtes standard (ou ligne parent déjà dé-fusionnée avec libellés répétés).
        if filled_count >= 0.6 * widest:
            if index + 2 < len(rows) and _is_valid_header_candidate(rows[index + 1]):
                next_row = rows[index + 1]
                combined_labels = _merge_two_header_rows(row, next_row)
                single_labels = [_cell_text(c) for c in row]
                has_struct_merge = _has_adjacent_duplicates(row) or (
                    sum(1 for c in next_row if _cell_text(c)) > filled_count
                )
                row_after_has_non_text = any(
                    not _is_text_cell(c) for c in rows[index + 2] if _cell_text(c)
                )
                if has_struct_merge or (
                    row_after_has_non_text and _count_alias_hits(combined_labels) > _count_alias_hits(single_labels)
                ):
                    header_row_labels = combined_labels
                    data_start = index + 2
                    break
            header_row_labels = list(row)
            data_start = index + 1
            break

    if header_row_labels is None:
        return None

    columns: List[str] = []
    positions: List[int] = []
    for position, cell in enumerate(header_row_labels):
        label = _cell_text(cell)
        if not label:
            continue
        unique = label
        suffix = 2
        while unique in columns:
            unique = f"{label} ({suffix})"
            suffix += 1
        columns.append(unique)
        positions.append(position)
    data = []
    for row in rows[data_start:]:
        record = {}
        for column, position in zip(columns, positions):
            value = row[position] if position < len(row) else None
            if isinstance(value, str):
                value = value.strip()
            if isinstance(value, (datetime, date)):
                value = value.isoformat()
            elif isinstance(value, time):
                value = value.strftime("%H:%M")
            record[column] = value
        if any(_cell_text(value) for value in record.values()):
            data.append(record)
        if len(data) >= MAX_ROWS_PER_TABLE:
            break
    if not data:
        return None
    return {"name": name, "columns": columns, "rows": data}


def read_tables(content: bytes, filename: str) -> List[Dict[str, Any]]:
    """Tableaux d'un fichier CSV, TSV, Excel (.xlsx/.xlsm/.xlsb/.xls) ou OpenDocument (.ods)."""
    extension = file_extension(filename)
    base_name = re.sub(r"\.[^.]+$", "", filename or "") or "Fichier"
    if extension == ".ods":
        matrices = _matrices_from_ods(content)
    elif extension == ".xlsb":
        matrices = _matrices_from_xlsb(content)
    elif extension == ".xls":
        matrices = _matrices_from_xls(content, base_name)
    elif extension in (".xlsx", ".xlsm") or content[:2] == b"PK":
        # Détecter les .ods ou .xlsb renommés d'après le contenu de l'archive ZIP.
        if content[:2] == b"PK" and extension not in (".xlsx", ".xlsm"):
            try:
                with zipfile.ZipFile(io.BytesIO(content)) as archive:
                    names = set(archive.namelist())
                    if "xl/workbook.bin" in names:
                        matrices = _matrices_from_xlsb(content)
                    elif "content.xml" in names and "xl/workbook.xml" not in names:
                        matrices = _matrices_from_ods(content)
                    else:
                        matrices = _matrices_from_xlsx(content)
            except Exception:
                matrices = _matrices_from_xlsx(content)
        else:
            matrices = _matrices_from_xlsx(content)
    else:
        matrices = [(base_name, _matrix_from_csv(content))]
    tables = []
    for name, matrix in matrices:
        table = table_from_matrix(name, matrix)
        if table:
            tables.append(table)
    if not tables:
        raise ValueError("Aucun tableau lisible dans ce fichier : la première ligne doit contenir les intitulés des colonnes.")
    return tables


# ----------------------------------------------------------------------------- détection source & colonnes


def detect_table_source(columns: List[str], name: str = "") -> Optional[Dict[str, str]]:
    """Reconnaît le logiciel d'origine d'après les intitulés de colonnes exportés."""
    norm_cols = {normalize_label(c) for c in columns if c}
    norm_name = normalize_label(name)

    def has_any(*terms: str) -> bool:
        return any(t in norm_cols or any(c.startswith(t + " ") for c in norm_cols) for t in terms)

    if "handle" in norm_cols and (has_any("sold by", "in stock", "points balance") or "default purchase cost" in norm_cols):
        return {"id": "loyverse", "label": "Loyverse"}
    if has_any("receipt number") and has_any("gross sales", "net sales"):
        return {"id": "loyverse", "label": "Loyverse"}
    if has_any("item name") and has_any("variations", "option set 1", "low stock threshold"):
        return {"id": "sumup", "label": "SumUp"}
    if has_any("transaction id") and has_any("price gross") and has_any("payment method"):
        return {"id": "sumup", "label": "SumUp"}
    if has_any("variant name") and has_any("option 1 name") and has_any("vat pct", "vat", "cost price"):
        return {"id": "zettle", "label": "Zettle"}
    if has_any("item name") and has_any("variation name") and has_any("gtin", "current quantity"):
        return {"id": "square", "label": "Square"}
    if has_any("product model") and has_any("product price", "product supply price", "product barcode"):
        return {"id": "hiboutik", "label": "Hiboutik"}
    if "title" in norm_cols and "handle" in norm_cols and has_any("variant price", "variant inventory qty", "variant sku"):
        return {"id": "shopify", "label": "Shopify"}
    if has_any("internal reference") and has_any("sales price") and has_any("quantity on hand"):
        return {"id": "odoo", "label": "Odoo"}
    if has_any("regular price") and "stock" in norm_cols and "categories" in norm_cols:
        return {"id": "woocommerce", "label": "WooCommerce"}
    if (has_any("transaction id", "id transaction") and has_any("montant", "net") and has_any("frais", "expediteur")) or (
        ("wave" in norm_name or "orange money" in norm_name) and has_any("montant", "amount")
    ):
        label = "Orange Money" if "orange" in norm_name else "Wave Business" if "wave" in norm_name else "Mobile Money"
        return {"id": "mobile_money", "label": label}
    return None


def _match_columns(columns: List[str], aliases: Dict[str, List[str]]) -> Dict[str, str]:
    """Associe chaque champ à la colonne dont l'intitulé correspond, sans réutiliser une colonne."""
    normalized = {column: normalize_label(column) for column in columns}
    mapping: Dict[str, str] = {}
    used = set()
    for exact in (True, False):
        for field, names in aliases.items():
            if field in mapping:
                continue
            for column, label in normalized.items():
                if column in used or not label:
                    continue
                if (exact and label in names) or (
                    not exact and any(label.startswith(name + " ") for name in names if len(name) > 2)
                ):
                    mapping[field] = column
                    used.add(column)
                    break
    return mapping


EXPENSE_SHEET_WORDS = ("depense", "charge", "frais", "sortie", "decaissement", "expense", "cost")
CUSTOMER_SHEET_WORDS = ("client", "debiteur", "dette", "credit", "customer", "contact")
SUPPLIER_SHEET_WORDS = ("fournisseur", "fournisseurs", "supplier", "suppliers", "grossiste", "vendor")


def guess_table(columns: List[str], name: str = "") -> Dict[str, Any]:
    """Reconnaissance par les intitulés de colonnes (et le nom de la feuille), sans IA."""
    sales_mapping = _match_columns(columns, SALE_ALIASES)
    product_mapping = _match_columns(columns, PRODUCT_ALIASES)
    expense_mapping = _match_columns(columns, EXPENSE_ALIASES)
    customer_mapping = _match_columns(columns, CUSTOMER_ALIASES)
    supplier_mapping = _match_columns(columns, SUPPLIER_ALIASES)

    sheet = normalize_label(name)
    expense_sheet = any(word in sheet for word in EXPENSE_SHEET_WORDS)
    customer_sheet = any(word in sheet for word in CUSTOMER_SHEET_WORDS)
    supplier_sheet = any(word in sheet for word in SUPPLIER_SHEET_WORDS)

    product_signals = sum(
        1 for field in ("sku", "barcode", "purchase_price", "selling_price", "min_stock") if field in product_mapping
    )
    supplier_specific = sum(
        1 for field in ("products_supplied", "payment_conditions", "delivery_delay", "contact_name", "balance_due")
        if field in supplier_mapping
    )
    if "name" in supplier_mapping and product_signals == 0 and (
        supplier_sheet or any(f in supplier_mapping for f in ("products_supplied", "payment_conditions", "delivery_delay"))
    ):
        confidence = 0.9 if supplier_sheet or supplier_specific >= 2 else 0.8
        return {"kind": KIND_SUPPLIERS, "mapping": supplier_mapping, "confidence": confidence}

    customer_signals = sum(
        1 for field in ("phone", "email", "debt", "loyalty_points", "credit_balance") if field in customer_mapping
    )
    if "name" in customer_mapping and product_signals == 0 and (
        customer_signals >= 1 and (
            customer_sheet or "phone" in customer_mapping or "email" in customer_mapping
            or "debt" in customer_mapping or "loyalty_points" in customer_mapping or "credit_balance" in customer_mapping
        )
    ):
        sales_like = "date" in sales_mapping and (
            "quantity" in sales_mapping or "unit_price" in sales_mapping or "product_name" in sales_mapping
        )
        if not sales_like:
            return {"kind": KIND_CUSTOMERS, "mapping": customer_mapping, "confidence": 0.9 if customer_signals >= 2 or customer_sheet else 0.8}

    sales_signals = sum(1 for field in ("quantity", "unit_price", "payment_method", "customer_name") if field in sales_mapping)
    category_label = normalize_label(expense_mapping.get("category"))
    payment_like = any(word in category_label for word in ("paiement", "payment", "reglement"))
    if "date" in expense_mapping and "amount" in expense_mapping and (
        expense_sheet or ("category" in expense_mapping and sales_signals == 0 and not payment_like)
    ):
        confidence = 0.9 if expense_sheet and ("category" in expense_mapping or "description" in expense_mapping) else 0.8
        return {"kind": KIND_EXPENSES, "mapping": expense_mapping, "confidence": confidence}

    sales_score = (
        (4 if "date" in sales_mapping else 0)
        + (2 if "total" in sales_mapping else 0)
        + sum(1 for field in ("payment_method", "reference", "customer_name") if field in sales_mapping)
    )
    stock_column = product_mapping.get("quantity")
    stock_specific = bool(stock_column) and "stock" in normalize_label(stock_column)
    products_score = (
        (3 if "name" in product_mapping else 0)
        + (2 if stock_specific else 0)
        + sum(1 for field in ("purchase_price", "sku", "barcode", "category_name", "min_stock") if field in product_mapping)
    )
    if "date" in sales_mapping and sales_score >= 5 and sales_score > products_score:
        return {"kind": KIND_SALES, "mapping": sales_mapping, "confidence": 0.9 if sales_score >= 6 else 0.75}
    if "date" in sales_mapping and ("total" in sales_mapping or "unit_price" in sales_mapping) and not stock_specific:
        return {"kind": KIND_SALES, "mapping": sales_mapping, "confidence": 0.7}
    if "name" in product_mapping and products_score >= 4:
        return {"kind": KIND_PRODUCTS, "mapping": product_mapping, "confidence": 0.85}
    if "name" in product_mapping and "selling_price" in product_mapping:
        return {"kind": KIND_PRODUCTS, "mapping": product_mapping, "confidence": 0.65}
    return {"kind": None, "mapping": {}, "confidence": 0.0}


def mapping_for_kind(columns: List[str], kind: str) -> Dict[str, str]:
    aliases = ALIASES_BY_KIND.get(kind)
    return _match_columns(columns, aliases) if aliases else {}


def _clean_sample(rows: List[Dict[str, Any]], limit: int = 8) -> List[Dict[str, str]]:
    sample = []
    for row in rows[:limit]:
        sample.append({str(key)[:60].replace("\n", " "): _cell_text(value)[:80].replace("\n", " ") for key, value in row.items()})
    return sample


def _extract_json(text: str) -> Any:
    text = (text or "").strip()
    if text.startswith("```"):
        text = text.split("\n", 1)[-1].rsplit("```", 1)[0]
    start = min([index for index in (text.find("{"), text.find("[")) if index != -1], default=-1)
    if start == -1:
        raise ValueError("Réponse de l'IA sans JSON")
    end = max(text.rfind("}"), text.rfind("]")) + 1
    return json.loads(text[start:end])


def _fields_description() -> str:
    return (
        "Champs d'un tableau de PRODUITS : name (nom, obligatoire), sku (référence), barcode (code-barres EAN/GTIN), "
        "quantity (stock actuel), purchase_price (prix d'achat), selling_price (prix de vente), "
        "category_name (catégorie), unit (unité), min_stock (stock minimum), tax_rate (taux TVA en %), "
        "plu_code (code PLU balance), image_url (URL photo), variant_name (variante taille/couleur), description.\n"
        "Champs d'un tableau de VENTES : date (obligatoire), time (heure si colonne séparée), "
        "product_name (article vendu), quantity, unit_price (prix unitaire), total (montant de la ligne "
        "ou de la vente), purchase_price (coût), payment_method (mode de paiement), customer_name (client), "
        "reference (numéro de ticket ou de facture).\n"
        "Champs d'un tableau de DÉPENSES (charges payées : loyer, salaires, transport, achats, factures…) : "
        "date (obligatoire), amount (montant, obligatoire), category (catégorie, nature ou poste), "
        "description (libellé ou motif), reference (numéro de pièce ou de facture).\n"
        "Champs d'un tableau de CLIENTS (fichier clients ou cahier de dettes) : name (nom, obligatoire), phone "
        "(téléphone), email, address (adresse), debt (dette ou solde restant dû), debt_date (date de la dette), "
        "loyalty_points (points fidélité), credit_balance (avoir ou avance client), notes, category.\n"
        "Champs d'un tableau de FOURNISSEURS : name (nom, obligatoire), contact_name (interlocuteur), phone "
        "(téléphone), email, address (adresse), products_supplied (produits fournis), payment_conditions "
        "(conditions de paiement), delivery_delay (délai livraison), balance_due (dette/solde fournisseur), notes."
    )


async def ai_classify_table(table: Dict[str, Any], model: Any) -> Dict[str, Any]:
    """L'IA reconnaît le type du tableau et associe les colonnes quand les règles n'ont pas suffi."""
    prompt = (
        "Tu aides un commerçant à reprendre les données de son ancien logiciel dans Stockman.\n"
        "Voici le début d'un tableau exporté. Dis s'il contient des produits (catalogue, stock), des "
        "ventes (historique daté), des dépenses (charges payées), des clients (avec leurs dettes) ou des "
        "fournisseurs, puis associe ses colonnes aux champs Stockman.\n\n"
        f"{_fields_description()}\n\n"
        "Règles : n'invente jamais de colonne ; utilise exactement les intitulés fournis ; si le tableau "
        "ne contient rien de tout cela, réponds \"unknown\". Réponds uniquement en JSON :\n"
        '{"kind": "products" | "sales" | "expenses" | "customers" | "suppliers" | "unknown", "mapping": {"champ": "Intitulé de colonne"}, "confidence": 0.0}\n\n'
        f"Feuille : {table.get('name')}\n"
        f"Colonnes : {json.dumps(table['columns'], ensure_ascii=False)}\n"
        f"Lignes : {json.dumps(_clean_sample(table['rows']), ensure_ascii=False)}"
    )
    response = await model.generate_content_async(prompt)
    payload = _extract_json(getattr(response, "text", ""))
    if not isinstance(payload, dict):
        raise ValueError("Réponse de l'IA inattendue")
    kind = payload.get("kind") if payload.get("kind") in DATA_KINDS else None
    allowed = ALIASES_BY_KIND.get(kind) or {}
    columns = set(table["columns"])
    mapping = {
        field: column for field, column in (payload.get("mapping") or {}).items()
        if field in allowed and column in columns
    }
    try:
        confidence = max(0.0, min(1.0, float(payload.get("confidence") or 0)))
    except (TypeError, ValueError):
        confidence = 0.0
    if kind and not all(field in mapping for field in REQUIRED_FIELDS[kind]):
        kind = None
    return {"kind": kind, "mapping": mapping if kind else {}, "confidence": confidence if kind else 0.0}


async def classify_table(table: Dict[str, Any], model: Any = None) -> Dict[str, Any]:
    if table.get("preset"):
        return dict(table["preset"])
    guess = guess_table(table["columns"], table.get("name") or "")
    if guess["kind"] and guess["confidence"] >= 0.75:
        return {**guess, "method": "rules"}
    if model is not None:
        try:
            result = await ai_classify_table(table, model)
            if result["kind"]:
                return {**result, "method": "ai"}
        except Exception as exc:
            logger.warning("Reconnaissance IA du tableau impossible : %s", exc)
    return {**guess, "method": "rules"}


async def ai_read_document(content: bytes, mime_type: str, filename: str, model: Any) -> List[Dict[str, Any]]:
    """PDF, photo de cahier ou capture d'écran : l'IA extrait des tableaux exploitables."""
    import base64

    today_str = utc_now().date().isoformat()
    prompt = (
        "Tu aides un commerçant à reprendre ses données dans Stockman à partir d'un document : "
        "export PDF, inventaire imprimé, page de cahier manuscrite OU capture d'écran d'un autre logiciel / application mobile "
        "(liste de produits, fiche clients/dettes, fournisseurs, historique des ventes, dépenses, ou écran récapitulatif comptable).\n"
        f"Date du jour : {today_str}.\n\n"
        f"{_fields_description()}\n\n"
        "Règles d'extraction :\n"
        "1. Recopie TOUS les articles/clients/fournisseurs/lignes visibles sans en oublier.\n"
        "2. Montants et quantités : nombres purs sans devise ni unité ('650 FCFA' -> 650, '4 sachet' -> quantity: 4, unit: 'sachet'). N'invente jamais un prix ou un stock absent.\n"
        "3. Dates : format AAAA-MM-JJ (avec AAAA-MM-JJTHH:MM si l'heure figure).\n"
        "4. Cartes produits : nom, prix de vente affiché, quantité, unité, variante si visible ; null si absent.\n"
        "5. Cartes clients : nom, téléphone, catégorie, dette (sinon 0), points fidélité, avoir/avance, notes et debt_date.\n"
        "6. Écran récapitulatif comptable sans liste de tickets : crée un tableau avec is_summary: true et une note explicative.\n"
        "7. Ignore les lignes 'Total' à l'intérieur d'un tableau détaillé.\n"
        "8. Si vraiment rien n'est lisible, explique brièvement pourquoi dans unreadable_reason.\n\n"
        "Réponds uniquement en JSON :\n"
        '{"tables": [{"kind": "products" | "sales" | "expenses" | "customers" | "suppliers", "title": "titre court", "is_summary": false, "note": "note optionnelle", "rows": [{"champ": valeur}]}], "unreadable_reason": null}'
    )
    part = {"mime_type": mime_type, "data": base64.b64encode(content).decode("ascii")}
    response = await model.generate_content_async([prompt, part])
    payload = _extract_json(getattr(response, "text", ""))
    tables = []
    for index, item in enumerate((payload or {}).get("tables") or []):
        kind = item.get("kind")
        if kind not in DATA_KINDS:
            continue
        allowed = ALIASES_BY_KIND[kind]
        rows = [
            {field: value for field, value in row.items() if field in allowed}
            for row in (item.get("rows") or []) if isinstance(row, dict)
        ]
        rows = [row for row in rows if any(_cell_text(value) for value in row.values())][:MAX_ROWS_PER_TABLE]
        if not rows:
            continue
        columns = [field for field in allowed if any(field in row for row in rows)]
        mapping = {field: field for field in columns}
        is_summary = bool(item.get("is_summary"))
        note = str(item.get("note") or "").strip() or (
            "Données extraites depuis un écran récapitulatif (totaux globaux). Vérifiez ou modifiez avant d'importer."
            if is_summary else None
        )
        tables.append({
            "name": item.get("title") or f"{filename} ({index + 1})",
            "columns": columns,
            "rows": rows,
            "is_summary": is_summary,
            "note": note,
            "preset": {"kind": kind, "mapping": mapping, "confidence": 0.75, "method": "ai_document"},
        })
    if not tables:
        reason = str((payload or {}).get("unreadable_reason") or "").strip()
        if reason:
            raise ValueError(f"Document non exploitable ({filename}) : {reason}")
        raise ValueError("L'IA n'a trouvé aucune donnée lisible dans ce document.")
    return tables


async def parse_free_text_to_tables(text: str, model: Any = None) -> List[Dict[str, Any]]:
    """Transforme un texte collé ou dicté à la voix en tableaux Stockman (sans inventer de chiffres)."""
    cleaned = (text or "").strip()
    if len(cleaned) < 3:
        raise ValueError("Le texte saisi ou dicté est trop court.")

    if model is not None:
        today_str = utc_now().date().isoformat()
        prompt = (
            "Tu aides un commerçant à reprendre ses données à partir d'un texte collé (message WhatsApp, note) "
            "ou d'une dictée vocale. Classe les informations en tableaux : products, customers, suppliers, sales ou expenses.\n"
            f"Date du jour : {today_str}.\n\n"
            f"{_fields_description()}\n\n"
            "Règle absolue : n'invente JAMAIS de prix, quantité, téléphone ou dette absents du texte (laisse le champ absent ou null).\n"
            "Réponds uniquement en JSON :\n"
            '{"tables": [{"kind": "products" | "customers" | "suppliers" | "sales" | "expenses", "title": "titre court", "rows": [{"champ": valeur}]}]}'
            f"\n\nTexte :\n{cleaned[:12000]}"
        )
        try:
            response = await model.generate_content_async(prompt)
            payload = _extract_json(getattr(response, "text", ""))
            raw_tables = payload if isinstance(payload, list) else ((payload or {}).get("tables") if isinstance(payload, dict) else [])
            tables: List[Dict[str, Any]] = []
            for idx, item in enumerate(raw_tables or []):
                kind = item.get("kind")
                if kind not in DATA_KINDS:
                    continue
                allowed = ALIASES_BY_KIND[kind]
                rows = [
                    {field: value for field, value in row.items() if field in allowed and value not in (None, "")}
                    for row in (item.get("rows") or []) if isinstance(row, dict)
                ]
                rows = [row for row in rows if any(_cell_text(v) for v in row.values())]
                if not rows:
                    continue
                columns = [field for field in allowed if any(field in row for row in rows)]
                mapping = {field: field for field in columns}
                tables.append({
                    "name": item.get("title") or item.get("name") or f"Dictée / texte ({idx + 1})",
                    "columns": columns,
                    "rows": rows,
                    "preset": {"kind": kind, "mapping": mapping, "confidence": 0.75, "method": "ai_document"},
                })
            if tables:
                return tables
        except Exception as exc:
            logger.warning("Extraction IA texte libre impossible, bascule vers parseur simple : %s", exc)

    # Parseur déterministe de secours : lignes « Nom, stock N, prix P » sans inventer les champs absents.
    fallback_rows: List[Dict[str, Any]] = []
    for raw_line in re.split(r"[\r\n;]+", cleaned):
        line = re.sub(r"^[\-\*\•\d\.\)\s]+", "", raw_line).strip()
        if len(line) < 2:
            continue
        row: Dict[str, Any] = {}
        qty_match = re.search(r"\b(?:stock|qte|qté|quantité|quantite)\s*[:=]?\s*(\d+(?:[.,]\d+)?)", line, re.I)
        if qty_match:
            row["quantity"] = parse_number(qty_match.group(1))
        buy_match = re.search(r"\b(?:achat|pa|prix\s*d[' ]?achat|coût|cout)\s*[:=]?\s*(\d[\d\s.,]*)", line, re.I)
        if buy_match:
            row["purchase_price"] = parse_number(buy_match.group(1))
        sell_match = re.search(r"\b(?:vente|pv|prix\s*de\s*vente|prix)\s*[:=]?\s*(\d[\d\s.,]*)", line, re.I)
        if sell_match:
            row["selling_price"] = parse_number(sell_match.group(1))
        name_part = re.split(
            r"[,|]|\b(?:stock|qte|qté|quantité|quantite|achat|pa|vente|pv|prix)\b",
            line,
            maxsplit=1,
            flags=re.I,
        )[0].strip(" :-")
        if name_part:
            row["name"] = name_part
            fallback_rows.append(row)

    if not fallback_rows:
        raise ValueError("Aucune ligne exploitable détectée dans ce texte.")
    columns = [field for field in PRODUCT_ALIASES if any(field in row for row in fallback_rows)]
    return [{
        "name": "Texte / dictée vocale",
        "columns": columns,
        "rows": fallback_rows,
        "preset": {"kind": KIND_PRODUCTS, "mapping": {f: f for f in columns}, "confidence": 0.6, "method": "ai_document"},
    }]


# ----------------------------------------------------------------------------- préparation


def _value(row: Dict[str, Any], mapping: Dict[str, str], field: str) -> Any:
    column = mapping.get(field)
    return row.get(column) if column else None


def _product_index(products: List[Dict[str, Any]]) -> Dict[str, Any]:
    by_code = {}
    for product in products:
        for code in (product.get("sku"), product.get("barcode")):
            if code:
                by_code[normalize_label(code)] = product
    return {
        "products": products,
        "by_code": by_code,
        "by_name": {normalize_label(p.get("name")): p for p in products if p.get("name")},
    }


def find_product(index: Dict[str, Any], name: Any, code: Any = None) -> Optional[Dict[str, Any]]:
    if code and normalize_label(code) in index["by_code"]:
        return index["by_code"][normalize_label(code)]
    label = normalize_label(name)
    if not label:
        return None
    if label in index["by_name"]:
        return index["by_name"][label]
    best, best_score = None, 0.0
    for product in index["products"]:
        score = product_name_similarity(str(name), str(product.get("name") or ""))
        if score > best_score:
            best, best_score = product, score
    return best if best_score >= PRODUCT_MATCH_THRESHOLD else None


def _clean_variant_label(value: Any) -> str:
    text = _cell_text(value)
    if text.lower() in ("default title", "default", "standard", ""):
        return ""
    return text


def _parse_gallery_urls(main_image: Optional[str], raw_gallery: Any, variant_images: List[Optional[str]]) -> List[str]:
    candidates: List[str] = []
    if main_image:
        candidates.append(main_image)
    raw_text = _cell_text(raw_gallery)
    if raw_text:
        parts = raw_text.split("|") if "|" in raw_text else (raw_text.split(",") if raw_text.count("http") > 1 else [raw_text])
        for part in parts:
            cleaned = _clean_image_url(part.strip())
            if cleaned:
                candidates.append(cleaned)
    for v_img in variant_images:
        if v_img:
            candidates.append(v_img)
    out: List[str] = []
    seen = set()
    for url in candidates:
        if url not in seen:
            seen.add(url)
            out.append(url)
            if len(out) >= 10:
                break
    return out


def _parse_collections_list(value: Any) -> List[str]:
    text = _cell_text(value)
    if not text:
        return []
    parts = text.split("|") if "|" in text else text.split(",")
    out: List[str] = []
    seen = set()
    for part in parts:
        clean = " ".join(part.split()).strip()
        if clean and clean.casefold() not in seen:
            seen.add(clean.casefold())
            out.append(clean[:120])
    return out


def _merge_variant_quantities(new_variants: List[Dict[str, Any]], existing_variants: List[Dict[str, Any]]) -> float:
    """Conserve les stocks existants des variantes correspondantes lors d'une mise à jour."""
    by_code: Dict[str, float] = {}
    by_name: Dict[str, float] = {}
    for ev in existing_variants or []:
        if not isinstance(ev, dict):
            continue
        q = float(ev.get("quantity") or 0)
        for k in (ev.get("sku"), ev.get("barcode")):
            if k:
                by_code[normalize_label(k)] = q
        if ev.get("name"):
            by_name[normalize_label(ev.get("name"))] = q
    total = 0.0
    for nv in new_variants:
        matched_qty: Optional[float] = None
        for k in (nv.get("sku"), nv.get("barcode")):
            if k and normalize_label(k) in by_code:
                matched_qty = by_code[normalize_label(k)]
                break
        if matched_qty is None and nv.get("name") and normalize_label(nv.get("name")) in by_name:
            matched_qty = by_name[normalize_label(nv.get("name"))]
        if matched_qty is not None:
            nv["quantity"] = int(matched_qty) if matched_qty.is_integer() else matched_qty
        total += float(nv.get("quantity") or 0)
    return int(total) if total.is_integer() else total


def _build_product_update_patch(
    prepared: Dict[str, Any],
    existing: Dict[str, Any],
    *,
    preserve_stock_on_update: bool = False,
) -> Tuple[Dict[str, Any], bool]:
    """Construit le patch de mise à jour d'un produit existant sans écraser les champs non fournis."""
    patch: Dict[str, Any] = {}
    qty_changed = False
    for field in (
        "purchase_price", "selling_price", "compare_at_price", "weight_kg",
        "min_stock", "unit", "description", "category_name", "subcategory",
        "sku", "barcode", "tax_rate", "plu_code", "online_status",
    ):
        if field in prepared and prepared[field] not in (None, ""):
            patch[field] = prepared[field]
    if prepared.get("images"):
        imgs = list(prepared["images"])[:10]
        patch["images"] = imgs
        patch["image"] = imgs[0]
        patch["image_count"] = len(imgs)
    elif "image" in prepared and prepared["image"]:
        patch["image"] = prepared["image"]
        patch["images"] = [prepared["image"]]
        patch["image_count"] = 1
    if not preserve_stock_on_update and "quantity" in prepared and prepared["quantity"] is not None:
        patch["quantity"] = prepared["quantity"]
        qty_changed = float(prepared["quantity"]) != float(existing.get("quantity") or 0)
    if prepared.get("has_variants") and prepared.get("variants"):
        variants_copy = [dict(v) for v in prepared["variants"]]
        patch["has_variants"] = True
        patch["options"] = list(prepared.get("options") or [])[:3]
        if preserve_stock_on_update:
            total_qty = _merge_variant_quantities(variants_copy, list(existing.get("variants") or []))
            patch["variants"] = variants_copy
            patch["quantity"] = total_qty
            qty_changed = False
        else:
            patch["variants"] = variants_copy
            patch["quantity"] = prepared["quantity"]
            qty_changed = float(prepared["quantity"]) != float(existing.get("quantity") or 0)
    return patch, qty_changed


def prepare_products(
    rows: List[Dict[str, Any]],
    mapping: Dict[str, str],
    existing: List[Dict[str, Any]],
    duplicate_mode: str = "skip",
    preserve_stock_on_update: bool = False,
) -> Dict[str, Any]:
    """Lignes de produits au format attendu par l'import, avec regroupement multi-variantes (jusqu'à 3 options) et mode skip/update."""
    index = _product_index(existing)
    seen = set()
    ready: List[Dict[str, Any]] = []
    updates: List[Dict[str, Any]] = []
    skipped: List[Dict[str, Any]] = []
    errors: List[Dict[str, Any]] = []

    has_handle_col = "handle" in mapping
    has_variant_cols = any(k in mapping for k in ("variant_name", "option1_value", "option2_value", "option3_value"))
    use_grouping = has_handle_col or has_variant_cols

    if use_grouping:
        # Regrouper les lignes par `handle` (en propageant nom/catégorie/image/TVA/galerie de la ligne mère)
        # ou par nom normalisé lorsque les variantes sont présentes sans colonne `handle`.
        carried_by_handle: Dict[str, Dict[str, Any]] = {}
        groups_order: List[str] = []
        groups_map: Dict[str, List[Tuple[int, Dict[str, Any]]]] = {}

        for position, row in enumerate(rows):
            line = position + 2
            handle = _cell_text(_value(row, mapping, "handle")) if has_handle_col else ""
            raw_name = _cell_text(_value(row, mapping, "name"))
            if raw_name and normalize_label(raw_name) in SKIPPED_NAMES:
                continue
            if handle:
                carried = carried_by_handle.setdefault(handle, {})
                for f in ("name", "category_name", "subcategory", "collections", "description", "image_url", "gallery_urls", "tax_rate", "unit", "online_status"):
                    val = _cell_text(_value(row, mapping, f)) if f in mapping else ""
                    if val:
                        carried[f] = val
                effective_name = raw_name or carried.get("name", "")
            else:
                effective_name = raw_name
                carried = {}

            if not effective_name:
                errors.append({"row": line, "row_index": position, "error": "Nom du produit manquant"})
                continue

            raw_status = (_cell_text(_value(row, mapping, "online_status")) or carried.get("online_status", "")).lower()
            enriched_row = {
                "position": position,
                "line": line,
                "handle": handle,
                "name": effective_name,
                "sku": _cell_text(_value(row, mapping, "sku")),
                "barcode": _cell_text(_value(row, mapping, "barcode")),
                "quantity": parse_number(_value(row, mapping, "quantity")),
                "purchase_price": parse_number(_value(row, mapping, "purchase_price")),
                "selling_price": parse_number(_value(row, mapping, "selling_price")),
                "compare_at_price": parse_number(_value(row, mapping, "compare_at_price")),
                "weight_kg": parse_number(_value(row, mapping, "weight_kg")),
                "min_stock": parse_number(_value(row, mapping, "min_stock")),
                "category_name": _cell_text(_value(row, mapping, "category_name")) or carried.get("category_name", ""),
                "subcategory": _cell_text(_value(row, mapping, "subcategory")) or carried.get("subcategory", ""),
                "collections": _parse_collections_list(_value(row, mapping, "collections") or carried.get("collections", "")),
                "unit": _cell_text(_value(row, mapping, "unit")) or carried.get("unit", ""),
                "description": _cell_text(_value(row, mapping, "description")) or carried.get("description", ""),
                "image": _clean_image_url(_value(row, mapping, "image_url") or carried.get("image_url")),
                "gallery_urls": _cell_text(_value(row, mapping, "gallery_urls")) or carried.get("gallery_urls", ""),
                "variant_image_url": _clean_image_url(_value(row, mapping, "variant_image_url")),
                "tax_rate": _clean_tax_rate(_value(row, mapping, "tax_rate") or carried.get("tax_rate")),
                "plu_code": _cell_text(_value(row, mapping, "plu_code"))[:8],
                "online_status": raw_status if raw_status in ("online", "draft") else "",
                "variant_name": _clean_variant_label(_value(row, mapping, "variant_name")),
                "option1_name": _cell_text(_value(row, mapping, "option1_name")),
                "option1_value": _clean_variant_label(_value(row, mapping, "option1_value")),
                "option2_name": _cell_text(_value(row, mapping, "option2_name")),
                "option2_value": _clean_variant_label(_value(row, mapping, "option2_value")),
                "option3_name": _cell_text(_value(row, mapping, "option3_name")),
                "option3_value": _clean_variant_label(_value(row, mapping, "option3_value")),
            }
            if any(enriched_row[f] is not None and enriched_row[f] < 0 for f in ("quantity", "purchase_price", "selling_price", "min_stock")):
                errors.append({"row": line, "row_index": position, "error": "Prix ou quantité négative non autorisée"})
                continue

            if handle:
                gkey = f"handle:{normalize_label(handle)}"
            elif enriched_row["variant_name"] or enriched_row["option1_value"] or enriched_row["option2_value"] or enriched_row["option3_value"]:
                gkey = f"name:{normalize_label(effective_name)}"
            else:
                gkey = f"row:{position}"

            if gkey not in groups_map:
                groups_map[gkey] = []
                groups_order.append(gkey)
            groups_map[gkey].append((position, enriched_row))

        for gkey in groups_order:
            items = groups_map[gkey]
            first = items[0][1]
            first_line = first["line"]
            name = first["name"]
            is_multi = len(items) > 1 or any(
                it[1]["variant_name"] or it[1]["option1_value"] or it[1]["option2_value"] or it[1]["option3_value"] for it in items
            )

            prepared: Dict[str, Any] = {"name": name}
            for field in ("purchase_price", "selling_price", "compare_at_price", "weight_kg", "quantity", "min_stock", "tax_rate"):
                if first[field] is not None:
                    prepared[field] = first[field]
            for field in ("category_name", "subcategory", "unit", "description", "sku", "barcode", "plu_code", "online_status"):
                if first[field]:
                    prepared[field] = first[field]
            if first["handle"]:
                prepared["source_handle"] = first["handle"]
            if first["collections"]:
                prepared["collections"] = first["collections"]

            images = _parse_gallery_urls(
                first["image"],
                first["gallery_urls"],
                [it[1]["variant_image_url"] for it in items],
            )
            if images:
                prepared["image"] = images[0]
                prepared["images"] = images

            if is_multi and (len(items) > 1 or first["variant_name"] or first["option1_value"] or first["option2_value"] or first["option3_value"]):
                opt1_name = next((it[1]["option1_name"] for it in items if it[1]["option1_name"]), "") or "Option"
                opt2_name = next((it[1]["option2_name"] for it in items if it[1]["option2_name"]), "") or "Option 2"
                opt3_name = next((it[1]["option3_name"] for it in items if it[1]["option3_name"]), "") or "Option 3"
                opt1_vals: List[str] = []
                opt2_vals: List[str] = []
                opt3_vals: List[str] = []
                variants: List[Dict[str, Any]] = []
                for _, item in items[:100]:
                    o1, o2, o3 = item["option1_value"], item["option2_value"], item["option3_value"]
                    opt_values = [v for v in (o1, o2, o3) if v]
                    if o1 and o1 not in opt1_vals:
                        opt1_vals.append(o1)
                    if o2 and o2 not in opt2_vals:
                        opt2_vals.append(o2)
                    if o3 and o3 not in opt3_vals:
                        opt3_vals.append(o3)
                    v_name = item["variant_name"] or (" / ".join(opt_values) if opt_values else item["sku"] or "Standard")
                    v_qty = float(item["quantity"] or 0)
                    v_doc: Dict[str, Any] = {
                        "variant_id": f"var_{uuid.uuid4().hex[:12]}",
                        "name": v_name,
                        "option_values": opt_values,
                        "sku": item["sku"] or None,
                        "barcode": item["barcode"] or None,
                        "quantity": int(v_qty) if v_qty.is_integer() else v_qty,
                        "purchase_price": item["purchase_price"],
                        "selling_price": item["selling_price"],
                        "is_active": True,
                    }
                    if item["variant_image_url"] and item["variant_image_url"] in images:
                        v_doc["image_index"] = images.index(item["variant_image_url"])
                    variants.append(v_doc)
                options: List[Dict[str, Any]] = []
                if opt1_vals:
                    options.append({"name": opt1_name, "values": opt1_vals})
                if opt2_vals:
                    options.append({"name": opt2_name, "values": opt2_vals})
                if opt3_vals:
                    options.append({"name": opt3_name, "values": opt3_vals})
                prepared["has_variants"] = True
                prepared["options"] = options[:3]
                prepared["variants"] = variants
                total_qty = sum(float(v["quantity"] or 0) for v in variants)
                prepared["quantity"] = int(total_qty) if total_qty.is_integer() else total_qty
                # Les codes variantes ne doivent pas rentrer en collision avec un SKU parent.
                if len(items) > 1:
                    prepared.pop("sku", None)
                    prepared.pop("barcode", None)

            dedupe_key = normalize_label(prepared.get("barcode") or prepared.get("sku")) or normalize_label(name)
            if dedupe_key in seen:
                skipped.append({"row": first_line, "name": name, "reason": "Ligne en double dans le fichier"})
                continue
            seen.add(dedupe_key)
            match = find_product(index, name, prepared.get("barcode") or prepared.get("sku"))
            if match:
                if duplicate_mode == "update":
                    patch, qty_changed = _build_product_update_patch(
                        prepared, match, preserve_stock_on_update=preserve_stock_on_update,
                    )
                    if patch:
                        updates.append({
                            "product_id": match["product_id"],
                            "name": match.get("name") or name,
                            "patch": patch,
                            "previous_quantity": float(match.get("quantity") or 0),
                            "quantity_changed": qty_changed,
                            "source_handle": prepared.get("source_handle"),
                            "collections": prepared.get("collections") or [],
                        })
                    else:
                        skipped.append({"row": first_line, "name": name, "reason": "Aucune nouvelle donnée à mettre à jour"})
                else:
                    skipped.append({"row": first_line, "name": name, "reason": f"Déjà dans votre catalogue : {match.get('name')}"})
                continue
            ready.append(prepared)
        return {"rows": ready, "updates": updates, "skipped": skipped, "errors": errors}

    # Mode simple (sans colonne handle / variante) — identique au comportement historique.
    for position, row in enumerate(rows):
        line = position + 2
        name = _cell_text(_value(row, mapping, "name"))
        if not name or normalize_label(name) in SKIPPED_NAMES:
            if name:
                continue
            errors.append({"row": line, "row_index": position, "error": "Nom du produit manquant"})
            continue
        sku = _cell_text(_value(row, mapping, "sku"))
        barcode = _cell_text(_value(row, mapping, "barcode"))
        parsed_nums: Dict[str, float] = {}
        has_negative = False
        for field in ("purchase_price", "selling_price", "compare_at_price", "weight_kg", "quantity", "min_stock"):
            number = parse_number(_value(row, mapping, field))
            if number is not None:
                if number < 0:
                    has_negative = True
                    break
                parsed_nums[field] = number
        if has_negative:
            errors.append({"row": line, "row_index": position, "error": "Prix ou quantité négative non autorisée"})
            continue
        key = normalize_label(barcode or sku) or normalize_label(name)
        if key in seen:
            skipped.append({"row": line, "name": name, "reason": "Ligne en double dans le fichier"})
            continue
        seen.add(key)
        prepared = {"name": name, **parsed_nums}
        for field in ("category_name", "subcategory", "unit", "description"):
            text = _cell_text(_value(row, mapping, field))
            if text:
                prepared[field] = text
        col_list = _parse_collections_list(_value(row, mapping, "collections"))
        if col_list:
            prepared["collections"] = col_list
        if sku:
            prepared["sku"] = sku
        if barcode:
            prepared["barcode"] = barcode
        image_url = _clean_image_url(_value(row, mapping, "image_url"))
        images = _parse_gallery_urls(image_url, _value(row, mapping, "gallery_urls"), [])
        if images:
            prepared["image"] = images[0]
            prepared["images"] = images
        tax_rate = _clean_tax_rate(_value(row, mapping, "tax_rate"))
        if tax_rate is not None:
            prepared["tax_rate"] = tax_rate
        plu_code = _cell_text(_value(row, mapping, "plu_code"))[:8]
        if plu_code:
            prepared["plu_code"] = plu_code

        match = find_product(index, name, barcode or sku)
        if match:
            if duplicate_mode == "update":
                patch, qty_changed = _build_product_update_patch(
                    prepared, match, preserve_stock_on_update=preserve_stock_on_update,
                )
                if patch:
                    updates.append({
                        "product_id": match["product_id"],
                        "name": match.get("name") or name,
                        "patch": patch,
                        "previous_quantity": float(match.get("quantity") or 0),
                        "quantity_changed": qty_changed,
                        "collections": prepared.get("collections") or [],
                    })
                else:
                    skipped.append({"row": line, "name": name, "reason": "Aucune nouvelle donnée à mettre à jour"})
            else:
                skipped.append({"row": line, "name": name, "reason": f"Déjà dans votre catalogue : {match.get('name')}"})
            continue
        ready.append(prepared)
    return {"rows": ready, "updates": updates, "skipped": skipped, "errors": errors}


def _sale_line(row: Dict[str, Any], mapping: Dict[str, str], line: int) -> Dict[str, Any]:
    moment, has_time = parse_date(_value(row, mapping, "date"))
    if moment is None:
        raise ValueError("Date absente ou illisible")
    if "time" in mapping and not has_time:
        clock = parse_time(_value(row, mapping, "time"))
        if clock:
            moment = moment.replace(hour=clock.hour, minute=clock.minute, second=0)
            has_time = True
    if moment > utc_now() + timedelta(days=1):
        raise ValueError("Date dans le futur")
    if moment.year < 2000:
        raise ValueError("Date trop ancienne")
    quantity = parse_number(_value(row, mapping, "quantity"))
    unit_price = parse_number(_value(row, mapping, "unit_price"))
    total = parse_number(_value(row, mapping, "total"))
    if quantity is None or quantity == 0:
        quantity = 1.0
    if total is None and unit_price is not None:
        total = round(quantity * unit_price, 2)
    if total is None:
        raise ValueError("Montant absent")
    if total < 0 or quantity < 0:
        raise ValueError("Montant ou quantité négatif (retour ou avoir non repris)")
    if unit_price is None:
        unit_price = round(total / quantity, 2) if quantity else total
    return {
        "line": line,
        "moment": moment,
        "has_time": has_time,
        "product_name": _cell_text(_value(row, mapping, "product_name")),
        "quantity": quantity,
        "unit_price": unit_price,
        "total": round(total, 2),
        "purchase_price": parse_number(_value(row, mapping, "purchase_price")),
        "payment_method": normalize_payment_method(_value(row, mapping, "payment_method")),
        "customer_name": _cell_text(_value(row, mapping, "customer_name")),
        "reference": _cell_text(_value(row, mapping, "reference")),
    }


def _group_key(line: Dict[str, Any]) -> Tuple:
    if line["reference"]:
        return ("ref", line["reference"])
    if line["has_time"]:
        return ("time", line["moment"].replace(second=0, microsecond=0).isoformat(), line["customer_name"])
    return ("line", line["line"])


def sale_fingerprint(sale: Dict[str, Any]) -> str:
    parts = [
        sale.get("import_reference") or "",
        _as_utc(sale["created_at"]).strftime("%Y-%m-%dT%H:%M"),
        f"{float(sale.get('total_amount') or 0):.2f}",
        "|".join(sorted(f"{normalize_label(item.get('product_name'))}:{float(item.get('quantity') or 0):g}" for item in sale.get("items") or [])),
    ]
    return hashlib.sha256("#".join(parts).encode("utf-8")).hexdigest()[:32]


def prepare_sales(
    rows: List[Dict[str, Any]],
    mapping: Dict[str, str],
    products: List[Dict[str, Any]],
    owner_id: str,
    store_id: str,
    unnamed_label: str = "Ventes reprises",
    customers: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    index = _product_index(products)
    customer_index = _customer_index(customers or [])
    groups: Dict[Tuple, List[Dict[str, Any]]] = {}
    errors = []
    skipped_totals = 0
    for position, row in enumerate(rows):
        line_number = position + 2
        try:
            line = _sale_line(row, mapping, line_number)
        except ValueError as exc:
            first_text = next((normalize_label(value) for value in row.values() if isinstance(value, str) and value.strip()), "")
            if first_text in SKIPPED_NAMES or first_text.startswith("total"):
                skipped_totals += 1
                continue
            errors.append({"row": line_number, "row_index": position, "error": str(exc)})
            continue
        groups.setdefault(_group_key(line), []).append(line)

    sales = []
    matched = unmatched = 0
    unmatched_names: Dict[str, int] = {}
    for lines in groups.values():
        items = []
        for line in lines:
            product = find_product(index, line["product_name"]) if line["product_name"] else None
            if line["product_name"]:
                if product:
                    matched += 1
                else:
                    unmatched += 1
                    unmatched_names[line["product_name"]] = unmatched_names.get(line["product_name"], 0) + 1
            purchase_price = line["purchase_price"]
            if purchase_price is None and product:
                purchase_price = float(product.get("purchase_price") or 0)
            items.append({
                "product_id": product.get("product_id") if product else "",
                "product_name": (product.get("name") if product else line["product_name"]) or unnamed_label,
                "quantity": line["quantity"],
                "purchase_price": float(purchase_price or 0),
                "selling_price": line["unit_price"],
                "discount_amount": 0.0,
                "total": line["total"],
                "tax_rate": 0.0,
                "tax_amount": 0.0,
            })
        first = lines[0]
        total = round(sum(item["total"] for item in items), 2)
        payments: Dict[str, float] = {}
        for line in lines:
            payments[line["payment_method"]] = round(payments.get(line["payment_method"], 0) + line["total"], 2)
        payment_method = max(payments, key=payments.get)
        sale = {
            "sale_id": f"sale_{uuid.uuid4().hex[:12]}",
            "user_id": owner_id,
            "store_id": store_id,
            "items": items,
            "total_amount": total,
            "discount_amount": 0.0,
            "payment_method": payment_method,
            "payments": [{"method": method, "amount": amount} for method, amount in payments.items()],
            "customer_id": None,
            "customer_name": next((line["customer_name"] for line in lines if line["customer_name"]), None),
            "created_at": min(line["moment"] for line in lines),
            "status": "completed",
            "source": IMPORT_SOURCE,
            "tax_total": 0.0,
            "tax_mode": "ttc",
            "subtotal_ht": total,
            "service_type": "takeaway",
            "import_reference": first["reference"] or None,
        }
        if sale["customer_name"]:
            customer = find_customer(customer_index, sale["customer_name"])
            if customer:
                sale["customer_id"] = customer.get("customer_id")
                sale["customer_name"] = customer.get("name") or sale["customer_name"]
        sale["import_fingerprint"] = sale_fingerprint(sale)
        sales.append(sale)
    sales.sort(key=lambda sale: sale["created_at"])
    return {
        "sales": sales,
        "errors": errors,
        "skipped_totals": skipped_totals,
        "matched_lines": matched,
        "unmatched_lines": unmatched,
        "unmatched_names": sorted(unmatched_names, key=unmatched_names.get, reverse=True)[:10],
    }


def expense_category_from_rules(label: Any) -> Optional[str]:
    text = f" {normalize_label(label)} "
    if not text.strip():
        return None
    for key, words in EXPENSE_CATEGORY_KEYWORDS.items():
        if any(f" {word} " in text for word in words):
            return key
    return None


def _expense_label(row: Dict[str, Any], mapping: Dict[str, str]) -> str:
    return _cell_text(_value(row, mapping, "category")) or _cell_text(_value(row, mapping, "description"))


def expense_labels_to_classify(rows: List[Dict[str, Any]], mapping: Dict[str, str], limit: int = 300) -> List[str]:
    labels: List[str] = []
    seen = set()
    for row in rows:
        label = _expense_label(row, mapping)
        key = normalize_label(label)
        if not key or key in seen or key in SKIPPED_NAMES or key.startswith("total") or expense_category_from_rules(label):
            continue
        seen.add(key)
        labels.append(label[:80])
        if len(labels) >= limit:
            break
    return labels


async def ai_classify_expense_labels(labels: List[str], model: Any) -> Dict[str, str]:
    if not labels or model is None:
        return {}
    prompt = (
        "Tu aides un commerçant à reprendre ses dépenses dans Stockman. Range chaque libellé dans une catégorie : "
        "rent (loyer), salary (salaires, personnel), transport (transport, carburant, livraison), merchandise "
        "(achats de marchandises, approvisionnement), electricity (électricité), water (eau), internet "
        "(internet, téléphone), other (autre). Si le libellé est déjà un nom de catégorie clair qui n'entre dans "
        "aucune de ces cases (par exemple « Publicité » ou « Impôts »), réponds \"keep\".\n"
        "Réponds uniquement en JSON : {\"libellé\": \"catégorie\"}.\n\n"
        f"Libellés : {json.dumps(labels, ensure_ascii=False)}"
    )
    response = await model.generate_content_async(prompt)
    payload = _extract_json(getattr(response, "text", ""))
    allowed = set(DEFAULT_EXPENSE_CATEGORIES) | {"keep"}
    return {
        normalize_label(label): category for label, category in (payload or {}).items()
        if isinstance(category, str) and category in allowed and normalize_label(label)
    } if isinstance(payload, dict) else {}


def _clean_category_name(label: str) -> str:
    text = " ".join(str(label or "").split())[:40]
    return text[:1].upper() + text[1:] if text else "other"


def resolve_expense_category(row: Dict[str, Any], mapping: Dict[str, str], ai_map: Dict[str, str]) -> str:
    category_text = _cell_text(_value(row, mapping, "category"))
    label = category_text or _cell_text(_value(row, mapping, "description"))
    rule = expense_category_from_rules(label)
    if rule:
        return rule
    choice = ai_map.get(normalize_label(label))
    if choice and choice != "keep":
        return choice
    if category_text and (choice == "keep" or choice is None):
        return _clean_category_name(category_text)
    return "other"


def expense_fingerprint(expense: Dict[str, Any]) -> str:
    parts = [
        expense.get("import_reference") or "",
        _as_utc(expense["created_at"]).strftime("%Y-%m-%d"),
        f"{float(expense.get('amount') or 0):.2f}",
        normalize_label(expense.get("category")),
        normalize_label(expense.get("description")),
    ]
    return hashlib.sha256("#".join(parts).encode("utf-8")).hexdigest()[:32]


def prepare_expenses(
    rows: List[Dict[str, Any]],
    mapping: Dict[str, str],
    owner_id: str,
    store_id: str,
    ai_map: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    expenses, errors = [], []
    skipped_totals = 0
    for position, row in enumerate(rows):
        line = position + 2
        label = normalize_label(_expense_label(row, mapping))
        moment, _has_time = parse_date(_value(row, mapping, "date"))
        amount = parse_number(_value(row, mapping, "amount"))
        if moment is None and (label in SKIPPED_NAMES or label.startswith("total")):
            skipped_totals += 1
            continue
        if moment is None:
            errors.append({"row": line, "row_index": position, "error": "Date absente ou illisible"})
            continue
        if moment > utc_now() + timedelta(days=1):
            errors.append({"row": line, "row_index": position, "error": "Date dans le futur"})
            continue
        if moment.year < 2000:
            errors.append({"row": line, "row_index": position, "error": "Date trop ancienne"})
            continue
        if amount is None or amount == 0:
            errors.append({"row": line, "row_index": position, "error": "Montant absent"})
            continue
        if amount < 0:
            errors.append({"row": line, "row_index": position, "error": "Montant négatif (remboursement non repris)"})
            continue
        description = _cell_text(_value(row, mapping, "description"))
        reference = _cell_text(_value(row, mapping, "reference"))
        expense = {
            "expense_id": f"exp_{uuid.uuid4().hex[:12]}",
            "user_id": owner_id,
            "store_id": store_id,
            "category": resolve_expense_category(row, mapping, ai_map or {}),
            "amount": round(amount, 2),
            "description": description or None,
            "created_at": moment,
            "source": IMPORT_SOURCE,
            "import_reference": reference or None,
        }
        expense["import_fingerprint"] = expense_fingerprint(expense)
        expenses.append(expense)
    expenses.sort(key=lambda expense: expense["created_at"])
    return {"expenses": expenses, "errors": errors, "skipped_totals": skipped_totals}


async def _known_expense_fingerprints(db, owner_id: str, store_id: str, fingerprints: List[str]) -> set:
    if not fingerprints:
        return set()
    docs = await db.expenses.find(
        {"user_id": owner_id, "store_id": store_id, "source": IMPORT_SOURCE, "import_fingerprint": {"$in": fingerprints}},
        {"_id": 0, "import_fingerprint": 1},
    ).to_list(None)
    return {doc.get("import_fingerprint") for doc in docs}


async def ensure_expense_categories(db, table: Dict[str, Any], model: Any = None) -> Dict[str, str]:
    if table.get("kind") != KIND_EXPENSES:
        return {}
    labels = expense_labels_to_classify(table["rows"], table.get("mapping") or {})
    known = table.get("category_map") or {}
    missing = [label for label in labels if normalize_label(label) not in known]
    if missing and model is not None:
        try:
            known = {**known, **await ai_classify_expense_labels(missing, model)}
        except Exception as exc:
            logger.warning("Classement IA des dépenses impossible : %s", exc)
    table["category_map"] = known
    return known


def normalize_phone(value: Any) -> str:
    text = _cell_text(value)
    if not text:
        return ""
    digits = re.sub(r"\D", "", text)
    if len(digits) < 6:
        return ""
    return ("+" if text.lstrip().startswith("+") or text.lstrip().startswith("00") else "") + (
        digits[2:] if text.lstrip().startswith("00") else digits
    )


def phone_key(value: Any) -> str:
    digits = re.sub(r"\D", "", str(value or ""))
    return digits[-9:] if len(digits) >= 8 else ""


def _customer_index(customers: List[Dict[str, Any]]) -> Dict[str, Dict[str, Any]]:
    index: Dict[str, Dict[str, Any]] = {}
    for customer in customers:
        key = phone_key(customer.get("phone"))
        if key:
            index.setdefault(f"tel:{key}", customer)
        name = normalize_label(customer.get("name"))
        if name:
            index.setdefault(f"nom:{name}", customer)
    return index


def find_customer(index: Dict[str, Dict[str, Any]], name: Any = None, phone: Any = None) -> Optional[Dict[str, Any]]:
    key = phone_key(phone)
    if key and f"tel:{key}" in index:
        return index[f"tel:{key}"]
    label = normalize_label(name)
    return index.get(f"nom:{label}") if label else None


def prepare_customers(
    rows: List[Dict[str, Any]],
    mapping: Dict[str, str],
    existing: List[Dict[str, Any]],
    duplicate_mode: str = "skip",
    import_negative_debt_as_credit: bool = False,
) -> Dict[str, Any]:
    """Clients au format fiche client avec fusion des cahiers de dettes, fidélité, avances et mode update."""
    existing_index = _customer_index(existing)
    groups: Dict[str, Dict[str, Any]] = {}
    aliases: Dict[str, str] = {}
    order: List[str] = []
    updates: List[Dict[str, Any]] = []
    skipped, errors = [], []
    merged = 0
    negative_debt_count = 0

    for position, row in enumerate(rows):
        line = position + 2
        name = _cell_text(_value(row, mapping, "name"))
        if not name:
            errors.append({"row": line, "row_index": position, "error": "Nom du client manquant"})
            continue
        if normalize_label(name) in SKIPPED_NAMES or normalize_label(name).startswith("total"):
            continue
        phone = normalize_phone(_value(row, mapping, "phone"))
        debt = parse_number(_value(row, mapping, "debt"))
        credit_from_col = parse_number(_value(row, mapping, "credit_balance")) or 0.0
        credit_add = max(0.0, credit_from_col)
        if debt is not None and debt < 0:
            if import_negative_debt_as_credit:
                credit_add = round(credit_add + abs(debt), 2)
                debt = None
            else:
                negative_debt_count += 1
                errors.append({"row": line, "row_index": position, "error": f"{name} : solde négatif (avance du client) non repris"})
                debt = None
        moment, _has_time = parse_date(_value(row, mapping, "debt_date"))
        if moment is not None and moment > utc_now() + timedelta(days=1):
            moment = None
        loyalty_num = parse_number(_value(row, mapping, "loyalty_points"))
        loyalty_points = max(0, int(round(loyalty_num))) if loyalty_num is not None else 0
        address = _cell_text(_value(row, mapping, "address")) or None
        email = _cell_text(_value(row, mapping, "email")) or None
        notes = _cell_text(_value(row, mapping, "notes")) or None
        category = _cell_text(_value(row, mapping, "category")) or None

        match = find_customer(existing_index, name, phone)
        if match:
            if duplicate_mode == "update":
                patch: Dict[str, Any] = {}
                if phone:
                    patch["phone"] = phone
                if email:
                    patch["email"] = email
                if address:
                    patch["address"] = address
                if notes:
                    patch["notes"] = notes
                if category:
                    patch["category"] = category
                if "loyalty_points" in mapping and loyalty_num is not None:
                    patch["loyalty_points"] = loyalty_points
                if debt is not None and "debt" in mapping:
                    patch["current_debt"] = round(max(0.0, debt), 2)
                if credit_add > 0:
                    patch["credit_balance"] = round(credit_add, 2)
                if patch:
                    updates.append({"customer_id": match["customer_id"], "name": match.get("name") or name, "patch": patch})
                else:
                    skipped.append({"row": line, "name": name, "reason": "Aucune nouvelle donnée à mettre à jour"})
            else:
                skipped.append({"row": line, "name": name, "reason": f"Déjà dans vos clients : {match.get('name')}"})
            continue

        keys = [f"tel:{phone_key(phone)}"] if phone_key(phone) else []
        keys.append(f"nom:{normalize_label(name)}")
        key = next((aliases[k] for k in keys if k in aliases), keys[0])
        for k in keys:
            aliases.setdefault(k, key)
        group = groups.get(key)
        if group is None:
            group = groups[key] = {
                "name": name,
                "phone": phone or None,
                "email": email,
                "address": address,
                "notes": notes,
                "category": category,
                "debt": 0.0,
                "debt_date": None,
                "loyalty_points": 0,
                "credit_balance": 0.0,
            }
            order.append(key)
        else:
            merged += 1
            group["phone"] = group["phone"] or phone or None
            group["email"] = group["email"] or email
            group["address"] = group["address"] or address
        if debt:
            group["debt"] = round(group["debt"] + debt, 2)
            if moment is not None and (group["debt_date"] is None or moment < group["debt_date"]):
                group["debt_date"] = moment
        if loyalty_points:
            group["loyalty_points"] += loyalty_points
        if credit_add > 0:
            group["credit_balance"] = round(group["credit_balance"] + credit_add, 2)

    customers = [groups[key] for key in order]
    return {
        "customers": customers,
        "updates": updates,
        "skipped": skipped,
        "errors": errors,
        "merged_lines": merged,
        "negative_debt_count": negative_debt_count,
    }


async def _store_customers(db, owner_id: str, store_id: str) -> List[Dict[str, Any]]:
    return await db.customers.find(
        {"user_id": owner_id, "store_id": store_id},
        {"_id": 0, "customer_id": 1, "name": 1, "phone": 1},
    ).to_list(None)


def customer_document(prepared: Dict[str, Any], owner_id: str, store_id: str, batch_id: str) -> Dict[str, Any]:
    now = utc_now()
    debt = float(prepared.get("debt") or 0)
    credit_balance = float(prepared.get("credit_balance") or 0)
    note_history = []
    if prepared.get("notes"):
        note_history.append({"entry_id": f"cn_{uuid.uuid4().hex[:12]}", "content": prepared["notes"], "source": IMPORT_SOURCE, "created_at": now})
    doc: Dict[str, Any] = {
        "customer_id": f"cust_{uuid.uuid4().hex[:12]}",
        "user_id": owner_id,
        "store_id": store_id,
        "name": prepared["name"],
        "phone": prepared.get("phone"),
        "email": prepared.get("email"),
        "loyalty_points": int(prepared.get("loyalty_points") or 0),
        "total_spent": 0.0,
        "current_debt": round(debt, 2),
        "opening_debt": round(debt, 2),
        "opening_debt_date": prepared.get("debt_date") or (now if debt else None),
        "notes": prepared.get("notes"),
        "note_history": note_history,
        "category": prepared.get("category"),
        "customer_channels": [],
        "created_at": now,
        "source": IMPORT_SOURCE,
        "import_batch_id": batch_id,
    }
    if prepared.get("address"):
        doc["address"] = prepared["address"]
    if credit_balance > 0:
        doc["credit_balance"] = round(credit_balance, 2)
        doc["opening_credit_balance"] = round(credit_balance, 2)
    return doc


def prepare_suppliers(
    rows: List[Dict[str, Any]],
    mapping: Dict[str, str],
    existing: List[Dict[str, Any]],
) -> Dict[str, Any]:
    existing_index = _customer_index(existing)
    seen = set()
    suppliers: List[Dict[str, Any]] = []
    skipped: List[Dict[str, Any]] = []
    errors: List[Dict[str, Any]] = []

    for position, row in enumerate(rows):
        line = position + 2
        name = _cell_text(_value(row, mapping, "name"))
        if not name:
            errors.append({"row": line, "row_index": position, "error": "Nom du fournisseur manquant"})
            continue
        if normalize_label(name) in SKIPPED_NAMES or normalize_label(name).startswith("total"):
            continue
        phone = normalize_phone(_value(row, mapping, "phone"))
        key = f"tel:{phone_key(phone)}" if phone_key(phone) else f"nom:{normalize_label(name)}"
        if key in seen:
            skipped.append({"row": line, "name": name, "reason": "Doublon dans le fichier"})
            continue
        seen.add(key)
        match = find_customer(existing_index, name, phone)
        if match:
            skipped.append({"row": line, "name": name, "reason": f"Déjà dans vos fournisseurs : {match.get('name')}"})
            continue
        balance_raw = parse_number(_value(row, mapping, "balance_due"))
        balance_due = round(max(0.0, balance_raw), 2) if balance_raw is not None else 0.0
        if balance_raw is not None and balance_raw < 0:
            errors.append({"row": line, "row_index": position, "error": f"{name} : solde négatif ignoré"})
        suppliers.append({
            "name": name,
            "contact_name": _cell_text(_value(row, mapping, "contact_name")) or None,
            "phone": phone or None,
            "email": _cell_text(_value(row, mapping, "email")) or None,
            "address": _cell_text(_value(row, mapping, "address")) or None,
            "products_supplied": _cell_text(_value(row, mapping, "products_supplied")),
            "payment_conditions": _cell_text(_value(row, mapping, "payment_conditions")),
            "delivery_delay": _cell_text(_value(row, mapping, "delivery_delay")),
            "balance_due": balance_due,
            "notes": _cell_text(_value(row, mapping, "notes")) or None,
        })
    return {"suppliers": suppliers, "skipped": skipped, "errors": errors}


async def _store_suppliers(db, owner_id: str, store_id: str) -> List[Dict[str, Any]]:
    return await db.suppliers.find(
        {"user_id": owner_id, "store_id": store_id},
        {"_id": 0, "supplier_id": 1, "name": 1, "phone": 1},
    ).to_list(None)


def supplier_document(prepared: Dict[str, Any], owner_id: str, store_id: str, batch_id: str) -> Dict[str, Any]:
    now = utc_now()
    balance_due = round(float(prepared.get("balance_due") or 0.0), 2)
    notes = prepared.get("notes") or ""
    if balance_due > 0:
        opening_note = f"Solde fournisseur repris : {balance_due:g}"
        notes = f"{notes}\n{opening_note}".strip() if notes else opening_note
    return {
        "supplier_id": f"sup_{uuid.uuid4().hex[:12]}",
        "user_id": owner_id,
        "store_id": store_id,
        "name": prepared["name"],
        "contact_name": prepared.get("contact_name"),
        "email": prepared.get("email"),
        "phone": prepared.get("phone"),
        "address": prepared.get("address"),
        "notes": notes or None,
        "products_supplied": prepared.get("products_supplied") or "",
        "delivery_delay": prepared.get("delivery_delay") or "",
        "payment_conditions": prepared.get("payment_conditions") or "",
        "opening_balance_due": balance_due,
        "invitation_token": uuid.uuid4().hex,
        "invitation_sent": False,
        "created_at": now,
        "updated_at": now,
        "source": IMPORT_SOURCE,
        "import_batch_id": batch_id,
    }


# ----------------------------------------------------------------------------- stockage par blocs


async def _persist_table_rows(
    db,
    draft_id: str,
    table_index: int,
    rows: List[Dict[str, Any]],
    expires_at: datetime,
) -> bool:
    """Enregistre les lignes d'un tableau en ligne si <= 1000, sinon par blocs dans migration_draft_chunks."""
    await db.migration_draft_chunks.delete_many({"draft_id": draft_id, "table_index": table_index})
    if len(rows) <= CHUNK_THRESHOLD:
        await db.migration_drafts.update_one(
            {"draft_id": draft_id},
            {"$set": {
                f"tables.{table_index}.rows": rows,
                f"tables.{table_index}.rows_chunked": False,
                f"tables.{table_index}.total_row_count": len(rows),
            }},
        )
        return False

    chunk_docs = []
    for c_idx, start in enumerate(range(0, len(rows), CHUNK_SIZE)):
        chunk_docs.append({
            "draft_id": draft_id,
            "table_index": table_index,
            "chunk_index": c_idx,
            "rows": rows[start:start + CHUNK_SIZE],
            "expires_at": expires_at,
        })
    if chunk_docs:
        await db.migration_draft_chunks.insert_many(chunk_docs)
    await db.migration_drafts.update_one(
        {"draft_id": draft_id},
        {"$set": {
            f"tables.{table_index}.rows": [],
            f"tables.{table_index}.rows_chunked": True,
            f"tables.{table_index}.total_row_count": len(rows),
        }},
    )
    return True


async def _rehydrate_draft_rows(db, draft: Dict[str, Any]) -> Dict[str, Any]:
    for table in draft.get("tables") or []:
        if table.get("rows_chunked"):
            chunks = await db.migration_draft_chunks.find(
                {"draft_id": draft["draft_id"], "table_index": table["index"]},
                {"_id": 0},
            ).sort("chunk_index", 1).to_list(None)
            merged: List[Dict[str, Any]] = []
            for chunk in chunks:
                merged.extend(chunk.get("rows") or [])
            table["rows"] = merged
    return draft


# ----------------------------------------------------------------------------- aperçu


def _normalized_preview(rows: List[Dict[str, Any]], mapping: Dict[str, str]) -> List[Dict[str, str]]:
    return [{field: _cell_text(row.get(column)) for field, column in mapping.items()} for row in rows[:PREVIEW_ROWS]]


def _editable_rows(rows: List[Dict[str, Any]], mapping: Dict[str, str], limit: int = EDITABLE_PREVIEW_ROWS) -> List[Dict[str, Any]]:
    return [
        {
            "row_index": idx,
            "values": {field: _cell_text(row.get(column)) for field, column in mapping.items()},
        }
        for idx, row in enumerate(rows[:limit])
    ]


def _build_error_rows(rows: List[Dict[str, Any]], mapping: Dict[str, str], errors: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    for err in errors:
        if len(out) >= MAX_ERROR_ROWS:
            break
        r_idx = err.get("row_index")
        if r_idx is None and isinstance(err.get("row"), int) and err["row"] >= 2:
            r_idx = err["row"] - 2
        if isinstance(r_idx, int) and 0 <= r_idx < len(rows):
            row = rows[r_idx]
            out.append({
                "row_index": r_idx,
                "line": r_idx + 2,
                "error": err.get("error") or "",
                "values": {field: _cell_text(row.get(column)) for field, column in mapping.items()},
            })
    return out


async def summarize_table(db, table: Dict[str, Any], owner_id: str, store_id: str) -> Dict[str, Any]:
    kind, mapping = table.get("kind"), table.get("mapping") or {}
    duplicate_mode = table.get("duplicate_mode") or "skip"
    preserve_stock_on_update = bool(table.get("preserve_stock_on_update"))
    import_neg_as_credit = bool(table.get("import_negative_debt_as_credit"))
    rows = table.get("rows") or []
    summary: Dict[str, Any] = {
        "index": table["index"],
        "name": table["name"],
        "kind": kind,
        "method": table.get("method"),
        "confidence": table.get("confidence", 0),
        "detected_source": table.get("detected_source"),
        "duplicate_mode": duplicate_mode,
        "preserve_stock_on_update": preserve_stock_on_update,
        "import_negative_debt_as_credit": import_neg_as_credit,
        "columns": table["columns"],
        "mapping": mapping,
        "row_count": len(rows),
        "preview": _normalized_preview(rows, mapping) if kind in DATA_KINDS else [],
        "editable_rows": _editable_rows(rows, mapping) if kind in DATA_KINDS else [],
        "error_rows": [],
        "is_summary": bool(table.get("is_summary")),
        "note": table.get("note"),
        "missing_fields": [field for field in REQUIRED_FIELDS.get(kind, ()) if field not in mapping],
    }
    if kind == KIND_PRODUCTS and not summary["missing_fields"]:
        existing = await _store_products(db, owner_id, store_id)
        prepared = prepare_products(
            rows, mapping, existing,
            duplicate_mode=duplicate_mode,
            preserve_stock_on_update=preserve_stock_on_update,
        )
        summary.update({
            "products_ready": len(prepared["rows"]),
            "products_to_update": len(prepared["updates"]),
            "products_skipped": len(prepared["skipped"]),
            "variants_count": sum(len(r.get("variants") or []) for r in prepared["rows"] if r.get("has_variants")),
            "errors": prepared["errors"][:20],
            "error_count": len(prepared["errors"]),
            "error_rows": _build_error_rows(rows, mapping, prepared["errors"]),
            "skipped": prepared["skipped"][:20],
        })
    elif kind == KIND_SALES and not summary["missing_fields"]:
        products = await _store_products(db, owner_id, store_id)
        prepared = prepare_sales(rows, mapping, products, owner_id, store_id, customers=await _store_customers(db, owner_id, store_id))
        sales = prepared["sales"]
        known = await _known_fingerprints(db, owner_id, store_id, [sale["import_fingerprint"] for sale in sales])
        fresh = [sale for sale in sales if sale["import_fingerprint"] not in known]
        summary.update({
            "sales_ready": len(fresh),
            "already_imported": len(sales) - len(fresh),
            "revenue": round(sum(sale["total_amount"] for sale in fresh), 2),
            "first_date": fresh[0]["created_at"].date().isoformat() if fresh else None,
            "last_date": fresh[-1]["created_at"].date().isoformat() if fresh else None,
            "matched_lines": prepared["matched_lines"],
            "unmatched_lines": prepared["unmatched_lines"],
            "unmatched_names": prepared["unmatched_names"],
            "errors": prepared["errors"][:20],
            "error_count": len(prepared["errors"]),
            "error_rows": _build_error_rows(rows, mapping, prepared["errors"]),
        })
    elif kind == KIND_CUSTOMERS and not summary["missing_fields"]:
        prepared = prepare_customers(
            rows,
            mapping,
            await _store_customers(db, owner_id, store_id),
            duplicate_mode=duplicate_mode,
            import_negative_debt_as_credit=import_neg_as_credit,
        )
        customers = prepared["customers"]
        debtors = [customer for customer in customers if customer["debt"] > 0]
        summary.update({
            "customers_ready": len(customers),
            "customers_to_update": len(prepared["updates"]),
            "customers_skipped": len(prepared["skipped"]),
            "skipped": prepared["skipped"][:20],
            "merged_lines": prepared["merged_lines"],
            "debtors": len(debtors),
            "debt_total": round(sum(customer["debt"] for customer in debtors), 2),
            "credit_total": round(sum(customer.get("credit_balance") or 0 for customer in customers), 2),
            "negative_debt_count": prepared["negative_debt_count"],
            "errors": prepared["errors"][:20],
            "error_count": len(prepared["errors"]),
            "error_rows": _build_error_rows(rows, mapping, prepared["errors"]),
        })
    elif kind == KIND_SUPPLIERS and not summary["missing_fields"]:
        prepared = prepare_suppliers(rows, mapping, await _store_suppliers(db, owner_id, store_id))
        suppliers = prepared["suppliers"]
        summary.update({
            "suppliers_ready": len(suppliers),
            "suppliers_skipped": len(prepared["skipped"]),
            "suppliers_balance_total": round(sum(s.get("balance_due") or 0 for s in suppliers), 2),
            "skipped": prepared["skipped"][:20],
            "errors": prepared["errors"][:20],
            "error_count": len(prepared["errors"]),
            "error_rows": _build_error_rows(rows, mapping, prepared["errors"]),
        })
    elif kind == KIND_EXPENSES and not summary["missing_fields"]:
        prepared = prepare_expenses(rows, mapping, owner_id, store_id, table.get("category_map"))
        expenses = prepared["expenses"]
        known = await _known_expense_fingerprints(db, owner_id, store_id, [expense["import_fingerprint"] for expense in expenses])
        fresh = [expense for expense in expenses if expense["import_fingerprint"] not in known]
        by_category: Dict[str, float] = {}
        for expense in fresh:
            by_category[expense["category"]] = round(by_category.get(expense["category"], 0) + expense["amount"], 2)
        summary.update({
            "expenses_ready": len(fresh),
            "already_imported": len(expenses) - len(fresh),
            "expenses_total": round(sum(expense["amount"] for expense in fresh), 2),
            "merchandise_total": by_category.get("merchandise", 0.0),
            "categories": [{"category": key, "amount": value} for key, value in sorted(by_category.items(), key=lambda item: -item[1])][:8],
            "first_date": fresh[0]["created_at"].date().isoformat() if fresh else None,
            "last_date": fresh[-1]["created_at"].date().isoformat() if fresh else None,
            "errors": prepared["errors"][:20],
            "error_count": len(prepared["errors"]),
            "error_rows": _build_error_rows(rows, mapping, prepared["errors"]),
        })
    return summary


async def _store_products(db, owner_id: str, store_id: str) -> List[Dict[str, Any]]:
    return await db.products.find(
        {"user_id": owner_id, "store_id": store_id, "is_active": {"$ne": False}},
        {"_id": 0, "product_id": 1, "name": 1, "sku": 1, "barcode": 1, "purchase_price": 1, "quantity": 1, "variants": 1},
    ).to_list(None)


async def _known_fingerprints(db, owner_id: str, store_id: str, fingerprints: List[str]) -> set:
    if not fingerprints:
        return set()
    docs = await db.sales.find(
        {"user_id": owner_id, "store_id": store_id, "source": IMPORT_SOURCE, "import_fingerprint": {"$in": fingerprints}},
        {"_id": 0, "import_fingerprint": 1},
    ).to_list(None)
    return {doc.get("import_fingerprint") for doc in docs}


# ----------------------------------------------------------------------------- modèle Excel & enrichissement EAN


def generate_template_xlsx() -> bytes:
    """Génère un modèle Excel .xlsx prêt à remplir (en-têtes uniquement, aucune fausse donnée)."""
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill

    wb = Workbook()
    header_fill = PatternFill(start_color="1E293B", end_color="1E293B", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True, size=11)
    sheets_spec = [
        ("Produits", [
            "Nom", "Référence (SKU)", "Code-barres", "Stock", "Prix d'achat",
            "Prix de vente", "Catégorie", "Unité", "Stock minimum", "TVA %",
            "Code PLU", "URL photo", "Variante", "Description",
        ]),
        ("Clients et Dettes", [
            "Nom", "Téléphone", "E-mail", "Adresse", "Dette", "Date de la dette",
            "Points fidélité", "Avoir / Avance", "Catégorie", "Notes",
        ]),
        ("Fournisseurs", [
            "Nom", "Interlocuteur", "Téléphone", "E-mail", "Adresse",
            "Produits fournis", "Conditions paiement", "Délai livraison", "Solde dû", "Notes",
        ]),
        ("Ventes", [
            "Date", "Heure", "N° de ticket", "Article", "Quantité",
            "Prix unitaire", "Montant", "Prix d'achat", "Mode de paiement", "Client",
        ]),
        ("Dépenses", [
            "Date", "Montant", "Catégorie", "Libellé", "N° pièce",
        ]),
    ]
    for idx, (title, headers) in enumerate(sheets_spec):
        ws = wb.active if idx == 0 else wb.create_sheet(title=title)
        ws.title = title
        ws.append(headers)
        for col_idx, header in enumerate(headers, start=1):
            cell = ws.cell(row=1, column=col_idx)
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = Alignment(horizontal="center", vertical="center")
            col_letter = ws.cell(row=1, column=col_idx).column_letter
            ws.column_dimensions[col_letter].width = max(16, len(header) + 5)
        ws.freeze_panes = "A2"

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


async def enrich_product_table_barcodes(
    db,
    draft: Dict[str, Any],
    index: int,
    catalog_service: Any,
    limit: int = 80,
) -> Dict[str, Any]:
    """Enrichit jusqu'à `limit` produits d'un brouillon à partir de leur code-barres EAN (sans inventer de prix)."""
    tables = draft["tables"]
    if not 0 <= index < len(tables):
        raise ValueError("Tableau introuvable")
    table = tables[index]
    if table.get("kind") != KIND_PRODUCTS:
        raise ValueError("L'enrichissement par code-barres s'applique uniquement à un tableau de produits.")

    mapping = table.setdefault("mapping", {})
    columns = table.setdefault("columns", [])
    rows = table["rows"]
    enriched_count = 0
    checked_count = 0

    for row in rows:
        if checked_count >= limit:
            break
        code = _cell_text(_value(row, mapping, "barcode")) or _cell_text(_value(row, mapping, "sku"))
        if not code or not code.isdigit() or len(code) not in (8, 12, 13, 14):
            continue
        cur_name = _cell_text(_value(row, mapping, "name"))
        cur_cat = _cell_text(_value(row, mapping, "category_name"))
        cur_img = _cell_text(_value(row, mapping, "image_url"))
        if cur_name and cur_cat and cur_img:
            continue
        checked_count += 1
        found = await catalog_service.lookup_barcode_enriched(code)
        if not found:
            continue
        patch: Dict[str, Any] = {}
        found_name = (found.get("display_name") or found.get("name") or "").strip()
        if not cur_name and found_name:
            patch["name"] = found_name
        if not cur_cat and found.get("category"):
            patch["category_name"] = str(found["category"]).strip()
        if not cur_img and found.get("image_url"):
            patch["image_url"] = str(found["image_url"]).strip()
        if patch:
            _apply_row_values(table, row, patch)
            enriched_count += 1

    if enriched_count > 0:
        await _persist_table_rows(
            db,
            draft["draft_id"],
            index,
            rows,
            draft.get("expires_at") or (utc_now() + DRAFT_TTL),
        )
        await db.migration_drafts.update_one(
            {"draft_id": draft["draft_id"]},
            {"$set": {
                f"tables.{index}.columns": columns,
                f"tables.{index}.mapping": mapping,
            }},
        )

    summary = await summarize_table(db, table, draft["owner_id"], draft["store_id"])
    summary["enriched_count"] = enriched_count
    return summary


# ----------------------------------------------------------------------------- brouillon, import, annulation


async def create_draft(
    db,
    owner_id: str,
    store_id: str,
    user_id: str,
    filename: str,
    tables: List[Dict[str, Any]],
    model: Any = None,
    file_warnings: Optional[List[str]] = None,
    metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    now = utc_now()
    expires_at = now + DRAFT_TTL
    await db.migration_drafts.delete_many({"owner_id": owner_id, "expires_at": {"$lt": now}})
    await db.migration_draft_chunks.delete_many({"expires_at": {"$lt": now}})

    draft_id = f"mig_{uuid.uuid4().hex[:12]}"
    stored_for_db: List[Dict[str, Any]] = []
    hydrated_tables: List[Dict[str, Any]] = []
    chunk_docs_to_insert: List[Dict[str, Any]] = []

    for index, table in enumerate(tables):
        result = await classify_table(table, model)
        detected = table.get("detected_source") or detect_table_source(table["columns"], table.get("name") or "")
        rows = table["rows"]
        entry: Dict[str, Any] = {
            "index": index,
            "name": table["name"],
            "columns": table["columns"],
            "rows": rows,
            "kind": result.get("kind") or KIND_IGNORE,
            "mapping": result.get("mapping") or {},
            "confidence": result.get("confidence", 0),
            "method": result.get("method"),
            "detected_source": detected,
            "duplicate_mode": table.get("duplicate_mode") if table.get("duplicate_mode") in ("skip", "update") else "skip",
            "preserve_stock_on_update": bool(table.get("preserve_stock_on_update")),
            "import_negative_debt_as_credit": False,
            "is_summary": bool(table.get("is_summary")),
            "note": table.get("note"),
            "total_row_count": len(rows),
        }
        await ensure_expense_categories(db, entry, model)
        hydrated_tables.append(entry)

        db_entry = dict(entry)
        if len(rows) > CHUNK_THRESHOLD:
            db_entry["rows"] = []
            db_entry["rows_chunked"] = True
            for c_idx, start in enumerate(range(0, len(rows), CHUNK_SIZE)):
                chunk_docs_to_insert.append({
                    "draft_id": draft_id,
                    "table_index": index,
                    "chunk_index": c_idx,
                    "rows": rows[start:start + CHUNK_SIZE],
                    "expires_at": expires_at,
                })
        else:
            db_entry["rows_chunked"] = False
        stored_for_db.append(db_entry)

    draft_doc = {
        "draft_id": draft_id,
        "owner_id": owner_id,
        "store_id": store_id,
        "created_by": user_id,
        "file_name": filename,
        "tables": stored_for_db,
        "warnings": list(file_warnings or []),
        "created_at": now,
        "expires_at": expires_at,
    }
    if metadata:
        for mk, mv in metadata.items():
            draft_doc[mk] = mv
    await db.migration_drafts.insert_one(draft_doc)
    if chunk_docs_to_insert:
        await db.migration_draft_chunks.insert_many(chunk_docs_to_insert)

    return await draft_summary(db, {**draft_doc, "tables": hydrated_tables})


async def draft_summary(db, draft: Dict[str, Any]) -> Dict[str, Any]:
    tables = [await summarize_table(db, table, draft["owner_id"], draft["store_id"]) for table in draft["tables"]]
    out: Dict[str, Any] = {
        "draft_id": draft["draft_id"],
        "file_name": draft["file_name"],
        "tables": tables,
        "warnings": list(draft.get("warnings") or []),
    }
    for mk in ("website_source_url", "website_platform"):
        if draft.get(mk):
            out[mk] = draft[mk]
    if draft.get("website_collections"):
        out["website_collections_count"] = len(draft["website_collections"])
    return out


def _apply_row_values(table: Dict[str, Any], row: Dict[str, Any], values: Dict[str, Any]) -> None:
    kind = table.get("kind")
    allowed = ALIASES_BY_KIND.get(kind) or {}
    mapping = table.setdefault("mapping", {})
    columns = table.setdefault("columns", [])
    for field, val in (values or {}).items():
        if field not in allowed:
            continue
        col = mapping.get(field)
        if not col:
            col = field
            if col not in columns:
                columns.append(col)
            mapping[field] = col
        if isinstance(val, str):
            row[col] = val.strip() if val.strip() != "" else None
        else:
            row[col] = val


async def get_table_rows_page(
    db,
    draft: Dict[str, Any],
    index: int,
    offset: int = 0,
    limit: int = 100,
    errors_only: bool = False,
) -> Dict[str, Any]:
    tables = draft["tables"]
    if not 0 <= index < len(tables):
        raise ValueError("Tableau introuvable")
    table = tables[index]
    rows = table.get("rows") or []
    mapping = table.get("mapping") or {}
    if errors_only:
        summary = await summarize_table(db, table, draft["owner_id"], draft["store_id"])
        err_rows = summary.get("error_rows") or []
        sliced = err_rows[offset:offset + limit]
        return {"rows": sliced, "total": len(err_rows), "offset": offset, "limit": limit}
    sliced_rows = [
        {"row_index": idx, "values": {field: _cell_text(row.get(column)) for field, column in mapping.items()}}
        for idx, row in enumerate(rows[offset:offset + limit], start=offset)
    ]
    return {"rows": sliced_rows, "total": len(rows), "offset": offset, "limit": limit}


async def update_table_row(
    db,
    draft: Dict[str, Any],
    index: int,
    row_index: int,
    values: Dict[str, Any],
    model: Any = None,
) -> Dict[str, Any]:
    tables = draft["tables"]
    if not 0 <= index < len(tables):
        raise ValueError("Tableau introuvable")
    table = tables[index]
    rows = table["rows"]
    if not 0 <= row_index < len(rows):
        raise ValueError("Ligne introuvable")
    _apply_row_values(table, rows[row_index], values)
    category_map = await ensure_expense_categories(db, table, model)
    await _persist_table_rows(db, draft["draft_id"], index, rows, draft.get("expires_at") or (utc_now() + DRAFT_TTL))
    await db.migration_drafts.update_one(
        {"draft_id": draft["draft_id"]},
        {"$set": {
            f"tables.{index}.columns": table["columns"],
            f"tables.{index}.mapping": table["mapping"],
            f"tables.{index}.category_map": category_map,
        }},
    )
    return await summarize_table(db, table, draft["owner_id"], draft["store_id"])


async def delete_table_row(db, draft: Dict[str, Any], index: int, row_index: int) -> Dict[str, Any]:
    tables = draft["tables"]
    if not 0 <= index < len(tables):
        raise ValueError("Tableau introuvable")
    table = tables[index]
    rows = table["rows"]
    if not 0 <= row_index < len(rows):
        raise ValueError("Ligne introuvable")
    rows.pop(row_index)
    await _persist_table_rows(db, draft["draft_id"], index, rows, draft.get("expires_at") or (utc_now() + DRAFT_TTL))
    return await summarize_table(db, table, draft["owner_id"], draft["store_id"])


async def add_table_row(
    db,
    draft: Dict[str, Any],
    index: int,
    values: Dict[str, Any],
    model: Any = None,
) -> Dict[str, Any]:
    tables = draft["tables"]
    if not 0 <= index < len(tables):
        raise ValueError("Tableau introuvable")
    table = tables[index]
    new_row: Dict[str, Any] = {}
    _apply_row_values(table, new_row, values)
    if not any(_cell_text(v) for v in new_row.values()):
        raise ValueError("Renseignez au moins un champ avant d'ajouter la ligne.")
    table["rows"].append(new_row)
    category_map = await ensure_expense_categories(db, table, model)
    await _persist_table_rows(db, draft["draft_id"], index, table["rows"], draft.get("expires_at") or (utc_now() + DRAFT_TTL))
    await db.migration_drafts.update_one(
        {"draft_id": draft["draft_id"]},
        {"$set": {
            f"tables.{index}.columns": table["columns"],
            f"tables.{index}.mapping": table["mapping"],
            f"tables.{index}.category_map": category_map,
        }},
    )
    return await summarize_table(db, table, draft["owner_id"], draft["store_id"])


async def append_tables_to_draft(
    db,
    draft: Dict[str, Any],
    added_filename: str,
    new_tables: List[Dict[str, Any]],
    model: Any = None,
    file_warnings: Optional[List[str]] = None,
    metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    expires_at = draft.get("expires_at") or (utc_now() + DRAFT_TTL)
    hydrated_tables = list(draft.get("tables") or [])
    db_tables: List[Dict[str, Any]] = []
    for t in hydrated_tables:
        t_copy = dict(t)
        if t.get("rows_chunked"):
            t_copy["rows"] = []
        db_tables.append(t_copy)

    chunk_docs: List[Dict[str, Any]] = []
    for table in new_tables:
        result = await classify_table(table, model)
        detected = table.get("detected_source") or detect_table_source(table["columns"], table.get("name") or "")
        rows = table["rows"]
        t_idx = len(hydrated_tables)
        entry: Dict[str, Any] = {
            "index": t_idx,
            "name": table["name"],
            "columns": table["columns"],
            "rows": rows,
            "kind": result.get("kind") or KIND_IGNORE,
            "mapping": result.get("mapping") or {},
            "confidence": result.get("confidence", 0),
            "method": result.get("method"),
            "detected_source": detected,
            "duplicate_mode": table.get("duplicate_mode") if table.get("duplicate_mode") in ("skip", "update") else "skip",
            "preserve_stock_on_update": bool(table.get("preserve_stock_on_update")),
            "import_negative_debt_as_credit": False,
            "is_summary": bool(table.get("is_summary")),
            "note": table.get("note"),
            "total_row_count": len(rows),
        }
        await ensure_expense_categories(db, entry, model)
        hydrated_tables.append(entry)

        db_entry = dict(entry)
        if len(rows) > CHUNK_THRESHOLD:
            db_entry["rows"] = []
            db_entry["rows_chunked"] = True
            for c_idx, start in enumerate(range(0, len(rows), CHUNK_SIZE)):
                chunk_docs.append({
                    "draft_id": draft["draft_id"],
                    "table_index": t_idx,
                    "chunk_index": c_idx,
                    "rows": rows[start:start + CHUNK_SIZE],
                    "expires_at": expires_at,
                })
        else:
            db_entry["rows_chunked"] = False
        db_tables.append(db_entry)

    combined_name = draft.get("file_name") or ""
    if added_filename and added_filename not in combined_name:
        combined_name = f"{combined_name}, {added_filename}" if combined_name else added_filename
    if len(combined_name) > 120:
        combined_name = f"{len(hydrated_tables)} documents sélectionnés"

    warnings = list(draft.get("warnings") or [])
    for warning in (file_warnings or []):
        if warning not in warnings:
            warnings.append(warning)

    draft["tables"] = hydrated_tables
    draft["file_name"] = combined_name
    draft["warnings"] = warnings
    if chunk_docs:
        await db.migration_draft_chunks.insert_many(chunk_docs)
    set_doc: Dict[str, Any] = {"tables": db_tables, "file_name": combined_name, "warnings": warnings}
    if metadata:
        for mk, mv in metadata.items():
            draft[mk] = mv
            set_doc[mk] = mv
    await db.migration_drafts.update_one(
        {"draft_id": draft["draft_id"]},
        {"$set": set_doc},
    )
    return await draft_summary(db, draft)


async def get_draft(db, draft_id: str, owner_id: str) -> Dict[str, Any]:
    draft = await db.migration_drafts.find_one({"draft_id": draft_id, "owner_id": owner_id}, {"_id": 0})
    if not draft:
        raise LookupError("Analyse introuvable ou expirée : déposez à nouveau le fichier.")
    return await _rehydrate_draft_rows(db, draft)


def _is_website_table(table: Dict[str, Any], draft: Optional[Dict[str, Any]] = None) -> bool:
    return (
        table.get("method") == "website"
        or str(table.get("detected_source") or "").startswith("website_")
        or bool((draft or {}).get("website_source_url"))
    )


async def change_table_kind(db, draft: Dict[str, Any], index: int, kind: str, model: Any = None) -> Dict[str, Any]:
    if kind not in KINDS:
        raise ValueError("Type de tableau inconnu")
    tables = draft["tables"]
    if not 0 <= index < len(tables):
        raise ValueError("Tableau introuvable")
    table = tables[index]
    is_website = _is_website_table(table, draft)
    if is_website and kind not in (KIND_PRODUCTS, KIND_IGNORE):
        raise ValueError("Un catalogue importé depuis un site web contient uniquement des produits.")
    mapping: Dict[str, str] = {}
    next_method = table.get("method") if kind != KIND_IGNORE else None
    if is_website and kind == KIND_PRODUCTS:
        mapping = {col: col for col in table["columns"] if col in PRODUCT_ALIASES}
        next_method = "website"
    elif kind in DATA_KINDS:
        mapping = mapping_for_kind(table["columns"], kind)
        if table.get("method") == "ai_document":
            mapping = {field: field for field in table["columns"] if field in ALIASES_BY_KIND[kind]}
        elif model is not None and not all(field in mapping for field in REQUIRED_FIELDS[kind]):
            try:
                result = await ai_classify_table({**table, "name": f"{table['name']} (le commerçant indique : {kind})"}, model)
                if result["kind"] == kind:
                    mapping = result["mapping"]
            except Exception as exc:
                logger.warning("Association IA des colonnes impossible : %s", exc)
    table.update({"kind": kind, "mapping": mapping, "method": next_method})
    category_map = await ensure_expense_categories(db, table, model)
    await db.migration_drafts.update_one(
        {"draft_id": draft["draft_id"]},
        {"$set": {
            f"tables.{index}.kind": kind,
            f"tables.{index}.mapping": mapping,
            f"tables.{index}.method": next_method,
            f"tables.{index}.category_map": category_map,
        }},
    )
    return await summarize_table(db, table, draft["owner_id"], draft["store_id"])


async def change_table_mapping(db, draft: Dict[str, Any], index: int, mapping: Dict[str, Optional[str]], model: Any = None) -> Dict[str, Any]:
    tables = draft["tables"]
    if not 0 <= index < len(tables):
        raise ValueError("Tableau introuvable")
    table = tables[index]
    if table.get("method") == "website" or str(table.get("detected_source") or "").startswith("website_"):
        return await summarize_table(db, table, draft["owner_id"], draft["store_id"])
    allowed = ALIASES_BY_KIND.get(table["kind"]) or {}
    columns = set(table["columns"])
    cleaned = {field: column for field, column in (mapping or {}).items() if field in allowed and column in columns}
    table["mapping"] = cleaned
    category_map = await ensure_expense_categories(db, table, model)
    await db.migration_drafts.update_one(
        {"draft_id": draft["draft_id"]},
        {"$set": {f"tables.{index}.mapping": cleaned, f"tables.{index}.category_map": category_map}},
    )
    return await summarize_table(db, table, draft["owner_id"], draft["store_id"])


async def change_table_options(db, draft: Dict[str, Any], index: int, options: Dict[str, Any]) -> Dict[str, Any]:
    tables = draft["tables"]
    if not 0 <= index < len(tables):
        raise ValueError("Tableau introuvable")
    table = tables[index]
    updates: Dict[str, Any] = {}
    if "duplicate_mode" in options and options["duplicate_mode"] in ("skip", "update"):
        table["duplicate_mode"] = options["duplicate_mode"]
        updates[f"tables.{index}.duplicate_mode"] = options["duplicate_mode"]
    if "preserve_stock_on_update" in options:
        val = bool(options["preserve_stock_on_update"])
        table["preserve_stock_on_update"] = val
        updates[f"tables.{index}.preserve_stock_on_update"] = val
    if "import_negative_debt_as_credit" in options:
        val = bool(options["import_negative_debt_as_credit"])
        table["import_negative_debt_as_credit"] = val
        updates[f"tables.{index}.import_negative_debt_as_credit"] = val
    if updates:
        await db.migration_drafts.update_one({"draft_id": draft["draft_id"]}, {"$set": updates})
    return await summarize_table(db, table, draft["owner_id"], draft["store_id"])


async def run_import(
    db,
    draft: Dict[str, Any],
    user_id: str,
    import_service: Any,
    unnamed_label: str = "Ventes reprises",
    *,
    media_library: Any = None,
    account_id: Optional[str] = None,
    site_slug: Optional[str] = None,
) -> Dict[str, Any]:
    """Enregistre le brouillon dans l'ordre : produits (+ photos WebP + collections), fournisseurs, clients, ventes, dépenses."""
    owner_id, store_id = draft["owner_id"], draft["store_id"]
    batch_id = f"imp_{uuid.uuid4().hex[:12]}"
    report: Dict[str, Any] = {
        "products_created": 0, "products_updated": 0, "products_skipped": 0,
        "categories_created": 0, "collections_created": 0, "images_repatriated": 0,
        "sales_created": 0, "sales_already_imported": 0,
        "revenue": 0.0, "first_date": None, "last_date": None,
        "errors": [], "error_count": 0, "unmatched_names": [],
        "expenses_created": 0, "expenses_already_imported": 0, "expenses_total": 0.0, "merchandise_total": 0.0,
        "expenses_first_date": None, "expenses_last_date": None,
        "customers_created": 0, "customers_updated": 0, "customers_skipped": 0,
        "debtors": 0, "debt_total": 0.0, "credit_total": 0.0, "sales_linked_to_customers": 0,
        "suppliers_created": 0, "suppliers_skipped": 0, "suppliers_balance_total": 0.0,
    }
    updated_products_backup: List[Dict[str, Any]] = []
    updated_customers_backup: List[Dict[str, Any]] = []
    previous_ecommerce_collections: Optional[List[Dict[str, Any]]] = None
    handle_to_product_id: Dict[str, str] = {}
    collection_to_product_ids: Dict[str, List[str]] = {}
    website_collections_copy: List[Dict[str, Any]] = [
        dict(c) for c in (draft.get("website_collections") or []) if isinstance(c, dict)
    ]

    def add_errors(table: Dict[str, Any], errors: List[Dict[str, Any]]):
        report["error_count"] += len(errors)
        room = MAX_REPORTED_ERRORS - len(report["errors"])
        for error in errors[:max(room, 0)]:
            report["errors"].append({"table": table["name"], **error})

    tables = sorted(
        [table for table in draft["tables"] if table.get("kind") in DATA_KINDS],
        key=lambda table: IMPORT_ORDER[table["kind"]],
    )
    if not tables:
        raise ValueError("Aucun tableau à importer : choisissez Produits, Fournisseurs, Clients, Ventes ou Dépenses pour au moins un tableau.")
    for table in tables:
        missing = [field for field in REQUIRED_FIELDS[table["kind"]] if field not in (table.get("mapping") or {})]
        if missing:
            raise ValueError(f"« {table['name']} » : indiquez la colonne {', '.join(missing)} avant d'importer.")

    await db.migration_batches.insert_one({
        "batch_id": batch_id, "owner_id": owner_id, "store_id": store_id, "created_by": user_id,
        "file_name": draft["file_name"], "status": "running", "created_at": utc_now(),
    })
    try:
        for table in tables:
            dup_mode = table.get("duplicate_mode") or "skip"
            if table["kind"] == KIND_PRODUCTS:
                preserve_stock = bool(table.get("preserve_stock_on_update"))
                existing = await _store_products(db, owner_id, store_id)
                prepared = prepare_products(
                    table["rows"], table["mapping"], existing,
                    duplicate_mode=dup_mode,
                    preserve_stock_on_update=preserve_stock,
                )
                report["products_skipped"] += len(prepared["skipped"])
                add_errors(table, prepared["errors"])
                products_to_insert: List[Dict[str, Any]] = []
                if prepared["rows"]:
                    validated = await import_service.validate_and_prepare_products(prepared["rows"], owner_id, store_id)
                    report["categories_created"] += int(validated.get("categories_created") or 0)
                    add_errors(table, [
                        {"row": None, "error": f"{prepared['rows'][error['row']]['name']} : {error.get('error')}"
                         if isinstance(error.get("row"), int) and error["row"] < len(prepared["rows"]) else error.get("error")}
                        for error in validated["errors"]
                    ])
                    products_to_insert = validated["products"]
                    for product in products_to_insert:
                        product["import_batch_id"] = batch_id
                        # Rattacher les handles et tags collections aux product_id créés
                        idx_row = product.get("import_row_index")
                        if idx_row is None:
                            src_row = next((r for r in prepared["rows"] if normalize_label(r.get("name")) == normalize_label(product.get("name"))), None)
                        else:
                            src_row = prepared["rows"][idx_row] if idx_row < len(prepared["rows"]) else None
                        if src_row:
                            if src_row.get("source_handle"):
                                handle_to_product_id[src_row["source_handle"]] = product["product_id"]
                            for cname in (src_row.get("collections") or []):
                                collection_to_product_ids.setdefault(cname, []).append(product["product_id"])

                # Rapatrier les photos externes vers la bibliothèque WebP Stockman (si import depuis site web)
                if draft.get("repatriate_images") and media_library and account_id and site_slug:
                    import website_catalog_importer as _wci
                    upd_proxies: List[Dict[str, Any]] = [upd["patch"] for upd in (prepared.get("updates") or []) if upd.get("patch")]
                    report["images_repatriated"] += await _wci.repatriate_product_images(
                        media_library, account_id, site_slug,
                        products_to_insert + upd_proxies, user_id,
                        collections=website_collections_copy,
                    )

                if products_to_insert:
                    report["products_created"] += await import_service.execute_bulk_insert(products_to_insert)

                for upd in prepared.get("updates") or []:
                    pid = upd["product_id"]
                    if upd.get("source_handle"):
                        handle_to_product_id[upd["source_handle"]] = pid
                    for cname in (upd.get("collections") or []):
                        collection_to_product_ids.setdefault(cname, []).append(pid)
                    before = await db.products.find_one({"product_id": pid, "user_id": owner_id}, {"_id": 0})
                    if not before:
                        continue
                    patch = dict(upd["patch"])
                    # Résoudre category_name en category_id (priorité boutique puis compte).
                    cat_name = patch.pop("category_name", None)
                    if cat_name:
                        cat_doc = await db.categories.find_one(
                            {"user_id": owner_id, "store_id": store_id, "name": cat_name}, {"_id": 0, "category_id": 1}
                        )
                        if not cat_doc:
                            cat_doc = await db.categories.find_one(
                                {"user_id": owner_id, "name": cat_name}, {"_id": 0, "category_id": 1}
                            )
                        if not cat_doc:
                            cat_id = f"cat_{uuid.uuid4().hex[:12]}"
                            await db.categories.insert_one({
                                "category_id": cat_id, "name": cat_name, "user_id": owner_id,
                                "store_id": store_id, "created_at": utc_now(), "updated_at": utc_now(),
                            })
                            report["categories_created"] += 1
                            patch["category_id"] = cat_id
                        else:
                            patch["category_id"] = cat_doc["category_id"]
                    patch["updated_at"] = utc_now()
                    backup_fields = {k: before.get(k) for k in patch if k != "updated_at"}
                    updated_products_backup.append({"product_id": pid, "previous": backup_fields})
                    await db.products.update_one({"product_id": pid, "user_id": owner_id}, {"$set": patch})
                    if upd.get("quantity_changed"):
                        prev_qty = float(before.get("quantity") or 0)
                        new_qty = float(patch.get("quantity") or 0)
                        await db.stock_movements.insert_one({
                            "movement_id": f"mov_{uuid.uuid4().hex[:12]}",
                            "product_id": pid,
                            "product_name": before.get("name") or upd["name"],
                            "user_id": owner_id,
                            "store_id": store_id,
                            "type": "in" if new_qty >= prev_qty else "out",
                            "quantity": abs(new_qty - prev_qty),
                            "reason": "Mise à jour stock (Reprise)",
                            "previous_quantity": prev_qty,
                            "new_quantity": new_qty,
                            "import_batch_id": batch_id,
                            "created_at": utc_now(),
                        })
                    report["products_updated"] += 1
            elif table["kind"] == KIND_SUPPLIERS:
                prepared = prepare_suppliers(table["rows"], table["mapping"], await _store_suppliers(db, owner_id, store_id))
                add_errors(table, prepared["errors"])
                report["suppliers_skipped"] += len(prepared["skipped"])
                documents = [supplier_document(s, owner_id, store_id, batch_id) for s in prepared["suppliers"]]
                for start in range(0, len(documents), 500):
                    await db.suppliers.insert_many(documents[start:start + 500])
                report["suppliers_created"] += len(documents)
                report["suppliers_balance_total"] = round(
                    report["suppliers_balance_total"] + sum(d["opening_balance_due"] for d in documents), 2
                )
            elif table["kind"] == KIND_CUSTOMERS:
                prepared = prepare_customers(
                    table["rows"],
                    table["mapping"],
                    await _store_customers(db, owner_id, store_id),
                    duplicate_mode=dup_mode,
                    import_negative_debt_as_credit=bool(table.get("import_negative_debt_as_credit")),
                )
                add_errors(table, prepared["errors"])
                report["customers_skipped"] += len(prepared["skipped"])
                documents = [customer_document(customer, owner_id, store_id, batch_id) for customer in prepared["customers"]]
                for start in range(0, len(documents), 500):
                    await db.customers.insert_many(documents[start:start + 500])
                report["customers_created"] += len(documents)
                debtors = [document for document in documents if document["current_debt"] > 0]
                report["debtors"] += len(debtors)
                report["debt_total"] = round(report["debt_total"] + sum(document["current_debt"] for document in debtors), 2)
                report["credit_total"] = round(report["credit_total"] + sum(document.get("credit_balance") or 0 for document in documents), 2)
                for upd in prepared.get("updates") or []:
                    cid = upd["customer_id"]
                    before = await db.customers.find_one({"customer_id": cid, "user_id": owner_id}, {"_id": 0})
                    if not before:
                        continue
                    patch = dict(upd["patch"])
                    backup_fields = {k: before.get(k) for k in patch}
                    updated_customers_backup.append({"customer_id": cid, "previous": backup_fields})
                    await db.customers.update_one({"customer_id": cid, "user_id": owner_id}, {"$set": patch})
                    report["customers_updated"] += 1
            elif table["kind"] == KIND_EXPENSES:
                prepared = prepare_expenses(table["rows"], table["mapping"], owner_id, store_id, table.get("category_map"))
                add_errors(table, prepared["errors"])
                expenses = prepared["expenses"]
                known = await _known_expense_fingerprints(db, owner_id, store_id, [expense["import_fingerprint"] for expense in expenses])
                fresh = [expense for expense in expenses if expense["import_fingerprint"] not in known]
                report["expenses_already_imported"] += len(expenses) - len(fresh)
                for expense in fresh:
                    expense["import_batch_id"] = batch_id
                for start in range(0, len(fresh), 500):
                    await db.expenses.insert_many(fresh[start:start + 500])
                report["expenses_created"] += len(fresh)
                report["expenses_total"] = round(report["expenses_total"] + sum(expense["amount"] for expense in fresh), 2)
                report["merchandise_total"] = round(report["merchandise_total"] + sum(expense["amount"] for expense in fresh if expense["category"] == "merchandise"), 2)
                if fresh:
                    first, last = fresh[0]["created_at"].date().isoformat(), fresh[-1]["created_at"].date().isoformat()
                    report["expenses_first_date"] = min(filter(None, [report["expenses_first_date"], first]))
                    report["expenses_last_date"] = max(filter(None, [report["expenses_last_date"], last]))
                await _remember_custom_categories(db, owner_id, [expense["category"] for expense in fresh])
            else:
                products = await _store_products(db, owner_id, store_id)
                prepared = prepare_sales(
                    table["rows"], table["mapping"], products, owner_id, store_id, unnamed_label,
                    customers=await _store_customers(db, owner_id, store_id),
                )
                add_errors(table, prepared["errors"])
                sales = prepared["sales"]
                known = await _known_fingerprints(db, owner_id, store_id, [sale["import_fingerprint"] for sale in sales])
                fresh = [sale for sale in sales if sale["import_fingerprint"] not in known]
                report["sales_already_imported"] += len(sales) - len(fresh)
                for sale in fresh:
                    sale["import_batch_id"] = batch_id
                for start in range(0, len(fresh), 500):
                    await db.sales.insert_many(fresh[start:start + 500])
                report["sales_created"] += len(fresh)
                report["sales_linked_to_customers"] += sum(1 for sale in fresh if sale.get("customer_id"))
                report["revenue"] = round(report["revenue"] + sum(sale["total_amount"] for sale in fresh), 2)
                if fresh:
                    first, last = fresh[0]["created_at"].date().isoformat(), fresh[-1]["created_at"].date().isoformat()
                    report["first_date"] = min(filter(None, [report["first_date"], first]))
                    report["last_date"] = max(filter(None, [report["last_date"], last]))
                report["unmatched_names"] = (report["unmatched_names"] + prepared["unmatched_names"])[:10]
    except Exception:
        await db.migration_batches.update_one({"batch_id": batch_id}, {"$set": {"status": "failed", "finished_at": utc_now()}})
        await undo_batch(db, batch_id, owner_id, force=True)
        raise

    # Création / mise à jour optionnelle des collections e-commerce (restaurables via undo_batch).
    if draft.get("create_collections", True) and account_id and (website_collections_copy or collection_to_product_ids):
        try:
            import ecommerce_collections as _ec
            account_doc = await db.business_accounts.find_one({"account_id": account_id}, {"_id": 0, "ecommerce_collections": 1}) or {}
            prev_cols = list(account_doc.get("ecommerce_collections") or [])
            merged = [dict(c) for c in prev_cols if isinstance(c, dict)]
            by_slug = {str(c.get("slug") or "").lower(): c for c in merged}
            candidates: List[Dict[str, Any]] = []
            for wc in website_collections_copy:
                pids = [handle_to_product_id[h] for h in (wc.get("product_handles") or []) if h in handle_to_product_id]
                candidates.append({
                    "title": wc.get("title"),
                    "slug": wc.get("slug"),
                    "description": wc.get("description") or None,
                    "image_url": wc.get("image_url") or None,
                    "product_ids": pids,
                })
            for cname, pids in collection_to_product_ids.items():
                candidates.append({"title": cname, "slug": _ec.slugify(cname), "product_ids": pids})

            created_cols = 0
            changed_cols = False
            next_sort = max((int(c.get("sort_order") or 0) for c in merged), default=0) + 1
            for cand in candidates:
                title = str(cand.get("title") or "").strip()
                if not title:
                    continue
                slug = _ec.slugify(cand.get("slug") or title)
                if not slug or slug in _ec.RESERVED_COLLECTION_SLUGS:
                    continue
                pids = list(dict.fromkeys(cand.get("product_ids") or []))[:_ec.MAX_PRODUCT_IDS]
                if not pids:
                    continue
                existing_col = by_slug.get(slug)
                if existing_col:
                    old_pids = list(existing_col.get("product_ids") or [])
                    new_pids = list(dict.fromkeys(old_pids + pids))[:_ec.MAX_PRODUCT_IDS]
                    if new_pids != old_pids:
                        existing_col["product_ids"] = new_pids
                        changed_cols = True
                elif len(merged) < _ec.MAX_COLLECTIONS:
                    new_entry = {
                        "id": f"col_{uuid.uuid4().hex[:10]}",
                        "title": title[:_ec.TITLE_MAX],
                        "slug": slug[:_ec.SLUG_MAX],
                        "description": (cand.get("description") or "")[:_ec.DESCRIPTION_MAX] or None,
                        "image_url": cand.get("image_url") or None,
                        "product_ids": pids,
                        "category_ids": [],
                        "sort_order": next_sort,
                        "enabled": True,
                        "template": "default",
                    }
                    next_sort += 1
                    merged.append(new_entry)
                    by_slug[slug] = new_entry
                    created_cols += 1
                    changed_cols = True
            if changed_cols:
                normalized_cols = _ec.normalize_collections(merged, previous=prev_cols)
                previous_ecommerce_collections = prev_cols
                await db.business_accounts.update_one(
                    {"account_id": account_id},
                    {"$set": {"ecommerce_collections": normalized_cols, "updated_at": utc_now()}},
                )
                report["collections_created"] = created_cols
        except Exception as exc:
            logger.warning("Impossible de créer les collections e-commerce importées : %s", exc)

    batch_update: Dict[str, Any] = {"status": "done", "finished_at": utc_now(), "report": report}
    if updated_products_backup:
        batch_update["updated_products_backup"] = updated_products_backup
    if updated_customers_backup:
        batch_update["updated_customers_backup"] = updated_customers_backup
    if previous_ecommerce_collections is not None:
        batch_update["previous_ecommerce_collections"] = previous_ecommerce_collections
        batch_update["account_id"] = account_id
    await db.migration_batches.update_one({"batch_id": batch_id}, {"$set": batch_update})
    await db.migration_drafts.delete_one({"draft_id": draft["draft_id"]})
    await db.migration_draft_chunks.delete_many({"draft_id": draft["draft_id"]})
    return {"batch_id": batch_id, **report}


async def _remember_custom_categories(db, owner_id: str, categories: List[str]) -> None:
    custom = []
    for category in categories:
        if category not in DEFAULT_EXPENSE_CATEGORIES and category not in custom:
            custom.append(category)
    if not custom:
        return
    owner = await db.users.find_one({"user_id": owner_id}, {"_id": 0, "expense_categories": 1}) or {}
    current = list(owner.get("expense_categories") or [])
    keys = {normalize_label(category) for category in current}
    added = [category for category in custom if normalize_label(category) not in keys]
    if added:
        await db.users.update_one({"user_id": owner_id}, {"$set": {"expense_categories": current + added}})


async def list_batches(db, owner_id: str, store_id: Optional[str] = None) -> List[Dict[str, Any]]:
    query: Dict[str, Any] = {"owner_id": owner_id, "status": {"$in": ["done", "undone"]}}
    if store_id:
        query["store_id"] = store_id
    batches = await db.migration_batches.find(
        query,
        {"_id": 0, "updated_products_backup": 0, "updated_customers_backup": 0, "previous_ecommerce_collections": 0},
    ).sort("created_at", -1).limit(30).to_list(30)
    now = utc_now()
    for batch in batches:
        created = batch.get("created_at")
        batch["can_undo"] = batch.get("status") == "done" and isinstance(created, datetime) and now - _as_utc(created) <= UNDO_WINDOW
    return batches


async def undo_batch(db, batch_id: str, owner_id: str, force: bool = False) -> Dict[str, Any]:
    """Retire tout ce qu'un import a créé et restaure les fiches mises à jour. Les éléments utilisés depuis sont gardés."""
    batch = await db.migration_batches.find_one({"batch_id": batch_id, "owner_id": owner_id}, {"_id": 0})
    if not batch:
        raise LookupError("Import introuvable")
    if not force:
        if batch.get("status") != "done":
            raise ValueError("Cet import a déjà été annulé.")
        created = batch.get("created_at")
        if isinstance(created, datetime) and utc_now() - _as_utc(created) > UNDO_WINDOW:
            raise ValueError("Cet import date de plus de 30 jours : il ne peut plus être annulé en entier.")

    sales_removed = await db.sales.delete_many({"user_id": owner_id, "source": IMPORT_SOURCE, "import_batch_id": batch_id})
    expenses_removed = await db.expenses.delete_many({"user_id": owner_id, "source": IMPORT_SOURCE, "import_batch_id": batch_id})
    products = await db.products.find({"user_id": owner_id, "import_batch_id": batch_id}, {"_id": 0, "product_id": 1}).to_list(None)
    removable, kept = [], 0
    for product in products:
        used = await db.sales.count_documents({"user_id": owner_id, "items.product_id": product["product_id"]})
        if used:
            kept += 1
        else:
            removable.append(product["product_id"])
    if removable:
        await db.products.delete_many({"user_id": owner_id, "product_id": {"$in": removable}})
        await db.stock_movements.delete_many({"user_id": owner_id, "product_id": {"$in": removable}})
    # Supprimer les mouvements de mise à jour stock créés par ce lot.
    await db.stock_movements.delete_many({"user_id": owner_id, "import_batch_id": batch_id})

    # Restaurer les produits mis à jour si le lot avait activé duplicate_mode="update".
    products_restored = 0
    for snap in batch.get("updated_products_backup") or []:
        pid = snap.get("product_id")
        prev = snap.get("previous")
        if pid and isinstance(prev, dict):
            set_fields = {k: v for k, v in prev.items() if v is not None}
            unset_fields = {k: "" for k, v in prev.items() if v is None}
            upd_doc: Dict[str, Any] = {}
            if set_fields:
                upd_doc["$set"] = set_fields
            if unset_fields:
                upd_doc["$unset"] = unset_fields
            if upd_doc:
                await db.products.update_one({"product_id": pid, "user_id": owner_id}, upd_doc)
                products_restored += 1

    # Fournisseurs importés : gardés s'ils ont déjà des commandes.
    suppliers = await db.suppliers.find({"user_id": owner_id, "import_batch_id": batch_id}, {"_id": 0, "supplier_id": 1}).to_list(None)
    suppliers_removable, suppliers_kept = [], 0
    for supplier in suppliers:
        sid = supplier["supplier_id"]
        used_orders = (
            await db.orders.count_documents({"user_id": owner_id, "supplier_id": sid})
            + await db.supplier_orders.count_documents({"user_id": owner_id, "supplier_id": sid})
        )
        if used_orders:
            suppliers_kept += 1
        else:
            suppliers_removable.append(sid)
    if suppliers_removable:
        await db.suppliers.delete_many({"user_id": owner_id, "supplier_id": {"$in": suppliers_removable}})

    # Clients importés : gardés s'ils ont acheté en caisse ou remboursé depuis.
    customers = await db.customers.find({"user_id": owner_id, "import_batch_id": batch_id}, {"_id": 0, "customer_id": 1}).to_list(None)
    customers_removable, customers_kept = [], 0
    for customer in customers:
        cid = customer["customer_id"]
        active = await db.sales.count_documents({"user_id": owner_id, "customer_id": cid, "source": {"$ne": IMPORT_SOURCE}})
        active += await db.customer_payments.count_documents({"user_id": owner_id, "customer_id": cid})
        if active:
            customers_kept += 1
        else:
            customers_removable.append(cid)
    if customers_removable:
        await db.customers.delete_many({"user_id": owner_id, "customer_id": {"$in": customers_removable}})
        await db.sales.update_many({"user_id": owner_id, "customer_id": {"$in": customers_removable}}, {"$set": {"customer_id": None}})

    customers_restored = 0
    for snap in batch.get("updated_customers_backup") or []:
        cid = snap.get("customer_id")
        prev = snap.get("previous")
        if cid and isinstance(prev, dict):
            set_fields = {k: v for k, v in prev.items() if v is not None}
            unset_fields = {k: "" for k, v in prev.items() if v is None}
            upd_doc = {}
            if set_fields:
                upd_doc["$set"] = set_fields
            if unset_fields:
                upd_doc["$unset"] = unset_fields
            if upd_doc:
                await db.customers.update_one({"customer_id": cid, "user_id": owner_id}, upd_doc)
                customers_restored += 1

    collections_restored = False
    if "previous_ecommerce_collections" in batch and batch.get("account_id"):
        await db.business_accounts.update_one(
            {"account_id": batch["account_id"]},
            {"$set": {"ecommerce_collections": batch["previous_ecommerce_collections"], "updated_at": utc_now()}},
        )
        collections_restored = True

    result: Dict[str, Any] = {
        "sales_removed": getattr(sales_removed, "deleted_count", 0),
        "expenses_removed": getattr(expenses_removed, "deleted_count", 0),
        "products_removed": len(removable),
        "products_kept": kept,
        "customers_removed": len(customers_removable),
        "customers_kept": customers_kept,
    }
    # Clés supplémentaires exposées uniquement si non nulles (préserve le contrat historique).
    if suppliers_removable:
        result["suppliers_removed"] = len(suppliers_removable)
    if suppliers_kept:
        result["suppliers_kept"] = suppliers_kept
    if products_restored:
        result["products_restored"] = products_restored
    if customers_restored:
        result["customers_restored"] = customers_restored
    if collections_restored:
        result["collections_restored"] = True

    if not force:
        await db.migration_batches.update_one(
            {"batch_id": batch_id},
            {"$set": {"status": "undone", "undone_at": utc_now(), "undo_result": result}},
        )
    return result
