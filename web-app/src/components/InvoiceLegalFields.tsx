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
            {invoiceLegalFieldsFor(country).map((field) => (
                <Field key={field.key} label={field.label} hint={field.hint}>
                    {field.kind === 'boolean' ? (
                        <input
                            type="checkbox"
                            checked={Boolean(values[field.key])}
                            onChange={(event) => onChange(field.key, event.target.checked)}
                            className="h-5 w-5"
                        />
                    ) : (
                        <input
                            type={field.kind === 'number' ? 'number' : 'text'}
                            value={values[field.key] == null ? '' : String(values[field.key])}
                            onChange={(event) => onChange(field.key, event.target.value)}
                            className={inputClass}
                        />
                    )}
                </Field>
            ))}
        </>
    );
}
