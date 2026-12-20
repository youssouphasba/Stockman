const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const ts = require('typescript');
const { test } = require('node:test');
const root = path.resolve(__dirname, '../..');

const STOREFRONT = 'web-app/src/app/shop/[slug]/StorefrontClient.tsx';
const HISTORICAL_BASIC_FINGERPRINT = '133ea4af04f4e8878e08a2d202436517f9bbb794641297f56f0eb211c02f3a41';
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

function basicBody() {
  const source = ts.createSourceFile(STOREFRONT, fs.readFileSync(path.join(root, STOREFRONT), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const component = source.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === 'StockmanBasicStorefront');
  assert.ok(component);
  return { source, component, text: component.body.getText(source) };
}

test('Stockman Basic keeps its exact render; the private preview only adds isolated branches', () => {
  const { text } = basicBody();
  assert.equal(sha256(text), 'dcacf6bcca0442dbbcc3b62b41f537f693cfd0825135d54935db94d293a916b9');
  // Rendu serveur SEO : les données initiales ne changent pas le rendu, elles le remplissent dès le premier HTML.
  const seoBranches = [
    ["  // Données déjà lues par le serveur : la page contient la boutique et ses produits dès le\n  // premier HTML (Google, aperçu sans script), puis le navigateur relit le catalogue à jour.\n  const [payload, setPayload] = useState<SitePayload | null>(initialPayload || null);\n  const [loading, setLoading] = useState(!initialPayload);\n", "  const [payload, setPayload] = useState<SitePayload | null>(null);\n  const [loading, setLoading] = useState(true);\n"],
    ["    if (!initialPayload) setLoading(true);\n", "    setLoading(true);\n"],
    ["  }, [slug, previewToken]); // eslint-disable-line react-hooks/exhaustive-deps\n", "  }, [slug, previewToken]);\n"],
    ["  if (loading && !payload) {", "  if (loading) {"],
  ];
  let withoutSeo = text;
  for (const [branch, original] of seoBranches) {
    assert.equal(withoutSeo.split(branch).length - 1, 1, branch.slice(0, 60));
    withoutSeo = withoutSeo.replace(branch, original);
  }
  assert.equal(withoutSeo.includes('initialPayload'), false);
  // Adresse propre à chaque produit, partage et panier conservé : branches isolées ; sans elles, on retrouve le rendu d'avant.
  const productLinkBranches = [
    ["  // Fiche produit ouverte : elle a sa propre adresse sur le site public (partage, référencement).\n  const productRoute = useProductRoute(slug, payload?.products, isPreview);\n  const selectedProduct = productRoute.product;\n  // Le panier du site public est gardé sur l'appareil ; celui d'un aperçu reste en mémoire.\n  usePersistentCart(slug, payload?.products, !isPreview, cart, setCart);\n", ""],
    ["  const [menuOpen, setMenuOpen] = useState(false);\n", "  const [menuOpen, setMenuOpen] = useState(false);\n  const [selectedProduct, setSelectedProduct] = useState<PublicProduct | null>(null);\n"],
    ["              <div className=\"mt-5\">\n                <ShareProduct slug={slug} productId={selectedProduct.product_id} name={selectedProduct.name} disabled={isPreview} className=\"inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50\" />\n              </div>\n", ""],
  ];
  let withoutLinks = withoutSeo;
  for (const [branch, original] of productLinkBranches) {
    assert.equal(withoutLinks.split(branch).length - 1, 1, branch.slice(0, 60));
    withoutLinks = withoutLinks.replace(branch, original);
  }
  withoutLinks = withoutLinks.split('productRoute.open(product)').join('setSelectedProduct(product)').split('productRoute.close()').join('setSelectedProduct(null)');
  for (const name of ['productRoute', 'usePersistentCart', 'ShareProduct']) assert.equal(withoutLinks.includes(name), false, name);
  // Collections et politiques : navigation et pied de page ajoutés ; sans eux, on retrouve le rendu d'avant.
  const collectionBranches = [
  [
    "  const pathname = usePathname() || '/';\n",
    ""
  ],
  [
    "  // Collections et politiques : vraies pages liées depuis la navigation et le pied de page,\n  // sauf dans l'aperçu où elles peuvent ne pas être encore publiques.\n  const collections = collectionLinks(pathname, slug, payload, isPreview);\n  const policies = policyLinks(pathname, slug, payload, isPreview);\n",
    ""
  ],
  [
    "              <nav aria-label=\"Collections\" className=\"mt-1 hidden flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-slate-500 lg:flex\">\n                <a href=\"#contact\" className=\"transition hover:text-slate-950\">Contactez-nous</a>\n                {collections.slice(0, 6).map((link) => (\n                  <a key={link.href} href={link.href} className=\"transition hover:text-slate-950\">{link.label}</a>\n                ))}\n                {whatsappLink ? <a href={whatsappLink} target=\"_blank\" rel=\"noreferrer\" style={{ color: brandTextColor }}>WhatsApp</a> : null}\n              </nav>\n",
    "              <div className=\"mt-1 hidden items-center gap-3 text-xs font-medium text-slate-500 lg:flex\">\n                <a href=\"#contact\" className=\"transition hover:text-slate-950\">Contactez-nous</a>\n                {whatsappLink ? <a href={whatsappLink} target=\"_blank\" rel=\"noreferrer\" style={{ color: brandTextColor }}>WhatsApp</a> : null}\n              </div>\n"
  ],
  [
    "              {collections.map((link) => (\n                  <li key={link.href}><a href={link.href} className=\"text-sm text-slate-600 hover:text-slate-950\">{link.label}</a></li>\n                ))}\n              </ul>\n            </nav>\n          )}\n          {policies.length > 0 && (\n            <nav aria-label=\"Informations\">\n              <p className=\"text-sm font-black text-slate-950\">Informations</p>\n              <ul className=\"mt-3 space-y-2\">\n                {policies.map((link) => (\n                  <li key={link.href}><a href={link.href} className=\"text-sm text-slate-600 hover:text-slate-950\">{link.label}</a></li>\n                ))}\n              </ul>\n            </nav>\n          )}\n        </div>\n        <div className=\"border-t border-slate-100 px-4 py-4 text-center text-xs text-slate-500\">\n          © {new Date().getFullYear()} {payload?.site.name}\n        </div>\n      </footer>\n\n      {menuOpen && (\n        <div className=\"fixed inset-0 z-50 bg-slate-950/40\" onClick={() => setMenuOpen(false)}>\n          <aside ref={menuRef} tabIndex={-1} role=\"dialog\" aria-modal=\"true\" aria-label=\"Menu\" className=\"ml-auto flex h-full w-full max-w-sm flex-col overflow-y-auto bg-white p-6 shadow-2xl\" onClick={(event) => event.stopPropagation()}>\n            <div className=\"mb-6 flex items-center justify-between gap-4\">\n              <div>\n                <p className=\"text-xs font-black uppercase tracking-[0.2em] text-slate-600\">Menu</p>\n                <h2 className=\"text-xl font-black\">{payload?.site.name}</h2>\n              </div>\n              <button type=\"button\" onClick={() => setMenuOpen(false)} className=\"rounded-full border border-slate-200 p-2 text-slate-600\" aria-label=\"Fermer le menu\">\n                <X className=\"h-5 w-5\" />\n              </button>\n            </div>\n            <div className=\"space-y-2\">\n              <a\n                href=\"#contact\"\n                onClick={() => setMenuOpen(false)}\n                className=\"block w-full rounded-xl border border-slate-200 px-4 py-3 text-left text-sm font-black text-slate-700\"\n              >\n                Contactez-nous\n              </a>\n              <button\n                type=\"button\"\n                onClick={() => {\n                  setCategory('all');\n                  setMenuOpen(false);\n                }}\n                className={`w-full rounded-xl border px-4 py-3 text-left text-sm font-black ${category === 'all' ? '' : 'border-slate-200 text-slate-700'}`}\n                style={category === 'all' ? { borderColor: brandColor, backgroundColor: brandColor, color: brandOnColor } : undefined}\n              >\n                Tous les produits ({payload?.products.length || 0})\n              </button>\n              {categories.map((value) => (\n                <button\n                  key={value}\n                  type=\"button\"\n                  onClick={() => {\n                    setCategory(value);\n                    setMenuOpen(false);\n                  }}\n                  className={`w-full rounded-xl border px-4 py-3 text-left text-sm font-black ${category === value ? '' : 'border-slate-200 text-slate-700'}`}\n                  style={category === value ? { borderColor: brandColor, backgroundColor: brandColor, color: brandOnColor } : undefined}\n                >\n                  {value} ({countsByCategory.get(value) || 0})\n                </button>\n              ))}\n              {collections.map((link) => (\n                <a\n                  key={link.href}\n                  href={link.href}\n                  className=\"block w-full rounded-xl border border-slate-200 px-4 py-3 text-left text-sm font-black text-slate-700\"\n                >\n                  {link.label}\n                </a>\n              ))}\n              {policies.map((link) => (\n                <a\n                  key={link.href}\n                  href={link.href}\n                  className=\"block w-full rounded-xl border border-slate-200 px-4 py-3 text-left text-sm font-black text-slate-700\"\n                >\n                  {link.label}\n                </a>\n              ))}\n",
    ""
  ],
  [
    "      <footer className=\"border-t border-slate-200 bg-white\">\n        <div className=\"mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-3 lg:px-8\">\n          <div>\n            <p className=\"text-base font-black text-slate-950\">{payload?.site.name}</p>\n            {payload?.site.address && <p className=\"mt-2 text-sm leading-6 text-slate-600\">{payload.site.address}</p>}\n            {payload?.site.phone && <p className=\"mt-1 text-sm text-slate-600\"><a href={`tel:${payload.site.phone.replace(/\\s+/g, '')}`} className=\"hover:text-slate-950\">{payload.site.phone}</a></p>}\n            {payload?.site.email && <p className=\"mt-1 text-sm text-slate-600\"><a href={`mailto:${payload.site.email}`} className=\"break-all hover:text-slate-950\">{payload.site.email}</a></p>}\n          </div>\n          {collections.length > 0 && (\n            <nav aria-label=\"Collections du pied de page\">\n              <p className=\"text-sm font-black text-slate-950\">Collections</p>\n              <ul className=\"mt-3 space-y-2\">\n                {collections.map((link) => (\n                  <li key={link.href}><a href={link.href} className=\"text-sm text-slate-600 hover:text-slate-950\">{link.label}</a></li>\n                ))}\n              </ul>\n            </nav>\n          )}\n          {policies.length > 0 && (\n            <nav aria-label=\"Informations\">\n              <p className=\"text-sm font-black text-slate-950\">Informations</p>\n              <ul className=\"mt-3 space-y-2\">\n                {policies.map((link) => (\n                  <li key={link.href}><a href={link.href} className=\"text-sm text-slate-600 hover:text-slate-950\">{link.label}</a></li>\n                ))}\n              </ul>\n            </nav>\n          )}\n        </div>\n        <div className=\"border-t border-slate-100 px-4 py-4 text-center text-xs text-slate-500\">\n          © {new Date().getFullYear()} {payload?.site.name}\n        </div>\n      </footer>\n\n",
    ""
  ]
];
  for (const [branch, original] of collectionBranches) {
    assert.equal(withoutLinks.split(branch).length - 1, 1, branch.slice(0, 60));
    withoutLinks = withoutLinks.replace(branch, original);
  }
  for (const name of ['collectionLinks', 'policyLinks', 'usePathname']) assert.equal(withoutLinks.includes(name), false, name);
  assert.equal(sha256(withoutLinks), '05b5610cf309d5df97db942793f40eed6d97bc4a568da15cce5a934b5278cfef');
  // En retirant les seules branches de l'aperçu privé, on retrouve octet pour octet le rendu public historique.
  // Le paiement (carte Stripe, Wave, Orange Money, à la livraison) n'ajoute que des branches isolées : sans elles, le rendu qui suit est celui d'avant.
  const paymentBranches = [
    ["  // Paiement : choix du client avant la commande, puis page de paiement de la commande passée.\n  const paymentOptions = paymentOptionsFor(payload?.site.payment, provider === 'denkma' || (provider === 'boxtal' && boxtal.selected?.mode === 'relay'));\n  const [chosenPayment, setChosenPayment] = useState<string | null>(null);\n  const paymentMethod = offeredPaymentMethod(paymentOptions, chosenPayment);\n  // ?preview=1 marque la visite du commerçant (statistiques exclues) : la boutique reste\n  // réelle, la commande et le paiement fonctionnent. Seul l'aperçu privé désactive.\n  const placedOrder = usePlacedOrder(slug, !privatePreview);\n  const placed = placedOrder.placed;\n  const paymentExpected = Boolean(placed && (placedOrder.stripeReturn || (placed.status !== 'paid' && !['on_delivery', 'other'].includes(placed.method))));\n  useEffect(() => {\n    // Le client revient de l'application de son opérateur ou de la page Stripe : la page de\n    // paiement se rouvre, y compris si Stripe a déjà confirmé le paiement.\n    if (paymentExpected) setCartOpen(true);\n  }, [paymentExpected]);\n", ""],
    ["          ...(paymentMethod ? { payment_method: paymentMethod } : {}),\n", ""],
    ["      if (paymentOptions && data.payment_token) {\n        placedOrder.place({\n          orderId: data.order_id,\n          orderNumber: data.order_number,\n          token: data.payment_token,\n          amountDue: typeof data.amount_due === 'number' ? data.amount_due : data.total_amount,\n          currency: payload?.site.currency || 'XOF',\n          method: data.payment?.method || 'other',\n          status: 'awaiting',\n          orderStatus: data.status || 'pending',\n        });\n        if ((data.payment?.method || paymentMethod) === 'stripe') {\n          void placedOrder.startStripeCheckout({ orderId: data.order_id, token: data.payment_token });\n        }\n      } else if (boxtalChoice) {\n        const amountDue = typeof data.amount_due === 'number' ? data.amount_due : data.total_amount;\n        setOrderSuccess(boxtalOrderSuccessMessage(data.order_number, paymentMethod, typeof amountDue === 'number' ? formatAmount(amountDue, currency) : null));\n      } else {\n        setOrderSuccess(`Commande envoyée : ${data.order_number}. La boutique vous recontactera pour confirmer.`);\n      }\n", "      setOrderNumber(data.order_number);\n"],
    ["      {placed && (\n        <div className=\"mb-4\"><OrderPaymentPanel state={placedOrder} options={paymentOptions} variant=\"basic\" format={formatAmount} preview={privatePreview} /></div>\n      )}\n", ""],
    ["      {paymentOptions && cartLines.length > 0 && (\n        <div className=\"mt-4\"><PaymentChoice options={paymentOptions} value={paymentMethod} onChange={setChosenPayment} variant=\"basic\" /></div>\n      )}\n\n", ""],
    ["          <p className=\"font-black\">{paymentOptions ? 'À savoir sur le paiement' : 'Paiement'}</p>\n", "          <p className=\"font-black\">Paiement</p>\n"],
    [" : submitting ? 'Envoi...' : paymentMethod && paymentMethod !== 'on_delivery' ? 'Commander et payer' : 'Envoyer la commande'}", " : submitting ? 'Envoi...' : 'Envoyer la commande'}"],
  ];
  let withoutPayment = withoutLinks;
  for (const [branch, original] of paymentBranches) {
    assert.equal(withoutPayment.split(branch).length - 1, 1, branch.slice(0, 60));
    withoutPayment = withoutPayment.replace(branch, original);
  }
  for (const name of ['paymentOptions', 'paymentMethod', 'placedOrder']) assert.equal(withoutPayment.includes(name), false, name);
  assert.equal(sha256(withoutPayment), '0e60f8c779a8e4646a8a92e2445c7bb2f11c104825c55620e2843e30e6656f2d');
  const removals = [
    [`    // L'aperçu privé lit une révision grâce au jeton transmis dans le corps ; le site public garde sa lecture par adresse.
    const request = previewToken
      ? fetch('/api/public/ecommerce/preview', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: previewToken }) })
      : fetch(\`/api/public/ecommerce/\${slug}\`, { cache: 'no-store' });
    request
`, "    fetch(`/api/public/ecommerce/${slug}`, { cache: 'no-store' })\n"],
    ["throw new Error(previewToken ? PREVIEW_UNAVAILABLE : 'Boutique en ligne introuvable.');", "throw new Error('Boutique en ligne introuvable.');"],
    ['  }, [slug, previewToken]);', '  }, [slug]);'],
    ["  const privatePreview = Boolean(previewToken);\n  const isPreview = privatePreview || searchParams.get('preview') === '1';\n  const previewExpiry = formatPreviewExpiry(payload?.preview?.expires_at);\n", "  const isPreview = searchParams.get('preview') === '1';\n"],
    ['    if (privatePreview) {\n      setError(PREVIEW_ORDER_DISABLED);\n      return;\n    }\n', ''],
    ['    if (privatePreview) {\n      setContactError(PREVIEW_CONTACT_DISABLED);\n      return;\n    }\n', ''],
    [`{privatePreview ? "Commandes désactivées dans l'aperçu" : submitting ? 'Envoi...' : 'Envoyer la commande'}`, "{submitting ? 'Envoi...' : 'Envoyer la commande'}"],
    [`{privatePreview ? "Messages désactivés dans l'aperçu" : contactSubmitting ? 'Envoi...' : 'Envoyer le message'}`, "{contactSubmitting ? 'Envoi...' : 'Envoyer le message'}"],
  ];
  let historical = withoutPayment;
  for (const [preview, original] of removals) {
    assert.equal(historical.split(preview).length - 1, 1, preview.slice(0, 60));
    historical = historical.replace(preview, original);
  }
  const banner = historical.indexOf('      {privatePreview && (');
  assert.ok(banner > 0);
  historical = historical.slice(0, banner) + historical.slice(historical.indexOf('      )}\n', banner) + '      )}\n'.length);
  historical = historical.split('privatePreview || ').join('');
  assert.equal(historical.includes('privatePreview'), false);
  // Les livraisons Denkma et Boxtal n'ajoutent, elles aussi, que des branches isolées : sans elles, le rendu public historique reste identique.
  const denkmaBranches = [
    ["  const [orderSuccess, setOrderSuccess] = useState<string | null>(null);\n", "  const [orderNumber, setOrderNumber] = useState<string | null>(null);\n"],
    ["    // Chaque tentative repart propre : une erreur d'un essai précédent ne doit\n    // jamais rester affichée sous le message de réussite de la commande envoyée.\n    setError(null);\n    setOrderSuccess(null);\n", ""],
    ["    if (cartLines.length === 0) {\n      setError('Ajoutez au moins un produit au panier avant d\\'envoyer la commande.');\n      return;\n    }\n    if (!customerName.trim()) {\n      setError('Indiquez votre nom complet avant d\\'envoyer la commande.');\n      return;\n    }\n", "    if (!customerName.trim() || cartLines.length === 0) return;\n"],
    ["    setSubmitting(true);\n    try {", "    setSubmitting(true);\n    setOrderNumber(null);\n    try {"],
    ["      {orderSuccess && (\n        <div role=\"status\" className=\"mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800\">\n          {orderSuccess}\n        </div>\n      )}\n", "      {orderNumber && (\n        <div className=\"mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800\">\n          Commande envoyée : {orderNumber}. La boutique vous recontactera pour confirmer.\n        </div>\n      )}\n"],
    ["  const denkma = useDenkmaDelivery(slug, Boolean(payload?.site.denkma_delivery), privatePreview);\n  const boxtal = useBoxtalDelivery(slug, Boolean(payload?.site.boxtal_delivery), privatePreview, cartTotal);\n  // Denkma et Boxtal peuvent coexister : le client choisit son mode de livraison. Le paiement\n  // à la livraison reste possible avec Boxtal ; seul Denkma le retire (le livreur n'encaisse pas).\n  const [chosenProvider, setChosenProvider] = useState<'denkma' | 'boxtal' | null>(null);\n  const bothProviders = denkma.available && boxtal.available;\n  const provider = bothProviders ? (chosenProvider || 'denkma') : denkma.available ? 'denkma' : boxtal.available ? 'boxtal' : null;\n  // Aucun frais de livraison tant que le panier est vide ou qu'aucun mode n'est choisi.\n  const deliveryFee = cartLines.length === 0 ? 0 : provider === 'denkma' ? (denkma.choice ? denkma.fee : 0) : provider === 'boxtal' ? (boxtal.selected ? boxtal.fee : 0) : 0;\n", ""],
    ["    if (provider === 'denkma' && (!denkma.choice || !customerPhone.trim())) {\n      setError(denkma.choice ? 'Indiquez votre téléphone : le livreur Denkma en a besoin.' : 'Choisissez votre position ou votre point relais Denkma.');\n      return;\n    }\n    const boxtalChoice = provider === 'boxtal' ? boxtal.payload() : null;\n    if (provider === 'boxtal' && !boxtalChoice) {\n      setError(boxtal.selected?.mode === 'relay' && !boxtal.parcelPoint && boxtal.addressMissing.length === 0\n        ? 'Choisissez votre point relais Boxtal dans la liste.'\n        : 'Complétez vos coordonnées et votre adresse de livraison Boxtal : prénom et nom, téléphone, e-mail, numéro, rue, code postal, ville et pays.');\n      return;\n    }\n", ""],
    ["          customer_address: customerAddress.trim() || (boxtalChoice ? [boxtalChoice.address.number, boxtalChoice.address.street, boxtalChoice.address.postal_code, boxtalChoice.address.city, boxtalChoice.address.country].filter(Boolean).join(' ') : null),\n", "          customer_address: customerAddress.trim() || null,\n"],
    ["          ...(provider === 'denkma' && denkma.choice ? { delivery: { provider: 'denkma', destination_session_id: denkma.choice.sessionId } } : boxtalChoice ? { delivery: boxtalChoice } : {}),\n", ""],
    ["      denkma.reset();\n      boxtal.reset();\n", ""],
    ["      {cartLines.length > 0 && ((provider === 'denkma' && denkma.choice) || (provider === 'boxtal' && boxtal.selected)) && <p className=\"mt-5 flex items-center justify-between text-sm font-semibold text-slate-600\"><span>{provider === 'boxtal' ? 'Livraison Boxtal' : 'Livraison Denkma'}</span><span>{deliveryFee === 0 ? 'Offerte' : formatAmount(deliveryFee, currency)}</span></p>}\n", ""],
    ["      {cartLines.length > 0 && (\n        <div className=\"my-5 flex items-center justify-between border-t border-slate-200 pt-4\">\n          <span className=\"text-sm font-bold text-slate-600\">Total</span>\n          <span className=\"text-2xl font-black\">{formatAmount(cartTotal + deliveryFee, currency)}</span>\n        </div>\n      )}\n", "      <div className=\"my-5 flex items-center justify-between border-t border-slate-200 pt-4\">\n        <span className=\"text-sm font-bold text-slate-600\">Total</span>\n        <span className=\"text-2xl font-black\">{formatAmount(cartTotal, currency)}</span>\n      </div>\n"],
    ["        <input value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} placeholder={provider === 'denkma' ? 'Téléphone (obligatoire pour le livreur)' : provider === 'boxtal' ? 'Téléphone (obligatoire pour la livraison)' : 'Téléphone'} type=\"tel\" autoComplete=\"tel\" className=\"w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none focus:border-emerald-500\" />\n", "        <input value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} placeholder=\"Téléphone\" type=\"tel\" className=\"w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none focus:border-emerald-500\" />\n"],
    ["        <input value={customerName} onChange={(event) => setCustomerName(event.target.value)} placeholder={provider === 'boxtal' ? 'Prénom et nom' : 'Nom complet'} autoComplete=\"name\" className=\"w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none focus:border-emerald-500\" />\n", "        <input value={customerName} onChange={(event) => setCustomerName(event.target.value)} placeholder=\"Nom complet\" className=\"w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none focus:border-emerald-500\" />\n"],
    ["        <input value={customerEmail} onChange={(event) => setCustomerEmail(event.target.value)} placeholder={provider === 'boxtal' ? 'E-mail (obligatoire pour le suivi)' : 'Email'} type=\"email\" autoComplete=\"email\" className=\"w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none focus:border-emerald-500\" />\n", "        <input value={customerEmail} onChange={(event) => setCustomerEmail(event.target.value)} placeholder=\"Email\" type=\"email\" className=\"w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none focus:border-emerald-500\" />\n"],
    ["        {cartLines.length > 0 && (denkma.available || denkma.loading || boxtal.available || boxtal.loading ? (\n          <div className=\"space-y-3\">\n            {bothProviders && (\n              <div className=\"grid grid-cols-2 gap-2\" role=\"radiogroup\" aria-label=\"Transporteur\">\n                {([['denkma', 'Livraison Denkma'], ['boxtal', 'Livraison Boxtal']] as const).map(([value, label]) => (\n                  <button key={value} type=\"button\" role=\"radio\" aria-checked={provider === value} onClick={() => setChosenProvider(value)} className={`min-h-11 rounded-xl border px-4 text-sm font-black ${provider === value ? 'border-emerald-500 ring-1 ring-emerald-500 text-slate-950' : 'border-slate-200 text-slate-600'}`}>{label}</button>\n                ))}\n              </div>\n            )}\n            {provider === 'boxtal' ? (\n              <BoxtalDeliveryPicker delivery={boxtal} variant=\"basic\" format={(amount) => formatAmount(amount, currency)} itemsTotal={cartTotal} contact={{ name: customerName, phone: customerPhone, email: customerEmail }} />\n            ) : (\n              <DenkmaDeliveryPicker delivery={denkma} variant=\"basic\" format={(amount) => formatAmount(amount, currency)} />\n            )}\n          </div>\n        ) : <textarea value={customerAddress} onChange={(event) => setCustomerAddress(event.target.value)} placeholder=\"Adresse de livraison\" rows={3} className=\"w-full resize-none rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none focus:border-emerald-500\" />)}\n", "        <textarea value={customerAddress} onChange={(event) => setCustomerAddress(event.target.value)} placeholder=\"Adresse de livraison\" rows={3} className=\"w-full resize-none rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none focus:border-emerald-500\" />\n"],
  ];
  for (const [branch, original] of denkmaBranches) {
    assert.equal(historical.split(branch).length - 1, 1, branch.slice(0, 60));
    historical = historical.replace(branch, original);
  }
  assert.equal(historical.includes('denkma'), false);
  assert.equal(historical.includes('boxtal'), false);
  // L'interrupteur du nombre de pièces en stock ne change que les deux libellés de disponibilité.
  const stockBranches = [
    ["{product.quantity <= 0 ? 'Rupture' : payload?.site.show_stock_quantity === false ? 'Disponible' : `${product.quantity} ${product.unit || ''} disponible(s)`}", "{product.quantity > 0 ? `${product.quantity} ${product.unit || ''} disponible(s)` : 'Rupture'}"],
    ["{selectedProduct.quantity <= 0 ? 'Rupture' : payload?.site.show_stock_quantity === false ? 'Disponible' : `${selectedProduct.quantity} ${selectedProduct.unit || ''} disponible(s)`}", "{selectedProduct.quantity > 0 ? `${selectedProduct.quantity} ${selectedProduct.unit || ''} disponible(s)` : 'Rupture'}"],
  ];
  for (const [branch, original] of stockBranches) {
    assert.equal(historical.split(branch).length - 1, 1, branch.slice(0, 60));
    historical = historical.replace(branch, original);
  }
  assert.equal(historical.includes('show_stock_quantity'), false);
  assert.equal(sha256(historical), HISTORICAL_BASIC_FINGERPRINT);
});

test('The private preview disables commercial actions and never puts the token in a URL', () => {
  const { source, component, text } = basicBody();
  const firstStatement = (name) => {
    let found = null;
    const visit = (node) => {
      if (ts.isVariableDeclaration(node) && node.name.getText(source) === name) found = node.initializer.body.statements[0].getText(source);
      ts.forEachChild(node, visit);
    };
    visit(component);
    return found;
  };
  assert.match(firstStatement('submitOrder'), /^setError\(null\);/);
  assert.match(text, /setOrderSuccess\(null\);\s+if \(privatePreview\)/);
  assert.match(firstStatement('submitContactRequest'), /^if \(privatePreview\)/);
  assert.match(text, /const isPreview = privatePreview \|\| searchParams\.get\('preview'\) === '1';/);
  assert.match(text, /disabled=\{privatePreview \|\| submitting/);
  assert.match(text, /disabled=\{privatePreview \|\| contactSubmitting/);
  const full = fs.readFileSync(path.join(root, STOREFRONT), 'utf8');
  assert.doesNotMatch(full, /preview\/\$\{previewToken\}|[?&]token=/);
  assert.match(full, /return <Renderer slug=\{slug\} previewToken=\{previewToken\} initialPayload=\{initialPayload\} \/>;/);
  const page = fs.readFileSync(path.join(root, 'web-app/src/app/preview/page.tsx'), 'utf8');
  assert.match(page, /robots: \{ index: false, follow: false, nocache: true/);
  assert.match(page, /referrer: 'no-referrer'/);
  const client = fs.readFileSync(path.join(root, 'web-app/src/app/preview/PreviewClient.tsx'), 'utf8');
  assert.match(client, /window\.location\.hash/);
  assert.match(client, /<StorefrontClient key=\{token\} slug="" previewToken=\{token\} \/>/);
});

test('Missing and unsupported model identifiers fall back to Basic', () => {
  const source = fs.readFileSync(path.join(root, 'web-app/src/lib/ecommerceThemes.ts'), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  const exports = {};
  const requireContract = (request) => {
    assert.equal(request, './ecommerceThemeContract.json');
    return JSON.parse(fs.readFileSync(path.join(root, 'web-app/src/lib/ecommerceThemeContract.json'), 'utf8'));
  };
  vm.runInNewContext(compiled, { exports, Object, require: requireContract });
  for (const id of [undefined, null, '', 'legacy-v1', 'unsupported', 'toString', '__proto__']) {
    assert.equal(exports.resolveEcommerceModel(id).id, 'legacy-v1');
    assert.equal(exports.resolveEcommerceModel(id).name, 'Stockman Basic');
  }
});

test('Unknown renderers fall back to Basic instead of a blank page', () => {
  const source = fs.readFileSync(path.join(root, 'web-app/src/app/shop/[slug]/StorefrontClient.tsx'), 'utf8');
  assert.match(source, /STOREFRONT_RENDERERS\[model\.id as keyof typeof STOREFRONT_RENDERERS\] \|\| StockmanBasicStorefront/);
});

test('The shared theme contract is identical on the server and the web', () => {
  assert.equal(
    fs.readFileSync(path.join(root, 'web-app/src/lib/ecommerceThemeContract.json'), 'utf8'),
    fs.readFileSync(path.join(root, 'backend/ecommerce_theme_contract.json'), 'utf8'),
  );
});
