import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import i18n from '../services/i18n';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;

type EmailTagsInputProps = {
  emails: string[];
  onChange: (emails: string[]) => void;
  placeholder?: string;
  accessibilityLabel?: string;
  editable?: boolean;
};

export default function EmailTagsInput({
  emails,
  onChange,
  placeholder = i18n.t('email_tags.ajouter_une_adresse_e_mail', { defaultValue: "Ajouter une adresse e-mail…" }),
  accessibilityLabel = 'Adresses e-mail destinataires',
  editable = true,
}: EmailTagsInputProps) {
  const { colors } = useTheme();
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
          ? i18n.t('email_tags.adresse_invalide', { email: invalid[0], defaultValue: "Adresse invalide : {{email}}" })
          : `Adresses invalides : ${invalid.join(', ')}`,
      );
    } else {
      setDraft('');
      setError(null);
    }
  };

  const handleChangeText = (value: string) => {
    if (/[,;\n]/.test(value)) {
      commitTokens(value);
      return;
    }
    setDraft(value);
    if (error) setError(null);
  };

  const removeEmail = (target: string) => {
    onChange(emails.filter((item) => item !== target));
  };

  return (
    <View style={{ gap: 6 }}>
      {emails.length > 0 ? (
        <View style={styles.tagsWrap}>
          {emails.map((email) => (
            <View
              key={email}
              style={[
                styles.tag,
                {
                  backgroundColor: colors.primary + '18',
                  borderColor: colors.primary + '44',
                },
              ]}
            >
              <Text style={[styles.tagText, { color: colors.text }]} numberOfLines={1}>
                {email}
              </Text>
              {editable ? (
                <TouchableOpacity
                  onPress={() => removeEmail(email)}
                  accessibilityLabel={i18n.t('email_tags.retirer', { email, defaultValue: "Retirer {{email}}" })}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="close-circle" size={16} color={colors.textMuted} />
                </TouchableOpacity>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}

      <View
        style={[
          styles.inputRow,
          {
            backgroundColor: colors.glass,
            borderColor: error ? colors.danger : colors.divider,
          },
        ]}
      >
        <TextInput
          style={[styles.input, { color: colors.text }]}
          value={draft}
          onChangeText={handleChangeText}
          onSubmitEditing={() => commitTokens(draft)}
          onEndEditing={() => {
            if (draft.trim()) commitTokens(draft);
          }}
          placeholder={placeholder}
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          returnKeyType="done"
          editable={editable}
          accessibilityLabel={accessibilityLabel}
        />
        {editable ? (
          <TouchableOpacity
            onPress={() => commitTokens(draft)}
            disabled={!draft.trim()}
            accessibilityLabel={i18n.t('email_tags.ajouter_l_adresse_e_mail', { defaultValue: "Ajouter l'adresse e-mail" })}
            style={[
              styles.addButton,
              {
                backgroundColor: draft.trim() ? colors.primary : colors.divider,
                opacity: draft.trim() ? 1 : 0.5,
              },
            ]}
          >
            <Ionicons name="add" size={18} color="#fff" />
          </TouchableOpacity>
        ) : null}
      </View>

      <Text style={[styles.helper, { color: colors.textMuted }]}>
        Validez avec « + », une virgule ou la touche Entrée.
      </Text>
      {error ? (
        <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tagsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  tagText: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    flexShrink: 1,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingLeft: Spacing.md,
    paddingRight: 6,
    paddingVertical: 4,
    gap: 8,
  },
  input: {
    flex: 1,
    paddingVertical: 8,
    fontSize: FontSize.sm,
  },
  addButton: {
    width: 34,
    height: 34,
    borderRadius: BorderRadius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  helper: {
    fontSize: 11,
  },
  errorText: {
    fontSize: FontSize.xs,
    fontWeight: '600',
  },
});
