import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { Product, ProductComboComponent, ProductModifierGroup } from '../services/api';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import i18n from '../services/i18n';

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
  const [optionDrafts, setOptionDrafts] = useState<
    Record<string, { name: string; price: string; linkedProductId?: string; linkedQty?: string; showStockPicker?: boolean }>
  >({});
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
    const linkedId = draft.linkedProductId || null;
    const parsedLinkedQty = parseFloat((draft.linkedQty || '1').replace(',', '.'));
    const linkedQty = linkedId ? (Number.isFinite(parsedLinkedQty) && parsedLinkedQty > 0 ? parsedLinkedQty : 1) : null;
    onChangeModifiers(
      modifierGroups.map((g) =>
        g.id === groupId
          ? {
              ...g,
              options: [
                ...(g.options || []),
                {
                  id: `opt_${Date.now()}`,
                  name: draft.name.trim(),
                  price_delta: Math.max(0, priceDelta),
                  linked_product_id: linkedId,
                  linked_quantity: linkedQty,
                },
              ],
            }
          : g
      )
    );
    setOptionDrafts((prev) => ({
      ...prev,
      [groupId]: { name: '', price: '', linkedProductId: '', linkedQty: '1', showStockPicker: false },
    }));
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
          <Text style={[styles.title, { color: colors.text }]}>{i18n.t('dish_options.options_supplements_formule', { defaultValue: "Options, suppléments & formule" }) }</Text>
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
            <Text style={[styles.subTitle, { color: colors.text }]}>{i18n.t('dish_options.options_supplements', { defaultValue: "Options & Suppléments" }) }</Text>
            {modifierGroups.map((group) => {
              const draft = optionDrafts[group.id] || { name: '', price: '' };
              return (
                <View key={group.id} style={[styles.box, { borderColor: colors.divider, backgroundColor: colors.bgMid }]}>
                  <View style={styles.rowBetween}>
                    <Text style={{ color: colors.text, fontWeight: '700', fontSize: FontSize.sm }}>{group.name}</Text>
                    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                      <TouchableOpacity
                        onPress={() => onChangeModifiers(modifierGroups.map((g) => g.id === group.id ? { ...g, multi_select: !(g.multi_select !== false) } : g))}
                      >
                        <Text style={{ color: group.multi_select !== false ? colors.info : colors.primary, fontSize: 11, fontWeight: '700' }}>
                          {group.multi_select !== false ? 'Choix multiple' : 'Choix unique'}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => onChangeModifiers(modifierGroups.map((g) => g.id === group.id ? { ...g, required: !g.required } : g))}
                      >
                        <Text style={{ color: group.required ? colors.warning : colors.textMuted, fontSize: 11, fontWeight: '700' }}>
                          {group.required ? i18n.t('dish_options.obligatoire', { defaultValue: "Obligatoire" }) : i18n.t('dish_options.facultatif', { defaultValue: "Facultatif" })}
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
                    {(group.options || []).map((opt) => {
                      const linkedProd = opt.linked_product_id
                        ? catalogProducts.find((p) => p.product_id === opt.linked_product_id)
                        : null;
                      return (
                        <TouchableOpacity
                          key={opt.id}
                          onPress={() => onChangeModifiers(modifierGroups.map((g) => g.id === group.id ? { ...g, options: g.options.filter((o) => o.id !== opt.id) } : g))}
                          style={[styles.chip, { borderColor: colors.glassBorder, backgroundColor: colors.glass }]}
                        >
                          <Text style={{ color: colors.text, fontSize: 11, fontWeight: '600' }}>
                            {opt.name}
                            {opt.price_delta > 0 ? ` (+${opt.price_delta})` : ''}
                            {linkedProd ? ` · ${linkedProd.name} ×${opt.linked_quantity ?? 1}` : ''}
                            {' ×'}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  <View style={styles.inlineForm}>
                    <TextInput
                      value={draft.name}
                      onChangeText={(v) => setOptionDrafts((prev) => ({ ...prev, [group.id]: { ...draft, name: v } }))}
                      placeholder={i18n.t('dish_options.ex_fromage_algerienne', { defaultValue: "Ex. : Fromage, Algérienne..." })}
                      placeholderTextColor={colors.textMuted}
                      style={[styles.smallInput, { flex: 2, color: colors.text, borderColor: colors.divider }]}
                    />
                    <TextInput
                      value={draft.price}
                      onChangeText={(v) => setOptionDrafts((prev) => ({ ...prev, [group.id]: { ...draft, price: v } }))}
                      placeholder={i18n.t('dish_options.prix', { defaultValue: "+ Prix" })}
                      keyboardType="numeric"
                      placeholderTextColor={colors.textMuted}
                      style={[styles.smallInput, { flex: 1, color: colors.text, borderColor: colors.divider }]}
                    />
                    <TouchableOpacity
                      onPress={() =>
                        setOptionDrafts((prev) => ({
                          ...prev,
                          [group.id]: { ...draft, showStockPicker: !draft.showStockPicker },
                        }))
                      }
                      style={[
                        styles.addMiniBtn,
                        {
                          borderWidth: 1,
                          borderColor: draft.linkedProductId ? colors.primary : colors.divider,
                          backgroundColor: draft.linkedProductId ? colors.primary + '22' : 'transparent',
                        },
                      ]}
                    >
                      <Ionicons
                        name="cube-outline"
                        size={16}
                        color={draft.linkedProductId ? colors.primary : colors.textMuted}
                      />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => addOptionToGroup(group.id)} style={[styles.addMiniBtn, { backgroundColor: colors.primary }]}>
                      <Ionicons name="add" size={16} color="#fff" />
                    </TouchableOpacity>
                  </View>

                  {draft.showStockPicker && (
                    <View style={{ gap: 6, paddingTop: 4 }}>
                      <Text style={{ color: colors.textMuted, fontSize: 11 }}>
                        Déstockage lié (optionnel) :
                      </Text>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                        <TouchableOpacity
                          onPress={() =>
                            setOptionDrafts((prev) => ({
                              ...prev,
                              [group.id]: { ...draft, linkedProductId: '', linkedQty: '1' },
                            }))
                          }
                          style={[
                            styles.chip,
                            {
                              borderColor: !draft.linkedProductId ? colors.primary : colors.divider,
                              backgroundColor: !draft.linkedProductId ? colors.primary + '22' : 'transparent',
                            },
                          ]}
                        >
                          <Text style={{ color: !draft.linkedProductId ? colors.primary : colors.textMuted, fontSize: 11 }}>
                            Aucun
                          </Text>
                        </TouchableOpacity>
                        {catalogProducts.slice(0, 40).map((prod) => {
                          const isSelected = draft.linkedProductId === prod.product_id;
                          return (
                            <TouchableOpacity
                              key={prod.product_id}
                              onPress={() =>
                                setOptionDrafts((prev) => ({
                                  ...prev,
                                  [group.id]: { ...draft, linkedProductId: prod.product_id, linkedQty: draft.linkedQty || '1' },
                                }))
                              }
                              style={[
                                styles.chip,
                                {
                                  borderColor: isSelected ? colors.primary : colors.divider,
                                  backgroundColor: isSelected ? colors.primary + '22' : 'transparent',
                                },
                              ]}
                            >
                              <Text style={{ color: isSelected ? colors.primary : colors.textSecondary, fontSize: 11, fontWeight: '600' }}>
                                {prod.name}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                      {Boolean(draft.linkedProductId) && (
                        <View style={styles.inlineForm}>
                          <Text style={{ color: colors.textMuted, fontSize: 11 }}>{i18n.t('dish_options.quantite_destockee', { defaultValue: "Quantité déstockée :" }) }</Text>
                          <TextInput
                            value={draft.linkedQty || '1'}
                            onChangeText={(v) =>
                              setOptionDrafts((prev) => ({ ...prev, [group.id]: { ...draft, linkedQty: v } }))
                            }
                            keyboardType="numeric"
                            placeholder="1"
                            placeholderTextColor={colors.textMuted}
                            style={[styles.smallInput, { width: 70, color: colors.text, borderColor: colors.divider }]}
                          />
                        </View>
                      )}
                    </View>
                  )}
                </View>
              );
            })}

            <View style={styles.inlineForm}>
              <TextInput
                value={newGroupName}
                onChangeText={setNewGroupName}
                placeholder={i18n.t('dish_options.nouveau_groupe_ex_sauces_supplements', { defaultValue: "Nouveau groupe (ex. : Sauces, Suppléments)" })}
                placeholderTextColor={colors.textMuted}
                style={[styles.smallInput, { flex: 1, color: colors.text, borderColor: colors.divider }]}
              />
              <TouchableOpacity onPress={addGroup} style={[styles.addTextBtn, { backgroundColor: colors.primary + '22', borderColor: colors.primary }]}>
                <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>{i18n.t('dish_options.groupe', { defaultValue: "+ Groupe" }) }</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Combo components */}
          <View style={{ gap: 8 }}>
            <Text style={[styles.subTitle, { color: colors.text }]}>{i18n.t('dish_options.formule_menu_destocke_le_choix', { defaultValue: "Formule / Menu (déstocke le choix)" }) }</Text>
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
                placeholder={i18n.t('dish_options.ex_boisson_au_choix_accompagnement', { defaultValue: "Ex. : Boisson au choix, Accompagnement..." })}
                placeholderTextColor={colors.textMuted}
                style={[styles.smallInput, { flex: 1, color: colors.text, borderColor: colors.divider }]}
              />
              <TouchableOpacity onPress={addComboComponent} style={[styles.addTextBtn, { backgroundColor: colors.secondary + '22', borderColor: colors.secondary }]}>
                <Text style={{ color: colors.secondary, fontSize: 12, fontWeight: '700' }}>{i18n.t('dish_options.choix_formule', { defaultValue: "+ Choix formule" }) }</Text>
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
