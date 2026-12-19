const assert=require('assert');const fs=require('fs');
const read=(p)=>fs.readFileSync(p,'utf8').replace(/\r/g,'');
const payment=read('backend/ecommerce_payment.py');
const server=read('backend/server.py');
const panel=read('web-app/src/storefront/OrderPayment.tsx');
const basic=read('web-app/src/app/shop/[slug]/StorefrontClient.tsx');
const theme=read('web-app/src/storefront/commerce-ui.tsx');
const commerce=read('web-app/src/storefront/useStorefrontCommerce.ts');
// Annulation client seulement impayée/non déclarée, stock et promotion libérés.
assert(payment.includes('cancel_unpaid')&&payment.includes('customer_modified_cart'));
assert(server.includes('/orders/{order_id}/cancel')&&server.includes('release_ecommerce_order_stock(order, None'));
assert(panel.includes('Modifier mon panier')&&panel.includes('cancelToModify'));
// Avant commande : +/-, retirer, vider, dans Basic et sections.
for(const src of [basic,theme]){assert(src.includes('Vider le panier'));assert(src.includes('updateQuantity(line.key, line.quantity - 1)'));assert(src.includes('updateQuantity(line.key, 0)'));}
assert(basic.includes('disabled={line.quantity >= line.product.quantity}'));
assert(commerce.includes('clearCart')&&commerce.includes('restoreCart')&&commerce.includes('cartItems: lines.map'));
assert(basic.includes('cartItems: cartLines.map'));
console.log('panier-modifiable: 10/10');
