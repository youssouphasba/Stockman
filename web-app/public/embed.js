(function () {
  'use strict';

  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__STOCKMAN_EMBED_LOADED__) return;
  window.__STOCKMAN_EMBED_LOADED__ = true;

  var scriptEl =
    document.currentScript ||
    document.querySelector('script[data-shop][src*="embed.js"]') ||
    document.querySelector('script[data-stockman-shop]');

  if (!scriptEl) return;

  var slug = (scriptEl.getAttribute('data-shop') || scriptEl.getAttribute('data-stockman-shop') || '').trim();
  if (!slug) return;

  var customColor = (scriptEl.getAttribute('data-color') || '').trim();
  var hideFloating = scriptEl.getAttribute('data-hide-floating') === 'true';

  var scriptOrigin = '';
  try {
    scriptOrigin = new URL(scriptEl.src, window.location.href).origin;
  } catch (e) {
    scriptOrigin = window.location.origin;
  }
  var apiOrigin = (scriptEl.getAttribute('data-api') || scriptOrigin).replace(/\/+$/, '');
  var embedEndpoint = apiOrigin + '/api/public/ecommerce/' + encodeURIComponent(slug) + '/embed';

  var STORAGE_KEY = 'stockman-embed-cart-' + slug;

  var state = {
    site: null,
    products: [],
    collections: [],
    cart: {}, // { key: { productId, variantId, qty } }
    drawerOpen: false,
    loading: true,
    error: null,
    search: '',
    category: 'all',
    selectedVariants: {}, // { productId: variantId }
    toast: null,
  };

  function safeColor(color) {
    var c = (customColor || color || '#047857').trim();
    return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(c) ? c : '#047857';
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatMoney(amount, currency) {
    var cur = currency || (state.site && state.site.currency) || 'XOF';
    try {
      return new Intl.NumberFormat(navigator.language || 'fr-FR', {
        style: 'currency',
        currency: cur,
        maximumFractionDigits: cur === 'XOF' || cur === 'XAF' ? 0 : 2,
      }).format(Number(amount || 0));
    } catch (e) {
      return Math.round(Number(amount || 0)) + ' ' + cur;
    }
  }

  function makeCartKey(productId, variantId) {
    return variantId ? productId + '::' + variantId : productId;
  }

  function loadCartFromStorage() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        state.cart = parsed;
      }
    } catch (e) {
      // ignore storage errors
    }
  }

  function saveCartToStorage() {
    try {
      var keys = Object.keys(state.cart);
      if (!keys.length) window.localStorage.removeItem(STORAGE_KEY);
      else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.cart));
    } catch (e) {
      // ignore storage errors
    }
  }

  function findProduct(productId) {
    for (var i = 0; i < state.products.length; i++) {
      if (state.products[i].product_id === productId) return state.products[i];
    }
    return null;
  }

  function resolveVariant(product, variantId) {
    if (!product || !Array.isArray(product.variants) || !product.variants.length) return null;
    if (variantId) {
      for (var i = 0; i < product.variants.length; i++) {
        if (product.variants[i].variant_id === variantId) return product.variants[i];
      }
    }
    for (var j = 0; j < product.variants.length; j++) {
      if (product.variants[j].available && Number(product.variants[j].quantity || 0) > 0) {
        return product.variants[j];
      }
    }
    return product.variants[0];
  }

  function getLineInfo(product, variant) {
    var price = variant && variant.selling_price != null ? Number(variant.selling_price) : Number(product.selling_price || 0);
    var qty = variant && variant.quantity != null ? Number(variant.quantity) : Number(product.quantity || 0);
    var available = variant ? Boolean(variant.available && qty > 0) : Boolean(product.available && qty > 0);
    var image = (variant && variant.image_url) || product.image_url || '';
    var name = product.name || '';
    var variantLabel = variant ? (variant.name || variant.label || '') : '';
    return { price: price, stock: Math.max(0, qty), available: available, image: image, name: name, variantLabel: variantLabel };
  }

  function resolveCartLines() {
    var lines = [];
    var total = 0;
    var count = 0;
    var keys = Object.keys(state.cart);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var entry = state.cart[k];
      if (!entry || !entry.qty || entry.qty <= 0) continue;
      var product = findProduct(entry.productId);
      if (!product) continue;
      var variant = entry.variantId ? resolveVariant(product, entry.variantId) : null;
      var info = getLineInfo(product, variant);
      if (!info.available || info.stock <= 0) continue;
      var clampedQty = Math.min(entry.qty, info.stock);
      lines.push({
        key: k,
        productId: product.product_id,
        variantId: variant ? variant.variant_id : null,
        name: info.name,
        variantLabel: info.variantLabel,
        price: info.price,
        stock: info.stock,
        image: info.image,
        qty: clampedQty,
      });
      total += info.price * clampedQty;
      count += clampedQty;
    }
    return { lines: lines, total: total, count: count };
  }

  function emitCartEvent() {
    var summary = resolveCartLines();
    try {
      window.dispatchEvent(new CustomEvent('stockman:cart', { detail: summary }));
    } catch (e) {
      // ignore
    }
  }

  function showToast(msg) {
    state.toast = msg;
    renderFloatingAndDrawer();
    window.clearTimeout(state._toastTimer);
    state._toastTimer = window.setTimeout(function () {
      state.toast = null;
      renderFloatingAndDrawer();
    }, 2400);
  }

  function addToCart(productId, qty, variantId) {
    var product = findProduct(productId);
    if (!product) return false;
    var hasVars = Array.isArray(product.variants) && product.variants.length > 0;
    var chosenVariant = hasVars ? resolveVariant(product, variantId || state.selectedVariants[productId]) : null;
    var info = getLineInfo(product, chosenVariant);
    if (!info.available || info.stock <= 0) {
      showToast('Article en rupture de stock');
      return false;
    }
    var key = makeCartKey(product.product_id, chosenVariant ? chosenVariant.variant_id : null);
    var prev = state.cart[key] ? state.cart[key].qty : 0;
    var wanted = Math.max(1, Math.floor(Number(qty || 1)));
    var nextQty = Math.min(prev + wanted, info.stock);
    state.cart[key] = {
      productId: product.product_id,
      variantId: chosenVariant ? chosenVariant.variant_id : null,
      qty: nextQty,
    };
    saveCartToStorage();
    emitCartEvent();
    showToast('Ajouté au panier : ' + info.name);
    renderAll();
    return true;
  }

  function updateQty(key, delta) {
    var entry = state.cart[key];
    if (!entry) return;
    var product = findProduct(entry.productId);
    var variant = product && entry.variantId ? resolveVariant(product, entry.variantId) : null;
    var stock = product ? getLineInfo(product, variant).stock : 0;
    var next = entry.qty + delta;
    if (next <= 0) {
      delete state.cart[key];
    } else {
      entry.qty = Math.min(next, Math.max(1, stock));
    }
    saveCartToStorage();
    emitCartEvent();
    renderAll();
  }

  function removeLine(key) {
    delete state.cart[key];
    saveCartToStorage();
    emitCartEvent();
    renderAll();
  }

  function buildCheckoutUrl() {
    var summary = resolveCartLines();
    var base = (state.site && state.site.shop_url) || (apiOrigin + '/shop/' + encodeURIComponent(slug));
    var pairs = [];
    for (var i = 0; i < summary.lines.length; i++) {
      var l = summary.lines[i];
      pairs.push(encodeURIComponent(l.key) + '~' + String(l.qty));
    }
    var sep = base.indexOf('?') === -1 ? '?' : '&';
    var url = base + sep + 'open_cart=1';
    if (pairs.length) {
      url += '&embed_cart=' + encodeURIComponent(pairs.join(','));
    }
    try {
      url += '&return_url=' + encodeURIComponent(window.location.href);
    } catch (e) {
      // ignore
    }
    return url;
  }

  function proceedToCheckout() {
    var summary = resolveCartLines();
    if (!summary.lines.length) return;
    window.location.href = buildCheckoutUrl();
  }

  // --- Floating Cart & Drawer Host (Shadow DOM) ---
  var floatingHost = null;
  var floatingShadow = null;

  function ensureFloatingHost() {
    if (floatingHost) return;
    floatingHost = document.createElement('div');
    floatingHost.setAttribute('data-stockman-floating-host', '1');
    floatingShadow = floatingHost.attachShadow({ mode: 'open' });
    document.body.appendChild(floatingHost);
  }

  function sharedCss(accent) {
    return (
      ':host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif; color: #0f172a; }' +
      '*, *::before, *::after { box-sizing: border-box; }' +
      '.sm-btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; border: 0; border-radius: 12px; padding: 11px 16px; font-size: 14px; font-weight: 700; cursor: pointer; transition: opacity .15s, transform .12s; }' +
      '.sm-btn:hover { opacity: .92; } .sm-btn:active { transform: scale(.98); } .sm-btn:disabled { opacity: .45; cursor: not-allowed; }' +
      '.sm-btn-primary { background: ' + accent + '; color: #ffffff; }' +
      '.sm-btn-ghost { background: #f1f5f9; color: #0f172a; }' +
      '.sm-fab { position: fixed; right: 20px; bottom: 20px; z-index: 2147483000; display: inline-flex; align-items: center; gap: 10px; background: ' + accent + '; color: #fff; border: 0; border-radius: 999px; padding: 13px 18px; font-size: 14px; font-weight: 700; box-shadow: 0 12px 30px rgba(15,23,42,.24); cursor: pointer; }' +
      '.sm-fab-badge { background: rgba(255,255,255,.22); border-radius: 999px; padding: 2px 8px; font-size: 12px; font-weight: 800; }' +
      '.sm-toast { position: fixed; right: 20px; bottom: 78px; z-index: 2147483001; background: #0f172a; color: #fff; padding: 10px 14px; border-radius: 12px; font-size: 13px; font-weight: 600; box-shadow: 0 10px 25px rgba(15,23,42,.28); max-width: 300px; }' +
      '.sm-backdrop { position: fixed; inset: 0; z-index: 2147483002; background: rgba(15,23,42,.52); backdrop-filter: blur(2px); display: flex; justify-content: flex-end; }' +
      '.sm-drawer { width: 100%; max-width: 410px; height: 100%; background: #ffffff; display: flex; flex-direction: column; box-shadow: -12px 0 36px rgba(15,23,42,.22); }' +
      '.sm-drawer-head { padding: 18px 20px; border-bottom: 1px solid #e2e8f0; display: flex; align-items: center; justify-content: space-between; gap: 12px; }' +
      '.sm-drawer-title { margin: 0; font-size: 17px; font-weight: 800; color: #0f172a; }' +
      '.sm-drawer-body { flex: 1; overflow-y: auto; padding: 16px 20px; display: flex; flex-direction: column; gap: 12px; }' +
      '.sm-drawer-foot { padding: 16px 20px; border-top: 1px solid #e2e8f0; background: #f8fafc; display: flex; flex-direction: column; gap: 10px; }' +
      '.sm-line { display: flex; gap: 12px; padding: 12px; border: 1px solid #e2e8f0; border-radius: 14px; background: #fff; align-items: center; }' +
      '.sm-line-img { width: 56px; height: 56px; border-radius: 10px; object-fit: cover; background: #f1f5f9; flex-shrink: 0; }' +
      '.sm-line-info { flex: 1; min-width: 0; }' +
      '.sm-line-name { font-size: 13px; font-weight: 700; color: #0f172a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
      '.sm-line-meta { font-size: 12px; color: #64748b; margin-top: 2px; }' +
      '.sm-qty { display: inline-flex; align-items: center; gap: 8px; margin-top: 6px; }' +
      '.sm-qty button { width: 26px; height: 26px; border-radius: 8px; border: 1px solid #cbd5e1; background: #fff; font-weight: 800; cursor: pointer; color: #0f172a; }' +
      '.sm-cat-bar { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; align-items: center; }' +
      '.sm-search { flex: 1; min-width: 200px; border: 1px solid #cbd5e1; border-radius: 12px; padding: 10px 14px; font-size: 14px; outline: none; background: #fff; color: #0f172a; }' +
      '.sm-search:focus { border-color: ' + accent + '; }' +
      '.sm-chip { border: 1px solid #e2e8f0; background: #fff; color: #334155; border-radius: 999px; padding: 7px 13px; font-size: 12px; font-weight: 700; cursor: pointer; }' +
      '.sm-chip-active { background: ' + accent + '; color: #fff; border-color: ' + accent + '; }' +
      '.sm-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 16px; }' +
      '.sm-card { border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; background: #fff; display: flex; flex-direction: column; transition: box-shadow .15s; }' +
      '.sm-card:hover { box-shadow: 0 10px 26px rgba(15,23,42,.08); }' +
      '.sm-card-img-wrap { aspect-ratio: 4/3; background: #f8fafc; position: relative; overflow: hidden; }' +
      '.sm-card-img { width: 100%; height: 100%; object-fit: cover; display: block; }' +
      '.sm-badge { position: absolute; top: 10px; left: 10px; padding: 4px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; background: rgba(15,23,42,.78); color: #fff; }' +
      '.sm-badge-out { background: #dc2626; }' +
      '.sm-card-body { padding: 14px; display: flex; flex-direction: column; gap: 8px; flex: 1; }' +
      '.sm-card-title { font-size: 15px; font-weight: 800; color: #0f172a; line-height: 1.3; margin: 0; }' +
      '.sm-card-desc { font-size: 12px; color: #64748b; line-height: 1.45; margin: 0; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }' +
      '.sm-card-price { font-size: 16px; font-weight: 800; color: ' + accent + '; margin-top: auto; }' +
      '.sm-select { width: 100%; border: 1px solid #cbd5e1; border-radius: 10px; padding: 7px 10px; font-size: 12px; font-weight: 600; background: #fff; color: #0f172a; }' +
      '.sm-empty { text-align: center; padding: 32px 16px; color: #64748b; font-size: 14px; }'
    );
  }

  function renderFloatingAndDrawer() {
    ensureFloatingHost();
    var accent = safeColor(state.site && state.site.brand_color);
    var summary = resolveCartLines();
    var html = '<style>' + sharedCss(accent) + '</style>';

    if (state.toast) {
      html += '<div class="sm-toast" role="status">' + escapeHtml(state.toast) + '</div>';
    }

    if (!hideFloating && !state.drawerOpen) {
      html +=
        '<button type="button" class="sm-fab" data-action="open-drawer" aria-label="Ouvrir le panier">' +
        '<span>Panier</span>' +
        '<span class="sm-fab-badge">' + summary.count + '</span>' +
        (summary.count > 0 ? '<span>· ' + escapeHtml(formatMoney(summary.total)) + '</span>' : '') +
        '</button>';
    }

    if (state.drawerOpen) {
      html += '<div class="sm-backdrop" data-action="close-backdrop">';
      html += '<div class="sm-drawer" role="dialog" aria-modal="true" aria-label="Votre panier">';
      html +=
        '<div class="sm-drawer-head">' +
        '<h2 class="sm-drawer-title">Votre panier (' + summary.count + ')</h2>' +
        '<button type="button" class="sm-btn sm-btn-ghost" style="padding:6px 10px" data-action="close-drawer" aria-label="Fermer">✕</button>' +
        '</div>';

      html += '<div class="sm-drawer-body">';
      if (!summary.lines.length) {
        html += '<div class="sm-empty">Votre panier est vide pour le moment.</div>';
      } else {
        for (var i = 0; i < summary.lines.length; i++) {
          var line = summary.lines[i];
          html +=
            '<div class="sm-line">' +
            (line.image
              ? '<img class="sm-line-img" src="' + escapeHtml(line.image) + '" alt="' + escapeHtml(line.name) + '" />'
              : '<div class="sm-line-img"></div>') +
            '<div class="sm-line-info">' +
            '<div class="sm-line-name">' + escapeHtml(line.name) + '</div>' +
            (line.variantLabel ? '<div class="sm-line-meta">' + escapeHtml(line.variantLabel) + '</div>' : '') +
            '<div class="sm-line-meta">' + escapeHtml(formatMoney(line.price)) + '</div>' +
            '<div class="sm-qty">' +
            '<button type="button" data-action="dec" data-key="' + escapeHtml(line.key) + '">−</button>' +
            '<span style="font-size:13px;font-weight:700">' + line.qty + '</span>' +
            '<button type="button" data-action="inc" data-key="' + escapeHtml(line.key) + '"' + (line.qty >= line.stock ? ' disabled' : '') + '>+</button>' +
            '<button type="button" data-action="rm" data-key="' + escapeHtml(line.key) + '" style="margin-left:8px;border:0;color:#dc2626;background:transparent;width:auto;font-size:12px">Retirer</button>' +
            '</div>' +
            '</div>' +
            '</div>';
        }
      }
      html += '</div>';

      if (summary.lines.length) {
        html +=
          '<div class="sm-drawer-foot">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;font-size:15px;font-weight:800">' +
          '<span>Sous-total</span><span>' + escapeHtml(formatMoney(summary.total)) + '</span>' +
          '</div>' +
          '<button type="button" class="sm-btn sm-btn-primary" style="width:100%;padding:13px 16px" data-action="checkout">Commander →</button>' +
          '<div style="text-align:center;font-size:11px;color:#64748b">Stock synchronisé en temps réel · Paiement et livraison sécurisés</div>' +
          '</div>';
      }
      html += '</div></div>';
    }

    floatingShadow.innerHTML = html;

    floatingShadow.onclick = function (ev) {
      var target = ev.target;
      while (target && target !== floatingShadow) {
        if (target.getAttribute && target.getAttribute('data-action')) break;
        target = target.parentNode;
      }
      if (!target || !target.getAttribute) return;
      var action = target.getAttribute('data-action');
      if (action === 'open-drawer') {
        state.drawerOpen = true;
        renderFloatingAndDrawer();
      } else if (action === 'close-drawer' || (action === 'close-backdrop' && ev.target === target)) {
        state.drawerOpen = false;
        renderFloatingAndDrawer();
      } else if (action === 'inc') {
        updateQty(target.getAttribute('data-key'), 1);
      } else if (action === 'dec') {
        updateQty(target.getAttribute('data-key'), -1);
      } else if (action === 'rm') {
        removeLine(target.getAttribute('data-key'));
      } else if (action === 'checkout') {
        proceedToCheckout();
      }
    };
  }

  function renderProductCardHtml(product) {
    var hasVars = Array.isArray(product.variants) && product.variants.length > 0;
    var selectedVarId = state.selectedVariants[product.product_id] || null;
    var activeVar = hasVars ? resolveVariant(product, selectedVarId) : null;
    var info = getLineInfo(product, activeVar);

    var varSelect = '';
    if (hasVars) {
      var opts = '';
      for (var i = 0; i < product.variants.length; i++) {
        var v = product.variants[i];
        var vLabel = (v.name || v.label || 'Variante') + (Number(v.quantity || 0) <= 0 ? ' (Rupture)' : '');
        var sel = activeVar && v.variant_id === activeVar.variant_id ? ' selected' : '';
        opts += '<option value="' + escapeHtml(v.variant_id) + '"' + sel + '>' + escapeHtml(vLabel) + '</option>';
      }
      varSelect = '<select class="sm-select" data-variant-for="' + escapeHtml(product.product_id) + '">' + opts + '</select>';
    }

    var badge = !info.available
      ? '<span class="sm-badge sm-badge-out">Rupture</span>'
      : state.site && state.site.show_stock_quantity && info.stock <= 5
        ? '<span class="sm-badge">Plus que ' + info.stock + '</span>'
        : '';

    return (
      '<article class="sm-card">' +
      '<div class="sm-card-img-wrap">' +
      (info.image ? '<img class="sm-card-img" loading="lazy" src="' + escapeHtml(info.image) + '" alt="' + escapeHtml(info.name) + '" />' : '') +
      badge +
      '</div>' +
      '<div class="sm-card-body">' +
      '<h3 class="sm-card-title">' + escapeHtml(info.name) + '</h3>' +
      (product.description ? '<p class="sm-card-desc">' + escapeHtml(product.description) + '</p>' : '') +
      varSelect +
      '<div class="sm-card-price">' + escapeHtml(formatMoney(info.price)) + '</div>' +
      '<button type="button" class="sm-btn sm-btn-primary" style="width:100%" data-add="' + escapeHtml(product.product_id) + '"' + (!info.available ? ' disabled' : '') + '>' +
      (info.available ? 'Ajouter au panier' : 'Indisponible') +
      '</button>' +
      '</div>' +
      '</article>'
    );
  }

  function renderCatalogContainers() {
    var nodes = document.querySelectorAll('[data-stockman-catalog]');
    var accent = safeColor(state.site && state.site.brand_color);
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var shadow = el.shadowRoot || el.attachShadow({ mode: 'open' });
      if (state.loading) {
        shadow.innerHTML = '<style>' + sharedCss(accent) + '</style><div class="sm-empty">Chargement de la boutique…</div>';
        continue;
      }
      if (state.error) {
        shadow.innerHTML = '<style>' + sharedCss(accent) + '</style><div class="sm-empty">' + escapeHtml(state.error) + '</div>';
        continue;
      }

      var categories = [];
      var catSeen = {};
      for (var p = 0; p < state.products.length; p++) {
        var cat = (state.products[p].category_name || '').trim();
        if (cat && !catSeen[cat]) {
          catSeen[cat] = true;
          categories.push(cat);
        }
      }

      var q = state.search.trim().toLowerCase();
      var filtered = [];
      for (var j = 0; j < state.products.length; j++) {
        var item = state.products[j];
        if (state.category !== 'all' && (item.category_name || '').trim() !== state.category) continue;
        if (q && (item.name || '').toLowerCase().indexOf(q) === -1 && (item.description || '').toLowerCase().indexOf(q) === -1) continue;
        filtered.push(item);
      }

      var chipsHtml = '<button type="button" class="sm-chip ' + (state.category === 'all' ? 'sm-chip-active' : '') + '" data-cat="all">Tous (' + state.products.length + ')</button>';
      for (var c = 0; c < categories.length; c++) {
        chipsHtml +=
          '<button type="button" class="sm-chip ' +
          (state.category === categories[c] ? 'sm-chip-active' : '') +
          '" data-cat="' +
          escapeHtml(categories[c]) +
          '">' +
          escapeHtml(categories[c]) +
          '</button>';
      }

      var cardsHtml = '';
      if (!filtered.length) {
        cardsHtml = '<div class="sm-empty">Aucun produit trouvé.</div>';
      } else {
        cardsHtml = '<div class="sm-grid">' + filtered.map(renderProductCardHtml).join('') + '</div>';
      }

      shadow.innerHTML =
        '<style>' + sharedCss(accent) + '</style>' +
        '<div class="sm-cat-bar">' +
        '<input type="search" class="sm-search" placeholder="Rechercher un produit…" value="' + escapeHtml(state.search) + '" />' +
        '</div>' +
        (categories.length > 1 ? '<div class="sm-cat-bar">' + chipsHtml + '</div>' : '') +
        cardsHtml;

      (function (root) {
        var searchInput = root.querySelector('.sm-search');
        if (searchInput) {
          searchInput.oninput = function (ev) {
            state.search = ev.target.value;
            renderCatalogContainers();
          };
        }
        root.onchange = function (ev) {
          var sel = ev.target;
          if (sel && sel.getAttribute && sel.getAttribute('data-variant-for')) {
            state.selectedVariants[sel.getAttribute('data-variant-for')] = sel.value;
            renderCatalogContainers();
          }
        };
        root.onclick = function (ev) {
          var t = ev.target;
          while (t && t !== root) {
            if (t.getAttribute && (t.getAttribute('data-add') || t.getAttribute('data-cat'))) break;
            t = t.parentNode;
          }
          if (!t || !t.getAttribute) return;
          if (t.getAttribute('data-cat')) {
            state.category = t.getAttribute('data-cat');
            renderCatalogContainers();
          } else if (t.getAttribute('data-add')) {
            addToCart(t.getAttribute('data-add'), 1);
          }
        };
      })(shadow);
    }
  }

  function renderSingleProducts() {
    var nodes = document.querySelectorAll('[data-stockman-product]');
    var accent = safeColor(state.site && state.site.brand_color);
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var pid = (el.getAttribute('data-stockman-product') || '').trim();
      var mode = (el.getAttribute('data-mode') || 'card').trim();
      var shadow = el.shadowRoot || el.attachShadow({ mode: 'open' });
      if (state.loading) {
        shadow.innerHTML = '<style>' + sharedCss(accent) + '</style><span style="font-size:13px;color:#64748b">Chargement…</span>';
        continue;
      }
      var product = findProduct(pid);
      if (!product) {
        shadow.innerHTML = '';
        continue;
      }
      if (mode === 'button') {
        var info = getLineInfo(product, resolveVariant(product, state.selectedVariants[pid]));
        shadow.innerHTML =
          '<style>' + sharedCss(accent) + '</style>' +
          '<button type="button" class="sm-btn sm-btn-primary" data-add="' + escapeHtml(pid) + '"' + (!info.available ? ' disabled' : '') + '>' +
          (info.available ? 'Ajouter au panier · ' + escapeHtml(formatMoney(info.price)) : 'Rupture de stock') +
          '</button>';
      } else {
        shadow.innerHTML = '<style>' + sharedCss(accent) + '</style><div style="max-width:300px">' + renderProductCardHtml(product) + '</div>';
      }
      (function (root) {
        root.onchange = function (ev) {
          var sel = ev.target;
          if (sel && sel.getAttribute && sel.getAttribute('data-variant-for')) {
            state.selectedVariants[sel.getAttribute('data-variant-for')] = sel.value;
            renderSingleProducts();
          }
        };
        root.onclick = function (ev) {
          var t = ev.target;
          while (t && t !== root) {
            if (t.getAttribute && t.getAttribute('data-add')) break;
            t = t.parentNode;
          }
          if (t && t.getAttribute && t.getAttribute('data-add')) {
            addToCart(t.getAttribute('data-add'), 1);
          }
        };
      })(shadow);
    }
  }

  function renderAll() {
    renderFloatingAndDrawer();
    renderCatalogContainers();
    renderSingleProducts();
  }

  // Bind declarative buttons on the host page: <button data-stockman-add="PRODUCT_ID">
  document.addEventListener('click', function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('[data-stockman-add]') : null;
    if (!el) return;
    ev.preventDefault();
    var pid = el.getAttribute('data-stockman-add');
    var qty = Number(el.getAttribute('data-stockman-qty') || 1);
    var vid = el.getAttribute('data-stockman-variant') || null;
    if (pid) addToCart(pid, qty, vid);
  });

  // Public JS API for custom / AI-built ("vibecoded") sites
  window.StockmanCart = {
    add: function (productId, qty, variantId) {
      return addToCart(productId, qty || 1, variantId || null);
    },
    open: function () {
      state.drawerOpen = true;
      renderFloatingAndDrawer();
    },
    close: function () {
      state.drawerOpen = false;
      renderFloatingAndDrawer();
    },
    checkout: proceedToCheckout,
    getItems: function () {
      return resolveCartLines().lines;
    },
    getCount: function () {
      return resolveCartLines().count;
    },
    getProducts: function () {
      return state.products.slice();
    },
  };

  function boot() {
    loadCartFromStorage();
    renderAll();
    fetch(embedEndpoint, { mode: 'cors', credentials: 'omit' })
      .then(function (res) {
        if (!res.ok) throw new Error('Boutique indisponible pour le moment.');
        return res.json();
      })
      .then(function (data) {
        state.site = data.site || {};
        state.products = Array.isArray(data.products) ? data.products : [];
        state.collections = Array.isArray(data.collections) ? data.collections : [];
        state.loading = false;
        state.error = null;
        emitCartEvent();
        renderAll();
      })
      .catch(function (err) {
        state.loading = false;
        state.error = (err && err.message) || 'Impossible de charger la boutique.';
        renderAll();
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
