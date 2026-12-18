'use client';

// Dialogue modal accessible (WCAG 2.2, motif WAI-ARIA) : le focus entre dans
// le dialogue à l'ouverture, Tab et Maj+Tab y restent piégés, Échap ferme, et
// le focus revient au bouton qui avait ouvert le dialogue. Le défilement de la
// page derrière est bloqué pendant l'ouverture.
import { useEffect, useRef } from 'react';

const FOCUSABLE = [
    'a[href]', 'button:not([disabled])', 'input:not([disabled])',
    'select:not([disabled])', 'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
].join(', ');

export function focusableElements(container: HTMLElement): HTMLElement[] {
    return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE))
        .filter((element) => !element.hasAttribute('disabled')
            && element.getAttribute('aria-hidden') !== 'true'
            && (element.offsetParent !== null || element === document.activeElement));
}

export function useModalDialog<T extends HTMLElement = HTMLDivElement>(
    onClose: () => void,
    options: { enabled?: boolean } = {},
) {
    const containerRef = useRef<T | null>(null);
    const enabled = options.enabled !== false;
    const closeRef = useRef(onClose);
    useEffect(() => { closeRef.current = onClose; }, [onClose]);

    useEffect(() => {
        if (!enabled) return undefined;
        const container = containerRef.current;
        const previouslyFocused = document.activeElement instanceof HTMLElement
            ? document.activeElement : null;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        // Focus initial : premier élément actionnable, sinon le dialogue lui-même.
        const initial = container ? focusableElements(container)[0] : undefined;
        if (initial) initial.focus();
        else container?.focus();

        const handle = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                closeRef.current();
                return;
            }
            if (event.key !== 'Tab' || !container) return;
            const items = focusableElements(container);
            if (items.length === 0) {
                event.preventDefault();
                container.focus();
                return;
            }
            const first = items[0];
            const last = items[items.length - 1];
            const active = document.activeElement;
            if (event.shiftKey && (active === first || !container.contains(active))) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && (active === last || !container.contains(active))) {
                event.preventDefault();
                first.focus();
            }
        };
        document.addEventListener('keydown', handle, true);
        return () => {
            document.removeEventListener('keydown', handle, true);
            document.body.style.overflow = previousOverflow;
            // Retour du focus à l'élément qui avait ouvert le dialogue.
            if (previouslyFocused && document.contains(previouslyFocused)) {
                previouslyFocused.focus();
            }
        };
    }, [enabled]);

    return containerRef;
}
