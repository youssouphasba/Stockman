# -*- coding: utf-8 -*-
"""
Générateur de certificat PDF officiel Stockman Academy (format A4 paysage)
avec QR code vectoriel pointant vers la page publique de vérification.
"""

from datetime import datetime
from io import BytesIO
from typing import Any, Dict, List

from reportlab.graphics import renderPDF
from reportlab.graphics.barcode import qr
from reportlab.graphics.shapes import Drawing
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.pdfgen import canvas


MONTHS_FR = [
    "janvier",
    "février",
    "mars",
    "avril",
    "mai",
    "juin",
    "juillet",
    "août",
    "septembre",
    "octobre",
    "novembre",
    "décembre",
]


def _format_french_date(value: Any) -> str:
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return value
    if isinstance(value, datetime):
        return f"{value.day} {MONTHS_FR[value.month - 1]} {value.year}"
    return datetime.utcnow().strftime("%d/%m/%Y")


def _wrap_text(c: canvas.Canvas, text: str, font_name: str, font_size: float, max_width: float) -> List[str]:
    words = (text or "").split()
    lines: List[str] = []
    current = ""
    for word in words:
        candidate = f"{current} {word}".strip()
        if c.stringWidth(candidate, font_name, font_size) <= max_width:
            current = candidate
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines


def generate_certificate_pdf(certificate: Dict[str, Any], verify_url: str) -> bytes:
    """Construit le certificat PDF A4 paysage en mémoire et renvoie les octets PDF."""
    buffer = BytesIO()
    width, height = landscape(A4)
    c = canvas.Canvas(buffer, pagesize=landscape(A4))
    c.setTitle(f"Certificat Stockman Academy - {certificate.get('certificate_code', '')}")
    c.setAuthor("Stockman Academy")

    # Palette institutionnelle Stockman (bleu nuit, émeraude, or doux)
    navy = colors.HexColor("#0F172A")
    slate = colors.HexColor("#334155")
    muted = colors.HexColor("#64748B")
    emerald = colors.HexColor("#059669")
    gold = colors.HexColor("#C89B3C")
    cream = colors.HexColor("#F8FAFC")
    border_light = colors.HexColor("#E2E8F0")

    # Fond crème subtil
    c.setFillColor(cream)
    c.rect(0, 0, width, height, fill=1, stroke=0)

    # Bandeau supérieur bleu nuit
    header_h = 84
    c.setFillColor(navy)
    c.rect(0, height - header_h, width, header_h, fill=1, stroke=0)

    # Liseré doré sous le bandeau
    c.setFillColor(gold)
    c.rect(0, height - header_h - 4, width, 4, fill=1, stroke=0)

    # Cadre intérieur élégant
    margin = 26
    c.setStrokeColor(gold)
    c.setLineWidth(1.5)
    c.rect(margin, margin, width - 2 * margin, height - header_h - margin - 20, fill=0, stroke=1)

    c.setStrokeColor(border_light)
    c.setLineWidth(0.6)
    c.rect(margin + 6, margin + 6, width - 2 * (margin + 6), height - header_h - margin - 32, fill=0, stroke=1)

    # En-tête : marque Stockman Academy
    c.setFillColor(colors.white)
    c.setFont("Helvetica-Bold", 20)
    c.drawString(44, height - 46, "STOCKMAN ACADEMY")
    c.setFillColor(colors.HexColor("#94A3B8"))
    c.setFont("Helvetica", 10.5)
    c.drawString(44, height - 64, "Programme de formation certifiante en gestion de commerce")

    # Badge de niveau à droite du bandeau
    level_num = certificate.get("level", 1)
    badge_text = f"NIVEAU {level_num}"
    c.setFillColor(emerald)
    c.roundRect(width - 144, height - 58, 100, 28, 14, fill=1, stroke=0)
    c.setFillColor(colors.white)
    c.setFont("Helvetica-Bold", 11)
    c.drawCentredString(width - 94, height - 48, badge_text)

    # Corps central
    center_x = width / 2
    y = height - header_h - 52

    c.setFillColor(gold)
    c.setFont("Helvetica-Bold", 12)
    c.drawCentredString(center_x, y, "CERTIFICAT DE COMPÉTENCES")

    y -= 28
    c.setFillColor(muted)
    c.setFont("Helvetica", 11)
    c.drawCentredString(center_x, y, "Décerné à")

    y -= 42
    recipient_name = (certificate.get("recipient_name") or "Titulaire Stockman").strip()
    name_font_size = 28 if len(recipient_name) <= 32 else 22
    c.setFillColor(navy)
    c.setFont("Helvetica-Bold", name_font_size)
    c.drawCentredString(center_x, y, recipient_name)

    # Ligne de soulignement dorée sous le nom
    c.setStrokeColor(gold)
    c.setLineWidth(1.2)
    c.line(center_x - 160, y - 10, center_x + 160, y - 10)

    store_name = (certificate.get("store_name") or "").strip() if certificate.get("show_store_name", True) else ""
    if store_name:
        y -= 26
        c.setFillColor(slate)
        c.setFont("Helvetica-Oblique", 11.5)
        c.drawCentredString(center_x, y, f"Commerce : {store_name}")

    y -= 28
    c.setFillColor(slate)
    c.setFont("Helvetica", 11)
    c.drawCentredString(
        center_x,
        y,
        "Pour avoir validé avec succès l'ensemble des modules, mises en pratique et l'examen final du parcours :",
    )

    y -= 28
    cert_title = certificate.get("certificate_title") or certificate.get("track_title") or "Gestionnaire de Commerce"
    c.setFillColor(emerald)
    c.setFont("Helvetica-Bold", 17)
    for line in _wrap_text(c, cert_title, "Helvetica-Bold", 17, width - 160):
        c.drawCentredString(center_x, y, line)
        y -= 22

    # Score & mention
    score = certificate.get("score_percent")
    mention = (certificate.get("mention") or "").strip()
    if score is not None:
        meta_parts = [f"Score à l'examen : {int(round(float(score)))} %"]
        if mention:
            meta_parts.append(f"Mention : {mention}")
        c.setFillColor(navy)
        c.setFont("Helvetica-Bold", 10.5)
        c.drawCentredString(center_x, y - 2, "  •  ".join(meta_parts))
        y -= 24

    # Compétences validées (2 colonnes propres)
    competencies: List[str] = certificate.get("competencies") or []
    if competencies:
        y -= 6
        c.setFillColor(muted)
        c.setFont("Helvetica-Bold", 9)
        c.drawCentredString(center_x, y, "COMPÉTENCES VALIDÉES")
        y -= 16

        col_left_x = 68
        col_right_x = width / 2 + 12
        col_w = (width / 2) - 90
        c.setFillColor(slate)
        c.setFont("Helvetica", 8.8)

        row_y = y
        for idx, comp in enumerate(competencies[:6]):
            col_x = col_left_x if idx % 2 == 0 else col_right_x
            if idx % 2 == 0 and idx > 0:
                row_y -= 16
            short_comp = comp if c.stringWidth(f"• {comp}", "Helvetica", 8.8) <= col_w else f"{comp[:72]}…"
            c.drawString(col_x, row_y, f"• {short_comp}")

    # Pied de certificat : Date & Identifiant à gauche, Signataire au centre, QR Code à droite
    footer_y = 66

    # Bloc gauche : date & numéro unique
    issued_str = _format_french_date(certificate.get("issued_at"))
    cert_code = certificate.get("certificate_code", "")
    c.setFillColor(muted)
    c.setFont("Helvetica", 8.5)
    c.drawString(54, footer_y + 42, "Délivré le")
    c.setFillColor(navy)
    c.setFont("Helvetica-Bold", 10.5)
    c.drawString(54, footer_y + 28, issued_str)

    c.setFillColor(muted)
    c.setFont("Helvetica", 8.5)
    c.drawString(54, footer_y + 10, "Identifiant de vérification")
    c.setFillColor(navy)
    c.setFont("Helvetica-Bold", 10)
    c.drawString(54, footer_y - 4, cert_code)

    # Bloc central : Signataire officiel Stockman (+ partenaire optionnel si co-certification)
    signatory = certificate.get("signatory") or "Fondateur de Stockman"
    partner_name = (certificate.get("partner_name") or "").strip()

    if partner_name:
        sig_positions = [(center_x - 85, signatory, "Stockman Academy"), (center_x + 85, certificate.get("partner_signatory") or "Direction Partenaire", partner_name)]
    else:
        sig_positions = [(center_x, signatory, "Stockman Academy")]

    for sx, sig_title, sig_org in sig_positions:
        c.setStrokeColor(slate)
        c.setLineWidth(0.8)
        c.line(sx - 75, footer_y + 24, sx + 75, footer_y + 24)
        c.setFillColor(navy)
        c.setFont("Helvetica-Bold", 10.5)
        c.drawCentredString(sx, footer_y + 10, sig_title)
        c.setFillColor(muted)
        c.setFont("Helvetica", 8.5)
        c.drawCentredString(sx, footer_y - 4, sig_org)

    # Bloc droit : QR Code vectoriel de vérification publique
    qr_size = 76
    qr_x = width - 54 - qr_size
    qr_y = footer_y - 6
    qr_widget = qr.QrCodeWidget(verify_url)
    bounds = qr_widget.getBounds()
    bw = bounds[2] - bounds[0]
    bh = bounds[3] - bounds[1]
    drawing = Drawing(qr_size, qr_size, transform=[qr_size / bw, 0, 0, qr_size / bh, 0, 0])
    drawing.add(qr_widget)
    renderPDF.draw(drawing, c, qr_x, qr_y)

    c.setFillColor(muted)
    c.setFont("Helvetica", 7.2)
    c.drawCentredString(qr_x + qr_size / 2, qr_y - 10, "Scanner pour vérifier")

    c.showPage()
    c.save()
    return buffer.getvalue()
