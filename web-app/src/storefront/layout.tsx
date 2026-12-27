'use client';

/* eslint-disable @next/next/no-img-element -- les médias sont déjà optimisés par Stockman. */
import React, { useEffect, useState } from 'react';
import { ChevronRight, Mail, MapPin, Menu, Phone, Search, ShoppingBag, X } from 'lucide-react';
import type { NavigationItem } from './routes';
import type { StorefrontLink } from './collections';
import { useModalDialog } from './dialog';
import { sf } from '../lib/i18nText';
import { booleanSetting, enumSetting, textSetting, type StorefrontPageKind, type StorefrontRoute, type StorefrontSite, type ThemeSettings } from './types';

export function siteDisplayName(settings: ThemeSettings, site: StorefrontSite) {
    return textSetting(settings, 'site_name') || site.name;
}

export function AnnouncementBar({ settings, onNavigate }: { settings: ThemeSettings; onNavigate: (page: StorefrontPageKind) => void }) {
    const text = textSetting(settings, 'announcement_text');
    if (!text) return null;
    const link = enumSetting(settings, 'announcement_link', ['none', 'catalog', 'contact'] as const, 'none');
    const content = <span className="text-center text-xs font-medium tracking-wide sm:text-sm">{text}</span>;
    return (
        <div className="bg-[var(--sf-accent)] px-4 py-2.5 text-[var(--sf-on-accent)]">
            <div className="mx-auto flex max-w-7xl justify-center">
                {link === 'none' ? content : (
                    <button type="button" onClick={() => onNavigate(link)} className="underline-offset-4 hover:underline">{content}</button>
                )}
            </div>
        </div>
    );
}

function Brand({ name, logoUrl }: { name: string; logoUrl?: string | null }) {
    return (
        <span className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            {logoUrl && <img src={logoUrl} alt="" width={44} height={44} className="h-9 w-9 shrink-0 rounded-[var(--sf-radius)] object-cover sm:h-11 sm:w-11" />}
            <span className="truncate text-base font-semibold tracking-tight text-[var(--sf-text)] [font-family:var(--sf-font-heading)] sm:text-xl">{name}</span>
        </span>
    );
}

// En-tête : ombre dès que la page défile, masqué en descendant et réaffiché en remontant.
function useHeaderScroll() {
    const [state, setState] = useState({ scrolled: false, hidden: false });
    useEffect(() => {
        let last = window.scrollY;
        let frame = 0;
        const update = () => {
            frame = 0;
            const y = Math.max(0, window.scrollY);
            const delta = y - last;
            setState((current) => {
                const scrolled = y > 8;
                const hidden = y < 140 ? false : delta > 8 ? true : delta < -8 ? false : current.hidden;
                return scrolled === current.scrolled && hidden === current.hidden ? current : { scrolled, hidden };
            });
            if (y < 140 || Math.abs(delta) > 8) last = y;
        };
        const onScroll = () => { if (!frame) frame = window.requestAnimationFrame(update); };
        update();
        window.addEventListener('scroll', onScroll, { passive: true });
        return () => {
            window.removeEventListener('scroll', onScroll);
            if (frame) window.cancelAnimationFrame(frame);
        };
    }, []);
    return state;
}

export function Header({ settings, site, logoUrl, items, collections = [], currentPageId, cartCount, onNavigate, onSearch, onOpenCart, isHome, account }: {
    settings: ThemeSettings;
    site: StorefrontSite;
    logoUrl?: string | null;
    // Pages du modèle puis pages personnalisées placées dans le menu principal.
    items: NavigationItem[];
    // Collections publiées : vraies pages, liens directs (absents dans l'aperçu privé).
    collections?: StorefrontLink[];
    currentPageId: string | null;
    cartCount: number;
    onNavigate: (route: StorefrontRoute) => void;
    onSearch: (query: string) => void;
    onOpenCart: () => void;
    isHome?: boolean;
    // Bouton compte client, à côté du panier.
    account?: React.ReactNode;
}) {
    const [menuOpen, setMenuOpen] = useState(false);
    const [query, setQuery] = useState('');
    const scroll = useHeaderScroll();
    const menuRef = useModalDialog<HTMLDivElement>(
        () => setMenuOpen(false), { enabled: menuOpen });
    const centered = enumSetting(settings, 'header_layout', ['logo-left', 'logo-center'] as const, 'logo-left') === 'logo-center';
    const transparentTop = booleanSetting(settings, 'transparent_header', false) && !!isHome && !scroll.scrolled && !menuOpen;
    const showSearch = booleanSetting(settings, 'show_search', true);
    const name = siteDisplayName(settings, site);
    const navigate = (target: StorefrontRoute) => { setMenuOpen(false); onNavigate(target); };
    const isCurrent = (item: NavigationItem) => item.pageId !== null && item.pageId === currentPageId;
    const nav = (
        <nav aria-label={sf('layout.navigation')} className="hidden min-w-0 items-center gap-1 lg:flex">
            {items.map((item) => (
                <button
                    key={item.pageId ?? item.route}
                    type="button"
                    onClick={() => navigate(item.route)}
                    aria-current={isCurrent(item) ? 'page' : undefined}
                    title={item.label}
                    className={`max-w-[11rem] truncate rounded-[var(--sf-radius-pill)] px-4 py-2 text-sm font-medium transition ${isCurrent(item) ? 'bg-[var(--sf-surface)] text-[var(--sf-text)]' : 'text-[var(--sf-muted)] hover:text-[var(--sf-text)]'}`}
                >
                    {item.label}
                </button>
            ))}
            {collections.slice(0, 6).map((link) => (
                <a
                    key={link.href}
                    href={link.href}
                    title={link.label}
                    className="max-w-[11rem] truncate rounded-[var(--sf-radius-pill)] px-4 py-2 text-sm font-medium text-[var(--sf-muted)] transition hover:text-[var(--sf-text)]"
                >
                    {link.label}
                </a>
            ))}
        </nav>
    );
    const search = showSearch && (
        <form role="search" className="hidden md:block" onSubmit={(event) => { event.preventDefault(); onSearch(query); }}>
            <label htmlFor="sf-search" className="sr-only">{sf('common.search_product')}</label>
            <div className="flex items-center gap-2 rounded-[var(--sf-radius-pill)] border border-[var(--sf-border)] bg-[var(--sf-bg)] px-4 focus-within:border-[var(--sf-text)]">
                <Search className="h-4 w-4 text-[var(--sf-muted)]" aria-hidden="true" />
                <input id="sf-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={sf('common.search')} className="h-10 w-40 bg-transparent text-sm text-[var(--sf-text)] outline-none placeholder:text-[var(--sf-muted)] xl:w-56" />
            </div>
        </form>
    );
    const cart = (
        <button type="button" onClick={onOpenCart} aria-label={sf('layout.open_cart_count', { count: cartCount })} className="relative inline-flex h-11 w-11 items-center justify-center rounded-full text-[var(--sf-text)] hover:bg-[var(--sf-surface)]">
            <ShoppingBag className="h-5 w-5" aria-hidden="true" />
            {cartCount > 0 && <span className="absolute -right-0.5 -top-0.5 inline-flex min-w-5 items-center justify-center rounded-full bg-[var(--sf-accent)] px-1.5 text-[11px] font-semibold leading-5 text-[var(--sf-on-accent)]">{cartCount}</span>}
        </button>
    );
    return (
        <header
            data-scrolled={scroll.scrolled ? 'true' : undefined}
            data-hidden={scroll.hidden && !menuOpen ? 'true' : undefined}
            className={`sticky top-0 z-40 border-b transition-colors ${transparentTop ? 'border-transparent bg-[var(--sf-bg)]/60 backdrop-blur-md' : 'border-[var(--sf-border)] bg-[var(--sf-bg)]/95 backdrop-blur supports-[backdrop-filter]:bg-[var(--sf-bg)]/85'}`}
        >
            <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-3 sm:h-20 sm:gap-4 sm:px-6 lg:px-8">
                <button type="button" onClick={() => setMenuOpen(true)} aria-label={sf('layout.open_menu')} aria-expanded={menuOpen} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--sf-text)] hover:bg-[var(--sf-surface)] lg:hidden">
                    <Menu className="h-5 w-5" aria-hidden="true" />
                </button>
                {centered ? (
                    <>
                        <div className="hidden flex-1 lg:flex">{nav}</div>
                        <button type="button" onClick={() => navigate('home')} className="mx-auto min-w-0 lg:mx-0"><Brand name={name} logoUrl={logoUrl} /></button>
                        <div className="flex flex-1 items-center justify-end gap-2">{search}{account}{cart}</div>
                    </>
                ) : (
                    <>
                        <button type="button" onClick={() => navigate('home')} className="min-w-0"><Brand name={name} logoUrl={logoUrl} /></button>
                        <div className="flex flex-1 justify-center">{nav}</div>
                        <div className="flex items-center gap-2">{search}{account}{cart}</div>
                    </>
                )}
            </div>
            {menuOpen && (
                <div className="fixed inset-0 z-50 lg:hidden">
                    <div className="sf-overlay absolute inset-0 bg-[var(--sf-overlay)]" onClick={() => setMenuOpen(false)} aria-hidden="true" />
                    <div ref={menuRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={sf('layout.menu')} className="sf-drawer-left relative flex h-full w-[86vw] max-w-sm flex-col overflow-y-auto bg-[var(--sf-bg)] text-[var(--sf-text)] shadow-2xl">
                        <div className="flex items-center justify-between gap-3 border-b border-[var(--sf-border)] px-5 py-4">
                            <Brand name={name} logoUrl={logoUrl} />
                            <button type="button" onClick={() => setMenuOpen(false)} aria-label={sf('layout.close_menu')} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-[var(--sf-surface)]"><X className="h-5 w-5" aria-hidden="true" /></button>
                        </div>
                        {showSearch && (
                            <form role="search" className="px-5 pt-5" onSubmit={(event) => { event.preventDefault(); setMenuOpen(false); onSearch(query); }}>
                                <label htmlFor="sf-search-mobile" className="sr-only">{sf('common.search_product')}</label>
                                <div className="flex items-center gap-2 rounded-[var(--sf-radius-pill)] border border-[var(--sf-border)] bg-[var(--sf-bg)] px-4 focus-within:border-[var(--sf-text)]">
                                    <Search className="h-4 w-4 text-[var(--sf-muted)]" aria-hidden="true" />
                                    <input id="sf-search-mobile" type="search" enterKeyHint="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={sf('common.search_product')} className="h-12 w-full bg-transparent text-base outline-none placeholder:text-[var(--sf-muted)]" />
                                </div>
                            </form>
                        )}
                        <nav aria-label={sf('layout.mobile_navigation')} className="flex flex-col px-3 pt-4">
                            {items.map((item) => (
                                <button key={item.pageId ?? item.route} type="button" onClick={() => navigate(item.route)} aria-current={isCurrent(item) ? 'page' : undefined} className={`flex min-h-14 items-center justify-between gap-3 rounded-[var(--sf-radius)] px-3 text-left text-xl font-semibold [font-family:var(--sf-font-heading)] ${isCurrent(item) ? 'bg-[var(--sf-surface)]' : 'hover:bg-[var(--sf-surface)]'}`}>
                                    <span className="min-w-0 break-words">{item.label}</span>
                                    <ChevronRight className="h-5 w-5 shrink-0 text-[var(--sf-muted)]" aria-hidden="true" />
                                </button>
                            ))}
                            {collections.map((link) => (
                                <a key={link.href} href={link.href} className="flex min-h-14 items-center justify-between gap-3 rounded-[var(--sf-radius)] px-3 text-left text-xl font-semibold [font-family:var(--sf-font-heading)] hover:bg-[var(--sf-surface)]">
                                    <span className="min-w-0 break-words">{link.label}</span>
                                    <ChevronRight className="h-5 w-5 shrink-0 text-[var(--sf-muted)]" aria-hidden="true" />
                                </a>
                            ))}
                        </nav>
                        {(site.phone || site.email || site.address) && (
                            <div className="mt-auto space-y-3 border-t border-[var(--sf-border)] px-5 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-sm text-[var(--sf-muted)]">
                                {site.phone && <a href={`tel:${site.phone.replace(/\s+/g, '')}`} className="flex items-center gap-3 hover:text-[var(--sf-text)]"><Phone className="h-4 w-4 shrink-0" aria-hidden="true" />{site.phone}</a>}
                                {site.email && <a href={`mailto:${site.email}`} className="flex items-center gap-3 break-all hover:text-[var(--sf-text)]"><Mail className="h-4 w-4 shrink-0" aria-hidden="true" />{site.email}</a>}
                                {site.address && <p className="flex items-start gap-3"><MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{site.address}</p>}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </header>
    );
}

function safeExternalUrl(raw: string): string | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    return trimmed.startsWith('https://') ? trimmed : null;
}

export function Footer({ settings, site, items, collections = [], policies = [], onNavigate }: { settings: ThemeSettings; site: StorefrontSite; items: NavigationItem[]; collections?: StorefrontLink[]; policies?: StorefrontLink[]; onNavigate: (route: StorefrontRoute) => void }) {
    const text = textSetting(settings, 'footer_text');
    const name = siteDisplayName(settings, site);
    const socials = [
        { label: 'Instagram', url: safeExternalUrl(textSetting(settings, 'instagram_url')) },
        { label: 'TikTok', url: safeExternalUrl(textSetting(settings, 'tiktok_url')) },
        { label: 'Facebook', url: safeExternalUrl(textSetting(settings, 'facebook_url')) },
    ].filter((s): s is { label: string; url: string } => !!s.url);
    const showBadges = booleanSetting(settings, 'show_payment_badges', true);
    const wallets = site.payment?.wallets || [];
    const paymentBadges = showBadges ? [
        ...(wallets.some((w) => w.id === 'orange_money') ? ['Orange Money'] : []),
        ...(wallets.some((w) => w.id === 'wave') ? ['Wave'] : []),
        ...(site.payment?.on_delivery ? [sf('layout.cash_on_delivery')] : []),
        ...(site.denkma_delivery ? [sf('layout.denkma_delivery')] : []),
    ] : [];
    return (
        <footer className="mt-20 border-t border-[var(--sf-border)] bg-[var(--sf-surface)] text-[var(--sf-text)]">
            <div className={`mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 ${collections.length > 0 || policies.length > 0 ? 'md:grid-cols-2 xl:grid-cols-4' : 'md:grid-cols-3'} lg:px-8`}>
                <div>
                    <p className="text-lg font-semibold [font-family:var(--sf-font-heading)]">{name}</p>
                    {text && <p className="mt-3 max-w-sm whitespace-pre-line text-sm leading-6 text-[var(--sf-muted)]">{text}</p>}
                    {socials.length > 0 && (
                        <div className="mt-4 flex flex-wrap gap-2">
                            {socials.map((item) => (
                                <a key={item.label} href={item.url} target="_blank" rel="noopener noreferrer" className="rounded-[var(--sf-radius-pill)] border border-[var(--sf-border)] bg-[var(--sf-bg)] px-3 py-1.5 text-xs font-medium text-[var(--sf-text)] hover:border-[var(--sf-text)]">
                                    {item.label}
                                </a>
                            ))}
                        </div>
                    )}
                </div>
                <nav aria-label={sf('layout.footer')}>
                    <p className="text-sm font-semibold">{sf('layout.navigation')}</p>
                    <ul className="mt-3 space-y-2">
                        {items.map((item) => (
                            <li key={item.pageId ?? item.route}><button type="button" onClick={() => onNavigate(item.route)} className="break-words text-left text-sm text-[var(--sf-muted)] hover:text-[var(--sf-text)]">{item.label}</button></li>
                        ))}
                    </ul>
                </nav>
                {(collections.length > 0 || policies.length > 0) && (
                    <div className="grid gap-10 sm:grid-cols-2">
                        {collections.length > 0 && (
                            <nav aria-label={sf('layout.collections')}>
                                <p className="text-sm font-semibold">{sf('layout.collections')}</p>
                                <ul className="mt-3 space-y-2">
                                    {collections.map((link) => (
                                        <li key={link.href}><a href={link.href} className="break-words text-sm text-[var(--sf-muted)] hover:text-[var(--sf-text)]">{link.label}</a></li>
                                    ))}
                                </ul>
                            </nav>
                        )}
                        {policies.length > 0 && (
                            <nav aria-label={sf('layout.information')}>
                                <p className="text-sm font-semibold">{sf('layout.information')}</p>
                                <ul className="mt-3 space-y-2">
                                    {policies.map((link) => (
                                        <li key={link.href}><a href={link.href} className="break-words text-sm text-[var(--sf-muted)] hover:text-[var(--sf-text)]">{link.label}</a></li>
                                    ))}
                                </ul>
                            </nav>
                        )}
                    </div>
                )}
                <div>
                    <p className="text-sm font-semibold">{sf('layout.contact_us')}</p>
                    <ul className="mt-3 space-y-2 text-sm text-[var(--sf-muted)]">
                        {site.address && <li className="flex gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span>{site.address}</span></li>}
                        {site.phone && <li className="flex gap-2"><Phone className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><a href={`tel:${site.phone.replace(/\s+/g, '')}`} className="hover:text-[var(--sf-text)]">{site.phone}</a></li>}
                        {site.email && <li className="flex gap-2"><Mail className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><a href={`mailto:${site.email}`} className="break-all hover:text-[var(--sf-text)]">{site.email}</a></li>}
                    </ul>
                    {paymentBadges.length > 0 && (
                        <div className="mt-4 flex flex-wrap gap-1.5">
                            {paymentBadges.map((badge) => (
                                <span key={badge} className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--sf-text)]">
                                    {badge}
                                </span>
                            ))}
                        </div>
                    )}
                </div>
            </div>
            <div className="border-t border-[var(--sf-border)] px-4 py-5 text-center text-xs text-[var(--sf-muted)]">
                © {new Date().getFullYear()} {name}
            </div>
        </footer>
    );
}

export function PreviewBanner({ siteEnabled, demoMessage }: { expiresAt?: string | null; siteEnabled?: boolean; demoMessage?: string | null }) {
    return (
        <div role="status" className="border-b border-[#F59E0B] bg-[#FFFBEB] px-4 py-3 text-center text-sm font-semibold leading-6 text-[#78350F]">
            {sf('layout.preview_banner')}
            {siteEnabled === false ? sf('layout.public_site_disabled') : ''}
            {demoMessage ? ` ${demoMessage}` : ''}
        </div>
    );
}

// Dans l'aperçu seulement : cadre explicite pour une section encore vide, jamais de faux contenu.
export function EmptySectionFrame({ label }: { label: string }) {
    return (
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
            <div className="rounded-[var(--sf-radius-lg)] border-2 border-dashed border-[var(--sf-border)] px-6 py-10 text-center text-sm text-[var(--sf-muted)]">
                {sf('layout.section_to_complete', { label })}
                {/* Visible seulement dans l'éditeur visuel (voir storefront.css), qui ouvre alors les réglages de la section. */}
                <span className="sf-complete mt-4 justify-center">
                    <button type="button" data-sf-complete="" className="inline-flex min-h-10 items-center rounded-full bg-[#10B981] px-4 text-sm font-semibold text-[#052e16]">{sf('layout.open_section_settings')}</button>
                </span>
            </div>
        </div>
    );
}
