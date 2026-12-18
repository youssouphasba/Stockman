import React from 'react';
import { Switch, Text, TextInput, View } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { FontSize, Spacing } from '../constants/theme';
import {
  invoiceCountry,
  invoiceLegalFieldsFor,
  type InvoiceLegalValues,
} from '../utils/invoiceLegal';

type Props = {
  values: InvoiceLegalValues;
  fallbackCountry?: string | null;
  inputStyle: any;
  onChange: (key: string, value: string | boolean) => void;
};

// Champs des mentions obligatoires de facture, selon le pays de l'établissement.
export default function InvoiceLegalFields({ values, fallbackCountry, inputStyle, onChange }: Props) {
  const { colors } = useTheme();
  const country = invoiceCountry(values, fallbackCountry);
  return (
    <View style={{ gap: Spacing.sm }}>
      <Text style={{ color: colors.textMuted, fontSize: FontSize.sm }}>
        Mentions obligatoires ({country}) : renseignez uniquement vos vrais numéros, ils seront repris tels quels sur chaque facture.
      </Text>
      {invoiceLegalFieldsFor(country).map((field) => (
        <View key={field.key} style={{ gap: 4 }}>
          {field.kind === 'boolean' ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm }}>
              <Text style={{ color: colors.text, fontSize: FontSize.sm, flex: 1 }}>{field.label}</Text>
              <Switch
                value={Boolean(values[field.key])}
                onValueChange={(value) => onChange(field.key, value)}
              />
            </View>
          ) : (
            <TextInput
              style={inputStyle}
              value={values[field.key] == null ? '' : String(values[field.key])}
              onChangeText={(value) => onChange(field.key, value)}
              placeholder={field.label}
              placeholderTextColor={colors.textMuted}
              keyboardType={field.kind === 'number' ? 'numeric' : 'default'}
              autoCapitalize={field.key === 'invoice_country_code' ? 'characters' : 'none'}
            />
          )}
          {field.hint ? (
            <Text style={{ color: colors.textMuted, fontSize: FontSize.xs }}>{field.hint}</Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}
