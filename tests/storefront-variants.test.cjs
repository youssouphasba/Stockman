const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');

// Logique pure des variantes : sélection en boutique et édition de fiche,
// importée telle quelle depuis le code web, aucun doublon dans le test.
const load = (relative) => import(pathToFileURL(path.resolve(__dirname, relative)).href);

const product = {
    product_id: 'p1',
    name: 'T-shirt',
    selling_price: 5000,
    quantity: 7,
    available: true,
    image: 'photo-principale',
    images: ['photo-principale', 'photo-rouge'],
    options: [
        { name: 'Taille', values: ['S', 'M'] },
        { name: 'Couleur', values: ['Rouge', 'Bleu'] },
    ],
    variants: [
        { variant_id: 'v1', name: 'S / Rouge', option_values: ['S', 'Rouge'], selling_price: 5000, quantity: 3, available: true, image: 'photo-rouge' },
        { variant_id: 'v2', name: 'S / Bleu', option_values: ['S', 'Bleu'], selling_price: 5500, quantity: 0, available: false, image: null },
        { variant_id: 'v3', name: 'M / Rouge', option_values: ['M', 'Rouge'], selling_price: 6000, quantity: 4, available: true, image: 'photo-rouge' },
        { variant_id: 'v4', name: 'M / Bleu', option_values: ['M', 'Bleu'], selling_price: 6000, quantity: 0, available: false, image: null },
    ],
};

test('la clé de panier distingue les variantes et garde les produits simples', async () => {
    const { cartKey, parseCartKey, withVariant } = await load('../web-app/src/storefront/variantSelection.ts');
    assert.equal(cartKey({ product_id: 'p1' }), 'p1');
    assert.equal(cartKey(withVariant(product, product.variants[0])), 'p1::v1');
    assert.deepEqual(parseCartKey('p1::v1'), { productId: 'p1', variantId: 'v1' });
    assert.deepEqual(parseCartKey('p1'), { productId: 'p1', variantId: null });
    const line = withVariant(product, product.variants[2]);
    assert.equal(line.selling_price, 6000);
    assert.equal(line.quantity, 4);
    assert.equal(line.image, 'photo-rouge');
    assert.equal(line.name, 'T-shirt');
    assert.equal(line.variant_name, 'M / Rouge');
});

test('la variante par défaut est la première disponible', async () => {
    const { defaultVariant, priceRange } = await load('../web-app/src/storefront/variantSelection.ts');
    assert.equal(defaultVariant(product).variant_id, 'v1');
    assert.deepEqual(priceRange(product), { min: 5000, max: 6000 });
    assert.equal(priceRange({ ...product, variants: [] }), null);
});

test('changer une option garde la combinaison ou bascule vers une variante disponible', async () => {
    const { chooseValue, valueAvailable, selectionFromVariant } = await load('../web-app/src/storefront/variantSelection.ts');
    const selection = selectionFromVariant(product, product.variants[0]);
    assert.deepEqual(selection, { Taille: 'S', Couleur: 'Rouge' });
    // M / Rouge existe et est disponible : la combinaison est gardée.
    const exact = chooseValue(product, selection, 'Taille', 'M');
    assert.equal(exact.variant.variant_id, 'v3');
    // Bleu n'existe qu'en rupture : aucune variante disponible ne porte Bleu,
    // le repli reste sur une variante Bleu (affichée en rupture), jamais sur Rouge.
    const fallback = chooseValue(product, selection, 'Couleur', 'Bleu');
    assert.equal(fallback.variant.option_values[1], 'Bleu');
    assert.equal(fallback.variant.available, false);
    assert.equal(valueAvailable(product, selection, 1, 'Bleu'), false);
    assert.equal(valueAvailable(product, selection, 1, 'Rouge'), true);
    assert.equal(valueAvailable(product, selection, 0, 'M'), true);
});

test('les options saisies sont nettoyées et les combinaisons comptées', async () => {
    const { parseOptionValues, optionsFromDrafts, combinationCount } = await load('../web-app/src/utils/productCommerce.ts');
    assert.deepEqual(parseOptionValues(' S, M ,s, , L '), ['S', 'M', 'L']);
    const options = optionsFromDrafts([
        { name: ' Taille ', valuesText: 'S, M' },
        { name: 'taille', valuesText: 'XL' },
        { name: 'Couleur', valuesText: '' },
        { name: 'Couleur', valuesText: 'Rouge, Bleu' },
    ]);
    assert.deepEqual(options, [
        { name: 'Taille', values: ['S', 'M'] },
        { name: 'Couleur', values: ['Rouge', 'Bleu'] },
    ]);
    assert.equal(combinationCount(options), 4);
});

test('régénérer les variantes conserve prix, stock, codes et photo par combinaison', async () => {
    const { regenerateVariants, variantsTotalQuantity } = await load('../web-app/src/utils/productCommerce.ts');
    const options = [
        { name: 'Taille', values: ['S', 'M'] },
        { name: 'Couleur', values: ['Rouge', 'Bleu'] },
    ];
    const existing = [
        {
            variant_id: 'v1', name: 'S / Rouge', option_values: ['S', 'Rouge'],
            sku: 'TS-S-R', barcode: null, quantity: 3,
            selling_price: 5000, purchase_price: 2000, image_index: 1, is_active: true,
        },
        // Ancienne variante plate dont le nom correspond à une combinaison.
        { name: 'M / Bleu', quantity: 2, selling_price: 6500, is_active: false },
    ];
    const variants = regenerateVariants(options, existing, { selling_price: 5000, purchase_price: 2000 });
    assert.equal(variants.length, 4);
    const kept = variants.find((variant) => variant.name === 'S / Rouge');
    assert.equal(kept.variant_id, 'v1');
    assert.equal(kept.sku, 'TS-S-R');
    assert.equal(kept.image_index, 1);
    const flat = variants.find((variant) => variant.name === 'M / Bleu');
    assert.equal(flat.quantity, 2);
    assert.equal(flat.selling_price, 6500);
    assert.equal(flat.is_active, false);
    const created = variants.find((variant) => variant.name === 'S / Bleu');
    assert.equal(created.quantity, 0);
    assert.equal(created.selling_price, 5000);
    assert.equal(variantsTotalQuantity(variants), 5);
    // Au-delà du plafond, la génération est refusée plutôt que tronquée.
    const huge = [
        { name: 'A', values: Array.from({ length: 11 }, (_, i) => `a${i}`) },
        { name: 'B', values: Array.from({ length: 10 }, (_, i) => `b${i}`) },
    ];
    assert.equal(regenerateVariants(huge, [], {}), null);
});

test('retirer ou promouvoir une photo suit la photo de chaque variante', async () => {
    const { removeGalleryImage, makeGalleryImagePrimary } = await load('../web-app/src/utils/productCommerce.ts');
    const images = ['a', 'b', 'c'];
    const variants = [
        { name: 'v1', quantity: 1, image_index: 1 },
        { name: 'v2', quantity: 1, image_index: 2 },
        { name: 'v3', quantity: 1, image_index: null },
    ];
    const removed = removeGalleryImage(images, variants, 1);
    assert.deepEqual(removed.images, ['a', 'c']);
    assert.equal(removed.variants[0].image_index, null);
    assert.equal(removed.variants[1].image_index, 1);
    assert.equal(removed.variants[2].image_index, null);
    const promoted = makeGalleryImagePrimary(images, variants, 2);
    assert.deepEqual(promoted.images, ['c', 'a', 'b']);
    assert.equal(promoted.variants[0].image_index, 2);
    assert.equal(promoted.variants[1].image_index, 0);
});
