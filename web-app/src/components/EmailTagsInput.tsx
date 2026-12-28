'use client';

import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { trWeb } from '../lib/webText';
import { useTranslation } from 'react-i18next';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;

type EmailTagsInputProps = {
    emails: string[];
    onChange: (emails: string[]) => void;
    placeholder?: string;
    ariaLabel?: string;
    disabled?: boolean;
};

export default function EmailTagsInput({
    emails,
    onChange,
    placeholder = 'Ajouter une adresse e-mail…',
    ariaLabel = 'Adresses e-mail destinataires',
    disabled = false,
}: EmailTagsInputProps) {
    useTranslation();
    const [draft, setDraft] = useState('');
    const [error, setError] = useState<string | null>(null);

    const commitTokens = (raw: string) => {
        const tokens = raw
            .split(/[,;\s]+/)
            .map((token) => token.trim().toLowerCase())
            .filter(Boolean);
        if (tokens.length === 0) {
            setDraft('');
            setError(null);
            return;
        }
        const existing = new Set(emails.map((item) => item.toLowerCase()));
        const next = [...emails];
        const invalid: string[] = [];

        for (const token of tokens) {
            if (!EMAIL_REGEX.test(token)) {
                invalid.push(token);
                continue;
            }
            if (!existing.has(token)) {
                existing.add(token);
                next.push(token);
            }
        }

        if (next.length !== emails.length) {
            onChange(next);
        }

        if (invalid.length > 0) {
            setDraft(invalid.join(', '));
            setError(
                invalid.length === 1
                    ? `Adresse e-mail invalide : ${invalid[0]}`
                    : `Adresses e-mail invalides : ${invalid.join(', ')}`,
            );
        } else {
            setDraft('');
            setError(null);
        }
    };

    const removeEmail = (target: string) => {
        onChange(emails.filter((item) => item !== target));
    };

    const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const value = event.target.value;
        if (/[,;\n]/.test(value)) {
            commitTokens(value);
            return;
        }
        setDraft(value);
        if (error) setError(null);
    };

    const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Enter' || event.key === 'Tab') {
            if (draft.trim()) {
                event.preventDefault();
                commitTokens(draft);
            }
        } else if (event.key === 'Backspace' && !draft && emails.length > 0) {
            removeEmail(emails[emails.length - 1]);
        }
    };

    return (
        <div className="space-y-1.5">
            <div
                className={`flex min-h-[46px] flex-wrap items-center gap-2 rounded-xl border px-3 py-2 transition-colors ${
                    error
                        ? 'border-rose-500/60 bg-white/5'
                        : 'border-white/10 bg-white/5 focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/20'
                } ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
            >
                {emails.map((email) => (
                    <span
                        key={email}
                        className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-primary/30 bg-primary/15 px-2.5 py-1 text-xs font-semibold text-white"
                    >
                        <span className="truncate">{email}</span>
                        {!disabled && (
                            <button
                                type="button"
                                onClick={() => removeEmail(email)}
                                aria-label={`Retirer ${email}`}
                                className="shrink-0 rounded-full p-0.5 text-slate-300 transition-colors hover:bg-white/15 hover:text-white"
                            >
                                <X size={12} />
                            </button>
                        )}
                    </span>
                ))}
                <div className="flex min-w-[180px] flex-1 items-center gap-2">
                    <input
                        type="email"
                        value={draft}
                        disabled={disabled}
                        onChange={handleChange}
                        onKeyDown={handleKeyDown}
                        onBlur={() => {
                            if (draft.trim()) commitTokens(draft);
                        }}
                        placeholder={emails.length === 0 ? placeholder : trWeb('web_text.ajouter_une_autre_adresse_1d2b12', 'Ajouter une autre adresse…')}
                        aria-label={ariaLabel}
                        aria-invalid={Boolean(error)}
                        className="min-w-0 flex-1 bg-transparent py-0.5 text-sm text-white outline-none placeholder:text-slate-500"
                    />
                    {draft.trim() && !disabled ? (
                        <button
                            type="button"
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => commitTokens(draft)}
                            aria-label="Ajouter l'adresse e-mail"
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-primary/20 px-2 py-1 text-xs font-bold text-primary transition-colors hover:bg-primary/30"
                        >
                            <Plus size={13} />
                            {trWeb('web_text.ajouter_87c57e', 'Ajouter')} </button>
                    ) : null}
                </div>
            </div>
            <p className="text-[11px] text-slate-500">
                {trWeb('web_text.appuyez_sur_entree_virgule_ou_espace_d08759', 'Appuyez sur Entrée, virgule ou espace pour ajouter une adresse.')} </p>
            {error ? (
                <p role="alert" className="text-xs font-semibold text-rose-400">
                    {error}
                </p>
            ) : null}
        </div>
    );
}
