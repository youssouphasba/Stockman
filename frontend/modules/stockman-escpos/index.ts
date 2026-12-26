import { requireNativeModule } from 'expo-modules-core';

export interface EscPosBluetoothDevice {
  id: string;
  name: string;
  address: string;
  rssi?: number;
}

interface StockmanEscPosNative {
  isAvailable(): boolean;
  sendTcp(host: string, port: number, base64Data: string, timeoutMs: number): Promise<boolean>;
  listBondedBluetoothDevices(): Promise<EscPosBluetoothDevice[]>;
  sendBluetoothClassic?(address: string, base64Data: string): Promise<boolean>;
  scanBlePrinters?(durationMs: number): Promise<EscPosBluetoothDevice[]>;
  sendBle?(peripheralId: string, base64Data: string): Promise<boolean>;
}

let cachedModule: StockmanEscPosNative | null | undefined;

export function getStockmanEscPosModule(): StockmanEscPosNative | null {
  if (cachedModule !== undefined) return cachedModule;
  try {
    cachedModule = requireNativeModule<StockmanEscPosNative>('StockmanEscPos');
  } catch {
    cachedModule = null;
  }
  return cachedModule;
}

export function isStockmanEscPosNativeAvailable(): boolean {
  const mod = getStockmanEscPosModule();
  if (!mod) return false;
  try {
    return Boolean(mod.isAvailable());
  } catch {
    return false;
  }
}
