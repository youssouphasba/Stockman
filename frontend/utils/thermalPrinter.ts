import { PermissionsAndroid, Platform } from 'react-native';
import * as Print from 'expo-print';
import {
  getStockmanEscPosModule,
  isStockmanEscPosNativeAvailable,
  type EscPosBluetoothDevice,
} from '../modules/stockman-escpos';
import {
  buildCashDrawerPulse,
  buildReceiptEscPos,
  buildTestTicketEscPos,
  buildThermalReceiptHtml,
  normalizeThermalPrinterConfig,
  uint8ArrayToBase64,
  type ReceiptBuildOptions,
  type ThermalPrinterConfig,
} from './escpos';

export { isStockmanEscPosNativeAvailable };

async function ensureAndroidBluetoothPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  if (Platform.Version < 31) return true;
  try {
    const result = await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
    ]);
    return result[PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT] === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

export async function discoverMobilePrinters(mode: 'bluetooth' | 'ble'): Promise<EscPosBluetoothDevice[]> {
  const mod = getStockmanEscPosModule();
  if (!mod) {
    throw new Error("La recherche Bluetooth directe nécessite la nouvelle version de l'application (build natif).");
  }
  if (Platform.OS === 'android') {
    const granted = await ensureAndroidBluetoothPermission();
    if (!granted) {
      throw new Error("Autorisez l'accès Bluetooth pour afficher les imprimantes appairées.");
    }
    return mod.listBondedBluetoothDevices();
  }
  if (mode === 'ble' && mod.scanBlePrinters) {
    return mod.scanBlePrinters(4000);
  }
  return mod.listBondedBluetoothDevices();
}

async function dispatchEscPosMobile(bytes: Uint8Array, config: ThermalPrinterConfig): Promise<void> {
  const mod = getStockmanEscPosModule();
  if (!mod) {
    throw new Error("L'impression directe ESC/POS nécessite le nouveau build natif mobile. En attendant, choisissez « Système 58/80 mm ».");
  }
  const base64 = uint8ArrayToBase64(bytes);

  if (config.connection_type === 'lan') {
    if (!config.lan_host.trim()) {
      throw new Error("Renseignez l'adresse IP de votre imprimante Wi-Fi / LAN dans Réglages.");
    }
    await mod.sendTcp(config.lan_host.trim(), config.lan_port || 9100, base64, 5000);
    return;
  }

  if (config.connection_type === 'bluetooth' || config.connection_type === 'ble') {
    if (!config.bluetooth_address.trim()) {
      throw new Error("Sélectionnez d'abord votre imprimante Bluetooth dans Réglages.");
    }
    if (Platform.OS === 'android') {
      const granted = await ensureAndroidBluetoothPermission();
      if (!granted) {
        throw new Error("Autorisez l'accès Bluetooth pour imprimer.");
      }
      if (!mod.sendBluetoothClassic) {
        throw new Error("Bluetooth Classic non disponible dans ce binaire.");
      }
      await mod.sendBluetoothClassic(config.bluetooth_address.trim(), base64);
      return;
    }
    if (!mod.sendBle) {
      throw new Error("Bluetooth LE non disponible dans ce binaire.");
    }
    await mod.sendBle(config.bluetooth_address.trim(), base64);
    return;
  }

  throw new Error("Sélectionnez une connexion Wi-Fi / LAN ou Bluetooth pour envoyer des commandes ESC/POS.");
}

export async function printReceiptMobileThermal(
  sale: any,
  rawConfig?: Partial<ThermalPrinterConfig> | null,
  options: ReceiptBuildOptions = {},
): Promise<{ mode: 'escpos' | 'system' }> {
  const config = normalizeThermalPrinterConfig(rawConfig);
  const directRequested =
    config.enabled &&
    (config.connection_type === 'lan' || config.connection_type === 'bluetooth' || config.connection_type === 'ble');

  if (directRequested && isStockmanEscPosNativeAvailable()) {
    const bytes = buildReceiptEscPos(sale, config, options);
    await dispatchEscPosMobile(bytes, config);
    return { mode: 'escpos' };
  }

  const html = buildThermalReceiptHtml(sale, config, options);
  await Print.printAsync({ html });
  return { mode: 'system' };
}

export async function openCashDrawerMobile(rawConfig?: Partial<ThermalPrinterConfig> | null): Promise<void> {
  const config = normalizeThermalPrinterConfig(rawConfig);
  if (!config.cash_drawer_enabled) {
    throw new Error("Activez d'abord le tiroir-caisse dans Réglages → Boutique → Matériel de caisse.");
  }
  const pulse = buildCashDrawerPulse(config.cash_drawer_pin);
  await dispatchEscPosMobile(pulse, config);
}

export async function printTestTicketMobile(
  storeName: string,
  rawConfig?: Partial<ThermalPrinterConfig> | null,
): Promise<{ mode: 'escpos' | 'system' }> {
  const config = normalizeThermalPrinterConfig(rawConfig);
  const directRequested =
    config.connection_type === 'lan' || config.connection_type === 'bluetooth' || config.connection_type === 'ble';

  if (directRequested && isStockmanEscPosNativeAvailable()) {
    const bytes = buildTestTicketEscPos(storeName, config);
    await dispatchEscPosMobile(bytes, config);
    return { mode: 'escpos' };
  }

  const html = buildThermalReceiptHtml(
    {
      sale_id: 'TEST',
      created_at: new Date().toISOString(),
      payment_method: 'test',
      total_amount: 0,
      items: [{ product_name: `Test accents : éèêàç € (${config.paper_width} mm)`, quantity: 1, selling_price: 0, total: 0 }],
    },
    config,
    { businessName: storeName, copyLabel: 'TICKET DE TEST', footer: 'Impression thermique opérationnelle' },
  );
  await Print.printAsync({ html });
  return { mode: 'system' };
}
