'use client';

// Suivi client d'une livraison Denkma, sans compte et sans application :
// étape réelle traduite par le serveur, code et lien de suivi dès qu'ils sont
// connus, point relais (nom et adresse), lien WhatsApp de la boutique si elle
// l'a publié, et invitation facultative à télécharger Denkma.
import React from 'react';
import { ExternalLink } from 'lucide-react';
import { sf } from '../lib/i18nText';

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

const STAGE_TITLE_KEYS: Record<string, string> = {
    received: 'tracking.order_received',
    preparing: 'tracking.parcel_preparing',
    en_route: 'tracking.parcel_on_way',
    available_relay: 'tracking.parcel_at_pickup',
    delivered: 'tracking.parcel_delivered',
    failed: 'tracking.delivery_problem',
    cancelled: 'tracking.delivery_cancelled',
};

export function DenkmaCustomerTracking({ delivery, compact = false }: {
    delivery?: DenkmaCustomerDelivery | null;
    compact?: boolean;
}) {
    if (!delivery || delivery.provider !== 'denkma') return null;
    const stageKey = STAGE_TITLE_KEYS[delivery.stage || ''];
    const title = stageKey ? sf(stageKey) : delivery.status_label || sf('tracking.denkma_tracking');
    const relayLabel = [delivery.relay?.name, delivery.relay?.address].filter(Boolean).join(' — ');
    return (
        <div role="status" className={compact
            ? 'mt-3 rounded-xl border border-[var(--sf-border,#e2e8f0)] p-3 text-sm'
            : 'rounded-[var(--sf-radius,0.75rem)] border border-[var(--sf-border,#e2e8f0)] bg-[var(--sf-surface,#f8fafc)] p-4 text-sm leading-6'}>
            <p className="font-semibold">{title}</p>
            {delivery.mode === 'home_to_relay' && relayLabel && (
                <p className="mt-1">{sf('tracking.pickup_point')} <span className="font-semibold">{relayLabel}</span></p>
            )}
            {delivery.tracking_code && (
                <p className="mt-1">{sf('tracking.denkma_code')} <span className="font-semibold">{delivery.tracking_code}</span></p>
            )}
            {!delivery.tracking_code && !delivery.tracking_url
                && !['delivered', 'cancelled'].includes(delivery.stage || '') && (
                <p className="mt-1">{sf('tracking.code_link_soon')}</p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
                {delivery.tracking_url && (
                    <a href={delivery.tracking_url} target="_blank" rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center gap-2 rounded-full border border-current px-4 font-semibold underline-offset-4 hover:underline">
                        <ExternalLink className="h-4 w-4" aria-hidden="true" />
                        {sf('tracking.track_without_app')}
                    </a>
                )}
                {delivery.merchant_whatsapp_url && (
                    <a href={delivery.merchant_whatsapp_url} target="_blank" rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center gap-2 rounded-full border border-current px-4 font-semibold underline-offset-4 hover:underline">
                        {sf('tracking.write_shop_whatsapp')}
                    </a>
                )}
            </div>
            {!compact && (
                <p className="mt-3 text-xs leading-5 opacity-80">
                    {sf('tracking.download_denkma_app')}{' '}
                    <a href={delivery.denkma_android_url || 'https://play.google.com/store/apps/details?id=com.denkma.app'}
                        target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-4">Google Play</a>
                    {' · '}
                    <a href={delivery.denkma_ios_url || 'https://apps.apple.com/fr/app/denkma/id6760837156'}
                        target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-4">App Store</a>
                    {sf('tracking.app_not_needed')}
                </p>
            )}
        </div>
    );
}
