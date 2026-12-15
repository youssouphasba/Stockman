import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useTheme } from '../contexts/ThemeContext';
import { syncService } from '../services/sync';
import { getRestaurantPendingSyncCount } from '../services/restaurantOffline';
import { BorderRadius } from '../constants/theme';

type Props = {
  onSynced?: () => void;
};

export default function OfflineSyncBanner({ onSynced }: Props) {
  const { colors } = useTheme();
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setPendingCount(await getRestaurantPendingSyncCount());
    } catch {
      setPendingCount(0);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  if (pendingCount === 0) return null;

  const handleSync = async () => {
    setSyncing(true);
    try {
      await syncService.processQueue();
      await refresh();
      onSynced?.();
    } finally {
      setSyncing(false);
    }
  };

  return (
    <View style={[styles.banner, { borderColor: colors.warning + '50', backgroundColor: colors.warning + '18' }]}>
      <View style={styles.left}>
        <Ionicons name="cloud-offline-outline" size={16} color={colors.warning} />
        <Text style={{ color: colors.text, fontSize: 12, fontWeight: '600', flex: 1 }}>
          {pendingCount} action{pendingCount > 1 ? 's' : ''} hors-ligne en attente de synchronisation
        </Text>
      </View>
      <TouchableOpacity onPress={() => void handleSync()} disabled={syncing}>
        <Text style={{ color: colors.warning, fontSize: 12, fontWeight: '800' }}>
          {syncing ? 'Synchro...' : 'Synchroniser'}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 10,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
  },
  left: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
});
