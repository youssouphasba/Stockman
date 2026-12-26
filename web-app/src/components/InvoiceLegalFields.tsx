'use client';

import React from 'react';
import Field, { inputClass } from './ui/Field';
import {
    invoiceCountry,
    invoiceLegalFieldsFor,
    type InvoiceLegalValues,
} from '../utils/invoiceLegal';

type Props = {
    values: InvoiceLegalValues;
    fallbackCountry?: string | null;
    onChange: (key: string, value: string | boolean) => void;
};

// Champs des mentions obligatoires de facture, selon le pays de l'établissement.
export default function InvoiceLegalFields({ values, fallbackCountry, onChange }: Props) {
    const country = invoiceCountry(values, fallbackCountry);
    return (
        <>
            <p className="text-sm text-slate-400 md:col-span-2">
                Mentions obligatoires ({country}) : renseignez uniquement vos vrais numéros, ils seront repris tels quels sur chaque facture.
            </p>
            {invoiceLegalFieldsFor(country).map((field) => {
                const checked = Boolean(values[field.key]);
                return (
                    <Field key={field.key} label={field.label} hint={field.hint}>
                        {field.kind === 'boolean' ? (
                            <div className="flex items-center gap-3 pt-1">
                                <button
                                    type="button"
                                    role="switch"
                                    aria-checked={checked}
                                    aria-label={field.label}
                                    onClick={() => onChange(field.key, !checked)}
                                    className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? 'bg-primary' : 'bg-white/15'}`}
                                >
                                    <span
                                        className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-transform ${checked ? 'left-6' : 'left-1'}`}
                                    />
                                </button>
                                <span className={`text-sm font-semibold ${checked ? 'text-white' : 'text-slate-400'}`}>
                                    {checked ? 'Oui' : 'Non'}
                                </span>
                            </div>
                        ) : (
                            <input
                                type={field.kind === 'number' ? 'number' : 'text'}
                                value={values[field.key] == null ? '' : String(values[field.key])}
                                onChange={(event) => onChange(field.key, event.target.value)}
                                className={inputClass}
                            />
                        )}
                    </Field>
                );
            })}
        </>
    );
}
