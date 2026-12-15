import React, { useEffect, useMemo, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { formatUserCurrency } from '../utils/format';
import { Product, ProductComboComponent, ProductModifierGroup } from '../services/api';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import KeyboardOverlay from './KeyboardOverlay';

export type SelectedModifierChoice = {
  group_id?: string;
  group_name: string;
  option_id?: string;
  option_name: string;
  price_delta: number;
  linked_product_id?: string | null;
  linked_quantity?: number | null;
};

export type SelectedComboChoice = {
  component_id?: string;
  label: string;
  product_id: string;
  product_name: string;
};

export type DishCustomizationResult = {
  unitPrice: number;
  selectedModifiers: SelectedModifierChoice[];
  comboChoices: SelectedComboChoice[];
  itemNotes?: string;
};

type Props = {
  visible: boolean;
  product: Product | null;
  allProducts: Product[];
  onClose: () => void;
  onConfirm: (result: DishCustomizationResult) => void;
};

export default function DishCustomizationModal({
  visible,
  product,
  allProducts,
  onClose,
  onConfirm,
}: Props) {
  const { colors } = useTheme();
  const { user } = useAuth();
  const [selectedOptionsByGroup, setSelectedOptionsByGroup] = useState<Record<string, string[]>>({});
  const [selectedComboByComponent, setSelectedComboByComponent] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');

  const modifierGroups: ProductModifierGroup[] = useMemo(
    () => (Array.isArray(product?.modifier_groups) ? product.modifier_groups : []),
    [product],
  );
  const comboComponents: ProductComboComponent[] = useMemo(
    () => (Array.isArray(product?.combo_components) ? product.combo_components : []),
    [product],
  );

  useEffect(() => {
    if (!visible || !product) return;
    const initModifiers: Record<string, string[]> = {};
    for (const group of modifierGroups) {
      if (group.required && group.options?.length > 0) {
        initModifiers[group.id] = [group.options[0].id];
      } else {
        initModifiers[group.id] = [];
      }
    }
    setSelectedOptionsByGroup(initModifiers);

    const initCombo: Record<string, string> = {};
    for (const comp of comboComponents) {
      if (comp.required && comp.product_ids?.length > 0) {
        initCombo[comp.id] = comp.product_ids[0];
      }
    }
    setSelectedComboByComponent(initCombo);
    setNote('');
  }, [visible, product, modifierGroups, comboComponents]);

  const toggleOption = (group: ProductModifierGroup, optionId: string) => {
    setSelectedOptionsByGroup((prev) => {
      const current = prev[group.id] || [];
      if (group.multi_select) {
        return {
          ...prev,
          [group.id]: current.includes(optionId)
            ? current.filter((id) => id !== optionId)
            : [...current, optionId],
        };
      }
      if (current.includes(optionId) && !group.required) {
        return { ...prev, [group.id]: [] };
      }
      return { ...prev, [group.id]: [optionId] };
    });
  };

  const selectedModifiers: SelectedModifierChoice[] = useMemo(() => {
    const out: SelectedModifierChoice[] = [];
    for (const group of modifierGroups) {
      const chosenIds = selectedOptionsByGroup[group.id] || [];
      for (const opt of group.options || []) {
        if (chosenIds.includes(opt.id)) {
          out.push({
            group_id: group.id,
            group_name: group.name,
            option_id: opt.id,
            option_name: opt.name,
            price_delta: Number(opt.price_delta || 0),
            linked_product_id: opt.linked_product_id || null,
            linked_quantity: opt.linked_product_id ? Number(opt.linked_quantity || 1) : null,
          });
        }
      }
    }
    return out;
  }, [modifierGroups, selectedOptionsByGroup]);

  const comboChoices: SelectedComboChoice[] = useMemo(() => {
    const out: SelectedComboChoice[] = [];
    for (const comp of comboComponents) {
      const chosenId = selectedComboByComponent[comp.id];
      if (!chosenId) continue;
      const p = allProducts.find((item) => item.product_id === chosenId);
      if (p) {
        out.push({
          component_id: comp.id,
          label: comp.label,
          product_id: p.product_id,
          product_name: p.name,
        });
      }
    }
    return out;
  }, [comboComponents, selectedComboByComponent, allProducts]);

  const missingRequired = useMemo(() => {
    for (const group of modifierGroups) {
      if (group.required && (selectedOptionsByGroup[group.id] || []).length === 0) {
        return true;
      }
    }
    for (const comp of comboComponents) {
      if (comp.required && !selectedComboByComponent[comp.id]) {
        return true;
      }
    }
    return false;
  }, [modifierGroups, comboComponents, selectedOptionsByGroup, selectedComboByComponent]);

  const unitPrice = useMemo(() => {
    const base = Number(product?.selling_price || 0);
    const delta = selectedModifiers.reduce((sum, m) => sum + Number(m.price_delta || 0), 0);
    return Math.max(0, Math.round((base + delta) * 100) / 100);
  }, [product, selectedModifiers]);

  const handleConfirm = () => {
    if (!product || missingRequired) return;
    const summaryParts: string[] = [];
    if (comboChoices.length > 0) {
      summaryParts.push(comboChoices.map((c) => c.product_name).join(' + '));
    }
    if (selectedModifiers.length > 0) {
      summaryParts.push(selectedModifiers.map((m) => m.option_name).join(', '));
    }
    if (note.trim()) {
      summaryParts.push(note.trim());
    }
    onConfirm({
      unitPrice,
      selectedModifiers,
      comboChoices,
      itemNotes: summaryParts.length > 0 ? summaryParts.join(' · ') : undefined,
    });
  };

  if (!visible || !product) return null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardOverlay style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.bgMid, borderColor: colors.glassBorder }]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>{product.name}</Text>
              <Text style={{ color: colors.primary, fontWeight: '800', fontSize: FontSize.md, marginTop: 2 }}>
                {formatUserCurrency(unitPrice, user)}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color={colors.text} />
            </TouchableOpacity>
          </View>

          <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: Spacing.md, paddingBottom: Spacing.sm }}>
            {comboComponents.map((comp) => {
              const options = (comp.product_ids || [])
                .map((id) => allProducts.find((p) => p.product_id === id))
                .filter((p): p is Product => Boolean(p));
              if (options.length === 0) return null;
              return (
                <View key={comp.id} style={styles.section}>
                  <Text style={[styles.sectionTitle, { color: colors.text }]}>
                    {comp.label} {comp.required ? <Text style={{ color: colors.danger }}>*</Text> : null}
                  </Text>
                  <View style={styles.chipsWrap}>
                    {options.map((opt) => {
                      const active = selectedComboByComponent[comp.id] === opt.product_id;
                      return (
                        <TouchableOpacity
                          key={opt.product_id}
                          onPress={() => setSelectedComboByComponent((prev) => ({ ...prev, [comp.id]: opt.product_id }))}
                          style={[
                            styles.chip,
                            {
                              borderColor: active ? colors.primary : colors.glassBorder,
                              backgroundColor: active ? colors.primary + '22' : colors.glass,
                            },
                          ]}
                        >
                          <Text style={{ color: active ? colors.primary : colors.text, fontWeight: active ? '700' : '500', fontSize: FontSize.sm }}>
                            {opt.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              );
            })}

            {modifierGroups.map((group) => (
              <View key={group.id} style={styles.section}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>
                  {group.name} {group.required ? <Text style={{ color: colors.danger }}>*</Text> : null}
                  {group.multi_select ? <Text style={{ color: colors.textMuted, fontSize: FontSize.xs }}> (plusieurs choix)</Text> : null}
                </Text>
                <View style={styles.chipsWrap}>
                  {(group.options || []).map((opt) => {
                    const active = (selectedOptionsByGroup[group.id] || []).includes(opt.id);
                    const delta = Number(opt.price_delta || 0);
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        onPress={() => toggleOption(group, opt.id)}
                        style={[
                          styles.chip,
                          {
                            borderColor: active ? colors.primary : colors.glassBorder,
                            backgroundColor: active ? colors.primary + '22' : colors.glass,
                          },
                        ]}
                      >
                        <Text style={{ color: active ? colors.primary : colors.text, fontWeight: active ? '700' : '500', fontSize: FontSize.sm }}>
                          {opt.name}
                          {delta > 0 ? ` (+${formatUserCurrency(delta, user)})` : ''}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            ))}

            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Note cuisine (facultatif)</Text>
              <TextInput
                value={note}
                onChangeText={setNote}
                placeholder="Ex. : sans oignons, bien cuit, sauce à part..."
                placeholderTextColor={colors.textMuted}
                style={[styles.input, { color: colors.text, borderColor: colors.glassBorder, backgroundColor: colors.inputBg }]}
              />
            </View>
          </ScrollView>

          <TouchableOpacity
            onPress={handleConfirm}
            disabled={missingRequired}
            style={[styles.confirmBtn, { backgroundColor: colors.primary, opacity: missingRequired ? 0.5 : 1 }]}
          >
            <Ionicons name="add-circle-outline" size={20} color="#fff" />
            <Text style={styles.confirmBtnText}>
              Ajouter · {formatUserCurrency(unitPrice, user)}
            </Text>
          </TouchableOpacity>
        </View>
      </KeyboardOverlay>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  card: { borderTopLeftRadius: BorderRadius.xl, borderTopRightRadius: BorderRadius.xl, borderWidth: 1, padding: Spacing.lg, gap: Spacing.md, maxHeight: '85%' },
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: Spacing.md },
  title: { fontSize: FontSize.lg, fontWeight: '800' },
  closeBtn: { padding: 4 },
  section: { gap: 8 },
  sectionTitle: { fontSize: FontSize.sm, fontWeight: '700' },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: BorderRadius.full, borderWidth: 1 },
  input: { borderWidth: 1, borderRadius: BorderRadius.md, paddingHorizontal: 12, paddingVertical: 10, fontSize: FontSize.sm },
  confirmBtn: { borderRadius: BorderRadius.lg, paddingVertical: 14, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  confirmBtnText: { color: '#fff', fontSize: FontSize.md, fontWeight: '800' },
});
