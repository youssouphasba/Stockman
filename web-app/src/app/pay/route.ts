import { NextRequest, NextResponse } from 'next/server';

const ALLOWED_HOST_SUFFIXES = ['stripe.com'];

// Messages d'erreur dans les 15 langues du projet, choisis selon Accept-Language.
const MESSAGES: Record<string, { invalid: string; unauthorized: string }> = {
  fr: { invalid: 'Lien de paiement invalide.', unauthorized: 'Lien de paiement non autorisé.' },
  en: { invalid: 'Invalid payment link.', unauthorized: 'Unauthorized payment link.' },
  es: { invalid: 'Enlace de pago no válido.', unauthorized: 'Enlace de pago no autorizado.' },
  de: { invalid: 'Ungültiger Zahlungslink.', unauthorized: 'Nicht autorisierter Zahlungslink.' },
  it: { invalid: 'Link di pagamento non valido.', unauthorized: 'Link di pagamento non autorizzato.' },
  pt: { invalid: 'Link de pagamento inválido.', unauthorized: 'Link de pagamento não autorizado.' },
  pl: { invalid: 'Nieprawidłowy link płatności.', unauthorized: 'Niedozwolony link płatności.' },
  ro: { invalid: 'Link de plată invalid.', unauthorized: 'Link de plată neautorizat.' },
  tr: { invalid: 'Geçersiz ödeme bağlantısı.', unauthorized: 'Yetkisiz ödeme bağlantısı.' },
  ru: { invalid: 'Недействительная ссылка для оплаты.', unauthorized: 'Несанкционированная ссылка для оплаты.' },
  ar: { invalid: 'رابط دفع غير صالح.', unauthorized: 'رابط دفع غير مصرح به.' },
  zh: { invalid: '付款链接无效。', unauthorized: '未经授权的付款链接。' },
  hi: { invalid: 'अमान्य भुगतान लिंक।', unauthorized: 'अनधिकृत भुगतान लिंक।' },
  wo: { invalid: 'Jokkoolinu fay bu baaxul.', unauthorized: 'Jokkoolinu fay bu ñu mayul.' },
  ff: { invalid: 'Jokkondiral yoɓde ngal moƴƴaani.', unauthorized: 'Jokkondiral yoɓde ngal jaɓaaka.' },
};

function messagesFor(request: NextRequest) {
  const header = request.headers.get('accept-language') || '';
  for (const part of header.split(',')) {
    const code = part.trim().split(';')[0].toLowerCase().split('-')[0];
    if (MESSAGES[code]) return MESSAGES[code];
  }
  return MESSAGES.fr;
}

function isAllowedTarget(url: URL) {
  if (url.protocol !== 'https:') return false;
  return ALLOWED_HOST_SUFFIXES.some((suffix) => url.hostname === suffix || url.hostname.endsWith(`.${suffix}`));
}

export async function GET(request: NextRequest) {
  const messages = messagesFor(request);
  const requestUrl = new URL(request.url);
  const encoded = requestUrl.searchParams.get('url');
  if (!encoded) {
    return NextResponse.json({ error: messages.invalid, code: 'invalid_payment_link' }, { status: 400 });
  }

  let decoded = encoded;
  try {
    decoded = decodeURIComponent(encoded);
  } catch {
    // keep raw value
  }

  let targetUrl: URL;
  try {
    targetUrl = new URL(decoded);
  } catch {
    return NextResponse.json({ error: messages.invalid, code: 'invalid_payment_link' }, { status: 400 });
  }

  if (!isAllowedTarget(targetUrl)) {
    return NextResponse.json({ error: messages.unauthorized, code: 'unauthorized_payment_link' }, { status: 400 });
  }

  return NextResponse.redirect(targetUrl.toString(), 302);
}
