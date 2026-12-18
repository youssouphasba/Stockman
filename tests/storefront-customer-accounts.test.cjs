const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const read = (relative) => fs.readFileSync(path.resolve(__dirname, relative), 'utf8');

test('compte client par code e-mail, sans mot de passe, jeton en en-tête', () => {
    const source = read('../web-app/src/storefront/CustomerAccount.tsx');
    assert.match(source, /\/account\/request-code/);
    assert.match(source, /\/account\/verify/);
    assert.match(source, /sans mot de passe/);
    assert.match(source, /Authorization: `Bearer \$\{token\}`/);
    // Le jeton ne voyage jamais dans une adresse.
    assert.doesNotMatch(source, /[?&]token=/);
    assert.doesNotMatch(source, /type="password"/);
});

test('commandes, adresses, favoris et avis dans le compte', () => {
    const source = read('../web-app/src/storefront/CustomerAccount.tsx');
    for (const label of ['Mes commandes', 'Adresses', 'Favoris', 'Mes avis', 'Profil',
        'Achat vérifié', 'Supprimer mon compte', 'Se déconnecter']) {
        assert.match(source, new RegExp(label));
    }
    assert.match(source, /\/account\/orders/);
    assert.match(source, /\/account\/addresses/);
    assert.match(source, /\/account\/favorites\/merge/);
    assert.match(source, /\/reviews/);
});

test('avis sur la fiche produit des deux moteurs, note sur les cartes', () => {
    assert.match(read('../web-app/src/storefront/ThemeStorefront.tsx'), /ProductReviews/);
    assert.match(read('../web-app/src/storefront/ThemeStorefront.tsx'), /AccountButton/);
    assert.match(read('../web-app/src/app/shop/[slug]/StorefrontClient.tsx'), /ProductReviews/);
    assert.match(read('../web-app/src/app/shop/[slug]/StorefrontClient.tsx'), /AccountButton/);
    assert.match(read('../web-app/src/storefront/commerce-ui.tsx'), /RatingSummary/);
    // Aperçu privé : aucun compte, aucun avis.
    assert.match(read('../web-app/src/storefront/CustomerAccount.tsx'), /Boolean\(settings\?\.enabled\) && !preview/);
});

test('commande rattachée au compte connecté, favoris synchronisés', () => {
    assert.match(read('../web-app/src/storefront/useStorefrontCommerce.ts'), /customerToken\(slug\)/);
    assert.match(read('../web-app/src/app/shop/[slug]/StorefrontClient.tsx'), /customerToken\(slug\)/);
    assert.match(read('../web-app/src/app/shop/[slug]/StorefrontClient.tsx'), /syncFavoriteToAccount/);
});

test('modération commerçant mobile et web', () => {
    for (const file of ['../web-app/src/components/CustomerAccountsPanel.tsx',
        '../frontend/components/CustomerAccountsCard.tsx']) {
        const source = read(file);
        assert.match(source, /Approuver et publier/);
        assert.match(source, /reviews_require_verified/);
        assert.match(source, /reviews_auto_approve_verified/);
        assert.match(source, /moderateReview/);
    }
});
