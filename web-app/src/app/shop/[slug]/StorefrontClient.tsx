'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { sf, activeLocale, isRtlLanguage } from '../../../lib/i18nText';
import { usePathname, useSearchParams } from 'next/navigation';
import { resolveStorefrontModel as resolveEcommerceModel } from '../../../lib/ecommerceStorefrontMeta';
import ThemeStorefront from '../../../storefront/ThemeStorefront';
import DenkmaDeliveryPicker, { useDenkmaDelivery } from '../../../storefront/DenkmaDelivery';
import BoxtalDeliveryPicker, { useBoxtalDelivery } from '../../../storefront/BoxtalDelivery';
import { OrderPaymentPanel, PaymentChoice, offeredPaymentMethod, paymentOptionsFor, usePlacedOrder, type PaymentOptions } from '../../../storefront/OrderPayment';
import { usePersistentCart, useProductRoute } from '../../../storefront/productLinks';
import { collectionLinks, policyLinks } from '../../../storefront/collections';
import { boxtalOrderSuccessMessage } from '../../../lib/boxtalShipping';
import ShareProduct from '../../../storefront/ShareProduct';
import StorefrontMarketing, { AbandonedConsent, orderAttribution, trackCommerce } from '../../../storefront/marketing';
import { categoryCounts, filterCatalogProducts } from '../../../storefront/catalogSearch';
import { useServerCatalogPage } from '../../../storefront/catalogPage';
import { useModalDialog } from '../../../storefront/dialog';
import { contrastRatio, readableTextOn } from '../../../storefront/tokens';
import { checkoutFingerprint, checkoutKeyFor, type CheckoutKeyState } from '../../../storefront/checkout';
import { ProductGallery, VariantPicker } from '../../../storefront/VariantPicker';
import { cartKey, defaultVariant, hasVariants, priceRange, withVariant } from '../../../storefront/variantSelection';
import type { StorefrontCollection, StorefrontPolicy, StorefrontProduct, StorefrontSite, StorefrontVariant } from '../../../storefront/types';
import {
  EMPTY_DESTINATION, MerchantDeliveryPicker, PromoCodeField, QuoteDiscountLines, useCheckoutQuote,
  type MerchantDestination,
} from '../../../storefront/MerchantDelivery';
import { Building2, Grid2X2, Heart, Mail, MapPin, Menu, MessageSquare, Minus, Phone, Plus, Search, Send, ShoppingBag, SlidersHorizontal, Trash2, X } from 'lucide-react';
import {
  AccountButton, CustomerAccountProvider, ProductReviews, RatingSummary,
  cachedCustomer, customerToken, syncFavoriteToAccount,
} from '../../../storefront/CustomerAccount';

type PublicProduct = StorefrontProduct;

type PublicSite = {
  slug: string;
  name: string;
  logo_url?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  currency: string;
  hero_title?: string | null;
  welcome_message?: string | null;
  brand_color?: string | null;
  delivery_info?: string | null;
  whatsapp_phone?: string | null;
  payment_instructions?: string | null;
  // Moyens de paiement proposés : carte Stripe, comptes Wave et Orange Money (parfois aucun,
  // boutique carte seule), paiement à la livraison ; absent : consignes écrites seulement.
  payment?: PaymentOptions | null;
  show_out_of_stock_products?: boolean;
  show_stock_quantity?: boolean;
  terms_published?: boolean;
  denkma_delivery?: boolean;
  boxtal_delivery?: boolean;
  merchant_delivery?: StorefrontSite['merchant_delivery'];
  promotions?: StorefrontSite['promotions'];
  customer_accounts?: StorefrontSite['customer_accounts'];
  collections?: StorefrontCollection[];
  policies?: StorefrontSite['policies'];
  marketing?: { pixels: { channel: 'meta' | 'google' | 'tiktok' | 'snap'; id: string }[]; consent_required: boolean; abandoned_capture: boolean; country_code?: string | null };
};

type SitePayload = {
  site: PublicSite;
  // Collections et politiques publiées, au premier niveau ; absentes sur les anciennes boutiques.
  collections?: StorefrontCollection[];
  policies?: StorefrontSite['policies'];
  products: PublicProduct[];
  catalog?: { total: number; truncated: boolean };
  preview?: { expires_at?: string | null; source?: string; site_enabled?: boolean };
};

type CartLine = {
  key: string;
  product: PublicProduct;
  quantity: number;
};

const PRODUCTS_PER_PAGE = 50;
const previewUnavailable = () => sf('catalog.preview_expired');
const previewOrderDisabled = () => sf('checkout.preview_orders_disabled');
const previewContactDisabled = () => sf('checkout.preview_messages_disabled');

function formatPreviewExpiry(value?: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(activeLocale(), { hour: '2-digit', minute: '2-digit' }).format(date);
}

function formatAmount(value: number, currency: string) {
  try {
    return new Intl.NumberFormat(activeLocale(), {
      style: 'currency',
      currency: currency || 'XOF',
      maximumFractionDigits: currency === 'XOF' ? 0 : 2,
    }).format(value || 0);
  } catch {
    return `${new Intl.NumberFormat(activeLocale()).format(value || 0)} ${currency || ''}`.trim();
  }
}

function withAlpha(hex: string, alpha: number) {
  const normalized = (hex || '').replace('#', '').trim();
  const expanded = normalized.length === 3
    ? normalized.split('').map((char) => `${char}${char}`).join('')
    : normalized;
  if (!/^[0-9a-fA-F]{6}$/.test(expanded)) {
    return `rgba(4, 120, 87, ${alpha})`;
  }
  const red = Number.parseInt(expanded.slice(0, 2), 16);
  const green = Number.parseInt(expanded.slice(2, 4), 16);
  const blue = Number.parseInt(expanded.slice(4, 6), 16);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

function normalizeHexColor(hex: string) {
  const normalized = (hex || '').replace('#', '').trim();
  const expanded = normalized.length === 3
    ? normalized.split('').map((char) => `${char}${char}`).join('')
    : normalized;
  return /^[0-9a-fA-F]{6}$/.test(expanded) ? expanded : '047857';
}

function getBrandOnColor(hex: string) {
  // Texte lisible sur la couleur de marque, au sens WCAG (au moins 4,5:1).
  return readableTextOn(`#${normalizeHexColor(hex)}`);
}

// Couleur de marque utilisable en texte sur fond clair (au moins 4,5:1),
// sinon le texte foncé de la boutique : la marque reste en fond, pas en texte illisible.
function getBrandTextColor(hex: string) {
  const normalized = `#${normalizeHexColor(hex)}`;
  return contrastRatio(normalized, '#FFFFFF') >= 4.5 ? normalized : '#0f172a';
}


// Fiche produit Basic : galerie et choix de la variante avant l'ajout au panier.
function BasicProductDialog({ product, slug, currency, showStockQuantity, isPreview, isFavorite, brandColor, brandOnColor, brandSurface, brandBorder, onClose, onToggleFavorite, onAdd }: {
  product: PublicProduct;
  slug: string;
  currency: string;
  showStockQuantity: boolean;
  isPreview: boolean;
  isFavorite: boolean;
  brandColor: string;
  brandOnColor: string;
  brandSurface: string;
  brandBorder: string;
  onClose: () => void;
  onToggleFavorite: () => void;
  onAdd: (product: PublicProduct, variant: StorefrontVariant | null) => void;
}) {
  const [variant, setVariant] = useState<StorefrontVariant | null>(() => defaultVariant(product));
  const [galleryImage, setGalleryImage] = useState<string | null>(null);
  const selected = variant ? withVariant(product, variant) : product;
  const shownImage = galleryImage || selected.image || product.image || null;
  const canAdd = selected.available && selected.quantity > 0 && (!hasVariants(product) || Boolean(variant));
  const dialogRef = useModalDialog<HTMLDivElement>(onClose);
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/50 px-4 py-6" onClick={onClose}>
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="basic-product-title" className="mx-auto grid max-w-4xl gap-6 rounded-3xl bg-white p-4 shadow-2xl md:grid-cols-[1fr_1fr] md:p-6" onClick={(event) => event.stopPropagation()}>
        <div>
          <div className="aspect-square overflow-hidden rounded-2xl bg-slate-100">
            {shownImage ? (
              <img src={shownImage} srcSet={shownImage === product.image ? (product.image_srcset || undefined) : undefined} sizes="(min-width: 768px) 50vw, 100vw" alt={product.name} loading="eager" fetchPriority="high" decoding="async" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full items-center justify-center text-slate-600">
                <ShoppingBag className="h-14 w-14" />
              </div>
            )}
          </div>
          <ProductGallery product={product} image={shownImage} onSelect={setGalleryImage} />
        </div>
        <div className="flex flex-col">
          <div className="flex items-start justify-between gap-4">
            <div>
              {product.category && <p className="text-xs font-black uppercase tracking-[0.2em] text-slate-600">{product.category}</p>}
              <h2 id="basic-product-title" className="mt-2 text-2xl font-black tracking-tight text-slate-950">{product.name}</h2>
            </div>
            <button type="button" onClick={onClose} className="rounded-full border border-slate-200 p-2 text-slate-600" aria-label={sf('product.close_sheet')}>
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="mt-5 text-3xl font-black">{formatAmount(selected.selling_price, currency)}{selected.compare_at_price != null && selected.compare_at_price > selected.selling_price && <span className="ml-2 text-lg font-semibold text-slate-600 line-through">{formatAmount(selected.compare_at_price, currency)}</span>}</div>
          <p className={`mt-2 text-sm font-bold ${selected.available ? 'text-emerald-700' : 'text-rose-600'}`}>
            {selected.quantity <= 0
              ? variant ? sf('catalog.out_of_stock_variant', { variant: variant.name }) : sf('catalog.out_of_stock_short')
              : !showStockQuantity ? sf('common.available') : sf('policies.available_quantity', { quantity: selected.quantity, unit: product.unit || '' })}
          </p>
          <VariantPicker
            product={product}
            variant={variant}
            onChange={(next) => { setVariant(next); setGalleryImage(null); }}
          />
          {product.description ? (
            <p className="mt-6 whitespace-pre-line text-sm leading-7 text-slate-600">{product.description}</p>
          ) : (
            <p className="mt-6 text-sm leading-7 text-slate-500">{sf('product.no_description')}</p>
          )}
          <div className="mt-3"><RatingSummary product={product} /></div>
          <div className="mt-5">
            <ShareProduct slug={slug} productId={product.product_id} name={product.name} disabled={isPreview} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50" />
          </div>
          {!isPreview && <ProductReviews slug={slug} product={product} />}
          <div className="mt-auto flex gap-3 pt-8">
            <button
              type="button"
              onClick={onToggleFavorite}
              className="flex h-14 w-14 items-center justify-center rounded-xl border border-slate-200 text-slate-950"
              style={isFavorite ? { backgroundColor: brandSurface, borderColor: brandBorder } : undefined}
              aria-pressed={isFavorite} aria-label={isFavorite ? sf('product.remove_favorite') : sf('product.add_favorite')}
            >
              <Heart className={`h-5 w-5 ${isFavorite ? 'fill-rose-500 text-rose-500' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => onAdd(product, variant)}
              disabled={!canAdd}
              className="flex h-14 flex-1 items-center justify-center gap-2 rounded-xl px-5 text-sm font-black transition disabled:bg-slate-300 disabled:text-slate-500"
              style={{ backgroundColor: canAdd ? brandColor : undefined, color: canAdd ? brandOnColor : undefined }}
            >
              <ShoppingBag className="h-4 w-4" />
              {sf('product.add_to_cart')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function StockmanBasicStorefront({ slug, previewToken, initialPayload }: { slug: string; previewToken?: string | null; initialPayload?: SitePayload | null }) {
  const { i18n } = useTranslation();
  const language = i18n.language;
  const searchParams = useSearchParams();
  const pathname = usePathname() || '/';
  // Données déjà lues par le serveur : la page contient la boutique et ses produits dès le
  // premier HTML (Google, aperçu sans script), puis le navigateur relit le catalogue à jour.
  const [payload, setPayload] = useState<SitePayload | null>(initialPayload || null);
  const [loading, setLoading] = useState(!initialPayload);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [maxPrice, setMaxPrice] = useState('');
  const [inStockOnly, setInStockOnly] = useState(false);
  // Clé d'idempotence de la commande en cours : réessayer le même envoi exact ne crée pas de doublon.
  const checkoutKey = useRef<CheckoutKeyState>(null);
  const [cart, setCart] = useState<Record<string, CartLine>>({});
  const [customerName, setCustomerName] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [whatsappTrackingConsent, setWhatsappTrackingConsent] = useState(false);
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [billingCompany, setBillingCompany] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [billingLegalId, setBillingLegalId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [orderSuccess, setOrderSuccess] = useState<string | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useModalDialog<HTMLElement>(() => setMenuOpen(false), { enabled: menuOpen });
  // Panier Basic : dialogue modal sur téléphone, colonne fixe sur ordinateur.
  const [cartIsModal, setCartIsModal] = useState(false);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1023px)');
    const update = () => setCartIsModal(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const cartRef = useModalDialog<HTMLElement>(() => setCartOpen(false),
    { enabled: cartOpen && cartIsModal });
  const [favorites, setFavorites] = useState<string[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [viewTracked, setViewTracked] = useState(false);
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactCompany, setContactCompany] = useState('');
  const [contactSubject, setContactSubject] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [contactSubmitting, setContactSubmitting] = useState(false);
  const [contactSuccess, setContactSuccess] = useState<string | null>(null);
  const [contactError, setContactError] = useState<string | null>(null);

  useEffect(() => {
    // Données du rendu serveur : elles font foi, sans re-télécharger tout le
    // catalogue (cache serveur de 60 secondes ; commande revérifiée serveur).
    if (initialPayload && !previewToken) return undefined;
    let cancelled = false;
    if (!initialPayload) setLoading(true);
    // L'aperçu privé lit une révision grâce au jeton transmis dans le corps ; le site public garde sa lecture par adresse.
    const request = previewToken
      ? fetch('/api/public/ecommerce/preview', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: previewToken }) })
      : fetch(`/api/public/ecommerce/${slug}`, { cache: 'no-store' });
    request
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(previewToken ? previewUnavailable() : sf('catalog.shop_not_found'));
        }
        return response.json();
      })
      .then((data: SitePayload) => {
        if (cancelled) return;
        setPayload(data);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err?.message || sf('catalog.cannot_load_shop'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug, previewToken]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(`stockman-shop-favorites-${slug}`);
      if (stored) setFavorites(JSON.parse(stored));
    } catch {
      setFavorites([]);
    }
  }, [slug]);

  useEffect(() => {
    setCurrentPage(1);
  }, [category, query, maxPrice, inStockOnly]);

  const categories = useMemo(() => {
    const counts = categoryCounts(payload?.products || []);
    return Array.from(counts.keys()).sort((a, b) => a.localeCompare(b, activeLocale(), { sensitivity: 'base' }));
  }, [payload?.products]);
  const countsByCategory = useMemo(() => categoryCounts(payload?.products || []), [payload?.products]);

  const parsedMaxPrice = maxPrice.trim() === '' ? null : Number(maxPrice.replace(',', '.'));
  const filteredProducts = useMemo(() => filterCatalogProducts(payload?.products || [], {
    query,
    category: category === 'all' ? null : category,
    maxPrice: parsedMaxPrice !== null && Number.isFinite(parsedMaxPrice) && parsedMaxPrice >= 0 ? parsedMaxPrice : null,
    inStockOnly,
  }), [category, inStockOnly, parsedMaxPrice, payload?.products, query]);
  const hasActiveFilters = Boolean(query.trim() || category !== 'all' || maxPrice.trim() || inStockOnly);
  const clearFilters = () => { setQuery(''); setCategory('all'); setMaxPrice(''); setInStockOnly(false); };

  const serverMode = !previewToken && searchParams.get('preview') !== '1' && Boolean(payload?.catalog?.truncated);
  const serverPage = useServerCatalogPage({
    enabled: serverMode, slug, query,
    category: category === 'all' ? null : category,
    maxPrice: parsedMaxPrice !== null && Number.isFinite(parsedMaxPrice) && parsedMaxPrice >= 0 ? parsedMaxPrice : null,
    inStockOnly, sort: 'name', page: currentPage, perPage: PRODUCTS_PER_PAGE,
  });
  const resultCount = serverMode ? serverPage.total : filteredProducts.length;
  const totalPages = Math.max(1, Math.ceil(resultCount / PRODUCTS_PER_PAGE));
  const visibleProducts = serverMode ? serverPage.products
    : filteredProducts.slice((currentPage - 1) * PRODUCTS_PER_PAGE, currentPage * PRODUCTS_PER_PAGE);
  const cartLines = Object.values(cart);
  const cartTotal = cartLines.reduce((sum, line) => sum + line.product.selling_price * line.quantity, 0);
  const cartCount = cartLines.reduce((sum, line) => sum + line.quantity, 0);
  // Poids réel du panier : null si un produit n'est pas pesé (aucun poids inventé).
  const cartWeightKg = cartLines.length > 0 && cartLines.every((line) => (line.product.weight_kg ?? 0) > 0)
    ? Math.round(cartLines.reduce((sum, line) => sum + (line.product.weight_kg || 0) * line.quantity, 0) * 1000) / 1000
    : null;
  const currency = payload?.site.currency || 'XOF';
  const brandColor = payload?.site.brand_color || '#047857';
  const brandSoft = withAlpha(brandColor, 0.10);
  const brandSurface = withAlpha(brandColor, 0.14);
  const brandBorder = withAlpha(brandColor, 0.24);
  const brandOnColor = getBrandOnColor(brandColor);
  const brandTextColor = getBrandTextColor(brandColor);
  const privatePreview = Boolean(previewToken);
  const isPreview = privatePreview || searchParams.get('preview') === '1';
  // Fiche produit ouverte : elle a sa propre adresse sur le site public (partage, référencement).
  const productRoute = useProductRoute(slug, payload?.products, isPreview);
  const selectedProduct = productRoute.product;
  // Le panier du site public est gardé sur l'appareil ; celui d'un aperçu reste en mémoire.
  usePersistentCart(slug, payload?.products, !isPreview, cart, setCart);
  const previewExpiry = formatPreviewExpiry(payload?.preview?.expires_at);
  const denkma = useDenkmaDelivery(slug, Boolean(payload?.site.denkma_delivery), privatePreview, cartWeightKg);
  const boxtal = useBoxtalDelivery(slug, Boolean(payload?.site.boxtal_delivery), privatePreview, cartTotal, cartWeightKg);
  // Denkma et Boxtal peuvent coexister : le client choisit son mode de livraison. Le paiement
  // à la livraison est retiré quand personne ne peut encaisser à la réception : Denkma et
  // point relais Boxtal ; il reste possible à domicile si le commerçant l'a activé.
  const merchantAvailable = Boolean(payload?.site.merchant_delivery?.enabled);
  const [chosenProvider, setChosenProvider] = useState<'denkma' | 'boxtal' | 'merchant' | null>(null);
  const availableProviders = [
    ...(denkma.available ? ['denkma' as const] : []),
    ...(boxtal.available ? ['boxtal' as const] : []),
    ...(merchantAvailable ? ['merchant' as const] : []),
  ];
  const provider = chosenProvider && availableProviders.includes(chosenProvider) ? chosenProvider : availableProviders[0] || null;
  const [destination, setDestination] = useState<MerchantDestination>(EMPTY_DESTINATION);
  const [merchantOptionId, setMerchantOptionId] = useState<string | null>(null);
  const [promoCode, setPromoCode] = useState<string | null>(null);
  const externalFee = provider === 'denkma' ? (denkma.choice ? denkma.fee : 0) : provider === 'boxtal' ? (boxtal.selected ? boxtal.fee : 0) : 0;
  const quoteState = useCheckoutQuote({
    slug, preview: privatePreview,
    enabled: merchantAvailable || Boolean(payload?.site.promotions),
    items: cartLines.map((line) => ({ product_id: line.product.product_id, variant_id: line.product.variant_id || null, quantity: line.quantity })),
    destination,
    deliveryOptionId: provider === 'merchant' ? merchantOptionId : null,
    externalDeliveryFee: externalFee,
    promoCode, email: customerEmail, phone: customerPhone,
  });
  const quote = quoteState.quote;
  const merchantOption = quote?.delivery_option || quote?.shipping.options.find((option) => option.id === merchantOptionId) || null;
  // Aucun frais tant que le panier est vide ou qu'aucun mode n'est choisi.
  const deliveryFee = cartLines.length === 0 ? 0 : provider === 'merchant' ? (merchantOption ? merchantOption.fee : 0) : externalFee;
  const shippingDiscount = quote ? quote.shipping_discount_cents / 100 : 0;
  const amountDue = quote && (provider === 'merchant' || promoCode || quote.discounts.length > 0) ? quote.amount_due : cartTotal + deliveryFee;
  // Paiement : choix du client avant la commande, puis page de paiement de la commande passée.
  const paymentOptions = paymentOptionsFor(payload?.site.payment, provider === 'denkma' || (provider === 'boxtal' && boxtal.selected?.mode === 'relay'));
  const [chosenPayment, setChosenPayment] = useState<string | null>(null);
  const paymentMethod = offeredPaymentMethod(paymentOptions, chosenPayment);
  // ?preview=1 marque la visite du commerçant (statistiques exclues) : la boutique reste
  // réelle, la commande et le paiement fonctionnent. Seul l'aperçu privé désactive.
  const placedOrder = usePlacedOrder(slug, !privatePreview);
  const placed = placedOrder.placed;
  const paymentExpected = Boolean(placed && (placedOrder.stripeReturn || (placed.status !== 'paid' && !['on_delivery', 'other'].includes(placed.method))));
  useEffect(() => {
    // Le client revient de l'application de son opérateur ou de la page Stripe : la page de
    // paiement se rouvre, y compris si Stripe a déjà confirmé le paiement.
    // Même chose pour le lien de suivi Denkma reçu par e-mail ou WhatsApp.
    if (paymentExpected || placedOrder.trackingLinkOpened) setCartOpen(true);
  }, [paymentExpected, placedOrder.trackingLinkOpened]);
  const siteMark = (payload?.site.name || 'SM')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((chunk) => chunk.charAt(0).toUpperCase())
    .join('');
  // Collections et politiques : vraies pages liées depuis la navigation et le pied de page,
  // sauf dans l'aperçu où elles peuvent ne pas être encore publiques.
  const collections = collectionLinks(pathname, slug, payload, isPreview);
  const policies = policyLinks(pathname, slug, payload, isPreview);
  const whatsappLink = payload?.site.whatsapp_phone
    ? `https://wa.me/${payload.site.whatsapp_phone.replace(/[^\d]/g, '')}`
    : null;

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  // La visite est comptée par StorefrontMarketing (consentement et UTM).
  void viewTracked; void setViewTracked;
  useEffect(() => {
    if (selectedProduct && !isPreview) {
      trackCommerce(slug, { type: 'product_view', productId: selectedProduct.product_id, value: selectedProduct.selling_price, quantity: 1 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProduct?.product_id, isPreview, slug]);

  // Compte client connecté : coordonnées préremplies et favoris du compte repris.
  useEffect(() => {
    const apply = () => {
      const customer = cachedCustomer(slug);
      if (!customer) return;
      const address = customer.addresses.find((item) => item.is_default) || customer.addresses[0];
      setCustomerName((current) => current || customer.name || address?.name || '');
      setCustomerPhone((current) => current || customer.phone || address?.phone || '');
      setCustomerEmail((current) => current || customer.email || '');
      setCustomerAddress((current) => current
        || [address?.street, address?.postal_code, address?.city].filter(Boolean).join(', '));
      if (customer.favorites.length) {
        setFavorites((current) => Array.from(new Set([...current, ...customer.favorites])));
      }
    };
    apply();
    window.addEventListener('stockman-customer', apply);
    return () => window.removeEventListener('stockman-customer', apply);
  }, [slug]);

  const persistFavorites = (next: string[]) => {
    setFavorites(next);
    try {
      window.localStorage.setItem(`stockman-shop-favorites-${slug}`, JSON.stringify(next));
    } catch {
      return;
    }
  };

  const toggleFavorite = (productId: string) => {
    const nextFavorite = !favorites.includes(productId);
    persistFavorites(nextFavorite
      ? [...favorites, productId]
      : favorites.filter((id) => id !== productId));
    // Connecté à son compte client : le favori suit le client, pas seulement l'appareil.
    if (!isPreview) syncFavoriteToAccount(slug, productId, nextFavorite);
  };

  const addToCart = (product: PublicProduct, variant?: StorefrontVariant | null) => {
    const lineProduct = variant ? withVariant(product, variant) : product;
    if (hasVariants(product) && !lineProduct.variant_id) return false;
    if (!lineProduct.available || lineProduct.quantity <= 0) return false;
    const key = cartKey(lineProduct);
    setCart((current) => {
      const previous = current[key]?.quantity || 0;
      const nextQuantity = Math.min(previous + 1, Math.max(0, lineProduct.quantity));
      return {
        ...current,
        [key]: { key, product: lineProduct, quantity: nextQuantity },
      };
    });
    if (!isPreview) {
      trackCommerce(slug, { type: 'add_to_cart', productId: product.product_id,
        variantId: lineProduct.variant_id || null, quantity: 1, value: lineProduct.selling_price });
    }
    return true;
  };

  const updateQuantity = (key: string, quantity: number) => {
    setCart((current) => {
      const line = current[key];
      if (!line) return current;
      if (quantity <= 0) {
        const next = { ...current };
        delete next[key];
        return next;
      }
      return {
        ...current,
        [key]: { ...line, quantity: Math.min(quantity, Math.max(0, line.product.quantity)) },
      };
    });
  };

  const submitOrder = async () => {
    // Chaque tentative repart propre : une erreur d'un essai précédent ne doit
    // jamais rester affichée sous le message de réussite de la commande envoyée.
    setError(null);
    setOrderSuccess(null);
    if (privatePreview) {
      setError(previewOrderDisabled());
      return;
    }
    if (cartLines.length === 0) {
      setError(sf('checkout.add_product_first'));
      return;
    }
    if (!customerName.trim()) {
      setError(sf('checkout.enter_full_name'));
      return;
    }
    if (!customerPhone.trim() && !customerEmail.trim() && provider !== 'boxtal') {
      setError(sf('checkout.enter_phone_or_email'));
      return;
    }
    if (payload?.site.terms_published && !termsAccepted) {
      setError(sf('checkout.read_accept_terms'));
      return;
    }
    if (provider === 'denkma' && (!denkma.choice || !customerPhone.trim())) {
      setError(denkma.choice ? sf('checkout.enter_phone_for_courier') : sf('checkout.choose_denkma_location'));
      return;
    }
    if (provider === 'merchant' && !merchantOption) {
      setError(sf('checkout.choose_delivery_for_destination'));
      return;
    }
    if (provider === 'merchant' && merchantOption && merchantOption.kind !== 'pickup' && !destination.address.trim() && !customerAddress.trim()) {
      setError(sf('checkout.enter_full_delivery_address'));
      return;
    }
    const boxtalChoice = provider === 'boxtal' ? boxtal.payload() : null;
    if (provider === 'boxtal' && !boxtalChoice) {
      setError(boxtal.selected?.mode === 'relay' && !boxtal.parcelPoint && boxtal.addressMissing.length === 0
        ? sf('checkout.choose_boxtal_pickup')
        : sf('checkout.complete_boxtal_address'));
      return;
    }
    setSubmitting(true);
    trackCommerce(slug, { type: 'checkout_started', quantity: cartCount, value: cartTotal });
    try {
      const body = {
        ...orderAttribution(slug),
        customer_name: customerName.trim(),
        customer_phone: customerPhone.trim() || null,
        customer_email: customerEmail.trim() || null,
        customer_address: customerAddress.trim() || (boxtalChoice ? [boxtalChoice.address.number, boxtalChoice.address.street, boxtalChoice.address.postal_code, boxtalChoice.address.city, boxtalChoice.address.country].filter(Boolean).join(' ') : null),
        billing_name: billingCompany.trim() || null,
        customer_company: billingCompany.trim() || null,
        billing_address: billingAddress.trim() || null,
        customer_legal_id: billingLegalId.trim() || null,
        notes: notes.trim() || null,
        terms_accepted: termsAccepted,
        whatsapp_tracking_consent: provider === 'denkma' && whatsappTrackingConsent,
        items: cartLines.map((line) => ({ product_id: line.product.product_id, variant_id: line.product.variant_id || null, quantity: line.quantity })),
        ...(provider === 'denkma' && denkma.choice ? { delivery: { provider: 'denkma', destination_session_id: denkma.choice.sessionId } } : boxtalChoice ? { delivery: boxtalChoice } : provider === 'merchant' && merchantOptionId ? { delivery: { provider: 'merchant', option_id: merchantOptionId, destination: { ...destination, address: destination.address || customerAddress } } } : {}),
        ...(promoCode ? { promo_code: promoCode } : {}),
        ...(paymentMethod ? { payment_method: paymentMethod } : {}),
      };
      const attempt = checkoutKeyFor(checkoutKey.current, checkoutFingerprint(body));
      checkoutKey.current = attempt.state;
      const accountToken = customerToken(slug);
      const response = await fetch(`/api/public/ecommerce/${slug}/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json', 'X-Idempotency-Key': attempt.key,
          // Commande rattachée au compte client connecté (historique, achat vérifié).
          ...(accountToken ? { Authorization: `Bearer ${accountToken}` } : {}),
        },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.detail || sf('checkout.cannot_send_order'));
      }
      checkoutKey.current = null;
      trackCommerce(slug, { type: 'purchase', orderId: data.order_id, quantity: cartCount,
        value: typeof data.amount_due === 'number' ? data.amount_due : data.total_amount });
      if (paymentOptions && data.payment_token) {
        placedOrder.place({
          orderId: data.order_id,
          orderNumber: data.order_number,
          token: data.payment_token,
          amountDue: typeof data.amount_due === 'number' ? data.amount_due : data.total_amount,
          currency: payload?.site.currency || 'XOF',
          method: data.payment?.method || 'other',
          status: 'awaiting',
          orderStatus: data.status || 'pending',
          cartItems: cartLines.map((line) => ({ key: line.key, product: line.product, quantity: line.quantity })),
        });
        if ((data.payment?.method || paymentMethod) === 'stripe') {
          void placedOrder.startStripeCheckout({ orderId: data.order_id, token: data.payment_token });
        }
      } else if (boxtalChoice) {
        const amountDue = typeof data.amount_due === 'number' ? data.amount_due : data.total_amount;
        setOrderSuccess(boxtalOrderSuccessMessage(data.order_number, paymentMethod, typeof amountDue === 'number' ? formatAmount(amountDue, currency) : null));
      } else {
        setOrderSuccess(sf('checkout.order_sent_simple', { reference: data.order_number }));
      }
      setCart({});
      setCustomerName('');
      setCustomerPhone('');
      setCustomerEmail('');
      setCustomerAddress('');
      setNotes('');
      denkma.reset();
      boxtal.reset();
      setPromoCode(null);
      setMerchantOptionId(null);
    } catch (err: any) {
      setError(err?.message || sf('checkout.cannot_send_order'));
    } finally {
      setSubmitting(false);
    }
  };

  const submitContactRequest = async () => {
    if (privatePreview) {
      setContactError(previewContactDisabled());
      return;
    }
    if (!contactName.trim() || !contactEmail.trim() || !contactSubject.trim() || !contactMessage.trim()) return;
    setContactSubmitting(true);
    setContactSuccess(null);
    setContactError(null);
    try {
      const response = await fetch(`/api/public/ecommerce/${slug}/contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: contactName.trim(),
          customer_phone: contactPhone.trim() || null,
          customer_email: contactEmail.trim() || null,
          company_name: contactCompany.trim() || null,
          subject: contactSubject.trim(),
          message: contactMessage.trim(),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.detail || sf('checkout.cannot_send_request'));
      }
      setContactSuccess(sf('checkout.message_sent'));
      setContactName('');
      setContactPhone('');
      setContactEmail('');
      setContactCompany('');
      setContactSubject('');
      setContactMessage('');
    } catch (err: any) {
      setContactError(err?.message || sf('checkout.cannot_send_request'));
    } finally {
      setContactSubmitting(false);
    }
  };

  const cartPanel = (
    <aside ref={cartRef} tabIndex={-1} role={cartOpen && cartIsModal ? 'dialog' : undefined} aria-modal={cartOpen && cartIsModal ? true : undefined} aria-label={sf('cart.your_cart')} className={`${cartOpen ? 'fixed inset-y-0 right-0 z-50 block w-full max-w-md overflow-y-auto' : 'hidden'} border-l border-slate-200 bg-white p-5 shadow-2xl lg:sticky lg:top-24 lg:z-auto lg:block lg:h-fit lg:w-auto lg:max-w-none lg:overflow-visible lg:rounded-2xl lg:border lg:shadow-sm`}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.2em] text-slate-600">{sf('cart.cart')}</p>
          <h2 className="text-xl font-black">{sf('cart.your_order')}</h2>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-black text-slate-600">{sf('common.items_count', { count: cartCount })}</span>
          <button type="button" onClick={() => setCartOpen(false)} className="rounded-full border border-slate-200 p-2 text-slate-500 lg:hidden" aria-label={sf('cart.close_cart')}>
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="space-y-3">
        {cartLines.length === 0 ? (
          <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">{sf('cart.add_products_to_order')}</p>
        ) : (
          cartLines.map((line) => (
            <div key={line.key} className="rounded-xl border border-slate-200 p-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-black">{line.product.name}</p>
                  {line.product.variant_name && <p className="text-sm text-slate-600">{line.product.variant_name}</p>}
                  <p className="text-sm text-slate-600">{formatAmount(line.product.selling_price, currency)}</p>
                </div>
                <button type="button" onClick={() => updateQuantity(line.key, 0)} className="rounded-lg p-2 text-slate-600 hover:bg-rose-50 hover:text-rose-600" aria-label={sf('cart.remove_named_short', { name: line.product.name })}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-3 flex items-center justify-between">
                <div className="inline-flex items-center rounded-xl border border-slate-200">
                  <button type="button" onClick={() => updateQuantity(line.key, line.quantity - 1)} className="p-2" aria-label={sf('cart.decrease_named', { name: line.product.name })}>
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="min-w-10 px-2 text-center text-sm font-black" aria-live="polite">{line.quantity}</span>
                  <button type="button" onClick={() => updateQuantity(line.key, line.quantity + 1)} disabled={line.quantity >= line.product.quantity} className="p-2 disabled:opacity-40" aria-label={sf('cart.increase_named', { name: line.product.name })}>
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
                <p className="font-black">{formatAmount(line.product.selling_price * line.quantity, currency)}</p>
              </div>
            </div>
          ))
        )}
      </div>

      {cartLines.length > 0 && (
        <button type="button" onClick={() => setCart({})} className="mt-4 text-sm font-bold text-slate-500 underline underline-offset-4">{sf('cart.clear')}</button>
      )}
      {cartLines.length > 0 && quote && quote.discounts.length > 0 && (
        <div className="mt-5 space-y-1">
          <QuoteDiscountLines variant="basic" quote={quote} format={(amount) => formatAmount(amount, currency)} />
        </div>
      )}
      {cartLines.length > 0 && provider && <p className="mt-2 flex items-center justify-between text-sm font-semibold text-slate-600"><span>{provider === 'boxtal' ? sf('checkout.boxtal_delivery') : provider === 'merchant' ? (merchantOption?.name || sf('common.delivery')) : sf('layout.denkma_delivery')}</span><span>{deliveryFee - shippingDiscount <= 0 ? sf('common.free_delivery') : formatAmount(deliveryFee - shippingDiscount, currency)}</span></p>}
      {cartLines.length > 0 && (
        <div className="my-5 flex items-center justify-between border-t border-slate-200 pt-4">
          <span className="text-sm font-bold text-slate-600">{sf('common.total')}</span>
          <span className="text-2xl font-black">{formatAmount(amountDue, currency)}</span>
        </div>
      )}

      {orderSuccess && (
        <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">
          {orderSuccess}
        </div>
      )}
      {placed && (
        <div className="mb-4"><OrderPaymentPanel state={placedOrder} options={paymentOptions} variant="basic" format={formatAmount} preview={privatePreview} onRestoreCart={(items) => { setCart((current) => { const next = { ...current }; for (const item of items) { const product = item.product as PublicProduct; if (!product?.product_id) continue; const quantity = Math.min((next[item.key]?.quantity || 0) + item.quantity, Math.max(0, product.quantity)); if (quantity > 0) next[item.key] = { key: item.key, product, quantity }; } return next; }); setOrderSuccess(null); }} /></div>
      )}
      {error && payload && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-700">
          {error}
        </div>
      )}

      <div className="space-y-3">
        <input value={customerName} onChange={(event) => setCustomerName(event.target.value)} placeholder={provider === 'boxtal' ? sf('checkout.first_last_name') : sf('checkout.full_name')} autoComplete="name" className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none focus:border-emerald-500" />
        <input value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} placeholder={provider === 'denkma' ? sf('checkout.phone_required_courier') : provider === 'boxtal' ? sf('checkout.phone_required_delivery') : sf('common.phone')} type="tel" autoComplete="tel" className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none focus:border-emerald-500" />
        <input value={customerEmail} onChange={(event) => setCustomerEmail(event.target.value)} placeholder={provider === 'boxtal' ? sf('checkout.email_required_tracking') : sf('common.email')} type="email" autoComplete="email" className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none focus:border-emerald-500" />
        {cartLines.length > 0 && payload?.site.promotions && (
          <PromoCodeField
            variant="basic"
            appliedCode={promoCode}
            onApply={setPromoCode}
            error={promoCode ? quoteState.error : null}
            automaticTitles={(payload.site.promotions.automatic || []).map((promo) => promo.title)}
          />
        )}
        {cartLines.length > 0 && (denkma.available || denkma.loading || boxtal.available || boxtal.loading || merchantAvailable ? (
          <div className="space-y-3">
            {availableProviders.length > 1 && (
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={sf('checkout.delivery_method')}>
                {availableProviders.map((value) => (
                  <button key={value} type="button" role="radio" aria-checked={provider === value} onClick={() => setChosenProvider(value)} className={`min-h-11 rounded-xl border px-4 text-sm font-black ${provider === value ? 'border-emerald-500 ring-1 ring-emerald-500 text-slate-950' : 'border-slate-200 text-slate-600'}`}>{value === 'denkma' ? sf('layout.denkma_delivery') : value === 'boxtal' ? sf('checkout.boxtal_delivery') : sf('checkout.shop_delivery')}</button>
                ))}
              </div>
            )}
            {provider === 'boxtal' ? (
              <BoxtalDeliveryPicker delivery={boxtal} variant="basic" format={(amount) => formatAmount(amount, currency)} itemsTotal={cartTotal} contact={{ name: customerName, phone: customerPhone, email: customerEmail }} />
            ) : provider === 'merchant' ? (
              <MerchantDeliveryPicker
                variant="basic"
                destination={destination}
                onDestination={setDestination}
                options={quote?.shipping.options || []}
                selectedId={merchantOptionId}
                onSelect={setMerchantOptionId}
                loading={quoteState.loading}
                format={(amount) => formatAmount(amount, currency)}
              />
            ) : (
              <DenkmaDeliveryPicker delivery={denkma} variant="basic" format={(amount) => formatAmount(amount, currency)} />
            )}
            {provider === 'merchant' && quoteState.error && !promoCode && (
              <p role="alert" className="text-sm font-semibold text-rose-700">{quoteState.error}</p>
            )}
          </div>
        ) : <textarea value={customerAddress} onChange={(event) => setCustomerAddress(event.target.value)} placeholder={sf('checkout.delivery_address')} rows={3} className="w-full resize-none rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none focus:border-emerald-500" />)}
        <details>
          <summary className="cursor-pointer text-sm font-bold text-slate-700">{sf('checkout.invoice_for_company')}</summary>
          <div className="mt-2 space-y-2">
            <input value={billingCompany} onChange={(event) => setBillingCompany(event.target.value)} placeholder={sf('checkout.company_name')} autoComplete="organization" className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none focus:border-emerald-500" />
            <textarea value={billingAddress} onChange={(event) => setBillingAddress(event.target.value)} placeholder={sf('checkout.billing_address')} rows={2} className="w-full resize-none rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none focus:border-emerald-500" />
            <input value={billingLegalId} onChange={(event) => setBillingLegalId(event.target.value)} placeholder={sf('checkout.legal_id')} className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none focus:border-emerald-500" />
          </div>
        </details>
        <textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder={sf('checkout.note_for_shop')} rows={3} className="w-full resize-none rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none focus:border-emerald-500" />
        <AbandonedConsent slug={slug} enabled={Boolean(payload?.site.marketing?.abandoned_capture) && !isPreview}
          items={cartLines.map((line) => ({ product_id: line.product.product_id, variant_id: line.product.variant_id || null, quantity: line.quantity }))}
          name={customerName} email={customerEmail} phone={customerPhone} />
      </div>

      {paymentOptions && cartLines.length > 0 && (
        <div className="mt-4"><PaymentChoice options={paymentOptions} value={paymentMethod} onChange={setChosenPayment} variant="basic" /></div>
      )}

      {payload?.site.payment_instructions && (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
          <p className="font-black">{paymentOptions ? sf('checkout.payment_info') : sf('common.payment')}</p>
          <p className="mt-1 whitespace-pre-line">{payload.site.payment_instructions}</p>
        </div>
      )}

      {payload?.site.delivery_info && (
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-700">
          <p className="font-black text-slate-950">{sf('common.delivery')}</p>
          <p className="mt-1 whitespace-pre-line">{payload.site.delivery_info}</p>
        </div>
      )}

      {provider === 'denkma' && cartLines.length > 0 && (
        <label className="mt-4 flex items-start gap-3 text-sm leading-6 text-slate-700">
          <input type="checkbox" checked={whatsappTrackingConsent} onChange={(event) => setWhatsappTrackingConsent(event.target.checked)} className="mt-1 h-4 w-4 shrink-0" />
          <span>{sf('checkout.whatsapp_consent')}</span>
        </label>
      )}
      {payload?.site.terms_published && cartLines.length > 0 && (
        <label className="mt-4 flex items-start gap-3 text-sm leading-6 text-slate-700">
          <input type="checkbox" required checked={termsAccepted} onChange={(event) => setTermsAccepted(event.target.checked)} className="mt-1 h-4 w-4 shrink-0" />
          <span>{sf('checkout.accept_terms')}</span>
        </label>
      )}
      <button
        type="button"
        onClick={submitOrder}
        disabled={privatePreview || submitting || !customerName.trim() || cartLines.length === 0}
        className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl px-5 py-4 text-sm font-black transition disabled:bg-slate-300 disabled:text-slate-500"
        style={{ backgroundColor: privatePreview || submitting || !customerName.trim() || cartLines.length === 0 ? undefined : brandColor, color: privatePreview || submitting || !customerName.trim() || cartLines.length === 0 ? undefined : brandOnColor }}
      >
        <Send className="h-4 w-4" />
        {privatePreview ? sf('checkout.orders_disabled_preview') : submitting ? sf('checkout.sending') : paymentMethod && paymentMethod !== 'on_delivery' ? sf('checkout.order_and_pay') : sf('checkout.send_order')}
      </button>
    </aside>
  );

  if (loading && !payload) {
    return (
      <main lang={language} dir={isRtlLanguage(language) ? 'rtl' : 'ltr'} className="min-h-screen bg-[#f7f8f4] text-slate-950">
        <div className="mx-auto flex min-h-screen max-w-6xl items-center justify-center px-4">
          <div className="rounded-2xl border border-slate-200 bg-white px-6 py-5 text-sm font-semibold text-slate-600 shadow-sm">
            {sf('catalog.loading_shop')}
          </div>
        </div>
      </main>
    );
  }

  if (error && !payload) {
    return (
      <main lang={language} dir={isRtlLanguage(language) ? 'rtl' : 'ltr'} className="min-h-screen bg-[#f7f8f4] text-slate-950">
        <div className="mx-auto flex min-h-screen max-w-6xl items-center justify-center px-4">
          <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
            <ShoppingBag className="mx-auto mb-3 h-10 w-10 text-rose-500" />
            <h1 className="text-xl font-black">{sf('catalog.shop_unavailable')}</h1>
            <p className="mt-2 text-sm text-slate-600">{error}</p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <CustomerAccountProvider slug={slug} settings={payload?.site.customer_accounts}
      preview={isPreview} products={payload?.products || []} currency={currency}
      onOpenProduct={(product) => productRoute.open(product)}>
    <main id="basic-main" lang={language} dir={isRtlLanguage(language) ? 'rtl' : 'ltr'} className="stockman-basic min-h-screen bg-[#f8f8f5] text-slate-950">
      <a href="#basic-main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-bold">{sf('catalog.go_to_content')}</a>
      <StorefrontMarketing payload={payload as any} preview={isPreview} />
      {privatePreview && (
        <div role="status" className="border-b border-amber-300 bg-amber-50 px-4 py-3 text-center text-sm font-semibold leading-6 text-amber-950">
          {previewExpiry ? sf('catalog.preview_private_until', { date: previewExpiry }) : sf('catalog.preview_private')}
          {payload?.preview?.site_enabled === false ? sf('catalog.public_site_currently_disabled') : ''}
        </div>
      )}
      <header className="sticky top-0 z-30 border-b bg-white/95 backdrop-blur" style={{ borderColor: brandBorder }}>
        <div className="mx-auto flex h-20 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <button type="button" onClick={() => setMenuOpen(true)} className="rounded-full border border-slate-200 p-3 text-slate-950 lg:hidden" aria-label={sf('layout.open_menu')} aria-expanded={menuOpen}>
            <Menu className="h-6 w-6" />
          </button>
          <div className="min-w-0 flex flex-1 items-center gap-3 px-4 lg:px-0">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl text-sm font-black shadow-sm" style={{ backgroundColor: brandColor, color: brandOnColor }}>
              {payload?.site.logo_url ? (
                <img src={payload.site.logo_url} alt={payload.site.name} className="h-full w-full object-cover" />
              ) : (
                siteMark || 'SM'
              )}
            </div>
            <div className="min-w-0">
              <p className="truncate text-xl font-black tracking-tight text-slate-950">{payload?.site.name}</p>
              <nav aria-label={sf('layout.collections')} className="mt-1 hidden flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-slate-500 lg:flex">
                <a href="#contact" className="transition hover:text-slate-950">{sf('catalog.contact_us')}</a>
                {collections.slice(0, 6).map((link) => (
                  <a key={link.href} href={link.href} className="transition hover:text-slate-950">{link.label}</a>
                ))}
                {whatsappLink ? <a href={whatsappLink} target="_blank" rel="noreferrer" style={{ color: brandTextColor }}>WhatsApp</a> : null}
              </nav>
            </div>
            {whatsappLink && (
              <div className="mt-1 flex items-center gap-3 text-xs font-medium text-slate-500 lg:hidden">
                <a href={whatsappLink} target="_blank" rel="noreferrer" style={{ color: brandTextColor }}>WhatsApp</a>
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <AccountButton className="relative inline-flex h-12 w-12 items-center justify-center rounded-full border border-slate-200 text-slate-950" />
            <button type="button" onClick={() => setCartOpen(true)} className="relative rounded-full border border-slate-200 p-3 text-slate-950" aria-label={sf('layout.open_cart')}>
              <ShoppingBag className="h-6 w-6" />
              {cartCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-black" style={{ backgroundColor: brandColor, color: brandOnColor }}>
                  {cartCount}
                </span>
              )}
            </button>
            <button type="button" onClick={() => setMenuOpen(true)} className="hidden rounded-full border border-slate-200 p-3 text-slate-950 lg:inline-flex" aria-label={sf('layout.open_menu')} aria-expanded={menuOpen}>
              <Menu className="h-6 w-6" />
            </button>
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr] lg:items-end">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.24em]" style={{ color: brandTextColor }}>{sf('catalog.official_shop')}</p>
            <h1 className="mt-3 text-3xl font-black tracking-tight text-slate-950 sm:text-5xl">
              {payload?.site.hero_title || payload?.site.name}
            </h1>
            {payload?.site.welcome_message && <p className="mt-4 max-w-3xl text-base leading-7 text-slate-600">{payload.site.welcome_message}</p>}
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <a href="#contact" className="inline-flex items-center justify-center rounded-xl px-5 py-3 text-sm font-black shadow-sm" style={{ backgroundColor: brandColor, color: brandOnColor, boxShadow: `0 10px 24px ${withAlpha(brandColor, 0.22)}` }}>
                {sf('catalog.contact_us')}
              </a>
              {whatsappLink ? (
                <a href={whatsappLink} target="_blank" rel="noreferrer" className="inline-flex items-center justify-center rounded-xl border bg-white px-5 py-3 text-sm font-black text-slate-900 shadow-sm" style={{ borderColor: brandBorder }}>
                  WhatsApp
                </a>
              ) : null}
            </div>
          </div>
          <div className="rounded-2xl border bg-white p-4 shadow-sm" style={{ borderColor: brandBorder, boxShadow: `0 18px 40px ${withAlpha(brandColor, 0.08)}` }}>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-xs font-bold uppercase text-slate-600">{sf('catalog.catalog')}</p>
                <p className="mt-1 text-xl font-black">{sf('common.products_count', { count: payload?.products.length || 0 })}</p>
              </div>
              <div>
                <p className="text-xs font-bold uppercase text-slate-600">{sf('cart.cart')}</p>
                <p className="mt-1 text-xl font-black">{sf('common.items_count', { count: cartCount })}</p>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-8 grid gap-3 lg:grid-cols-[1fr_auto_auto]">
          <label className="flex h-14 items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 shadow-sm">
            <Search className="h-5 w-5 text-slate-600" aria-hidden="true" />
            <span className="sr-only">{sf('common.search_product')}</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={sf('common.search_product')}
              className="min-w-0 flex-1 bg-transparent text-base font-medium outline-none placeholder:text-slate-500"
            />
          </label>
          <button type="button" className="hidden h-14 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 text-sm font-black text-slate-700 shadow-sm lg:flex">
            <Grid2X2 className="h-5 w-5" />
            {sf('catalog.grid')}
          </button>
          {categories.length > 0 ? (
            <label className="flex h-14 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 text-sm font-black text-slate-700 shadow-sm">
              <SlidersHorizontal className="h-5 w-5" />
              <select
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                aria-label={sf('catalog.filter_by_category')}
                className="bg-transparent font-black outline-none"
              >
                <option value="all">{sf('catalog.all_categories', { count: payload?.catalog?.total ?? payload?.products.length ?? 0 })}</option>
                {(serverMode && serverPage.categories.length > 0
                  ? serverPage.categories.map((item) => [item.name, item.count] as const)
                  : categories.map((value) => [value, countsByCategory.get(value) || 0] as const)
                ).map(([value, count]) => (
                  <option key={value} value={value}>{value} ({count})</option>
                ))}
              </select>
            </label>
          ) : (
            <button type="button" className="flex h-14 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 text-sm font-black text-slate-700 shadow-sm">
              <SlidersHorizontal className="h-5 w-5" />
              {sf('catalog.filters')}
            </button>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="inline-flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 shadow-sm">
            {sf('catalog.max_price_short')}
            <input
              type="number"
              inputMode="decimal"
              min="0"
              value={maxPrice}
              onChange={(event) => setMaxPrice(event.target.value)}
              placeholder={sf('catalog.no_limit')}
              aria-label={sf('catalog.max_price')}
              className="w-24 bg-transparent font-medium outline-none placeholder:text-slate-500"
            />
            <span className="text-xs text-slate-600">{currency}</span>
          </label>
          <button
            type="button"
            aria-pressed={inStockOnly}
            onClick={() => setInStockOnly((value) => !value)}
            className={`inline-flex h-11 items-center rounded-xl border px-4 text-sm font-black shadow-sm ${inStockOnly ? 'text-white' : 'border-slate-200 bg-white text-slate-700'}`}
            style={inStockOnly ? { borderColor: brandColor, backgroundColor: brandColor, color: brandOnColor } : undefined}
          >
            {sf('catalog.in_stock_only')}
          </button>
          {hasActiveFilters && (
            <button type="button" onClick={clearFilters} className="inline-flex h-11 items-center px-2 text-sm font-black text-slate-700 underline underline-offset-4">
              {sf('catalog.clear_all')}
            </button>
          )}
        </div>
      </section>

      <div className="mx-auto grid max-w-7xl gap-8 px-4 pb-12 sm:px-6 lg:grid-cols-[1fr_380px] lg:px-8">
        <section>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-bold text-slate-500">
              {serverMode && serverPage.loading ? sf('sections.searching') : sf('catalog.products_shown', { count: resultCount })}
              {category !== 'all' ? sf('catalog.in_category', { category }) : ''}
            </p>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-600">{sf('catalog.fifty_per_page')}</p>
          </div>
          {payload?.catalog?.truncated && (
            <p role="note" className="mb-4 rounded-xl border border-slate-200 bg-white p-3 text-sm font-medium text-slate-700">
              {sf('catalog.very_large_catalog', { count: payload.catalog.total })}
            </p>
          )}
          {resultCount === 0 && !serverPage.loading ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-600">
              {sf('catalog.no_product_search')}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-x-4 gap-y-7 md:grid-cols-3 xl:grid-cols-4">
                {visibleProducts.map((product) => {
                  const isFavorite = favorites.includes(product.product_id);
                  return (
                    <article
                      key={product.product_id}
                      className="group rounded-2xl border border-slate-200 bg-white p-2 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
                    >
                      <div className="relative aspect-square overflow-hidden rounded-xl bg-slate-100">
                        <button type="button" onClick={() => productRoute.open(product)} aria-label={sf('sections.see_named', { name: product.name })} className="block h-full w-full">
                        {product.image ? (
                          <img src={product.image} srcSet={product.image_srcset || undefined} sizes="(min-width: 1280px) 25vw, (min-width: 768px) 33vw, 50vw" alt="" loading="lazy" decoding="async" className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />
                        ) : (
                          <span className="flex h-full items-center justify-center text-slate-600" aria-hidden="true">
                            <ShoppingBag className="h-9 w-9" />
                          </span>
                        )}
                        </button>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            toggleFavorite(product.product_id);
                          }}
                          className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-slate-900 shadow-sm"
                          style={isFavorite ? { backgroundColor: brandSoft, border: `1px solid ${brandBorder}` } : undefined}
                          aria-pressed={isFavorite} aria-label={isFavorite ? sf('product.remove_favorite') : sf('product.add_favorite')}
                        >
                          <Heart className={`h-5 w-5 ${isFavorite ? 'fill-rose-500 text-rose-500' : ''}`} />
                        </button>
                      </div>
                      <div className="space-y-3 px-1 pb-2 pt-3">
                        <div>
                          <h2 className="min-h-11 text-sm font-black tracking-tight text-slate-950 sm:text-base"><button type="button" onClick={() => productRoute.open(product)} className="line-clamp-2 text-left">{product.name}</button></h2>
                          {product.category && <p className="mt-1 text-xs font-bold uppercase text-slate-600">{product.category}</p>}
                          <RatingSummary product={product} />
                        </div>
                        <div>
                          <div className="text-base font-black text-slate-950 sm:text-lg">{(() => { const range = priceRange(product); return range && range.max > range.min ? sf('common.from_price', { price: formatAmount(range.min, currency) }) : formatAmount(product.selling_price, currency); })()}{product.compare_at_price != null && product.compare_at_price > product.selling_price && <span className="ml-2 text-sm font-semibold text-slate-600 line-through">{formatAmount(product.compare_at_price, currency)}</span>}</div>
                          <div className={`mt-1 text-xs font-semibold ${product.available ? 'text-slate-500' : 'text-rose-600'}`}>
                            {product.quantity <= 0 ? sf('catalog.out_of_stock_short') : payload?.site.show_stock_quantity === false ? sf('common.available') : sf('policies.available_quantity', { quantity: product.quantity, unit: product.unit || '' })}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            if (hasVariants(product)) productRoute.open(product);
                            else { addToCart(product); setCartOpen(true); }
                          }}
                          disabled={!product.available}
                          className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border px-3 text-sm font-black transition disabled:bg-slate-200 disabled:text-slate-600"
                          style={product.available ? { backgroundColor: brandColor, borderColor: brandColor, color: brandOnColor, boxShadow: `0 10px 24px ${withAlpha(brandColor, 0.22)}` } : undefined}
                          aria-label={hasVariants(product) ? sf('product.choose_variant', { name: product.name }) : sf('catalog.add_named_short', { name: product.name })}
                        >
                          <ShoppingBag className="h-4 w-4" />
                          {hasVariants(product) ? sf('product.choose') : sf('common.add')}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>

              {totalPages > 1 && (
                <div className="mt-8 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                    disabled={currentPage === 1}
                    className="rounded-xl border bg-white px-4 py-3 text-sm font-black text-slate-700 shadow-sm disabled:opacity-40"
                    style={currentPage > 1 ? { borderColor: brandBorder } : undefined}
                  >
                    {sf('common.previous')}
                  </button>
                  <span className="rounded-xl border bg-white px-4 py-3 text-sm font-black text-slate-500 shadow-sm" style={{ borderColor: brandBorder }}>
                    {sf('common.page_of', { page: currentPage, pages: totalPages })}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                    disabled={currentPage === totalPages}
                    className="rounded-xl border bg-white px-4 py-3 text-sm font-black text-slate-700 shadow-sm disabled:opacity-40"
                    style={currentPage < totalPages ? { borderColor: brandBorder } : undefined}
                  >
                    {sf('common.next')}
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        {cartOpen && <button type="button" className="fixed inset-0 z-40 bg-slate-950/40 lg:hidden" onClick={() => setCartOpen(false)} aria-label={sf('cart.close_cart')} />}
        {cartPanel}
      </div>

      <section id="contact" className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
        <div className="rounded-[28px] border bg-white p-6 shadow-sm sm:p-8" style={{ borderColor: brandBorder, boxShadow: `0 18px 40px ${withAlpha(brandColor, 0.08)}` }}>
          <div className="mb-8 grid gap-8 lg:grid-cols-[1.2fr_0.8fr]">
            <div>
              <p className="text-xs font-black uppercase tracking-[0.24em]" style={{ color: brandTextColor }}>{sf('catalog.contact')}</p>
              <h2 className="mt-3 text-3xl font-black tracking-tight text-slate-950">{sf('catalog.contact_us')}</h2>
              <p className="mt-4 max-w-2xl text-base leading-7 text-slate-600">
                {sf('catalog.contact_question')}
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
              {payload?.site.address ? (
                <div className="rounded-2xl border bg-slate-50 p-4" style={{ borderColor: brandBorder }}>
                  <div className="flex items-start gap-3">
                    <MapPin className="mt-0.5 h-5 w-5 shrink-0" style={{ color: brandTextColor }} />
                    <div>
                      <p className="text-sm font-black text-slate-950">{sf('common.address')}</p>
                      <p className="mt-1 text-sm leading-6 text-slate-600">{payload.site.address}</p>
                    </div>
                  </div>
                </div>
              ) : null}
              {payload?.site.email ? (
                <div className="rounded-2xl border bg-slate-50 p-4" style={{ borderColor: brandBorder }}>
                  <div className="flex items-start gap-3">
                    <Mail className="mt-0.5 h-5 w-5 shrink-0" style={{ color: brandTextColor }} />
                    <div>
                      <p className="text-sm font-black text-slate-950">{sf('common.email')}</p>
                      <a href={`mailto:${payload.site.email}`} className="mt-1 block text-sm leading-6 text-slate-600 hover:text-slate-950">{payload.site.email}</a>
                    </div>
                  </div>
                </div>
              ) : null}
              {payload?.site.phone ? (
                <div className="rounded-2xl border bg-slate-50 p-4" style={{ borderColor: brandBorder }}>
                  <div className="flex items-start gap-3">
                    <Phone className="mt-0.5 h-5 w-5 shrink-0" style={{ color: brandTextColor }} />
                    <div>
                      <p className="text-sm font-black text-slate-950">{sf('common.phone')}</p>
                      <a href={`tel:${payload.site.phone}`} className="mt-1 block text-sm leading-6 text-slate-600 hover:text-slate-950">{payload.site.phone}</a>
                    </div>
                  </div>
                </div>
              ) : null}
              {whatsappLink ? (
                <div className="rounded-2xl border bg-slate-50 p-4" style={{ borderColor: brandBorder }}>
                  <div className="flex items-start gap-3">
                    <MessageSquare className="mt-0.5 h-5 w-5 shrink-0" style={{ color: brandTextColor }} />
                    <div>
                      <p className="text-sm font-black text-slate-950">WhatsApp</p>
                      <a href={whatsappLink} target="_blank" rel="noreferrer" className="mt-1 inline-flex text-sm leading-6 hover:text-slate-950" style={{ color: brandTextColor }}>{sf('catalog.chat_with_shop')}</a>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <div className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr]">
            <div className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <input value={contactName} onChange={(event) => setContactName(event.target.value)} placeholder={sf('catalog.full_name_required')} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none transition focus:border-slate-900" />
                <input value={contactPhone} onChange={(event) => setContactPhone(event.target.value)} placeholder={sf('common.phone')} type="tel" className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none transition focus:border-slate-900" />
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <input value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} placeholder={sf('catalog.email_required')} type="email" className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none transition focus:border-slate-900" />
                <input value={contactCompany} onChange={(event) => setContactCompany(event.target.value)} placeholder={sf('catalog.company')} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none transition focus:border-slate-900" />
              </div>
              <input value={contactSubject} onChange={(event) => setContactSubject(event.target.value)} placeholder={sf('catalog.subject_required')} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none transition focus:border-slate-900" />
              <textarea value={contactMessage} onChange={(event) => setContactMessage(event.target.value)} placeholder={sf('catalog.your_message_required')} rows={6} className="w-full resize-none rounded-2xl border border-slate-200 px-4 py-3 text-sm font-medium outline-none transition focus:border-slate-900" />

              {contactSuccess ? (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
                  {contactSuccess}
                </div>
              ) : null}
              {contactError ? (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
                  {contactError}
                </div>
              ) : null}

              <button
                type="button"
                onClick={submitContactRequest}
                disabled={privatePreview || contactSubmitting || !contactName.trim() || !contactEmail.trim() || !contactSubject.trim() || !contactMessage.trim()}
                className="inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-4 text-sm font-black transition disabled:bg-slate-300 disabled:text-slate-500"
                style={{ backgroundColor: privatePreview || contactSubmitting || !contactName.trim() || !contactEmail.trim() || !contactSubject.trim() || !contactMessage.trim() ? undefined : brandColor, color: privatePreview || contactSubmitting || !contactName.trim() || !contactEmail.trim() || !contactSubject.trim() || !contactMessage.trim() ? undefined : brandOnColor }}
              >
                <Send className="h-4 w-4" />
                {privatePreview ? sf('catalog.messages_disabled_preview') : contactSubmitting ? sf('checkout.sending') : sf('catalog.send_message')}
              </button>
            </div>

            <div className="rounded-3xl border bg-slate-50 p-5 sm:p-6" style={{ borderColor: brandBorder }}>
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl text-lg font-black shadow-sm" style={{ backgroundColor: brandColor, color: brandOnColor }}>
                  {payload?.site.logo_url ? (
                    <img src={payload.site.logo_url} alt={payload.site.name} className="h-full w-full object-cover" />
                  ) : (
                    siteMark || 'SM'
                  )}
                </div>
                <div>
                  <p className="text-xs font-black uppercase tracking-[0.18em] text-slate-600">{sf('catalog.shop')}</p>
                  <h3 className="mt-1 text-2xl font-black text-slate-950">{payload?.site.name}</h3>
                </div>
              </div>

              <div className="mt-6 space-y-4">
                <div className="rounded-2xl bg-white p-4">
                  <div className="flex items-start gap-3">
                    <Building2 className="mt-0.5 h-5 w-5 shrink-0" style={{ color: brandTextColor }} />
                    <div>
                      <p className="text-sm font-black text-slate-950">{sf('catalog.customer_service')}</p>
                      <p className="mt-1 text-sm leading-6 text-slate-600">{sf('catalog.customer_service_note')}</p>
                    </div>
                  </div>
                </div>
                {payload?.site.delivery_info ? (
                  <div className="rounded-2xl bg-white p-4">
                    <p className="text-sm font-black text-slate-950">{sf('common.delivery')}</p>
                    <p className="mt-1 whitespace-pre-line text-sm leading-6 text-slate-600">{payload.site.delivery_info}</p>
                  </div>
                ) : null}
                {payload?.site.payment_instructions ? (
                  <div className="rounded-2xl bg-white p-4">
                    <p className="text-sm font-black text-slate-950">{sf('common.payment')}</p>
                    <p className="mt-1 whitespace-pre-line text-sm leading-6 text-slate-600">{payload.site.payment_instructions}</p>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-3 lg:px-8">
          <div>
            <p className="text-base font-black text-slate-950">{payload?.site.name}</p>
            {payload?.site.address && <p className="mt-2 text-sm leading-6 text-slate-600">{payload.site.address}</p>}
            {payload?.site.phone && <p className="mt-1 text-sm text-slate-600"><a href={`tel:${payload.site.phone.replace(/\s+/g, '')}`} className="hover:text-slate-950">{payload.site.phone}</a></p>}
            {payload?.site.email && <p className="mt-1 text-sm text-slate-600"><a href={`mailto:${payload.site.email}`} className="break-all hover:text-slate-950">{payload.site.email}</a></p>}
          </div>
          {collections.length > 0 && (
            <nav aria-label={sf('policies.footer_collections')}>
              <p className="text-sm font-black text-slate-950">{sf('layout.collections')}</p>
              <ul className="mt-3 space-y-2">
                {collections.map((link) => (
                  <li key={link.href}><a href={link.href} className="text-sm text-slate-600 hover:text-slate-950">{link.label}</a></li>
                ))}
              </ul>
            </nav>
          )}
          {policies.length > 0 && (
            <nav aria-label={sf('layout.information')}>
              <p className="text-sm font-black text-slate-950">{sf('layout.information')}</p>
              <ul className="mt-3 space-y-2">
                {policies.map((link) => (
                  <li key={link.href}><a href={link.href} className="text-sm text-slate-600 hover:text-slate-950">{link.label}</a></li>
                ))}
              </ul>
            </nav>
          )}
        </div>
        <div className="border-t border-slate-100 px-4 py-4 text-center text-xs text-slate-500">
          © {new Date().getFullYear()} {payload?.site.name}
        </div>
      </footer>

      {menuOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/40" onClick={() => setMenuOpen(false)}>
          <aside ref={menuRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={sf('catalog.menu')} className="ml-auto flex h-full w-full max-w-sm flex-col overflow-y-auto bg-white p-6 shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="mb-6 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-black uppercase tracking-[0.2em] text-slate-600">{sf('catalog.menu')}</p>
                <h2 className="text-xl font-black">{payload?.site.name}</h2>
              </div>
              <button type="button" onClick={() => setMenuOpen(false)} className="rounded-full border border-slate-200 p-2 text-slate-600" aria-label={sf('layout.close_menu')}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-2">
              <a
                href="#contact"
                onClick={() => setMenuOpen(false)}
                className="block w-full rounded-xl border border-slate-200 px-4 py-3 text-left text-sm font-black text-slate-700"
              >
                {sf('catalog.contact_us')}
              </a>
              <button
                type="button"
                onClick={() => {
                  setCategory('all');
                  setMenuOpen(false);
                }}
                className={`w-full rounded-xl border px-4 py-3 text-left text-sm font-black ${category === 'all' ? '' : 'border-slate-200 text-slate-700'}`}
                style={category === 'all' ? { borderColor: brandColor, backgroundColor: brandColor, color: brandOnColor } : undefined}
              >
                {sf('catalog.all_products', { count: payload?.products.length || 0 })}
              </button>
              {categories.map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => {
                    setCategory(value);
                    setMenuOpen(false);
                  }}
                  className={`w-full rounded-xl border px-4 py-3 text-left text-sm font-black ${category === value ? '' : 'border-slate-200 text-slate-700'}`}
                  style={category === value ? { borderColor: brandColor, backgroundColor: brandColor, color: brandOnColor } : undefined}
                >
                  {value} ({countsByCategory.get(value) || 0})
                </button>
              ))}
              {collections.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  className="block w-full rounded-xl border border-slate-200 px-4 py-3 text-left text-sm font-black text-slate-700"
                >
                  {link.label}
                </a>
              ))}
              {policies.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  className="block w-full rounded-xl border border-slate-200 px-4 py-3 text-left text-sm font-black text-slate-700"
                >
                  {link.label}
                </a>
              ))}
            </div>
            <div className="mt-8 space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
              {payload?.site.phone && <p><span className="font-black text-slate-950">{sf('catalog.phone_label')}</span>{payload.site.phone}</p>}
              {payload?.site.email && <p><span className="font-black text-slate-950">{sf('catalog.email_label')}</span>{payload.site.email}</p>}
              {payload?.site.address && <p><span className="font-black text-slate-950">{sf('catalog.address_label')}</span>{payload.site.address}</p>}
              {whatsappLink && <a href={whatsappLink} target="_blank" rel="noreferrer" className="inline-flex rounded-xl px-4 py-3 text-sm font-black" style={{ backgroundColor: brandColor, color: brandOnColor }}>{sf('catalog.contact_whatsapp')}</a>}
            </div>
          </aside>
        </div>
      )}

      {selectedProduct && (
        <BasicProductDialog
          key={selectedProduct.product_id}
          product={selectedProduct}
          slug={slug}
          currency={currency}
          showStockQuantity={payload?.site.show_stock_quantity !== false}
          isPreview={isPreview}
          isFavorite={favorites.includes(selectedProduct.product_id)}
          brandColor={brandColor}
          brandOnColor={brandOnColor}
          brandSurface={brandSurface}
          brandBorder={brandBorder}
          onClose={() => productRoute.close()}
          onToggleFavorite={() => toggleFavorite(selectedProduct.product_id)}
          onAdd={(product, variant) => {
            if (addToCart(product, variant)) {
              setCartOpen(true);
              productRoute.close();
            }
          }}
        />
      )}
    </main>
    </CustomerAccountProvider>
  );
}

// Modèles à sections : moteur commun ; Basic sert de repli si le site revient à Stockman Basic.
function SectionStorefront({ slug, previewToken, initialPayload }: { slug: string; previewToken?: string | null; initialPayload?: SitePayload | null }) {
  return <ThemeStorefront slug={slug} previewToken={previewToken} initialPayload={initialPayload as any} fallback={<StockmanBasicStorefront slug={slug} previewToken={previewToken} initialPayload={initialPayload} />} />;
}

const STOREFRONT_RENDERERS = {
  'legacy-v1': StockmanBasicStorefront,
  atelier: SectionStorefront,
  marche: SectionStorefront,
  vitrine: SectionStorefront,
  eclat: SectionStorefront,
  prestige: SectionStorefront,
  bazar: SectionStorefront,
  'restaurant-braise': SectionStorefront,
  'restaurant-table': SectionStorefront,
  'restaurant-comptoir': SectionStorefront,
  'restaurant-terrasse': SectionStorefront,
  'restaurant-chef': SectionStorefront,
  'electronique-volta': SectionStorefront,
  'electronique-labo': SectionStorefront,
  'electronique-galerie': SectionStorefront,
  'electronique-marche': SectionStorefront,
  'electronique-service': SectionStorefront,
  'epicerie-halle': SectionStorefront,
  'epicerie-soleil': SectionStorefront,
  'epicerie-fine': SectionStorefront,
  'epicerie-quartier': SectionStorefront,
  'epicerie-panier': SectionStorefront,
  'mode-podium': SectionStorefront,
  'mode-rue': SectionStorefront,
  'mode-minimal': SectionStorefront,
  'mode-heritage': SectionStorefront,
  'mode-capsule': SectionStorefront,
  'bambinerie-naissance': SectionStorefront,
  'bambinerie-cocon': SectionStorefront,
  'bambinerie-eveil': SectionStorefront,
  'bambinerie-liste': SectionStorefront,
  'bambinerie-marche': SectionStorefront,
  'automobile-atelier': SectionStorefront,
  'automobile-quartier': SectionStorefront,
  'automobile-catalogue': SectionStorefront,
  'automobile-performance': SectionStorefront,
  'automobile-entretien': SectionStorefront,
  'papeterie-bureau': SectionStorefront,
  'papeterie-impression': SectionStorefront,
  'papeterie-creative': SectionStorefront,
  'papeterie-pro': SectionStorefront,
  'papeterie-rentree': SectionStorefront,
  'artisanat-signature': SectionStorefront,
  'artisanat-bois': SectionStorefront,
  'artisanat-forge': SectionStorefront,
  'artisanat-cave': SectionStorefront,
  'artisanat-fabrique': SectionStorefront,
  'pharmacie-officine': SectionStorefront,
  'pharmacie-para': SectionStorefront,
  'pharmacie-bienetre': SectionStorefront,
  'pharmacie-quotidien': SectionStorefront,
  'pharmacie-comptoir': SectionStorefront,
  'cosmetiques-maison': SectionStorefront,
  'cosmetiques-savon': SectionStorefront,
  'cosmetiques-routine': SectionStorefront,
  'cosmetiques-galerie': SectionStorefront,
  'cosmetiques-marche': SectionStorefront,
  'quincaillerie-chantier': SectionStorefront,
  'quincaillerie-materiaux': SectionStorefront,
  'quincaillerie-maison': SectionStorefront,
  'quincaillerie-depot': SectionStorefront,
  'quincaillerie-atelier': SectionStorefront,
  'fast-food-express': SectionStorefront,
  'fast-food-nuit': SectionStorefront,
  'fast-food-comptoir': SectionStorefront,
  'fast-food-familial': SectionStorefront,
  'fast-food-street': SectionStorefront,
  'boulangerie-fournil': SectionStorefront,
  'boulangerie-vitrine': SectionStorefront,
  'boulangerie-matin': SectionStorefront,
  'boulangerie-fine': SectionStorefront,
  'boulangerie-express': SectionStorefront,
  'traiteur-banquet': SectionStorefront,
  'traiteur-evenement': SectionStorefront,
  'traiteur-plateaux': SectionStorefront,
  'traiteur-chef': SectionStorefront,
  'traiteur-devis': SectionStorefront,
};

export default function StorefrontClient({ slug, modelId, previewToken, initialPayload }: { slug: string; modelId?: string | null; previewToken?: string | null; initialPayload?: SitePayload | null }) {
  const model = resolveEcommerceModel(modelId);
  // Un modèle du registre sans moteur de rendu livré revient à Stockman Basic, jamais à une page blanche.
  const Renderer = STOREFRONT_RENDERERS[model.id as keyof typeof STOREFRONT_RENDERERS] || StockmanBasicStorefront;
  return <Renderer slug={slug} previewToken={previewToken} initialPayload={initialPayload} />;
}
