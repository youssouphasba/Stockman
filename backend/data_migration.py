"""Reprise des données d'un ancien logiciel ou d'un cahier vers Stockman.

Le commerçant dépose un fichier (CSV, Excel, PDF ou photo). Le module :
1. lit les tableaux qu'il contient (une feuille Excel = un tableau) ;
2. reconnaît, pour chacun, s'il s'agit de produits ou de ventes et associe les colonnes
   (règles simples d'abord, l'IA ensuite si elles ne suffisent pas) ;
3. prépare un aperçu chiffré avant tout enregistrement ;
4. enregistre l'import sous un numéro de lot, ce qui permet de l'annuler en entier.

Règles des ventes reprises (validées par le user le 2026-11-18) : elles vont dans la table des
ventes avec leur date d'origine et `source = "import"`, ce qui les fait compter dans les tableaux de
bord, la comptabilité et les prévisions. Elles n'entrent jamais dans le registre fiscal, ne
touchent pas au stock, ne peuvent être ni annulées ni facturées, et ne produisent pas de ticket.
"""

import csv
import hashlib
import io
import json
import logging
import re
import unicodedata
import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from product_name_matching import product_name_similarity

logger = logging.getLogger(__name__)

IMPORT_SOURCE = "import"
KIND_PRODUCTS = "products"
KIND_SALES = "sales"
KIND_EXPENSES = "expenses"
KIND_CUSTOMERS = "customers"
KIND_IGNORE = "ignore"
DATA_KINDS = (KIND_PRODUCTS, KIND_SALES, KIND_EXPENSES, KIND_CUSTOMERS)
KINDS = DATA_KINDS + (KIND_IGNORE,)
# Ordre d'enregistrement : les ventes se rattachent aux produits et aux clients créés juste avant.
IMPORT_ORDER = {KIND_PRODUCTS: 0, KIND_CUSTOMERS: 1, KIND_SALES: 2, KIND_EXPENSES: 3}

MAX_FILE_SIZE = 10 * 1024 * 1024
MAX_ROWS_PER_TABLE = 20000
MAX_REPORTED_ERRORS = 200
PREVIEW_ROWS = 5
EDITABLE_PREVIEW_ROWS = 100
MAX_FILES_PER_BATCH = 10
# Un produit dont le nom ressemble à ce point à un produit existant est considéré comme le même.
PRODUCT_MATCH_THRESHOLD = 0.84
DRAFT_TTL = timedelta(days=2)
# Délai pendant lequel un import peut être annulé.
UNDO_WINDOW = timedelta(days=30)

SPREADSHEET_EXTENSIONS = (".xlsx", ".xlsm")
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
    "name": ["nom", "nom produit", "nom du produit", "produit", "article", "designation", "libelle",
             "product", "product name", "name", "title", "item", "item name", "intitule"],
    "sku": ["code", "code barre", "code barres", "code article", "barcode", "ean", "reference",
            "ref", "sku", "reference interne", "internal reference"],
    "quantity": ["stock", "quantite", "quantite en stock", "qte", "qte stock", "qty", "quantity",
                 "stock actuel", "en stock", "on hand", "quantity on hand", "stock disponible"],
    "purchase_price": ["prix achat", "prix d achat", "cout", "cout unitaire", "cost", "prix de revient",
                       "pa", "purchase price", "cost price", "prix d achat unitaire"],
    "selling_price": ["prix vente", "prix de vente", "prix", "pv", "price", "sale price", "selling price",
                      "tarif", "prix unitaire", "prix ttc", "sales price"],
    "category_name": ["categorie", "famille", "rayon", "category", "type", "groupe", "product category"],
    "unit": ["unite", "unit", "uom", "unite de mesure"],
    "min_stock": ["stock min", "stock minimum", "seuil", "seuil d alerte", "min stock", "alerte"],
    "description": ["description", "details", "commentaire"],
}

SALE_ALIASES: Dict[str, List[str]] = {
    "date": ["date", "jour", "date vente", "date de vente", "date ticket", "date facture", "sale date",
             "order date", "created at", "date heure", "datetime", "date operation", "date de la vente"],
    "time": ["heure", "time", "hour", "heure vente"],
    "product_name": ["produit", "article", "designation", "libelle", "nom produit", "nom du produit",
                     "item", "product", "product name", "nom article", "description article"],
    "quantity": ["quantite", "qte", "qty", "quantity", "nombre", "nb", "quantite vendue", "qte vendue"],
    "unit_price": ["prix", "prix unitaire", "pu", "p u", "unit price", "price", "prix de vente",
                   "prix vente", "pv"],
    "total": ["total", "montant", "montant total", "total ttc", "ttc", "amount", "total amount",
              "chiffre d affaires", "ca", "recette", "recettes", "montant vente", "total vente",
              "montant ttc", "net a payer", "vente", "ventes"],
    "purchase_price": ["prix achat", "prix d achat", "cout", "cost", "prix de revient"],
    "payment_method": ["mode de paiement", "paiement", "payment", "payment method", "moyen de paiement",
                       "reglement", "mode reglement", "mode de reglement", "type paiement"],
    "customer_name": ["client", "nom client", "nom du client", "customer", "customer name"],
    "reference": ["ticket", "n ticket", "no ticket", "numero ticket", "num ticket", "facture",
                  "n facture", "no facture", "numero facture", "numero", "reference vente", "receipt",
                  "receipt number", "order id", "order number", "invoice", "invoice number",
                  "transaction", "id vente", "n vente", "numero de vente"],
}

EXPENSE_ALIASES: Dict[str, List[str]] = {
    "date": ["date", "jour", "date depense", "date de la depense", "date operation", "date paiement",
             "date facture", "expense date", "payment date"],
    "category": ["categorie", "nature", "type", "type de depense", "poste", "rubrique", "compte", "category",
                 "expense type", "famille", "nature de la depense", "type de charge"],
    "amount": ["montant", "somme", "total", "montant ttc", "debit", "depense", "depenses", "sortie", "sorties",
               "cout", "amount", "montant paye", "prix", "valeur", "charge", "charges"],
    "description": ["libelle", "description", "motif", "designation", "details", "objet", "commentaire",
                    "beneficiaire", "fournisseur", "note", "notes", "label", "memo"],
    "reference": ["reference", "ref", "piece", "n piece", "numero", "n facture", "facture", "recu", "n recu"],
}

CUSTOMER_ALIASES: Dict[str, List[str]] = {
    "name": ["nom", "client", "nom client", "nom du client", "clients", "customer", "customer name", "name",
             "nom et prenom", "nom complet", "prenom et nom", "raison sociale", "debiteur", "nom prenom"],
    "phone": ["telephone", "tel", "tel portable", "portable", "mobile", "phone", "numero", "numero de telephone",
              "contact", "whatsapp", "cellulaire", "n telephone", "phone number"],
    "email": ["email", "e mail", "mail", "adresse email", "courriel"],
    "debt": ["dette", "dettes", "solde", "solde du", "reste", "reste a payer", "montant du", "du", "credit",
             "encours", "impaye", "impayes", "balance", "montant restant", "a payer", "debt", "amount due",
             "outstanding", "doit"],
    "debt_date": ["date", "date dette", "date credit", "date du credit", "depuis", "date derniere dette", "date achat"],
    "notes": ["notes", "note", "commentaire", "commentaires", "observation", "observations", "adresse", "remarque"],
    "category": ["categorie", "type", "type client", "segment", "groupe"],
}

ALIASES_BY_KIND: Dict[str, Dict[str, List[str]]] = {
    KIND_PRODUCTS: PRODUCT_ALIASES,
    KIND_SALES: SALE_ALIASES,
    KIND_EXPENSES: EXPENSE_ALIASES,
    KIND_CUSTOMERS: CUSTOMER_ALIASES,
}

# Catégories de dépenses par défaut de l'application (écran Compta) et mots qui les désignent.
EXPENSE_CATEGORY_KEYWORDS: Dict[str, List[str]] = {
    "rent": ["loyer", "location local", "bail", "rent"],
    "salary": ["salaire", "salaires", "paie", "personnel", "employe", "employes", "prime", "gardien", "vendeuse",
               "vendeur", "main d oeuvre", "salary", "wages"],
    "transport": ["transport", "carburant", "essence", "gasoil", "taxi", "livraison", "deplacement", "moto",
                  "fret", "fuel"],
    "merchandise": ["marchandise", "marchandises", "achat", "achats", "approvisionnement", "stock", "fournisseur",
                    "grossiste", "merchandise", "purchase"],
    "electricity": ["electricite", "courant", "senelec", "cie", "edf", "eneo", "electricity", "lumiere"],
    "water": ["eau", "sde", "sodeci", "seneau", "water"],
    "internet": ["internet", "wifi", "telephone", "credit telephone", "forfait", "box", "fibre", "mobile data"],
}
DEFAULT_EXPENSE_CATEGORIES = tuple(EXPENSE_CATEGORY_KEYWORDS) + ("other",)

REQUIRED_FIELDS = {KIND_PRODUCTS: ("name",), KIND_SALES: ("date",), KIND_EXPENSES: ("date", "amount"), KIND_CUSTOMERS: ("name",)}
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


def parse_number(value: Any) -> Optional[float]:
    """Lit un montant ou une quantité écrits à la française, à l'anglaise ou avec une devise."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().replace(" ", "").replace(" ", "").replace(" ", "")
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
    if any(word in text for word in ("mobile", "momo", "orange", "wave", "mtn", "moov", "free money",
                                      "airtel", "mpesa", "m pesa", "flooz", "t money")):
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


def _matrices_from_xlsx(content: bytes) -> List[Tuple[str, List[List[Any]]]]:
    try:
        from openpyxl import load_workbook
    except ImportError as exc:  # pragma: no cover - dépendance installée en production
        raise ValueError("La lecture des fichiers Excel n'est pas disponible sur le serveur.") from exc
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
            sheets.append((sheet.title, rows))
    finally:
        workbook.close()
    return sheets


def _is_text_cell(value: Any) -> bool:
    return isinstance(value, str) and bool(value.strip()) and parse_number(value) is None and parse_date(value)[0] is None


def table_from_matrix(name: str, matrix: List[List[Any]]) -> Optional[Dict[str, Any]]:
    """Repère la ligne des intitulés (souvent précédée d'un titre) et renvoie le tableau."""
    rows = [row for row in matrix if any(_cell_text(cell) for cell in row)]
    if not rows:
        return None
    head = rows[:20]
    widest = max(sum(1 for cell in row if _cell_text(cell)) for row in head)
    header_index = None
    for index, row in enumerate(head):
        filled = [cell for cell in row if _cell_text(cell)]
        if len(filled) >= 2 and len(filled) >= 0.6 * widest and all(_is_text_cell(cell) for cell in filled):
            header_index = index
            break
    if header_index is None:
        return None
    header_row = rows[header_index]
    columns: List[str] = []
    positions: List[int] = []
    for position, cell in enumerate(header_row):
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
    for row in rows[header_index + 1:]:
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
    """Tableaux d'un fichier CSV ou Excel. Les PDF et les photos passent par l'IA."""
    extension = file_extension(filename)
    if extension == ".xls":
        raise ValueError("Ancien format Excel (.xls) : ouvrez le fichier et enregistrez-le au format .xlsx, puis réessayez.")
    if extension in SPREADSHEET_EXTENSIONS or content[:2] == b"PK":
        matrices = _matrices_from_xlsx(content)
    else:
        matrices = [(re.sub(r"\.[^.]+$", "", filename or "") or "Fichier", _matrix_from_csv(content))]
    tables = []
    for name, matrix in matrices:
        table = table_from_matrix(name, matrix)
        if table:
            tables.append(table)
    if not tables:
        raise ValueError("Aucun tableau lisible dans ce fichier : la première ligne doit contenir les intitulés des colonnes.")
    return tables


# ----------------------------------------------------------------------------- reconnaissance


def _match_columns(columns: List[str], aliases: Dict[str, List[str]]) -> Dict[str, str]:
    """Associe chaque champ à la colonne dont l'intitulé correspond, sans réutiliser une colonne."""
    normalized = {column: normalize_label(column) for column in columns}
    mapping: Dict[str, str] = {}
    used = set()
    # Correspondance exacte d'abord, puis intitulé qui commence par l'alias.
    for exact in (True, False):
        for field, names in aliases.items():
            if field in mapping:
                continue
            for column, label in normalized.items():
                if column in used or not label:
                    continue
                if (exact and label in names) or (not exact and any(label.startswith(name + " ") for name in names if len(name) > 2)):
                    mapping[field] = column
                    used.add(column)
                    break
    return mapping


EXPENSE_SHEET_WORDS = ("depense", "charge", "frais", "sortie", "decaissement", "expense", "cost")
CUSTOMER_SHEET_WORDS = ("client", "debiteur", "dette", "credit", "customer", "contact")


def guess_table(columns: List[str], name: str = "") -> Dict[str, Any]:
    """Reconnaissance par les intitulés de colonnes (et le nom de la feuille), sans IA."""
    sales_mapping = _match_columns(columns, SALE_ALIASES)
    product_mapping = _match_columns(columns, PRODUCT_ALIASES)
    expense_mapping = _match_columns(columns, EXPENSE_ALIASES)
    customer_mapping = _match_columns(columns, CUSTOMER_ALIASES)
    sheet = normalize_label(name)
    expense_sheet = any(word in sheet for word in EXPENSE_SHEET_WORDS)
    customer_sheet = any(word in sheet for word in CUSTOMER_SHEET_WORDS)
    # Un tableau de clients a un nom et un moyen de contact ou une dette, mais ni stock ni prix de vente.
    product_signals = sum(1 for field in ("sku", "purchase_price", "selling_price", "min_stock") if field in product_mapping)
    customer_signals = sum(1 for field in ("phone", "email", "debt") if field in customer_mapping)
    if "name" in customer_mapping and product_signals == 0 and (customer_signals >= 1 and (customer_sheet or "phone" in customer_mapping or "email" in customer_mapping or "debt" in customer_mapping)):
        sales_like = "date" in sales_mapping and ("quantity" in sales_mapping or "unit_price" in sales_mapping or "product_name" in sales_mapping)
        if not sales_like:
            return {"kind": KIND_CUSTOMERS, "mapping": customer_mapping, "confidence": 0.9 if customer_signals >= 2 or customer_sheet else 0.8}
    # « Libellé » ou « Désignation » existent aussi dans les dépenses : seuls ces champs signent une vente.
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
        + sum(1 for field in ("purchase_price", "sku", "category_name", "min_stock") if field in product_mapping)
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
        "Champs d'un tableau de PRODUITS : name (nom, obligatoire), sku (code-barres ou référence), "
        "quantity (stock actuel), purchase_price (prix d'achat), selling_price (prix de vente), "
        "category_name (catégorie), unit (unité), min_stock (stock minimum), description.\n"
        "Champs d'un tableau de VENTES : date (obligatoire), time (heure si colonne séparée), "
        "product_name (article vendu), quantity, unit_price (prix unitaire), total (montant de la ligne "
        "ou de la vente), purchase_price (coût), payment_method (mode de paiement), customer_name (client), "
        "reference (numéro de ticket ou de facture).\n"
        "Champs d'un tableau de DÉPENSES (charges payées : loyer, salaires, transport, achats, factures…) : "
        "date (obligatoire), amount (montant, obligatoire), category (catégorie, nature ou poste), "
        "description (libellé ou motif), reference (numéro de pièce ou de facture).\n"
        "Champs d'un tableau de CLIENTS (fichier clients ou cahier de dettes) : name (nom, obligatoire), phone "
        "(téléphone), email, debt (dette ou solde restant dû), debt_date (date de la dette), notes, category."
    )


async def ai_classify_table(table: Dict[str, Any], model: Any) -> Dict[str, Any]:
    """L'IA reconnaît le type du tableau et associe les colonnes quand les règles n'ont pas suffi."""
    prompt = (
        "Tu aides un commerçant à reprendre les données de son ancien logiciel dans Stockman.\n"
        "Voici le début d'un tableau exporté. Dis s'il contient des produits (catalogue, stock), des "
        "ventes (historique daté), des dépenses (charges payées) ou des clients (avec leurs dettes), puis associe "
        "ses colonnes aux champs Stockman.\n\n"
        f"{_fields_description()}\n\n"
        "Règles : n'invente jamais de colonne ; utilise exactement les intitulés fournis ; si le tableau "
        "ne contient ni produits, ni ventes, ni dépenses, ni clients, réponds \"unknown\". Réponds uniquement en JSON :\n"
        '{"kind": "products" | "sales" | "expenses" | "customers" | "unknown", "mapping": {"champ": "Intitulé de colonne"}, "confidence": 0.0}\n\n'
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
    """PDF, photo de cahier ou capture d'écran (catalogue, clients, caisse, compta) : l'IA extrait des tableaux exploitables."""
    import base64

    today_str = utc_now().date().isoformat()
    prompt = (
        "Tu aides un commerçant à reprendre ses données dans Stockman à partir d'un document : "
        "export PDF, inventaire imprimé, page de cahier manuscrite OU capture d'écran d'un autre logiciel / application mobile "
        "(liste de produits, fiche clients/dettes, historique des ventes, dépenses, ou écran récapitulatif comptable).\n"
        f"Date du jour : {today_str}.\n\n"
        f"{_fields_description()}\n\n"
        "Règles d'extraction :\n"
        "1. Recopie TOUS les articles/clients/lignes visibles sans en oublier (même sur les cartes ou lignes partiellement tronquées si le nom est lisible).\n"
        "2. Montants et quantités : nombres purs sans devise ni unité ('650 FCFA' -> 650, '4 sachet' -> quantity: 4, unit: 'sachet').\n"
        "3. Dates : format AAAA-MM-JJ (avec AAAA-MM-JJTHH:MM si l'heure figure). Pour une date relative ('Il y a 3 jours', 'Il y a 1 semaine') ou un mois affiché ('Décembre 2026'), déduis la date exacte AAAA-MM-JJ par rapport à la date du jour ou au dernier jour connu de la période affichée.\n"
        "4. Cartes produits (capture d'appli) : extrais le nom, le prix de vente affiché, la quantité et l'unité ; mets null si le prix d'achat n'est pas visible.\n"
        "5. Cartes clients : extrais nom, téléphone, catégorie/niveau ('Bronze', 'Physique'...), dette ('Dette: 5 160 FCFA' -> debt: 5160, sinon 0), notes (ex. visites ou infos utiles) et debt_date.\n"
        "6. Écran récapitulatif / tableau de bord comptable (ex. Chiffre d'affaires, Total des charges, Bénéfice net, Répartition par canal sans liste de tickets) : "
        "NE renvoie pas vide ! Crée un tableau récapitulatif exploitable avec is_summary: true et une courte note explicative :\n"
        "   - une table 'sales' avec une ligne par canal ou total CA (ex: product_name: 'Reprise CA (bilan)', total: montant, date: date du bilan ou fin de période) ;\n"
        "   - et, s'il y a des dépenses/charges affichées, une table 'expenses' avec une ligne (description: 'Reprise charges (bilan)', amount: montant, category: 'other', date: date du bilan).\n"
        "7. Ignore les lignes 'Total' à l'intérieur d'un tableau détaillé, ainsi que les en-têtes/menus d'application.\n"
        "8. Si vraiment rien n'est lisible (image floue, sans chiffres ni noms), explique brièvement pourquoi dans unreadable_reason.\n\n"
        "Réponds uniquement en JSON :\n"
        '{"tables": [{"kind": "products" | "sales" | "expenses" | "customers", "title": "titre court", "is_summary": false, "note": "note optionnelle", "rows": [{"champ": valeur}]}], "unreadable_reason": null}'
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
        raise ValueError("L'IA n'a trouvé ni produits, ni ventes, ni dépenses, ni clients lisibles dans ce document.")
    return tables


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
    return {"products": products, "by_code": by_code, "by_name": {normalize_label(p.get("name")): p for p in products if p.get("name")}}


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


def prepare_products(rows: List[Dict[str, Any]], mapping: Dict[str, str], existing: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Lignes de produits au format attendu par l'import de produits, doublons écartés."""
    index = _product_index(existing)
    seen = set()
    ready, skipped, errors = [], [], []
    for position, row in enumerate(rows):
        line = position + 2  # ligne 1 = intitulés
        name = _cell_text(_value(row, mapping, "name"))
        if not name or normalize_label(name) in SKIPPED_NAMES:
            if name:
                continue
            errors.append({"row": line, "error": "Nom du produit manquant"})
            continue
        sku = _cell_text(_value(row, mapping, "sku"))
        key = normalize_label(sku) or normalize_label(name)
        if key in seen:
            skipped.append({"row": line, "name": name, "reason": "Ligne en double dans le fichier"})
            continue
        seen.add(key)
        match = find_product(index, name, sku)
        if match:
            skipped.append({"row": line, "name": name, "reason": f"Déjà dans votre catalogue : {match.get('name')}"})
            continue
        prepared = {"name": name}
        for field in ("purchase_price", "selling_price", "quantity", "min_stock"):
            number = parse_number(_value(row, mapping, field))
            if number is not None:
                prepared[field] = number
        for field in ("category_name", "unit", "description"):
            text = _cell_text(_value(row, mapping, field))
            if text:
                prepared[field] = text
        if sku:
            prepared["sku"] = sku
        ready.append(prepared)
    return {"rows": ready, "skipped": skipped, "errors": errors}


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
    """Une vente = un ticket. Sans numéro de ticket, les lignes de la même minute et du même client
    forment un ticket ; sans heure, chaque ligne est une vente."""
    if line["reference"]:
        return ("ref", line["reference"])
    if line["has_time"]:
        return ("time", line["moment"].replace(second=0, microsecond=0).isoformat(), line["customer_name"])
    return ("line", line["line"])


def sale_fingerprint(sale: Dict[str, Any]) -> str:
    """Empreinte d'une vente reprise : réimporter le même fichier ne la crée pas deux fois."""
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
            errors.append({"row": line_number, "error": str(exc)})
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
        # Vente reliée au client du même nom : elle apparaît dans ses achats (continuité de l'historique).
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
    """Catégorie par défaut reconnue dans un libellé, ou None."""
    text = f" {normalize_label(label)} "
    if not text.strip():
        return None
    for key, words in EXPENSE_CATEGORY_KEYWORDS.items():
        if any(f" {word} " in text for word in words):
            return key
    return None


def _expense_label(row: Dict[str, Any], mapping: Dict[str, str]) -> str:
    """Texte qui sert à classer la dépense : sa catégorie si la colonne existe, sinon son libellé."""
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
    """L'IA range les libellés que les mots-clés n'ont pas reconnus. Renvoie {libellé normalisé: catégorie}."""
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
    # Une vraie colonne « catégorie » garde le nom choisi par le commerçant ; un simple libellé va dans « Autre ».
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
            errors.append({"row": line, "error": "Date absente ou illisible"})
            continue
        if moment > utc_now() + timedelta(days=1):
            errors.append({"row": line, "error": "Date dans le futur"})
            continue
        if moment.year < 2000:
            errors.append({"row": line, "error": "Date trop ancienne"})
            continue
        if amount is None or amount == 0:
            errors.append({"row": line, "error": "Montant absent"})
            continue
        if amount < 0:
            errors.append({"row": line, "error": "Montant négatif (remboursement non repris)"})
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
    """Classement IA des libellés d'un tableau de dépenses, fait une seule fois et gardé dans le brouillon."""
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
    """Numéro lisible (« +221 77 123 45 67 » devient « +221771234567 »)."""
    text = _cell_text(value)
    if not text:
        return ""
    digits = re.sub(r"\D", "", text)
    if len(digits) < 6:
        return ""
    return ("+" if text.lstrip().startswith("+") or text.lstrip().startswith("00") else "") + (digits[2:] if text.lstrip().startswith("00") else digits)


def phone_key(value: Any) -> str:
    """Clé de rapprochement : les 9 derniers chiffres, indicatif pays ignoré."""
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


def prepare_customers(rows: List[Dict[str, Any]], mapping: Dict[str, str], existing: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Clients au format de la fiche client. Un cahier de dettes qui cite plusieurs fois le même client
    donne un seul client, avec le total de ses dettes et la date de la plus ancienne."""
    existing_index = _customer_index(existing)
    groups: Dict[str, Dict[str, Any]] = {}
    aliases: Dict[str, str] = {}
    order: List[str] = []
    skipped, errors = [], []
    merged = 0
    for position, row in enumerate(rows):
        line = position + 2
        name = _cell_text(_value(row, mapping, "name"))
        if not name:
            errors.append({"row": line, "error": "Nom du client manquant"})
            continue
        if normalize_label(name) in SKIPPED_NAMES or normalize_label(name).startswith("total"):
            continue
        phone = normalize_phone(_value(row, mapping, "phone"))
        debt = parse_number(_value(row, mapping, "debt"))
        if debt is not None and debt < 0:
            errors.append({"row": line, "error": f"{name} : solde négatif (avance du client) non repris"})
            debt = None
        moment, _has_time = parse_date(_value(row, mapping, "debt_date"))
        if moment is not None and moment > utc_now() + timedelta(days=1):
            moment = None
        match = find_customer(existing_index, name, phone)
        if match:
            skipped.append({"row": line, "name": name, "reason": f"Déjà dans vos clients : {match.get('name')}"})
            continue
        # Même client si même téléphone, ou même nom (une ligne du cahier n'a pas toujours le numéro).
        keys = [f"tel:{phone_key(phone)}"] if phone_key(phone) else []
        keys.append(f"nom:{normalize_label(name)}")
        key = next((aliases[k] for k in keys if k in aliases), keys[0])
        for k in keys:
            aliases.setdefault(k, key)
        group = groups.get(key)
        if group is None:
            group = groups[key] = {
                "name": name, "phone": phone or None,
                "email": _cell_text(_value(row, mapping, "email")) or None,
                "notes": _cell_text(_value(row, mapping, "notes")) or None,
                "category": _cell_text(_value(row, mapping, "category")) or None,
                "debt": 0.0, "debt_date": None,
            }
            order.append(key)
        else:
            merged += 1
            group["phone"] = group["phone"] or phone or None
            group["email"] = group["email"] or _cell_text(_value(row, mapping, "email")) or None
        if debt:
            group["debt"] = round(group["debt"] + debt, 2)
            if moment is not None and (group["debt_date"] is None or moment < group["debt_date"]):
                group["debt_date"] = moment
    customers = [groups[key] for key in order]
    return {"customers": customers, "skipped": skipped, "errors": errors, "merged_lines": merged}


async def _store_customers(db, owner_id: str, store_id: str) -> List[Dict[str, Any]]:
    return await db.customers.find(
        {"user_id": owner_id, "store_id": store_id},
        {"_id": 0, "customer_id": 1, "name": 1, "phone": 1},
    ).to_list(None)


def customer_document(prepared: Dict[str, Any], owner_id: str, store_id: str, batch_id: str) -> Dict[str, Any]:
    now = utc_now()
    debt = float(prepared.get("debt") or 0)
    note_history = []
    if prepared.get("notes"):
        note_history.append({"entry_id": f"cn_{uuid.uuid4().hex[:12]}", "content": prepared["notes"], "source": IMPORT_SOURCE, "created_at": now})
    return {
        "customer_id": f"cust_{uuid.uuid4().hex[:12]}",
        "user_id": owner_id,
        "store_id": store_id,
        "name": prepared["name"],
        "phone": prepared.get("phone"),
        "email": prepared.get("email"),
        "loyalty_points": 0,
        "total_spent": 0.0,
        "current_debt": round(debt, 2),
        # Dette d'ouverture : affichée « Dette reprise » dans l'historique de la dette du client.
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


async def summarize_table(db, table: Dict[str, Any], owner_id: str, store_id: str) -> Dict[str, Any]:
    kind, mapping = table.get("kind"), table.get("mapping") or {}
    summary: Dict[str, Any] = {
        "index": table["index"],
        "name": table["name"],
        "kind": kind,
        "method": table.get("method"),
        "confidence": table.get("confidence", 0),
        "columns": table["columns"],
        "mapping": mapping,
        "row_count": len(table["rows"]),
        "preview": _normalized_preview(table["rows"], mapping) if kind in DATA_KINDS else [],
        "editable_rows": _editable_rows(table["rows"], mapping) if kind in DATA_KINDS else [],
        "is_summary": bool(table.get("is_summary")),
        "note": table.get("note"),
        "missing_fields": [field for field in REQUIRED_FIELDS.get(kind, ()) if field not in mapping],
    }
    if kind == KIND_PRODUCTS and not summary["missing_fields"]:
        existing = await _store_products(db, owner_id, store_id)
        prepared = prepare_products(table["rows"], mapping, existing)
        summary.update({
            "products_ready": len(prepared["rows"]),
            "products_skipped": len(prepared["skipped"]),
            "errors": prepared["errors"][:20],
            "error_count": len(prepared["errors"]),
            "skipped": prepared["skipped"][:20],
        })
    elif kind == KIND_SALES and not summary["missing_fields"]:
        products = await _store_products(db, owner_id, store_id)
        prepared = prepare_sales(table["rows"], mapping, products, owner_id, store_id, customers=await _store_customers(db, owner_id, store_id))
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
        })
    elif kind == KIND_CUSTOMERS and not summary["missing_fields"]:
        prepared = prepare_customers(table["rows"], mapping, await _store_customers(db, owner_id, store_id))
        customers = prepared["customers"]
        debtors = [customer for customer in customers if customer["debt"] > 0]
        summary.update({
            "customers_ready": len(customers),
            "customers_skipped": len(prepared["skipped"]),
            "skipped": prepared["skipped"][:20],
            "merged_lines": prepared["merged_lines"],
            "debtors": len(debtors),
            "debt_total": round(sum(customer["debt"] for customer in debtors), 2),
            "errors": prepared["errors"][:20],
            "error_count": len(prepared["errors"]),
        })
    elif kind == KIND_EXPENSES and not summary["missing_fields"]:
        prepared = prepare_expenses(table["rows"], mapping, owner_id, store_id, table.get("category_map"))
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
        })
    return summary


async def _store_products(db, owner_id: str, store_id: str) -> List[Dict[str, Any]]:
    return await db.products.find(
        {"user_id": owner_id, "store_id": store_id, "is_active": {"$ne": False}},
        {"_id": 0, "product_id": 1, "name": 1, "sku": 1, "barcode": 1, "purchase_price": 1},
    ).to_list(None)


async def _known_fingerprints(db, owner_id: str, store_id: str, fingerprints: List[str]) -> set:
    if not fingerprints:
        return set()
    docs = await db.sales.find(
        {"user_id": owner_id, "store_id": store_id, "source": IMPORT_SOURCE, "import_fingerprint": {"$in": fingerprints}},
        {"_id": 0, "import_fingerprint": 1},
    ).to_list(None)
    return {doc.get("import_fingerprint") for doc in docs}


# ----------------------------------------------------------------------------- brouillon, import, annulation


# Une analyse est gardée en base le temps de la relecture ; MongoDB refuse les documents de plus de 16 Mo.
MAX_DRAFT_BYTES = 12 * 1024 * 1024


async def create_draft(
    db,
    owner_id: str,
    store_id: str,
    user_id: str,
    filename: str,
    tables: List[Dict[str, Any]],
    model: Any = None,
    file_warnings: Optional[List[str]] = None,
) -> Dict[str, Any]:
    size = len(json.dumps([table["rows"] for table in tables], default=str, ensure_ascii=False).encode("utf-8"))
    if size > MAX_DRAFT_BYTES:
        raise ValueError("Ce fichier contient trop de données pour un seul import : découpez-le (par année, par exemple) et importez les parties l'une après l'autre.")
    await db.migration_drafts.delete_many({"owner_id": owner_id, "expires_at": {"$lt": utc_now()}})
    stored = []
    for index, table in enumerate(tables):
        result = await classify_table(table, model)
        stored.append({
            "index": index,
            "name": table["name"],
            "columns": table["columns"],
            "rows": table["rows"],
            "kind": result.get("kind") or KIND_IGNORE,
            "mapping": result.get("mapping") or {},
            "confidence": result.get("confidence", 0),
            "method": result.get("method"),
            "is_summary": bool(table.get("is_summary")),
            "note": table.get("note"),
        })
        await ensure_expense_categories(db, stored[-1], model)
    draft = {
        "draft_id": f"mig_{uuid.uuid4().hex[:12]}",
        "owner_id": owner_id,
        "store_id": store_id,
        "created_by": user_id,
        "file_name": filename,
        "tables": stored,
        "warnings": list(file_warnings or []),
        "created_at": utc_now(),
        "expires_at": utc_now() + DRAFT_TTL,
    }
    await db.migration_drafts.insert_one(dict(draft))
    return await draft_summary(db, draft)


async def draft_summary(db, draft: Dict[str, Any]) -> Dict[str, Any]:
    tables = [await summarize_table(db, table, draft["owner_id"], draft["store_id"]) for table in draft["tables"]]
    return {
        "draft_id": draft["draft_id"],
        "file_name": draft["file_name"],
        "tables": tables,
        "warnings": list(draft.get("warnings") or []),
    }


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
    await db.migration_drafts.update_one(
        {"draft_id": draft["draft_id"]},
        {"$set": {
            f"tables.{index}.rows": rows,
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
    await db.migration_drafts.update_one(
        {"draft_id": draft["draft_id"]},
        {"$set": {f"tables.{index}.rows": rows}},
    )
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
    await db.migration_drafts.update_one(
        {"draft_id": draft["draft_id"]},
        {"$set": {
            f"tables.{index}.rows": table["rows"],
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
) -> Dict[str, Any]:
    stored = list(draft.get("tables") or [])
    for table in new_tables:
        result = await classify_table(table, model)
        entry = {
            "index": len(stored),
            "name": table["name"],
            "columns": table["columns"],
            "rows": table["rows"],
            "kind": result.get("kind") or KIND_IGNORE,
            "mapping": result.get("mapping") or {},
            "confidence": result.get("confidence", 0),
            "method": result.get("method"),
            "is_summary": bool(table.get("is_summary")),
            "note": table.get("note"),
        }
        await ensure_expense_categories(db, entry, model)
        stored.append(entry)

    size = len(json.dumps([t["rows"] for t in stored], default=str, ensure_ascii=False).encode("utf-8"))
    if size > MAX_DRAFT_BYTES:
        raise ValueError("Ce lot dépasse la capacité maximale d'un seul import : importez d'abord les éléments actuels.")

    combined_name = draft.get("file_name") or ""
    if added_filename and added_filename not in combined_name:
        combined_name = f"{combined_name}, {added_filename}" if combined_name else added_filename
    if len(combined_name) > 120:
        combined_name = f"{len(stored)} documents sélectionnés"

    warnings = list(draft.get("warnings") or [])
    for warning in (file_warnings or []):
        if warning not in warnings:
            warnings.append(warning)

    draft["tables"] = stored
    draft["file_name"] = combined_name
    draft["warnings"] = warnings
    await db.migration_drafts.update_one(
        {"draft_id": draft["draft_id"]},
        {"$set": {"tables": stored, "file_name": combined_name, "warnings": warnings}},
    )
    return await draft_summary(db, draft)


async def get_draft(db, draft_id: str, owner_id: str) -> Dict[str, Any]:
    draft = await db.migration_drafts.find_one({"draft_id": draft_id, "owner_id": owner_id}, {"_id": 0})
    if not draft:
        raise LookupError("Analyse introuvable ou expirée : déposez à nouveau le fichier.")
    return draft


async def change_table_kind(db, draft: Dict[str, Any], index: int, kind: str, model: Any = None) -> Dict[str, Any]:
    if kind not in KINDS:
        raise ValueError("Type de tableau inconnu")
    tables = draft["tables"]
    if not 0 <= index < len(tables):
        raise ValueError("Tableau introuvable")
    table = tables[index]
    mapping: Dict[str, str] = {}
    if kind in DATA_KINDS:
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
    table.update({"kind": kind, "mapping": mapping, "method": table.get("method") if kind != KIND_IGNORE else None})
    category_map = await ensure_expense_categories(db, table, model)
    await db.migration_drafts.update_one(
        {"draft_id": draft["draft_id"]},
        {"$set": {f"tables.{index}.kind": kind, f"tables.{index}.mapping": mapping, f"tables.{index}.category_map": category_map}},
    )
    return await summarize_table(db, table, draft["owner_id"], draft["store_id"])


async def change_table_mapping(db, draft: Dict[str, Any], index: int, mapping: Dict[str, Optional[str]], model: Any = None) -> Dict[str, Any]:
    tables = draft["tables"]
    if not 0 <= index < len(tables):
        raise ValueError("Tableau introuvable")
    table = tables[index]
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


async def run_import(db, draft: Dict[str, Any], user_id: str, import_service: Any, unnamed_label: str = "Ventes reprises") -> Dict[str, Any]:
    """Enregistre le brouillon : produits d'abord (les ventes s'y rattachent), puis ventes, puis dépenses."""
    owner_id, store_id = draft["owner_id"], draft["store_id"]
    batch_id = f"imp_{uuid.uuid4().hex[:12]}"
    report: Dict[str, Any] = {
        "products_created": 0, "products_skipped": 0, "sales_created": 0, "sales_already_imported": 0,
        "revenue": 0.0, "first_date": None, "last_date": None, "errors": [], "error_count": 0, "unmatched_names": [],
        "expenses_created": 0, "expenses_already_imported": 0, "expenses_total": 0.0, "merchandise_total": 0.0,
        "expenses_first_date": None, "expenses_last_date": None,
        "customers_created": 0, "customers_skipped": 0, "debtors": 0, "debt_total": 0.0, "sales_linked_to_customers": 0,
    }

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
        raise ValueError("Aucun tableau à importer : choisissez Produits, Clients, Ventes ou Dépenses pour au moins un tableau.")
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
            if table["kind"] == KIND_PRODUCTS:
                existing = await _store_products(db, owner_id, store_id)
                prepared = prepare_products(table["rows"], table["mapping"], existing)
                report["products_skipped"] += len(prepared["skipped"])
                add_errors(table, prepared["errors"])
                if prepared["rows"]:
                    validated = await import_service.validate_and_prepare_products(prepared["rows"], owner_id, store_id)
                    add_errors(table, [
                        {"row": None, "error": f"{prepared['rows'][error['row']]['name']} : {error.get('error')}"
                         if isinstance(error.get("row"), int) and error["row"] < len(prepared["rows"]) else error.get("error")}
                        for error in validated["errors"]
                    ])
                    products = validated["products"]
                    for product in products:
                        product["import_batch_id"] = batch_id
                    report["products_created"] += await import_service.execute_bulk_insert(products)
            elif table["kind"] == KIND_CUSTOMERS:
                prepared = prepare_customers(table["rows"], table["mapping"], await _store_customers(db, owner_id, store_id))
                add_errors(table, prepared["errors"])
                report["customers_skipped"] += len(prepared["skipped"])
                documents = [customer_document(customer, owner_id, store_id, batch_id) for customer in prepared["customers"]]
                for start in range(0, len(documents), 500):
                    await db.customers.insert_many(documents[start:start + 500])
                report["customers_created"] += len(documents)
                debtors = [document for document in documents if document["current_debt"] > 0]
                report["debtors"] += len(debtors)
                report["debt_total"] = round(report["debt_total"] + sum(document["current_debt"] for document in debtors), 2)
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
    await db.migration_batches.update_one(
        {"batch_id": batch_id},
        {"$set": {"status": "done", "finished_at": utc_now(), "report": report}},
    )
    await db.migration_drafts.delete_one({"draft_id": draft["draft_id"]})
    return {"batch_id": batch_id, **report}


async def _remember_custom_categories(db, owner_id: str, categories: List[str]) -> None:
    """Les catégories propres au commerçant apparaissent ensuite dans le choix des catégories de la Compta."""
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
    batches = await db.migration_batches.find(query, {"_id": 0}).sort("created_at", -1).limit(30).to_list(30)
    now = utc_now()
    for batch in batches:
        created = batch.get("created_at")
        batch["can_undo"] = batch.get("status") == "done" and isinstance(created, datetime) and now - _as_utc(created) <= UNDO_WINDOW
    return batches


async def undo_batch(db, batch_id: str, owner_id: str, force: bool = False) -> Dict[str, Any]:
    """Retire tout ce qu'un import a créé. Un produit vendu depuis en caisse est gardé."""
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
    # Clients : gardés s'ils ont acheté en caisse ou remboursé depuis (leur compte est alors vivant).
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
        # Ventes reprises par un autre import et reliées à ces clients : elles gardent le nom, sans le lien.
        await db.sales.update_many({"user_id": owner_id, "customer_id": {"$in": customers_removable}}, {"$set": {"customer_id": None}})
    result = {
        "sales_removed": getattr(sales_removed, "deleted_count", 0),
        "expenses_removed": getattr(expenses_removed, "deleted_count", 0),
        "products_removed": len(removable),
        "products_kept": kept,
        "customers_removed": len(customers_removable),
        "customers_kept": customers_kept,
    }
    if not force:
        await db.migration_batches.update_one(
            {"batch_id": batch_id},
            {"$set": {"status": "undone", "undone_at": utc_now(), "undo_result": result}},
        )
    return result
