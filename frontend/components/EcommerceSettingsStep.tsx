import React, { useState } from 'react';
import { LayoutChangeEvent, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FontSize, Spacing } from '../constants/theme';

type EcommerceStepProps = {
  title: string;
  summary: string;
  icon: string;
  incomplete?: boolean;
  guide?: { todo: string; where: string; impact: string };
  open: boolean;
  hidden?: boolean;
  backLabel?: string;
  onToggle: () => void;
  onLayout?: (event: LayoutChangeEvent) => void;
  // Styles de l'écran Paramètres, pour garder la même apparence que les autres réglages.
  styles: Record<string, any>;
  colors: any;
  children: React.ReactNode;
};

// Rubrique focalisée du site e-commerce : la liste montre un résumé d'une ligne par rubrique ;
// dès qu'une rubrique s'ouvre, elle occupe seule l'espace avec un bouton retour.
// Le contenu n'est monté qu'à la première ouverture, puis reste monté pour ne perdre aucune saisie.
export default function EcommerceSettingsStep({
  title,
  summary,
  icon,
  incomplete = false,
  guide,
  open,
  hidden = false,
  backLabel = 'Toutes les rubriques',
  onToggle,
  onLayout,
  styles,
  colors,
  children,
}: EcommerceStepProps) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);

  if (hidden) {
    return mounted ? <View style={{ display: 'none' }}>{children}</View> : null;
  }

  if (open) {
    return (
      <View onLayout={onLayout} style={{ gap: Spacing.sm, paddingBottom: Spacing.md }}>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={onToggle}
          activeOpacity={0.75}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, alignSelf: 'flex-start' }}
        >
          <Ionicons name="arrow-back" size={18} color={colors.primary} />
          <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '700' }}>{backLabel}</Text>
        </TouchableOpacity>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingBottom: Spacing.xs }}>
          <Ionicons name={icon as any} size={22} color={colors.primary} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text accessibilityRole="header" style={[styles.settingLabel, { fontSize: FontSize.md, fontWeight: '800' }]}>{title}</Text>
            <Text numberOfLines={1} style={[styles.settingDesc, incomplete && { color: colors.warning }]}>{summary}</Text>
          </View>
        </View>
        {guide ? (
          <Text style={[styles.settingDesc, { fontSize: 12, lineHeight: 16 }]}>
            {guide.todo} Visible : {guide.where}
          </Text>
        ) : null}
        {children}
      </View>
    );
  }

  return (
    <View onLayout={onLayout} style={{ borderTopWidth: 1, borderTopColor: colors.divider }}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityState={{ expanded: false }}
        onPress={onToggle}
        activeOpacity={0.85}
        style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 60, paddingVertical: Spacing.sm }}
      >
        <Ionicons name={icon as any} size={22} color={colors.primary} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.settingLabel, { fontWeight: '600' }]}>{title}</Text>
          <Text numberOfLines={1} style={[styles.settingDesc, incomplete && { color: colors.warning }]}>{summary}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
      </TouchableOpacity>
      {mounted ? <View style={{ display: 'none' }}>{children}</View> : null}
    </View>
  );
}
