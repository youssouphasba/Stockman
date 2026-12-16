import { cache } from './cache';
import { syncService } from './sync';

const RESTAURANT_ENTITIES = new Set(['table', 'kitchen', 'reservation', 'sale']);

export async function getRestaurantPendingSyncCount(): Promise<number> {
  const queue = await syncService.getQueue();
  return queue.filter((a) => RESTAURANT_ENTITIES.has(a.entity)).length;
}

export async function applyOfflineTableAction(
  tableId: string,
  action: 'reserve' | 'seat' | 'clean' | 'free' | 'bill',
  data?: { covers?: number },
): Promise<any> {
  const list = (await cache.get<any[]>('/tables')) || [];
  const nextStatus =
    action === 'reserve'
      ? 'reserved'
      : action === 'seat'
        ? 'occupied'
        : action === 'bill'
          ? 'bill_requested'
          : action === 'clean'
            ? 'cleaning'
            : 'free';
  let updatedItem: any = null;
  const nextList = list.map((tb) => {
    if (tb.table_id !== tableId) return tb;
    updatedItem = {
      ...tb,
      status: nextStatus,
      covers: action === 'seat' ? (data?.covers ?? tb.covers ?? 1) : action === 'free' ? 0 : tb.covers,
      occupied_since: action === 'seat' ? (tb.occupied_since || new Date().toISOString()) : action === 'free' ? null : tb.occupied_since,
      current_sale_id: action === 'free' ? null : tb.current_sale_id,
      current_amount: action === 'free' ? 0 : tb.current_amount,
      merged_table_names: action === 'free' ? [] : tb.merged_table_names,
      offline_pending: true,
    };
    return updatedItem;
  });
  await cache.set('/tables', nextList);
  return updatedItem || { table_id: tableId, status: nextStatus, offline_pending: true };
}

export async function applyOfflineTableCreate(payload: {
  name: string;
  capacity: number;
  zone?: string;
  pos_x?: number;
  pos_y?: number;
  shape?: string;
}): Promise<any> {
  const list = (await cache.get<any[]>('/tables')) || [];
  const tempTable = {
    table_id: `tbl_offline_${Date.now()}`,
    name: payload.name,
    capacity: payload.capacity,
    zone: payload.zone || 'Salle',
    pos_x: payload.pos_x ?? null,
    pos_y: payload.pos_y ?? null,
    shape: payload.shape || 'square',
    status: 'free',
    current_amount: 0,
    covers: 0,
    merged_table_names: [],
    offline_pending: true,
  };
  await cache.set('/tables', [...list, tempTable]);
  return tempTable;
}

export async function applyOfflineTableUpdate(tableId: string, patch: Record<string, any>): Promise<any> {
  const list = (await cache.get<any[]>('/tables')) || [];
  let updatedItem: any = null;
  const nextList = list.map((tb) => {
    if (tb.table_id !== tableId) return tb;
    updatedItem = { ...tb, ...patch, offline_pending: true };
    return updatedItem;
  });
  await cache.set('/tables', nextList);
  return updatedItem || { table_id: tableId, ...patch, offline_pending: true };
}

export async function applyOfflineTableTransfer(sourceId: string, targetId: string): Promise<any> {
  const list = (await cache.get<any[]>('/tables')) || [];
  const src = list.find((t) => t.table_id === sourceId);
  let targetUpdated: any = null;
  const nextList = list.map((tb) => {
    if (tb.table_id === sourceId) {
      return { ...tb, status: 'free', current_sale_id: null, current_amount: 0, covers: 0, occupied_since: null, merged_table_names: [], offline_pending: true };
    }
    if (tb.table_id === targetId && src) {
      targetUpdated = {
        ...tb,
        status: 'occupied',
        current_sale_id: src.current_sale_id || null,
        current_amount: src.current_amount || 0,
        covers: src.covers || 1,
        occupied_since: src.occupied_since || new Date().toISOString(),
        offline_pending: true,
      };
      return targetUpdated;
    }
    return tb;
  });
  await cache.set('/tables', nextList);
  return targetUpdated || { table_id: targetId, status: 'occupied', offline_pending: true };
}

export async function applyOfflineTableMerge(targetId: string, sourceIds: string[]): Promise<any> {
  const list = (await cache.get<any[]>('/tables')) || [];
  const sources = list.filter((t) => sourceIds.includes(t.table_id));
  const addedCovers = sources.reduce((s, t) => s + Number(t.covers || 0), 0);
  const addedAmount = sources.reduce((s, t) => s + Number(t.current_amount || 0), 0);
  const addedNames = sources.map((t) => t.name).filter(Boolean);
  let targetUpdated: any = null;
  const nextList = list.map((tb) => {
    if (sourceIds.includes(tb.table_id)) {
      return { ...tb, status: 'free', current_sale_id: null, current_amount: 0, covers: 0, occupied_since: null, merged_table_names: [], offline_pending: true };
    }
    if (tb.table_id === targetId) {
      targetUpdated = {
        ...tb,
        status: 'occupied',
        covers: Math.max(1, Number(tb.covers || 0) + addedCovers),
        current_amount: Number(tb.current_amount || 0) + addedAmount,
        merged_table_names: Array.from(new Set([...(tb.merged_table_names || []), ...addedNames])),
        offline_pending: true,
      };
      return targetUpdated;
    }
    return tb;
  });
  await cache.set('/tables', nextList);
  return targetUpdated || { table_id: targetId, status: 'occupied', offline_pending: true };
}

export async function applyOfflineReservationCreate(payload: any): Promise<any> {
  const key = payload?.date ? `/reservations?date=${payload.date}` : '/reservations';
  const list = (await cache.get<any[]>(key)) || [];
  const tempRes = {
    reservation_id: `res_offline_${Date.now()}`,
    ...payload,
    status: 'pending',
    offline_pending: true,
  };
  await cache.set(key, [...list, tempRes]);
  return tempRes;
}

export async function applyOfflineReservationUpdate(reservationId: string, patch: any, date?: string): Promise<any> {
  const keys = Array.from(new Set(['/reservations', ...(date ? [`/reservations?date=${date}`] : [])]));
  let updated: any = null;
  for (const key of keys) {
    const list = await cache.get<any[]>(key);
    if (!Array.isArray(list)) continue;
    const next = list.map((r) => {
      if (r.reservation_id !== reservationId) return r;
      updated = { ...r, ...patch, offline_pending: true };
      return updated;
    });
    await cache.set(key, next);
  }
  return updated || { reservation_id: reservationId, ...patch, offline_pending: true };
}

export async function applyOfflineKitchenItemReady(saleId: string, itemIdx: number): Promise<void> {
  const pending = await cache.get<any[]>('/kitchen/pending');
  if (!Array.isArray(pending)) return;
  const next = pending.map((order) => {
    if (order.sale_id !== saleId) return order;
    const nextItems = (order.items || []).map((it: any, idx: number) =>
      (typeof it.item_idx === 'number' ? it.item_idx : idx) === itemIdx ? { ...it, ready: true } : it
    );
    return { ...order, items: nextItems, all_items_ready: nextItems.every((i: any) => i.ready), offline_pending: true };
  });
  await cache.set('/kitchen/pending', next);
}

export async function applyOfflineKitchenServeOrPickup(saleId: string, mode: 'serve' | 'pickup'): Promise<void> {
  if (mode === 'serve') {
    const pending = await cache.get<any[]>('/kitchen/pending');
    if (Array.isArray(pending)) {
      await cache.set('/kitchen/pending', pending.filter((o) => o.sale_id !== saleId));
    }
  } else {
    const ready = await cache.get<any[]>('/kitchen/ready');
    if (Array.isArray(ready)) {
      await cache.set('/kitchen/ready', ready.filter((o) => o.sale_id !== saleId));
    }
  }
}

export async function applyOfflineOrderCreated(payload: {
  table_id?: string;
  table_name?: string;
  covers?: number;
  items: any[];
  notes?: string;
  service_type?: string;
  total_amount?: number;
}): Promise<any> {
  const tempSaleId = `sale_offline_${Date.now()}`;
  const orderObj = {
    sale_id: tempSaleId,
    table_id: payload.table_id || null,
    table_name: payload.table_name || null,
    covers: payload.covers || 1,
    items: (payload.items || []).map((it, idx) => ({ ...it, item_idx: idx, ready: false })),
    notes: payload.notes || '',
    service_type: payload.service_type || 'dine_in',
    total_amount: payload.total_amount || 0,
    status: 'open',
    kitchen_sent: true,
    created_at: new Date().toISOString(),
    offline_pending: true,
  };
  const openOrders = (await cache.get<any[]>('/restaurant/open-orders')) || [];
  await cache.set('/restaurant/open-orders', [orderObj, ...openOrders]);
  const pendingKitchen = (await cache.get<any[]>('/kitchen/pending')) || [];
  await cache.set('/kitchen/pending', [orderObj, ...pendingKitchen]);
  if (payload.table_id) {
    await applyOfflineTableAction(payload.table_id, 'seat', { covers: payload.covers || 1 });
  }
  return orderObj;
}
