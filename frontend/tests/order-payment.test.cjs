const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { test } = require('node:test');

const root = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function loadPayment() {
  const exports = {};
  const compiled = ts.transpileModule(read('frontend/utils/orderPayment.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(compiled, { exports });
  return exports;
}

// Commandes techniques de test : valeurs neutres, jamais affichées par l'application.
const wave = { status: 'pending', payment: { method: 'wave', status: 'awaiting' } };
const denkma = { provider: 'denkma' };

test('Mobile and web share the same payment rules', () => {
  assert.equal(read('frontend/utils/orderPayment.ts'), read('web-app/src/lib/orderPayment.ts'));
});

test('The payment state names the operator the customer chose', () => {
  const p = loadPayment();
  assert.equal(p.paymentState(wave).label, 'Paiement Wave attendu');
  assert.equal(p.paymentState({ status: 'pending', payment: { method: 'orange_money', status: 'awaiting' } }).label, 'Paiement Orange Money attendu');
  assert.equal(p.paymentState({ payment: { method: 'on_delivery', status: 'awaiting' } }).label, 'Paiement à la livraison');
  const declared = p.paymentState({ payment: { method: 'orange_money', status: 'declared' } });
  assert.equal(declared.tone, 'warning');
  assert.match(declared.hint, /dans Orange Money/);
  assert.deepEqual({ ...p.paymentState({ payment: { method: 'wave', status: 'paid' } }) }, { label: 'Payée', tone: 'success', hint: 'Vous avez confirmé avoir reçu le paiement.' });
  // Commande passée avant le réglage du paiement : elle peut quand même être marquée payée.
  assert.equal(p.paymentState({ status: 'confirmed' }).label, 'Paiement non confirmé');
  // Autoriser l'expédition n'est pas confirmer l'encaissement.
  const unpaid = { status: 'ready', payment: { method: 'wave', status: 'awaiting' }, delivery: { provider: 'denkma', authorized_unpaid_at: '2026-11-10T12:00:00Z' } };
  assert.deepEqual([p.paymentState(unpaid).label, p.paymentState(unpaid).tone], ['Expédiée sans paiement confirmé', 'warning']);
  assert.equal(p.paymentState({ ...unpaid, payment: { method: 'wave', status: 'paid' } }).label, 'Payée');
  assert.match(p.paymentState({ payment: { method: 'on_delivery', status: 'awaiting' }, delivery: { provider: 'denkma' } }).hint, /n’encaisse pas pour vous/);
  assert.equal(p.orderStatusLabel('pending'), 'Nouvelle');
  assert.equal(p.orderStatusLabel('ready'), 'Prête');
});

test('One next step is put forward at each stage of an order', () => {
  const p = loadPayment();
  assert.equal(p.nextStep(wave).action, 'payment');
  assert.equal(p.nextStep({ status: 'pending', payment: { method: 'on_delivery', status: 'awaiting' } }).action, 'confirm');
  assert.equal(p.nextStep({ status: 'pending' }).action, 'confirm');
  // Le client dit avoir payé : vérifier le paiement passe avant tout, même sur une commande déjà confirmée.
  assert.equal(p.nextStep({ status: 'confirmed', payment: { method: 'wave', status: 'declared' } }).action, 'payment');
  // Une étape après l'autre : confirmée, puis en préparation, puis prête.
  assert.equal(p.nextStep({ status: 'confirmed', payment: { method: 'wave', status: 'paid' } }).action, 'prepare');
  assert.equal(p.nextStep({ status: 'preparing', payment: { method: 'wave', status: 'paid' } }).action, 'ready');
  assert.match(p.nextStep({ status: 'preparing', delivery: denkma }).hint, /livreur Denkma/);
  assert.equal(p.nextStep({ status: 'ready' }).action, 'deliver');
  // Denkma livre : la commande passera à « Livrée » toute seule, aucun geste n'est demandé.
  assert.equal(p.nextStep({ status: 'ready', delivery: denkma }).action, null);
  // « Livrer avec Denkma » already launched the parcel: no « Prête » even if the order still reads « confirmed ».
  const launched = { provider: 'denkma', denkma_status: 'dispatched', collection_code: '266602' };
  assert.equal(p.nextStep({ status: 'confirmed', payment: { status: 'paid' }, delivery: launched }).action, null);
  assert.match(p.nextStep({ status: 'confirmed', delivery: launched }).hint, /Donnez-lui le code/);
  for (const status of ['delivered', 'cancelled', 'rejected']) assert.equal(p.nextStep({ status }), null);
});

test('A Denkma order shows the code for the courier and never waits for a photo', () => {
  const shipping = {};
  vm.runInNewContext(ts.transpileModule(read('frontend/utils/denkmaShipping.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports: shipping });
  assert.equal(shipping.collectionCode({ collection_code: '123456' }), '123 456');
  assert.equal(shipping.collectionCode({ collection_code: null }), null);
  assert.equal(shipping.collectionCode(null), null);
  const p = loadPayment();
  assert.match(p.nextStep({ status: 'ready', delivery: { provider: 'denkma', collection_code: '123456' } }).hint, /Donnez-lui le code/);
  for (const file of ['frontend/app/(tabs)/orders.tsx', 'web-app/src/components/Orders.tsx']) assert.match(read(file), /collectionCode\(/);
  // La photo du colis est facultative dans les deux fenêtres d'expédition.
  for (const file of ['frontend/components/DenkmaShipModal.tsx', 'web-app/src/components/DenkmaShipDialog.tsx']) {
    const source = read(file);
    assert.match(source, /if \(photo\) form\.append\('photo'/);
    assert.match(source, /const ready = paid && !busy;/);
  }
});

test('Payment can be confirmed once and corrected until delivery', () => {
  const p = loadPayment();
  const paid = { status: 'confirmed', payment: { method: 'wave', status: 'paid' } };
  assert.equal(p.canConfirmPayment(wave), true);
  assert.equal(p.canConfirmPayment(paid), false);
  assert.equal(p.canConfirmPayment({ ...wave, status: 'cancelled' }), false);
  assert.equal(p.canUndoPayment(paid), true);
  assert.equal(p.canUndoPayment({ ...paid, status: 'delivered' }), false);
  assert.equal(p.canUndoPayment(wave), false);
});

test('Marking an order ready warns when a mobile payment has not arrived', () => {
  const p = loadPayment();
  assert.match(p.unpaidReadyWarning({ ...wave, status: 'confirmed', delivery: denkma }), /Wave.*livreur Denkma/);
  assert.match(p.unpaidReadyWarning({ status: 'confirmed', payment: { method: 'orange_money', status: 'declared' } }), /Orange Money/);
  assert.equal(p.unpaidReadyWarning({ status: 'confirmed', payment: { method: 'wave', status: 'paid' } }), null);
  assert.equal(p.unpaidReadyWarning({ status: 'confirmed', payment: { method: 'on_delivery', status: 'awaiting' } }), null);
});

test('Both storefronts offer the payment choice and the payment page of the placed order', () => {
  const panel = read('web-app/src/storefront/OrderPayment.tsx');
  // Le jeton du client voyage dans un en-tête ou dans le corps, jamais dans une adresse.
  assert.match(panel, /headers: \{ 'X-Order-Token': token \}/);
  assert.match(panel, /payment\/declared`/);
  assert.match(panel, /body: JSON\.stringify\(\{ token \}\)/);
  assert.doesNotMatch(panel, /\?token=/);
  assert.match(panel, /document\.visibilityState !== 'visible'/);
  const hook = read('web-app/src/storefront/useStorefrontCommerce.ts');
  assert.match(hook, /\.\.\.\(paymentMethod \? \{ payment_method: paymentMethod \} : \{\}\)/);
  assert.match(hook, /token: data\.payment_token/);
  for (const file of ['web-app/src/storefront/commerce-ui.tsx', 'web-app/src/app/shop/[slug]/StorefrontClient.tsx']) {
    const source = read(file);
    assert.match(source, /<PaymentChoice options=/);
    assert.match(source, /<OrderPaymentPanel state=/);
  }
});

test('Merchant screens confirm a payment through the payment route, on web and mobile', () => {
  for (const file of ['frontend/services/api.ts', 'web-app/src/services/api.ts']) {
    assert.match(read(file), /orders\/\$\{encodeURIComponent\(orderId\)\}\/payment`, \{ method: 'PUT', body: \{ paid \} \}/);
  }
  for (const file of ['frontend/app/(tabs)/orders.tsx', 'web-app/src/components/Orders.tsx']) {
    const source = read(file);
    assert.match(source, /ecommerceApi\.updateOrderPayment\(orderId, paid\)/);
    assert.match(source, /unpaidReadyWarning\(order\)/);
    assert.match(source, /nextStep\(/);
  }
  for (const file of ['frontend/components/EcommercePaymentCard.tsx', 'web-app/src/components/EcommercePaymentSettings.tsx']) {
    const source = read(file);
    for (const field of ['wave_phone', 'wave_name', 'wave_link', 'orange_money_phone', 'orange_money_name', 'pay_on_delivery', 'payment_instructions']) {
      assert.match(source, new RegExp(`onChange\\(\\{ ${field}:`), `${file} ${field}`);
    }
  }
  const draft = read('frontend/utils/starterSettings.ts');
  assert.match(draft, /orange_money_phone: site\?\.orange_money_phone \?\? ''/);
  assert.match(draft, /pay_on_delivery: site\?\.pay_on_delivery !== false/);
});

test('An online payment is expected, then confirmed by Stripe, never by hand', () => {
  const p = loadPayment();
  const awaiting = { status: 'pending', payment: { method: 'stripe', status: 'awaiting', refund_status: 'none', refunded_amount_minor: 0 } };
  assert.equal(p.paymentState(awaiting).label, 'Paiement en ligne attendu');
  assert.match(p.paymentState(awaiting).hint, /automatiquement/);
  assert.equal(p.canConfirmPayment(awaiting), false);
  // Même une déclaration improbable ne crée pas de geste « Paiement reçu » pour le paiement en ligne.
  assert.equal(p.nextStep({ ...awaiting, payment: { method: 'stripe', status: 'declared' } }).action, 'confirm');
  assert.equal(p.nextStep(awaiting).action, 'confirm');
  assert.match(p.nextStep(awaiting).hint, /pas encore payé en ligne/);
  const paid = { status: 'confirmed', payment: { method: 'stripe', status: 'paid', amount_minor: 1234, refund_status: 'none', refunded_amount_minor: 0 } };
  assert.equal(p.paymentState(paid).label, 'Payée en ligne');
  assert.match(p.paymentState(paid).hint, /confirmé par Stripe/);
  assert.equal(p.canUndoPayment(paid), false);
  assert.equal(p.deliveryPaymentQuestion({ status: 'ready', payment: { method: 'stripe', status: 'awaiting' } }), null);
  assert.match(p.unpaidReadyWarning({ status: 'confirmed', payment: { method: 'stripe', status: 'awaiting' } }), /pas encore payé en ligne/);
  assert.equal(p.unpaidReadyWarning(paid), null);
});

test('Partial and full Stripe refunds show what was returned and what remains', () => {
  const p = loadPayment();
  const base = { status: 'confirmed', payment: { method: 'stripe', status: 'paid', amount_minor: 10000 } };
  const partial = { ...base, payment: { ...base.payment, refund_status: 'partial', refunded_amount_minor: 2500 } };
  assert.equal(p.paymentState(partial).label, 'Remboursée partiellement');
  assert.match(p.paymentState(partial).hint, /25,00 €/);
  assert.match(p.paymentState(partial).hint, /75,00 €/);
  assert.equal(p.stripeRefundRemainingMinor(partial), 7500);
  assert.equal(p.canRefundStripe(partial), true);
  assert.equal(p.isFullyRefunded(partial), false);
  assert.equal(p.stripeCancelBlocked(partial), true);
  const full = { ...base, payment: { ...base.payment, refund_status: 'full', refunded_amount_minor: 10000 } };
  assert.equal(p.paymentState(full).label, 'Remboursée intégralement');
  assert.equal(p.canRefundStripe(full), false);
  assert.equal(p.isFullyRefunded(full), true);
  assert.equal(p.stripeCancelBlocked(full), false);
  // Commande payée en ligne non remboursée : annulation bloquée jusqu'au remboursement intégral.
  assert.equal(p.stripeCancelBlocked(base), true);
  assert.equal(p.canRefundStripe({ status: 'pending', payment: { method: 'stripe', status: 'awaiting' } }), false);
  assert.equal(p.canRefundStripe({ status: 'confirmed', payment: { method: 'wave', status: 'paid' } }), false);
});

test('An open dispute comes before every other payment state', () => {
  const p = loadPayment();
  const disputed = { status: 'delivered', payment: { method: 'stripe', status: 'paid', amount_minor: 5000, refund_status: 'partial', refunded_amount_minor: 1000, dispute_status: 'needs_response' } };
  assert.equal(p.paymentState(disputed).label, 'Litige en cours');
  assert.equal(p.paymentState(disputed).tone, 'danger');
  assert.match(p.paymentState(disputed).hint, /tableau de bord Stripe/);
  assert.equal(p.hasActiveDispute(disputed), true);
  // Pendant un litige, on ne rembourse pas en plus : la banque et Stripe tranchent.
  assert.equal(p.canRefundStripe(disputed), false);
  const underReview = { ...disputed, payment: { ...disputed.payment, dispute_status: 'under_review' } };
  assert.match(p.paymentState(underReview).hint, /examine le dossier/);
  const won = { ...disputed, payment: { ...disputed.payment, dispute_status: 'won' } };
  assert.equal(p.hasActiveDispute(won), false);
  assert.equal(p.paymentState(won).label, 'Remboursée partiellement');
});

test('Euro input is converted to exact cents, never through decimals', () => {
  const p = loadPayment();
  assert.equal(p.parseEuroToMinor('12'), 1200);
  assert.equal(p.parseEuroToMinor('12,3'), 1230);
  assert.equal(p.parseEuroToMinor('12.34'), 1234);
  assert.equal(p.parseEuroToMinor(' 0,01 € '), 1);
  assert.equal(p.parseEuroToMinor('12,345'), null);
  assert.equal(p.parseEuroToMinor('-5'), null);
  assert.equal(p.parseEuroToMinor('0'), null);
  assert.equal(p.parseEuroToMinor('abc'), null);
  assert.equal(p.parseEuroToMinor(''), null);
  assert.equal(p.formatMinorAmount(1234), '12,34 €');
  assert.equal(p.formatMinorAmount(100000), '1 000,00 €');
  assert.equal(p.formatMinorAmount(5), '0,05 €');
  assert.equal(p.minorToEuroInput(7500), '75,00');
  assert.equal(p.parseEuroToMinor(p.minorToEuroInput(1234)), 1234);
});
