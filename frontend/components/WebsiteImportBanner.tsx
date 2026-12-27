import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useTheme } from '../contexts/ThemeContext';
import { dataMigration, type WebsiteImportJob } from '../services/api';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import DataMigrationModal from './DataMigrationModal';
import i18n from '../services/i18n';

type Props = {
  onImported?: () => void;
};

export default function WebsiteImportBanner({ onImported }: Props) {
  const { colors } = useTheme();
  const [job, setJob] = useState<WebsiteImportJob | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const startPolling = useCallback((jobId: string) => {
    stopPolling();
    pollRef.current = setInterval(() => {
      void dataMigration.getWebsiteJob(jobId)
        .then((updated) => {
          setJob(updated);
          if (updated.status !== 'running') stopPolling();
        })
        .catch(() => stopPolling());
    }, 3000);
  }, [stopPolling]);

  const loadLatest = useCallback(async () => {
    try {
      const res = await dataMigration.getLatestWebsiteJob();
      const latest = res?.job || null;
      setJob(latest);
      if (latest?.status === 'running' && latest.job_id) {
        startPolling(latest.job_id);
      } else {
        stopPolling();
      }
    } catch {
      // Silently ignore when offline or unavailable
    }
  }, [startPolling, stopPolling]);

  useFocusEffect(
    useCallback(() => {
      void loadLatest();
      return () => stopPolling();
    }, [loadLatest, stopPolling]),
  );

  useEffect(() => () => stopPolling(), [stopPolling]);

  async function handleDismiss() {
    if (!job || dismissing) return;
    setDismissing(true);
    stopPolling();
    try {
      await dataMigration.dismissWebsiteJob(job.job_id);
    } catch {
      // Hide locally even if network fails
    } finally {
      setJob(null);
      setDismissing(false);
    }
  }

  if (!job) return null;

  const productTable = (job.draft?.tables || []).find((t) => t.kind === 'products');
  const readyCount = (productTable?.products_ready || 0) + (productTable?.products_to_update || 0);
  const collectionsCount = job.draft?.website_collections_count || job.collections_found || 0;
  const domainLabel = job.domain || job.source_url;
  const tone =
    job.status === 'completed'
      ? colors.success
      : job.status === 'failed'
        ? colors.warning
        : colors.info;

  return (
    <>
      <View
        style={[
          styles.card,
          { borderColor: `${tone}55`, backgroundColor: `${tone}14` },
        ]}
      >
        <View style={styles.topRow}>
          {job.status === 'running' ? (
            <ActivityIndicator size="small" color={tone} style={{ marginTop: 2 }} />
          ) : (
            <Ionicons
              name={job.status === 'completed' ? 'checkmark-circle' : 'alert-circle'}
              size={20}
              color={tone}
              style={{ marginTop: 1 }}
            />
          )}
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.title, { color: colors.text }]}>
              {job.status === 'running'
                ? i18n.t('website_import.preparation_depuis', { domain: domainLabel, defaultValue: "Préparation depuis {{domain}}…" })
                : job.status === 'completed'
                  ? i18n.t('website_import.catalogue_pret', { domain: domainLabel, defaultValue: "Catalogue de {{domain}} prêt !" })
                  : i18n.t('website_import.import_interrompu', { domain: domainLabel, defaultValue: "Import depuis {{domain}} interrompu" })}
            </Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              {job.status === 'running'
                ? `${job.stage || i18n.t('website_import.analyse_en_arriere_plan', { defaultValue: "Analyse en arrière-plan…" })}${(job.discovered || 0) > 0 ? ` (${job.extracted || 0}/${job.discovered})` : ''}`
                : job.status === 'completed'
                  ? i18n.t('website_import.resume_pret', { products: readyCount, collections: collectionsCount, defaultValue: "{{products}} produit(s) préparé(s) · {{collections}} collection(s). Rien n’est enregistré avant votre validation." })
                  : (job.error || i18n.t('website_import.impossible_de_lire_ce_site_automatiquement', { defaultValue: "Impossible de lire ce site automatiquement." }))}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => void handleDismiss()}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel={i18n.t('supplier_catalog_screen.masquer', { defaultValue: "Masquer" })}
          >
            <Ionicons name="close" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        </View>

        {job.status === 'completed' && job.draft && (
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: colors.success }]}
            onPress={() => setModalVisible(true)}
          >
            <Ionicons name="globe-outline" size={16} color="#fff" />
            <Text style={styles.actionBtnText}>{i18n.t('data_migration.signup_prep_action', { defaultValue: "Vérifier et importer" }) }</Text>
          </TouchableOpacity>
        )}

        {job.status === 'failed' && (
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: colors.warning }]}
            onPress={() => setModalVisible(true)}
          >
            <Ionicons name="create-outline" size={16} color="#fff" />
            <Text style={styles.actionBtnText}>{i18n.t('data_migration.signup_prep_fix', { defaultValue: "Corriger l’adresse / CSV" }) }</Text>
          </TouchableOpacity>
        )}
      </View>

      <DataMigrationModal
        visible={modalVisible}
        initialDraft={job.status === 'completed' ? job.draft : null}
        initialMode={job.status === 'failed' ? 'website' : 'home'}
        initialWebsiteUrl={job.status === 'failed' ? job.source_url : ''}
        onClose={() => {
          setModalVisible(false);
          void loadLatest();
        }}
        onImported={() => {
          setModalVisible(false);
          setJob(null);
          onImported?.();
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    padding: Spacing.sm + 4,
    marginBottom: Spacing.sm + 2,
    gap: Spacing.sm,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  title: {
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: FontSize.xs,
    lineHeight: 17,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: BorderRadius.sm,
    paddingVertical: Spacing.xs + 4,
    paddingHorizontal: Spacing.md,
  },
  actionBtnText: {
    color: '#fff',
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
});
