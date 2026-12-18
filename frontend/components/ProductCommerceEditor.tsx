import React from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import {
  MAX_PRODUCT_IMAGES,
  MAX_PRODUCT_OPTIONS,
  MAX_PRODUCT_VARIANTS,
  combinationCount,
  makeGalleryImagePrimary,
  optionsFromDrafts,
  regenerateVariants,
  removeGalleryImage,
  variantsTotalQuantity,
  type ProductOptionDraft,
  type ProductVariantDraft,
} from '../utils/productCommerce';

// Édition de la galerie et des variantes dans la fiche produit mobile.
// La première photo est la photo principale ; chaque variante peut montrer
// une photo de la galerie. Le serveur revérifie prix, stock et codes.

export function ProductGalleryEditor({ images, variants, uploading, resolveImage, onAddPhoto, onChange }: {
  images: string[];
  variants: ProductVariantDraft[];
  uploading: boolean;
  resolveImage: (image: string) => string;
  onAddPhoto: () => void;
  onChange: (images: string[], variants: ProductVariantDraft[]) => void;
}) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  return (
    <View style={{ marginBottom: Spacing.md }}>
      <Text style={{ color: colors.text, fontSize: FontSize.sm, fontWeight: '700', marginBottom: 6 }}>
        {t('products.gallery_title', 'Photos du produit')} ({images.length}/{MAX_PRODUCT_IMAGES})
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {images.map((image, index) => (
          <View key={`${index}-${image.slice(0, 24)}`} style={styles.thumbWrap}>
            <Image source={{ uri: resolveImage(image) }} style={styles.thumb} />
            {index === 0 && (
              <View style={styles.primaryBadge}>
                <Text style={styles.primaryBadgeText}>{t('products.gallery_primary', 'Principale')}</Text>
              </View>
            )}
            <View style={styles.thumbActions}>
              {index > 0 ? (
                <TouchableOpacity
                  accessibilityLabel={t('products.gallery_make_primary', 'Mettre en photo principale')}
                  onPress={() => {
                    const next = makeGalleryImagePrimary(images, variants, index);
                    onChange(next.images, next.variants);
                  }}
                  style={styles.thumbButton}
                >
                  <Ionicons name="star-outline" size={16} color="#fff" />
                </TouchableOpacity>
              ) : <View style={{ width: 28 }} />}
              <TouchableOpacity
                accessibilityLabel={t('products.remove_photo', 'Retirer cette photo')}
                onPress={() => {
                  const next = removeGalleryImage(images, variants, index);
                  onChange(next.images, next.variants);
                }}
                style={styles.thumbButton}
              >
                <Ionicons name="trash-outline" size={16} color="#fff" />
              </TouchableOpacity>
            </View>
          </View>
        ))}
        {images.length < MAX_PRODUCT_IMAGES && (
          <TouchableOpacity
            onPress={onAddPhoto}
            disabled={uploading}
            style={[styles.addTile, { borderColor: colors.glassBorder, backgroundColor: colors.glass }]}
          >
            {uploading ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <>
                <Ionicons name="camera-outline" size={26} color={colors.textMuted} />
                <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: '600', marginTop: 4 }}>
                  {t('products.add_photo', 'Ajouter une photo')}
                </Text>
              </>
            )}
          </TouchableOpacity>
        )}
      </ScrollView>
      <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 6, lineHeight: 15 }}>
        {t('products.gallery_help', 'La première photo est la photo principale. Les autres forment la galerie visible dans la boutique en ligne.')}
      </Text>
    </View>
  );
}

export function ProductVariantsEditor({ options, variants, images, parentSellingPrice, parentPurchasePrice, onChange }: {
  options: ProductOptionDraft[];
  variants: ProductVariantDraft[];
  images: string[];
  parentSellingPrice: number;
  parentPurchasePrice: number;
  onChange: (options: ProductOptionDraft[], variants: ProductVariantDraft[]) => void;
}) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const parsedOptions = optionsFromDrafts(options);
  const structured = parsedOptions.length > 0;
  const count = combinationCount(parsedOptions);
  const tooMany = count > MAX_PRODUCT_VARIANTS;

  const inputStyle = [styles.input, { backgroundColor: colors.bgDark, color: colors.text, borderColor: colors.glassBorder }];
  const labelStyle = { color: colors.textMuted, fontSize: 10, fontWeight: '700' as const, textTransform: 'uppercase' as const, marginBottom: 3 };

  const updateOption = (index: number, field: 'name' | 'valuesText', value: string) => {
    onChange(options.map((option, i) => (i === index ? { ...option, [field]: value } : option)), variants);
  };
  const removeOption = (index: number) => {
    onChange(
      options.filter((_, i) => i !== index),
      variants.map((variant) => ({ ...variant, option_values: [] })),
    );
  };
  const generate = () => {
    const next = regenerateVariants(parsedOptions, variants, {
      selling_price: parentSellingPrice,
      purchase_price: parentPurchasePrice,
    });
    if (next) onChange(options, next);
  };
  const updateVariant = (index: number, field: keyof ProductVariantDraft, value: any) => {
    onChange(options, variants.map((variant, i) => (i === index ? { ...variant, [field]: value } : variant)));
  };
  const parseNumber = (value: string) => {
    const parsed = parseFloat(value.replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : null;
  };
  const cycleVariantPhoto = (index: number, current: number | null | undefined) => {
    const next = current == null ? 0 : current + 1 >= images.length ? null : current + 1;
    updateVariant(index, 'image_index', next);
  };

  return (
    <View style={{ marginBottom: Spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Text style={{ color: colors.text, fontSize: FontSize.sm, fontWeight: '700' }}>
          {t('products.variants', 'Variantes')}
        </Text>
        {options.length < MAX_PRODUCT_OPTIONS && (
          <TouchableOpacity
            onPress={() => onChange([...options, { name: '', valuesText: '' }], variants)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 }}
          >
            <Ionicons name="add-circle-outline" size={18} color={colors.primary} />
            <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>
              {t('products.add_option', 'Ajouter une option (taille, couleur…)')}
            </Text>
          </TouchableOpacity>
        )}
      </View>
      <Text style={{ color: colors.textMuted, fontSize: 11, lineHeight: 15, marginVertical: 6 }}>
        {t('products.options_help', "Déclarez jusqu'à 3 options, par exemple Taille : S, M, L et Couleur : Rouge, Bleu. Chaque combinaison devient une variante avec son prix, son stock, son SKU et sa photo. Sans option, ajoutez des variantes simples avec un nom libre.")}
      </Text>

      {options.map((option, index) => (
        <View key={index} style={[styles.card, { backgroundColor: colors.glass, borderColor: colors.glassBorder }]}>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
            <View style={{ width: 110 }}>
              <Text style={labelStyle}>{t('products.option_name', 'Option')}</Text>
              <TextInput
                style={inputStyle}
                placeholder="Taille"
                placeholderTextColor={colors.textMuted}
                value={option.name}
                onChangeText={(value) => updateOption(index, 'name', value)}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={labelStyle}>{t('products.option_values', 'Valeurs, séparées par des virgules')}</Text>
              <TextInput
                style={inputStyle}
                placeholder="S, M, L"
                placeholderTextColor={colors.textMuted}
                value={option.valuesText}
                onChangeText={(value) => updateOption(index, 'valuesText', value)}
              />
            </View>
            <TouchableOpacity onPress={() => removeOption(index)} style={{ padding: 6 }} accessibilityLabel={t('products.remove_option', 'Retirer cette option')}>
              <Ionicons name="trash-outline" size={18} color={colors.danger} />
            </TouchableOpacity>
          </View>
        </View>
      ))}

      {structured && (
        <View style={{ marginVertical: 6 }}>
          <TouchableOpacity
            onPress={generate}
            disabled={tooMany}
            style={{
              alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8,
              backgroundColor: colors.primary + '18', borderWidth: 1, borderColor: colors.primary + '40',
              opacity: tooMany ? 0.4 : 1,
            }}
          >
            <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>
              {t('products.generate_variants', 'Générer les {{count}} variantes', { count })}
            </Text>
          </TouchableOpacity>
          <Text style={{ color: tooMany ? colors.danger : colors.textMuted, fontSize: 11, marginTop: 6, lineHeight: 15 }}>
            {tooMany
              ? t('products.too_many_variants', '{{count}} combinaisons dépassent le maximum de {{max}} variantes : réduisez les valeurs.', { count, max: MAX_PRODUCT_VARIANTS })
              : t('products.generate_variants_help', 'Les prix, stocks et codes déjà saisis sont conservés pour chaque combinaison connue.')}
          </Text>
        </View>
      )}

      {variants.length > 0 && (
        <Text style={{ color: colors.textMuted, fontSize: 11, marginVertical: 6 }}>
          {t('products.variants_total_stock', 'Stock total des variantes : {{count}}. Un prix laissé vide reprend le prix du produit.', { count: variantsTotalQuantity(variants) })}
        </Text>
      )}

      {variants.map((variant, index) => (
        <View
          key={variant.variant_id || `${variant.name}-${index}`}
          style={[styles.card, { backgroundColor: colors.glass, borderColor: colors.glassBorder, opacity: variant.is_active === false ? 0.6 : 1 }]}
        >
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
            <View style={{ flex: 1 }}>
              <Text style={labelStyle}>{structured ? t('products.variant', 'Variante') : t('products.variant_name', 'Nom (ex : XL, Rouge)')}</Text>
              <TextInput
                style={inputStyle}
                placeholder="XL"
                placeholderTextColor={colors.textMuted}
                value={variant.name}
                editable={!structured}
                onChangeText={(value) => updateVariant(index, 'name', value)}
              />
            </View>
            {!structured && (
              <TouchableOpacity
                onPress={() => onChange(options, variants.filter((_, i) => i !== index))}
                style={{ padding: 6 }}
                accessibilityLabel={t('products.remove_variant', 'Retirer cette variante')}
              >
                <Ionicons name="trash-outline" size={18} color={colors.danger} />
              </TouchableOpacity>
            )}
          </View>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            <View style={{ flex: 1 }}>
              <Text style={labelStyle}>{t('products.qty', 'Stock')}</Text>
              <TextInput
                style={inputStyle}
                keyboardType="numeric"
                value={String(variant.quantity ?? 0)}
                onChangeText={(value) => updateVariant(index, 'quantity', parseNumber(value) ?? 0)}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={labelStyle}>{t('products.selling', 'Prix de vente')}</Text>
              <TextInput
                style={inputStyle}
                keyboardType="numeric"
                value={variant.selling_price == null ? '' : String(variant.selling_price)}
                onChangeText={(value) => updateVariant(index, 'selling_price', parseNumber(value))}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={labelStyle}>{t('products.purchase', "Prix d'achat")}</Text>
              <TextInput
                style={inputStyle}
                keyboardType="numeric"
                value={variant.purchase_price == null ? '' : String(variant.purchase_price)}
                onChangeText={(value) => updateVariant(index, 'purchase_price', parseNumber(value))}
              />
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            <View style={{ flex: 1 }}>
              <Text style={labelStyle}>Prix barré</Text>
              <TextInput
                style={inputStyle}
                keyboardType="numeric"
                value={variant.compare_at_price == null ? '' : String(variant.compare_at_price)}
                onChangeText={(value) => updateVariant(index, 'compare_at_price', parseNumber(value))}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={labelStyle}>Poids (kg)</Text>
              <TextInput
                style={inputStyle}
                keyboardType="decimal-pad"
                value={variant.weight_kg == null ? '' : String(variant.weight_kg)}
                onChangeText={(value) => updateVariant(index, 'weight_kg', parseNumber(value))}
              />
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            <View style={{ flex: 1 }}>
              <Text style={labelStyle}>SKU</Text>
              <TextInput
                style={inputStyle}
                value={variant.sku || ''}
                onChangeText={(value) => updateVariant(index, 'sku', value || null)}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={labelStyle}>{t('products.barcode', 'Code-barres')}</Text>
              <TextInput
                style={inputStyle}
                value={variant.barcode || ''}
                onChangeText={(value) => updateVariant(index, 'barcode', value || null)}
              />
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center', marginTop: 10 }}>
            {images.length > 0 && (
              <TouchableOpacity
                onPress={() => cycleVariantPhoto(index, variant.image_index)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}
              >
                <Ionicons name="image-outline" size={17} color={colors.primary} />
                <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '600' }}>
                  {variant.image_index == null
                    ? t('products.variant_photo_primary', 'Photo : principale')
                    : t('products.variant_photo_n', 'Photo : {{n}}', { n: variant.image_index + 1 })}
                </Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={() => updateVariant(index, 'is_active', variant.is_active === false)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}
            >
              <Ionicons
                name={variant.is_active === false ? 'square-outline' : 'checkbox'}
                size={18}
                color={variant.is_active === false ? colors.textMuted : colors.primary}
              />
              <Text style={{ color: colors.text, fontSize: 12, fontWeight: '600' }}>
                {t('products.variant_on_sale', 'En vente')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      ))}

      {!structured && (
        <TouchableOpacity
          onPress={() => onChange(options, [...variants, {
            name: '', option_values: [], quantity: 0,
            selling_price: parentSellingPrice > 0 ? parentSellingPrice : null,
            purchase_price: parentPurchasePrice > 0 ? parentPurchasePrice : null,
            sku: null, barcode: null, image_index: null, is_active: true,
          }])}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8 }}
        >
          <Ionicons name="add-circle-outline" size={20} color={colors.primary} />
          <Text style={{ color: colors.primary, fontSize: FontSize.sm, fontWeight: '600' }}>
            {t('products.add_variant', 'Ajouter une variante')}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  thumbWrap: { width: 92, height: 92, borderRadius: BorderRadius.sm, overflow: 'hidden' },
  thumb: { width: '100%', height: '100%' },
  primaryBadge: {
    position: 'absolute', left: 4, top: 4, borderRadius: 4,
    backgroundColor: 'rgba(0,0,0,0.7)', paddingHorizontal: 5, paddingVertical: 2,
  },
  primaryBadgeText: { color: '#fff', fontSize: 9, fontWeight: '700' },
  thumbActions: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    flexDirection: 'row', justifyContent: 'space-between',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  thumbButton: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  addTile: {
    width: 92, height: 92, borderRadius: BorderRadius.sm, borderWidth: 1,
    borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', padding: 6,
  },
  card: { borderRadius: BorderRadius.sm, padding: Spacing.sm, borderWidth: 1, marginBottom: 8 },
  input: { borderRadius: 8, padding: 10, fontSize: 13, borderWidth: 1 },
});
