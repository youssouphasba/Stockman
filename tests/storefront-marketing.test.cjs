const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const read = (relative) => fs.readFileSync(path.resolve(__dirname, relative), 'utf8');

test('aucun pixel ne se charge avant consentement, refus aussi facile qu’acceptation', () => {
    const source = read('../web-app/src/storefront/marketing.tsx');
    assert.match(source, /Tout refuser/);
    assert.match(source, /Tout accepter/);
    assert.match(source, /Personnaliser/);
    assert.match(source, /measurement/);
    assert.match(source, /advertising/);
    // Les scripts ne sont initialisés que dans l'effet qui exige un consentement.
    const consentEffect = source.slice(source.indexOf('if (!consent) return;'));
    assert.match(consentEffect, /initPixel/);
    assert.doesNotMatch(source, /dangerouslySetInnerHTML/);
});

test('événements dédupliqués et équivalents par plateforme', () => {
    const source = read('../web-app/src/storefront/marketing.tsx');
    for (const name of ['PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout', 'Purchase',
        'view_item', 'add_to_cart', 'begin_checkout', 'purchase', 'CompletePayment', 'VIEW_CONTENT']) {
        assert.match(source, new RegExp(name));
    }
    assert.match(source, /eventID: eventId/);
    assert.match(source, /client_dedup_id: eventId/);
});

test('UTM de partage et provenance de commande', () => {
    assert.match(read('../web-app/src/storefront/ShareProduct.tsx'), /utm_source=whatsapp/);
    assert.match(read('../web-app/src/storefront/useStorefrontCommerce.ts'), /orderAttribution\(slug\)/);
    assert.match(read('../web-app/src/app/shop/[slug]/StorefrontClient.tsx'), /orderAttribution\(slug\)/);
    assert.match(read('../web-app/src/storefront/marketing.tsx'), /utm_campaign/);
});

test('relance panier seulement avec consentement par canal', () => {
    const source = read('../web-app/src/storefront/marketing.tsx');
    assert.match(source, /consent_email: consentEmail/);
    assert.match(source, /consent_whatsapp: consentWhatsapp/);
    assert.match(source, /répondez STOP pour arrêter/);
});
