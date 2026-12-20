"""Factures clients et avoirs : calculs purs, sans base de données.

Benchmark Pennylane / Shopify (20 décembre 2026) :
- l'avoir se crée depuis la facture d'origine, la cite (numéro et date),
  reprend ses taux de TVA et ne peut jamais la dépasser ;
- la facture d'une commande en ligne vaut le montant payé par le client :
  articles, remise, livraison, HT / TVA / TTC détaillés ;
- une facture libre ne contient jamais de montant négatif : corriger une
  facture émise passe par un avoir, pas par une ligne négative.
"""

from typing import Any, Dict, List, Mapping, Optional, Sequence


class InvoiceError(ValueError):
    """Refus métier affichable tel quel au commerçant."""


def _money(value: float) -> float:
    return round(float(value or 0), 2)


def _check_tax_rate(rate: float) -> float:
    rate = float(rate or 0)
    if rate < 0 or rate > 100:
        raise InvoiceError("Le taux de TVA doit être entre 0 et 100 %.")
    return rate


def compute_free_invoice(items: Sequence[Mapping[str, Any]], discount_amount: float = 0.0) -> Dict[str, Any]:
    """Facture libre saisie en HT. La remise s'applique avant la TVA :
    la TVA ne porte que sur ce que le client paie vraiment."""
    if not items:
        raise InvoiceError("Ajoutez au moins une ligne à la facture.")
    discount = _money(discount_amount)
    if discount < 0:
        raise InvoiceError("Une remise ne peut pas être négative. Pour corriger une facture, créez un avoir depuis cette facture.")

    gross_lines: List[Dict[str, Any]] = []
    for item in items:
        description = str(item.get("description") or "").strip()
        quantity = float(item.get("quantity") or 0)
        unit_price = float(item.get("unit_price") or 0)
        tax_rate = _check_tax_rate(item.get("tax_rate") or 0)
        if not description:
            raise InvoiceError("Chaque ligne de la facture doit dire ce qui est vendu.")
        if quantity <= 0:
            raise InvoiceError("La quantité de chaque ligne doit être supérieure à zéro. Pour annuler une vente, créez un avoir depuis la facture d'origine.")
        if unit_price < 0:
            raise InvoiceError("Un prix ne peut pas être négatif sur une facture. Pour corriger une facture, créez un avoir depuis cette facture.")
        gross_lines.append({
            "description": description,
            "quantity": quantity,
            "unit_price": _money(unit_price),
            "unit_price_ht": _money(unit_price),
            "gross_ht": _money(quantity * unit_price),
            "tax_rate": tax_rate,
        })

    subtotal_ht = _money(sum(line["gross_ht"] for line in gross_lines))
    if discount > subtotal_ht:
        raise InvoiceError("La remise dépasse le total hors taxes de la facture.")

    lines: List[Dict[str, Any]] = []
    remaining_discount = discount
    for index, line in enumerate(gross_lines):
        if discount <= 0 or subtotal_ht <= 0:
            allocated = 0.0
        elif index == len(gross_lines) - 1:
            allocated = min(line["gross_ht"], max(0.0, remaining_discount))
        else:
            allocated = min(line["gross_ht"], _money(discount * line["gross_ht"] / subtotal_ht))
        remaining_discount = _money(remaining_discount - allocated)
        net_ht = _money(line["gross_ht"] - allocated)
        tax_amount = _money(net_ht * line["tax_rate"] / 100)
        lines.append({
            "description": line["description"],
            "quantity": line["quantity"],
            "unit_price": line["unit_price"],
            "unit_price_ht": line["unit_price_ht"],
            "line_total_ht": net_ht,
            "line_total": _money(net_ht + tax_amount),
            "discount_amount": _money(allocated),
            "tax_rate": line["tax_rate"],
            "tax_amount": tax_amount,
        })

    net_ht_total = _money(sum(line["line_total_ht"] for line in lines))
    tax_total = _money(sum(line["tax_amount"] for line in lines))
    return {
        "items": lines,
        "subtotal_ht": net_ht_total,
        "gross_ht": subtotal_ht,
        "discount_amount": discount,
        "net_ht": net_ht_total,
        "tax_total": tax_total,
        "total_amount": _money(net_ht_total + tax_total),
    }


def compute_ecommerce_invoice(
    items: Sequence[Mapping[str, Any]],
    *,
    discount_amount: float = 0.0,
    delivery_fee: float = 0.0,
    delivery_label: str = "Livraison",
) -> Dict[str, Any]:
    """Facture d'une commande en ligne, prix affichés TTC.

    Le total vaut exactement articles − remise + livraison, c'est-à-dire le
    montant dû/payé par le client. La TVA est extraite ligne par ligne au
    taux du produit ; la livraison suit le taux des articles (taux unique,
    sinon taux moyen pondéré des lignes nettes).
    """
    if not items:
        raise InvoiceError("Cette commande ne contient aucun article à facturer.")
    discount = _money(discount_amount)
    delivery = _money(delivery_fee)
    if discount < 0 or delivery < 0:
        raise InvoiceError("Remise et livraison d'une commande ne peuvent pas être négatives.")

    gross: List[Dict[str, Any]] = []
    for item in items:
        quantity = float(item.get("quantity") or 0)
        unit_price = float(item.get("unit_price") or 0)
        if quantity <= 0 or unit_price < 0:
            raise InvoiceError("Une ligne de cette commande est invalide : facture impossible.")
        total = item.get("total")
        line_ttc = _money(total if total is not None else unit_price * quantity)
        name = str(item.get("product_name") or item.get("description") or "Article").strip()
        if item.get("variant_name"):
            name = f"{name} — {item['variant_name']}"
        gross.append({
            "product_id": item.get("product_id"),
            "product_name": item.get("product_name"),
            "description": name,
            "quantity": quantity,
            "unit_price": _money(unit_price),
            "gross_ttc": line_ttc,
            "tax_rate": _check_tax_rate(item.get("tax_rate") or 0),
        })

    gross_ttc = _money(sum(line["gross_ttc"] for line in gross))
    discount = min(discount, gross_ttc)

    lines: List[Dict[str, Any]] = []
    remaining_discount = discount
    for index, line in enumerate(gross):
        if discount <= 0 or gross_ttc <= 0:
            allocated = 0.0
        elif index == len(gross) - 1:
            allocated = min(line["gross_ttc"], max(0.0, remaining_discount))
        else:
            allocated = min(line["gross_ttc"], _money(discount * line["gross_ttc"] / gross_ttc))
        remaining_discount = _money(remaining_discount - allocated)
        net_ttc = _money(line["gross_ttc"] - allocated)
        tax_amount = _money(net_ttc * line["tax_rate"] / (100 + line["tax_rate"])) if line["tax_rate"] else 0.0
        net_ht = _money(net_ttc - tax_amount)
        lines.append({
            "product_id": line["product_id"],
            "product_name": line["product_name"],
            "description": line["description"],
            "quantity": line["quantity"],
            "unit_price": line["unit_price"],
            "unit_price_ht": _money(net_ht / line["quantity"]) if line["quantity"] else None,
            "line_total": net_ttc,
            "line_total_ht": net_ht,
            "discount_amount": _money(allocated),
            "tax_rate": line["tax_rate"],
            "tax_amount": tax_amount,
        })

    if delivery > 0:
        rates = {line["tax_rate"] for line in lines}
        if len(rates) == 1:
            delivery_rate = next(iter(rates))
        else:
            net_ht_total = sum(line["line_total_ht"] for line in lines)
            delivery_rate = (
                round(sum(line["tax_amount"] for line in lines) / net_ht_total * 100, 2)
                if net_ht_total > 0 else 0.0
            )
        delivery_tax = _money(delivery * delivery_rate / (100 + delivery_rate)) if delivery_rate else 0.0
        delivery_ht = _money(delivery - delivery_tax)
        lines.append({
            "product_id": None,
            "product_name": None,
            "description": delivery_label or "Livraison",
            "quantity": 1,
            "unit_price": delivery,
            "unit_price_ht": delivery_ht,
            "line_total": delivery,
            "line_total_ht": delivery_ht,
            "discount_amount": 0.0,
            "tax_rate": delivery_rate,
            "tax_amount": delivery_tax,
        })

    # La remise affichée est en TTC (celle vue par le client), déjà déduite
    # des lignes ; le HT ci-dessous est la base réelle de TVA.
    net_ht = _money(sum(line["line_total_ht"] for line in lines))
    tax_total = _money(sum(line["tax_amount"] for line in lines))
    total = _money(gross_ttc - discount + delivery)
    # Arrondis ligne par ligne : le TTC facturé ne bouge jamais, le HT absorbe le centime.
    if _money(net_ht + tax_total) != total:
        net_ht = _money(total - tax_total)
    return {
        "items": lines,
        "subtotal_ht": net_ht,
        "discount_amount": discount,
        "net_ht": net_ht,
        "tax_total": tax_total,
        "delivery_fee": delivery,
        "total_amount": total,
    }


def remaining_quantities(original: Mapping[str, Any], credit_notes: Sequence[Mapping[str, Any]]) -> List[float]:
    """Quantité encore annulable par ligne de la facture d'origine."""
    remaining = [float(item.get("quantity") or 0) for item in original.get("items") or []]
    for note in credit_notes:
        for item in note.get("items") or []:
            index = item.get("original_line_index")
            if index is None:
                continue
            index = int(index)
            if 0 <= index < len(remaining):
                # Les lignes d'avoir portent une quantité négative.
                remaining[index] = round(remaining[index] + float(item.get("quantity") or 0), 6)
    return [max(0.0, value) for value in remaining]


def compute_credit_note(
    original: Mapping[str, Any],
    requested: Optional[Sequence[Mapping[str, Any]]] = None,
    *,
    already_credited_total: float = 0.0,
    previous_credit_notes: Sequence[Mapping[str, Any]] = (),
) -> Dict[str, Any]:
    """Avoir total (requested=None) ou partiel par ligne, relié à l'origine.

    Montants négatifs, mêmes taux de TVA que l'origine, jamais plus que ce
    qui reste à annuler ligne par ligne ni que le total de la facture.
    """
    if (original.get("document_type") or "invoice") == "credit_note":
        raise InvoiceError("Un avoir ne peut pas donner lieu à un autre avoir. Créez l'avoir depuis la facture d'origine.")
    original_items = list(original.get("items") or [])
    if not original_items:
        raise InvoiceError("Cette facture n'a aucune ligne : avoir impossible.")
    remaining = remaining_quantities(original, previous_credit_notes)
    if all(value <= 0 for value in remaining):
        raise InvoiceError("Cette facture est déjà entièrement annulée par un avoir.")

    if requested is None:
        selection = [
            {"line_index": index, "quantity": remaining[index]}
            for index in range(len(original_items)) if remaining[index] > 0
        ]
    else:
        selection = []
        seen = set()
        for entry in requested:
            index = entry.get("line_index")
            quantity = float(entry.get("quantity") or 0)
            if index is None or int(index) in seen or not (0 <= int(index) < len(original_items)):
                raise InvoiceError("Ligne d'avoir invalide : rechargez la facture puis réessayez.")
            index = int(index)
            seen.add(index)
            if quantity <= 0:
                continue
            if quantity > remaining[index] + 1e-9:
                name = original_items[index].get("description") or "cette ligne"
                raise InvoiceError(f"Il ne reste que {remaining[index]:g} à annuler pour « {name} ».")
            selection.append({"line_index": index, "quantity": quantity})
        if not selection:
            raise InvoiceError("Choisissez au moins une ligne à annuler, avec une quantité supérieure à zéro.")

    lines: List[Dict[str, Any]] = []
    for entry in selection:
        index, quantity = entry["line_index"], entry["quantity"]
        source = original_items[index]
        source_quantity = float(source.get("quantity") or 0)
        ratio = quantity / source_quantity if source_quantity else 0.0
        # Part proportionnelle de la ligne d'origine, remise et TVA comprises :
        # un avoir total redonne exactement les montants de la facture.
        line_ht = -_money(float(source.get("line_total_ht") or 0) * ratio)
        tax_amount = -_money(float(source.get("tax_amount") or 0) * ratio)
        line_ttc = -_money(float(source.get("line_total") or 0) * ratio)
        if _money(line_ht + tax_amount) != line_ttc:
            line_ht = _money(line_ttc - tax_amount)
        lines.append({
            "product_id": source.get("product_id"),
            "product_name": source.get("product_name"),
            "description": source.get("description") or "Article",
            "quantity": -quantity,
            "unit_price": _money(source.get("unit_price") or 0),
            "unit_price_ht": source.get("unit_price_ht"),
            "line_total": line_ttc,
            "line_total_ht": line_ht,
            "discount_amount": -_money(float(source.get("discount_amount") or 0) * ratio),
            "tax_rate": float(source.get("tax_rate") or 0),
            "tax_amount": tax_amount,
            "original_line_index": index,
        })

    total = _money(sum(line["line_total"] for line in lines))
    original_total = _money(original.get("total_amount") or 0)
    if _money(abs(already_credited_total) + abs(total)) > original_total + 0.01:
        raise InvoiceError("Cet avoir dépasserait le montant de la facture d'origine.")
    net_ht = _money(sum(line["line_total_ht"] for line in lines))
    tax_total = _money(sum(line["tax_amount"] for line in lines))
    discount = _money(sum(line["discount_amount"] for line in lines))
    return {
        "items": lines,
        "subtotal_ht": net_ht,
        "discount_amount": discount,
        "net_ht": net_ht,
        "tax_total": tax_total,
        "total_amount": total,
        "is_full": all(
            remaining[index] <= 0 or any(
                entry["line_index"] == index and entry["quantity"] >= remaining[index] - 1e-9
                for entry in selection
            )
            for index in range(len(original_items))
        ),
    }
