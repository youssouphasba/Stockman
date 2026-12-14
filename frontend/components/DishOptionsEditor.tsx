import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { Product, ProductComboComponent, ProductModifierGroup } from '../services/api';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';

type Props = {
  modifierGroups: ProductModifierGroup[];
  comboComponents: ProductComboComponent[];
  catalogProducts: Product[];
  onChangeModifiers: (groups: ProductModifierGroup[]) => void;
  onChangeCombos: (components: ProductComboComponent[]) => void;
};

export default function DishOptionsEditor({
  modifierGroups,
  comboComponents,
  catalogProducts,
  onChangeModifiers,
  onChangeCombos,
}: Props) {
  const { colors } = useTheme();
  const [expanded, setExpanded] = useState(modifierGroups.length > 0 || comboComponents.length > 0);
  const [newGroupName, setNewGroupName] = useState('');
  const [optionDrafts, setOptionDrafts] = useState<Record<string, { name: string; price: string }>>({});
  const [newComboLabel, setNewComboLabel] = useState('');

  const addGroup = () => {
    if (!newGroupName.trim()) return;
    onChangeModifiers([
      ...modifierGroups,
      {
        id: `grp_${Date.now()}`,
        name: newGroupName.trim(),
        required: false,
        multi_select: true,
        options: [],
      },
    ]);
    setNewGroupName('');
  };

  const addOptionToGroup = (groupId: string) => {
    const draft = optionDrafts[groupId];
    if (!draft?.name?.trim()) return;
    const priceDelta = parseFloat((draft.price || '0').replace(',', '.')) || 0;
    onChangeModifiers(
      modifierGroups.map((g) =>
        g.id === groupId
          ? {
              ...g,
              options: [
                ...(g.options || []),
                { id: `opt_${Date.now()}`, name: draft.name.trim(), price_delta: Math.max(0, priceDelta) },
              ],
            }
          : g
      )
    );
    setOptionDrafts((prev) => ({ ...prev, [groupId]: { name: '', price: '' } }));
  };

  const addComboComponent = () => {
    if (!newComboLabel.trim()) return;
    onChangeCombos([
      ...comboComponents,
      {
        id: `cmp_${Date.now()}`,
        label: newComboLabel.trim(),
        required: true,
        product_ids: [],
      },
    ]);
    setNewComboLabel('');
  };

  const toggleComboProduct = (compId: string, productId: string) => {
    onChangeCombos(
      comboComponents.map((c) => {
        if (c.id !== compId) return c;
        const exists = c.product_ids.includes(productId);
        return {
          ...c,
          product_ids: exists ? c.product_ids.filter((id) => id !== productId) : [...c.product_ids, productId],
        };
      })
    );
  };

  return (
    <View style={[styles.container, { borderColor: colors.glassBorder, backgroundColor: colors.glass }]}>
      <TouchableOpacity onPress={() => setExpanded((e) => !e)} style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: colors.text }]}>Options, suppléments & formule</Text>
          <Text style={{ color: colors.textMuted, fontSize: FontSize.xs }}>
            Sauces, cuissons, suppléments payants ou boisson de formule ({modifierGroups.length + comboComponents.length})
          </Text>
        </View>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
      </TouchableOpacity>

      {expanded && (
        <View style={{ gap: Spacing.md, marginTop: Spacing.sm }}>
          {/* Modifier groups */}
          <View style={{ gap: 8 }}>
            <Text style={[styles.subTitle, { color: colors.text }]}>Options & Suppléments</Text>
            {modifierGroups.map((group) => {
              const draft = optionDrafts[group.id] || { name: '', price: '' };
              return (
                <View key={group.id} style={[styles.box, { borderColor: colors.divider, backgroundColor: colors.bgMid }]}>
                  <View style={styles.rowBetween}>
                    <Text style={{ color: colors.text, fontWeight: '700', fontSize: FontSize.sm }}>{group.name}</Text>
                    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                      <TouchableOpacity
                        onPress={() => onChangeModifiers(modifierGroups.map((g) => g.id === group.id ? { ...g, required: !g.required } : g))}
                      >
                        <Text style={{ color: group.required ? colors.warning : colors.textMuted, fontSize: 11, fontWeight: '700' }}>
                          {group.required ? 'Obligatoire' : 'Facultatif'}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => onChangeModifiers(modifierGroups.filter((g) => g.id !== group.id))}
                      >
                        <Ionicons name="trash-outline" size={16} color={colors.danger} />
                      </TouchableOpacity>
                    </View>
                  </View>

                  <View style={styles.chipsWrap}>
                    {(group.options || []).map((opt) => (
                      <TouchableOpacity
                        key={opt.id}
                        onPress={() => onChangeModifiers(modifierGroups.map((g) => g.id === group.id ? { ...g, options: g.options.filter((o) => o.id !== opt.id) } : g))}
                        style={[styles.chip, { borderColor: colors.glassBorder, backgroundColor: colors.glass }]}
                      >
                        <Text style={{ color: colors.text, fontSize: 11, fontWeight: '600' }}>
                          {opt.name}{opt.price_delta > 0 ? ` (+${opt.price_delta})` : ''} ×
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <View style={styles.inlineForm}>
                    <TextInput
                      value={draft.name}
                      onChangeText={(v) => setOptionDrafts((prev) => ({ ...prev, [group.id]: { ...draft, name: v } }))}
                      placeholder="Ex. : Fromage, Algérienne..."
                      placeholderTextColor={colors.textMuted}
                      style={[styles.smallInput, { flex: 2, color: colors.text, borderColor: colors.divider }]}
                    />
                    <TextInput
                      value={draft.price}
                      onChangeText={(v) => setOptionDrafts((prev) => ({ ...prev, [group.id]: { ...draft, price: v } }))}
                      placeholder="+ Prix"
                      keyboardType="numeric"
                      placeholderTextColor={colors.textMuted}
                      style={[styles.smallInput, { flex: 1, color: colors.text, borderColor: colors.divider }]}
                    />
                    <TouchableOpacity onPress={() => addOptionToGroup(group.id)} style={[styles.addMiniBtn, { backgroundColor: colors.primary }]}>
                      <Ionicons name="add" size={16} color="#fff" />
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}

            <View style={styles.inlineForm}>
              <TextInput
                value={newGroupName}
                onChangeText={setNewGroupName}
                placeholder="Nouveau groupe (ex. : Sauces, Suppléments)"
                placeholderTextColor={colors.textMuted}
                style={[styles.smallInput, { flex: 1, color: colors.text, borderColor: colors.divider }]}
              />
              <TouchableOpacity onPress={addGroup} style={[styles.addTextBtn, { backgroundColor: colors.primary + '22', borderColor: colors.primary }]}>
                <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>+ Groupe</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Combo components */}
          <View style={{ gap: 8 }}>
            <Text style={[styles.subTitle, { color: colors.text }]}>Formule / Menu (déstocke le choix)</Text>
            {comboComponents.map((comp) => (
              <View key={comp.id} style={[styles.box, { borderColor: colors.divider, backgroundColor: colors.bgMid }]}>
                <View style={styles.rowBetween}>
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: FontSize.sm }}>{comp.label}</Text>
                  <TouchableOpacity onPress={() => onChangeCombos(comboComponents.filter((c) => c.id !== comp.id))}>
                    <Ionicons name="trash-outline" size={16} color={colors.danger} />
                  </TouchableOpacity>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {catalogProducts.slice(0, 40).map((prod) => {
                    const selected = comp.product_ids.includes(prod.product_id);
                    return (
                      <TouchableOpacity
                        key={prod.product_id}
                        onPress={() => toggleComboProduct(comp.id, prod.product_id)}
                        style={[
                          styles.chip,
                          {
                            borderColor: selected ? colors.primary : colors.divider,
                            backgroundColor: selected ? colors.primary + '22' : 'transparent',
                          },
                        ]}
                      >
                        <Text style={{ color: selected ? colors.primary : colors.textSecondary, fontSize: 11, fontWeight: '600' }}>
                          {prod.name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            ))}

            <View style={styles.inlineForm}>
              <TextInput
                value={newComboLabel}
                onChangeText={setNewComboLabel}
                placeholder="Ex. : Boisson au choix, Accompagnement..."
                placeholderTextColor={colors.textMuted}
                style={[styles.smallInput, { flex: 1, color: colors.text, borderColor: colors.divider }]}
              />
              <TouchableOpacity onPress={addComboComponent} style={[styles.addTextBtn, { backgroundColor: colors.secondary + '22', borderColor: colors.secondary }]}>
                <Text style={{ color: colors.secondary, fontSize: 12, fontWeight: '700' }}>+ Choix formule</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { borderRadius: BorderRadius.md, borderWidth: 1, padding: Spacing.sm, marginBottom: Spacing.md },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: FontSize.sm, fontWeight: '700' },
  subTitle: { fontSize: FontSize.xs, fontWeight: '800', textTransform: 'uppercase' },
  box: { borderRadius: BorderRadius.sm, borderWidth: 1, padding: 10, gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: BorderRadius.full, borderWidth: 1 },
  inlineForm: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  smallInput: { borderWidth: 1, borderRadius: BorderRadius.sm, paddingHorizontal: 10, paddingVertical: 7, fontSize: 12 },
  addMiniBtn: { width: 34, height: 34, borderRadius: BorderRadius.sm, alignItems: 'center', justifyContent: 'center' },
  addTextBtn: { borderWidth: 1, borderRadius: BorderRadius.sm, paddingHorizontal: 10, paddingVertical: 8 },
});
