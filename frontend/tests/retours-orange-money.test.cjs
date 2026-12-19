const assert=require('assert');const fs=require('fs');
const be=fs.readFileSync('backend/routes/orange_money.py','utf8');
assert(!be.includes('/subscription?om_status'));assert(!be.includes('/pos?om_status'));assert(!be.includes('/order/{order_id}?om_status'));
assert(be.includes('/?om_status=success&om_flow=subscription#subscription'));
assert(be.includes('/?om_status=success&om_flow=pos#pos'));
assert(be.includes('/shop/{slug}?om_status=success&om_order={order_id}'));
const home=fs.readFileSync('web-app/src/app/HomeClient.tsx','utf8');assert(home.includes("omFlow === 'subscription'"));assert(home.includes('Retour Orange Money'));
const shop=fs.readFileSync('web-app/src/storefront/OrderPayment.tsx','utf8');assert(shop.includes('omReturn'));assert(shop.includes('Orange Money vous a ramené ici'));
console.log('retours-orange-money OK');
