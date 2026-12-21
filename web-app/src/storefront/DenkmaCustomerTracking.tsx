'use client';

// Suivi client d'une livraison Denkma, sans compte et sans application :
// étape réelle traduite par le serveur, code et lien de suivi dès qu'ils sont
// connus, point relais (nom et adresse), lien WhatsApp de la boutique si elle
// l'a publié, et invitation facultative à télécharger Denkma.
import React from 'react';
import { ExternalLink } from 'lucide-react';

export type DenkmaCustomerDelivery = {
    provider?: string | null;
    stage?: string | null;
    status_label?: string | null;
    mode?: string | null;
    tracking_code?: string | null;
    tracking_url?: string | null;
    relay?: { name?: string; address?: string } | null;
    merchant_whatsapp_url?: string | null;
    denkma_android_url?: string | null;
    denkma_ios_url?: string | null;
    updated_at?: string | null;
};

const STAGE_TITLES: Record<string, string> = {
    received: 'Commande reçue, livraison Denkma à venir',
    preparing: 'Votre colis Denkma est en préparation',
    en_route: 'Votre colis Denkma est en route',
    available_relay: 'Votre colis est disponible au point relais',
    delivered: 'Votre colis a été livré',
    failed: 'La livraison Denkma a rencontré un problème',
    cancelled: 'La livraison Denkma est annulée',
};

export function DenkmaCustomerTracking({ delivery, compact = false }: {
    delivery?: DenkmaCustomerDelivery | null;
    compact?: boolean;
}) {
    if (!delivery || delivery.provider !== 'denkma') return null;
    const title = STAGE_TITLES[delivery.stage || ''] || delivery.status_label || 'Suivi de livraison Denkma';
    const relayLabel = [delivery.relay?.name, delivery.relay?.address].filter(Boolean).join(' — ');
    return (
        <div role="status" className={compact
            ? 'mt-3 rounded-xl border border-[var(--sf-border,#e2e8f0)] p-3 text-sm'
            : 'rounded-[var(--sf-radius,0.75rem)] border border-[var(--sf-border,#e2e8f0)] bg-[var(--sf-surface,#f8fafc)] p-4 text-sm leading-6'}>
            <p className="font-semibold">{title}</p>
            {delivery.mode === 'home_to_relay' && relayLabel && (
                <p className="mt-1">Point relais : <span className="font-semibold">{relayLabel}</span></p>
            )}
            {delivery.tracking_code && (
                <p className="mt-1">Code de suivi Denkma : <span className="font-semibold">{delivery.tracking_code}</span></p>
            )}
            {!delivery.tracking_code && !delivery.tracking_url
                && !['delivered', 'cancelled'].includes(delivery.stage || '') && (
                <p className="mt-1">Le code et le lien de suivi apparaîtront ici dès que Denkma les fournira.</p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
                {delivery.tracking_url && (
                    <a href={delivery.tracking_url} target="_blank" rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center gap-2 rounded-full border border-current px-4 font-semibold underline-offset-4 hover:underline">
                        <ExternalLink className="h-4 w-4" aria-hidden="true" />
                        Suivre mon colis sans application
                    </a>
                )}
                {delivery.merchant_whatsapp_url && (
                    <a href={delivery.merchant_whatsapp_url} target="_blank" rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center gap-2 rounded-full border border-current px-4 font-semibold underline-offset-4 hover:underline">
                        Écrire à la boutique sur WhatsApp
                    </a>
                )}
            </div>
            {!compact && (
                <p className="mt-3 text-xs leading-5 opacity-80">
                    Vous pouvez aussi télécharger l&apos;application Denkma pour suivre vos colis :{' '}
                    <a href={delivery.denkma_android_url || 'https://play.google.com/store/apps/details?id=com.denkma.app'}
                        target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-4">Google Play</a>
                    {' · '}
                    <a href={delivery.denkma_ios_url || 'https://apps.apple.com/fr/app/denkma/id6760837156'}
                        target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-4">App Store</a>
                    . Elle n&apos;est pas nécessaire pour suivre cette commande.
                </p>
            )}
        </div>
    );
}
