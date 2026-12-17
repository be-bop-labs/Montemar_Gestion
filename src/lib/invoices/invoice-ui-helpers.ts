import {
  getInventoryDisplayName,
  type AdminInventoryRecord,
} from "@/lib/inventory/inventory-helpers";
import {
  calculateInvoiceTotalUsd,
  calculateLineSubtotalUsd,
  gramsToKg,
  kgToGrams,
  roundUnitCostUsd,
  toStorageQuantity,
} from "@/lib/inventory/units-and-money";
import type { DraftInvoiceLineInput } from "@/lib/validators/invoice";
import type { InputUnit, InventoryCategory, UnitType } from "@/types/inventory";
import type {
  AdminInvoiceRecord,
  EffectiveInvoiceStatus,
  Invoice,
} from "@/types/invoice";

export type InvoiceStatusFilter = "ALL" | EffectiveInvoiceStatus;
export type DraftLinesSortDirection = "newest" | "oldest";

export interface AdminInvoiceFilterOptions {
  status: InvoiceStatusFilter;
  branchId: string;
  search: string;
}

export interface DraftLineRow {
  itemId: string;
  ref: string;
  name: string;
  category: InventoryCategory;
  unitType: UnitType;
  inputQtyStr: string;
  inputUnit: InputUnit;
  unitPriceUsdStr: string;
  stockBodegaAvailable: number;
  entryOrder?: number;
}

export interface EvaluatedDraftLine {
  row: DraftLineRow;
  isValid: boolean;
  error: string | null;
  storageQty: number | null;
  unitPriceUsd: number | null;
  lineTotalUsd: number | null;
  exceedsStock: boolean;
  payload: DraftInvoiceLineInput | null;
}

export interface DraftEvaluationSummary {
  lines: EvaluatedDraftLine[];
  linesCount: number;
  validLinesCount: number;
  hasInvalidLines: boolean;
  hasStockShortages: boolean;
  shortageCount: number;
  totalUsd: number;
  payloadItems: DraftInvoiceLineInput[];
}

export interface UpsertDraftLineParams {
  rows: ReadonlyArray<DraftLineRow>;
  record: AdminInventoryRecord;
  inputQtyStr: string;
  inputUnit: InputUnit;
}

export interface UpsertDraftLineResult {
  rows: DraftLineRow[];
  mode: "added" | "summed";
  resultingRow: DraftLineRow | null;
  error: string | null;
}

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function formatEditableNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const rounded = roundUnitCostUsd(value);
  const rounded2 = Math.round(rounded * 100) / 100;
  if (Math.abs(rounded - rounded2) < 1e-9) {
    return rounded.toFixed(2);
  }
  return rounded.toFixed(4).replace(/0+$/, "");
}

function parseStrictNonNegativeNumber(raw: string): number | null {
  const normalized = raw.trim().replace(",", ".");
  if (normalized.length === 0) return null;
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(normalized)) return null;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

/**
 * Devuelve la configuración inicial de captura rápida por teclado según el tipo
 * de producto: Esencias inician en `kg` con `"1"` preseleccionado; productos por
 * unidad inician en `Und` con `"1"` preseleccionado.
 */
export function getDefaultCaptureUnitForUnitType(
  unitType: UnitType,
): InputUnit {
  return unitType === "GRAM" ? "kg" : "Und";
}

/**
 * Construye una fila editable inicial para el generador a partir de un producto
 * de Bodega + su costo segregado `PRECIO 1`.
 */
export function createDraftRowFromInventoryRecord(
  record: AdminInventoryRecord,
  options?: {
    inputQtyStr?: string;
    inputUnit?: InputUnit;
    entryOrder?: number;
  },
): DraftLineRow {
  const { item, cost } = record;
  const defaultInputUnit: InputUnit =
    options?.inputUnit ?? (item.unitType === "GRAM" ? "g" : "Und");
  const suggestedQty =
    options?.inputQtyStr ??
    (item.unitType === "GRAM" && defaultInputUnit === "g"
      ? item.stockBodega > 0 && item.stockBodega < 100
        ? String(item.stockBodega)
        : "100"
      : "1");

  return {
    itemId: item.id,
    ref: item.ref,
    name: getInventoryDisplayName(item),
    category: item.category,
    unitType: item.unitType,
    inputQtyStr: suggestedQty,
    inputUnit: defaultInputUnit,
    unitPriceUsdStr: cost ? formatEditableNumber(cost.precio1Usd) : "0.00",
    stockBodegaAvailable: item.stockBodega,
    entryOrder: options?.entryOrder,
  };
}

/**
 * Reconstruye las filas editables al reabrir un borrador guardado, consultando
 * el stock actual real de Bodega para alertar si cambió desde el guardado.
 */
export function createDraftRowsFromInvoice(
  invoice: Invoice,
  inventoryByItemId: ReadonlyMap<string, AdminInventoryRecord>,
): DraftLineRow[] {
  return invoice.items.map((line, index) => {
    const currentRecord = inventoryByItemId.get(line.itemId);
    const inputQty =
      line.unitType === "GRAM" && line.inputUnit === "kg"
        ? gramsToKg(line.qty)
        : line.qty;

    return {
      itemId: line.itemId,
      ref: line.ref,
      name: line.name,
      category: line.category,
      unitType: line.unitType,
      inputQtyStr: String(inputQty),
      inputUnit: line.inputUnit,
      unitPriceUsdStr: formatEditableNumber(line.unitPriceUsd),
      stockBodegaAvailable: currentRecord?.item.stockBodega ?? 0,
      entryOrder: index + 1,
    };
  });
}

/**
 * Inserta una nueva línea en el borrador o, si la referencia ya existe en `rows`,
 * suma de forma exacta en unidades de almacenamiento (`g` o `Und`) la nueva cantidad
 * respetando la unidad visual y el precio unitario editado de la fila existente.
 */
export function upsertOrSumDraftLineRow({
  rows,
  record,
  inputQtyStr,
  inputUnit,
}: UpsertDraftLineParams): UpsertDraftLineResult {
  const parsedQty = parseStrictNonNegativeNumber(inputQtyStr);
  if (parsedQty === null || parsedQty <= 0) {
    return {
      rows: [...rows],
      mode: "added",
      resultingRow: null,
      error: "Ingresa una cantidad mayor a 0.",
    };
  }

  let addedStorageQty: number;
  try {
    addedStorageQty = toStorageQuantity(
      parsedQty,
      inputUnit,
      record.item.unitType,
    );
  } catch (err) {
    return {
      rows: [...rows],
      mode: "added",
      resultingRow: null,
      error: err instanceof Error ? err.message : "Cantidad inválida.",
    };
  }

  if (addedStorageQty <= 0) {
    return {
      rows: [...rows],
      mode: "added",
      resultingRow: null,
      error: "La cantidad convertida debe ser mayor a 0.",
    };
  }

  const existingIndex = rows.findIndex((row) => row.itemId === record.item.id);
  if (existingIndex === -1) {
    const maxOrder = rows.reduce(
      (acc, row, idx) => Math.max(acc, row.entryOrder ?? idx + 1),
      0,
    );
    const normalizedInputStr =
      record.item.unitType === "GRAM" && inputUnit === "kg"
        ? String(gramsToKg(addedStorageQty))
        : String(addedStorageQty);

    const newRow = createDraftRowFromInventoryRecord(record, {
      inputQtyStr: normalizedInputStr,
      inputUnit,
      entryOrder: maxOrder + 1,
    });

    return {
      rows: [...rows, newRow],
      mode: "added",
      resultingRow: newRow,
      error: null,
    };
  }

  const existing = rows[existingIndex]!;
  let existingStorageQty = 0;
  const existingParsed = parseStrictNonNegativeNumber(existing.inputQtyStr);
  if (existingParsed !== null && existingParsed > 0) {
    try {
      existingStorageQty = toStorageQuantity(
        existingParsed,
        existing.inputUnit,
        existing.unitType,
      );
    } catch {
      existingStorageQty = 0;
    }
  }

  const totalStorageQty = existingStorageQty + addedStorageQty;
  const nextQtyStr =
    existing.unitType === "GRAM" && existing.inputUnit === "kg"
      ? String(gramsToKg(totalStorageQty))
      : String(totalStorageQty);

  const updatedRow: DraftLineRow = {
    ...existing,
    name: getInventoryDisplayName(record.item),
    inputQtyStr: nextQtyStr,
    stockBodegaAvailable: record.item.stockBodega,
  };

  const nextRows = rows.map((row, idx) =>
    idx === existingIndex ? updatedRow : row,
  );

  return {
    rows: nextRows,
    mode: "summed",
    resultingRow: updatedRow,
    error: null,
  };
}

/**
 * Ordena las líneas evaluadas para su visualización en tabla según la preferencia
 * del usuario (`newest`: del último al primero; `oldest`: del primero al último),
 * sin alterar el arreglo base cronológico usado al guardar/exportar.
 */
export function sortEvaluatedDraftLinesForDisplay(
  lines: ReadonlyArray<EvaluatedDraftLine>,
  direction: DraftLinesSortDirection,
): EvaluatedDraftLine[] {
  const indexed = lines.map((line, index) => ({
    line,
    order: line.row.entryOrder ?? index + 1,
  }));

  indexed.sort((a, b) =>
    direction === "newest" ? b.order - a.order : a.order - b.order,
  );

  return indexed.map((entry) => entry.line);
}

/**
 * Conmuta una fila de esencia entre `g` y `kg` convirtiendo exactamente el valor
 * capturado para evitar errores manuales al alternar la unidad.
 */
export function convertDraftLineUnit(
  row: DraftLineRow,
  targetUnit: "g" | "kg",
): DraftLineRow {
  if (row.unitType !== "GRAM" || row.inputUnit === targetUnit) {
    return row;
  }

  const parsed = parseStrictNonNegativeNumber(row.inputQtyStr);
  if (parsed === null || parsed === 0) {
    return { ...row, inputUnit: targetUnit };
  }

  try {
    if (targetUnit === "kg" && row.inputUnit === "g") {
      if (!Number.isInteger(parsed)) {
        return { ...row, inputUnit: targetUnit };
      }
      return {
        ...row,
        inputUnit: "kg",
        inputQtyStr: String(gramsToKg(parsed)),
      };
    }

    if (targetUnit === "g" && row.inputUnit === "kg") {
      const grams = kgToGrams(parsed);
      return {
        ...row,
        inputUnit: "g",
        inputQtyStr: String(grams),
      };
    }
  } catch {
    return { ...row, inputUnit: targetUnit };
  }

  return { ...row, inputUnit: targetUnit };
}

/**
 * Evalúa una fila del generador en vivo: convierte cantidad a gramos/unidades
 * enteras, calcula subtotal USD determinista (RN-02) y verifica stock en Bodega (RN-03).
 */
export function evaluateDraftLine(row: DraftLineRow): EvaluatedDraftLine {
  const parsedQty = parseStrictNonNegativeNumber(row.inputQtyStr);
  if (parsedQty === null || parsedQty <= 0) {
    return {
      row,
      isValid: false,
      error: "Ingresa una cantidad mayor a 0.",
      storageQty: null,
      unitPriceUsd: null,
      lineTotalUsd: null,
      exceedsStock: false,
      payload: null,
    };
  }

  let storageQty: number;
  try {
    storageQty = toStorageQuantity(parsedQty, row.inputUnit, row.unitType);
  } catch (err) {
    return {
      row,
      isValid: false,
      error: err instanceof Error ? err.message : "Cantidad inválida.",
      storageQty: null,
      unitPriceUsd: null,
      lineTotalUsd: null,
      exceedsStock: false,
      payload: null,
    };
  }

  if (storageQty <= 0) {
    return {
      row,
      isValid: false,
      error: "La cantidad convertida debe ser mayor a 0.",
      storageQty: null,
      unitPriceUsd: null,
      lineTotalUsd: null,
      exceedsStock: false,
      payload: null,
    };
  }

  const parsedPrice = parseStrictNonNegativeNumber(row.unitPriceUsdStr);
  if (parsedPrice === null) {
    return {
      row,
      isValid: false,
      error: "Ingresa un precio USD válido (>= 0).",
      storageQty,
      unitPriceUsd: null,
      lineTotalUsd: null,
      exceedsStock: storageQty > row.stockBodegaAvailable,
      payload: null,
    };
  }

  const normalizedPrice = roundUnitCostUsd(parsedPrice);
  const lineTotalUsd = calculateLineSubtotalUsd({
    quantityInStorageUnit: storageQty,
    unitType: row.unitType,
    unitPriceUsd: normalizedPrice,
  });

  const exceedsStock = storageQty > row.stockBodegaAvailable;

  return {
    row,
    isValid: true,
    error: null,
    storageQty,
    unitPriceUsd: normalizedPrice,
    lineTotalUsd,
    exceedsStock,
    payload: {
      itemId: row.itemId,
      ref: row.ref,
      name: row.name,
      category: row.category,
      inputQty: parsedQty,
      inputUnit: row.inputUnit,
      unitType: row.unitType,
      unitPriceUsd: normalizedPrice,
    },
  };
}

/**
 * Evalúa todas las líneas de un borrador en su orden cronológico de ingreso (`1..N`)
 * y calcula el resumen financiero en vivo.
 */
export function evaluateDraftLines(
  rows: ReadonlyArray<DraftLineRow>,
): DraftEvaluationSummary {
  const orderedRows = [...rows]
    .map((row, idx) => ({ row, order: row.entryOrder ?? idx + 1 }))
    .sort((a, b) => a.order - b.order)
    .map((entry) => entry.row);

  const lines = orderedRows.map(evaluateDraftLine);
  const validSubtotals: number[] = [];
  const payloadItems: DraftInvoiceLineInput[] = [];
  let validLinesCount = 0;
  let shortageCount = 0;

  for (const evaluated of lines) {
    if (evaluated.exceedsStock) {
      shortageCount++;
    }
    if (
      evaluated.isValid &&
      evaluated.lineTotalUsd !== null &&
      evaluated.payload !== null
    ) {
      validLinesCount++;
      validSubtotals.push(evaluated.lineTotalUsd);
      payloadItems.push(evaluated.payload);
    }
  }

  return {
    lines,
    linesCount: orderedRows.length,
    validLinesCount,
    hasInvalidLines: validLinesCount !== orderedRows.length,
    hasStockShortages: shortageCount > 0,
    shortageCount,
    totalUsd: calculateInvoiceTotalUsd(validSubtotals),
    payloadItems,
  };
}

/**
 * Buscador instantáneo de ítems activos de Bodega para agregar a la factura,
 * priorizando coincidencias exactas/prefijo de `REF` y stock disponible.
 */
export function searchDispatchableInventory(
  records: ReadonlyArray<AdminInventoryRecord>,
  rawQuery: string,
  excludedItemIds: ReadonlySet<string> = new Set(),
  maxResults: number = 10,
): AdminInventoryRecord[] {
  const normalizedQuery = normalizeSearchText(rawQuery);
  const scored: Array<{ record: AdminInventoryRecord; score: number }> = [];

  for (const record of records) {
    if (!record.item.active || excludedItemIds.has(record.item.id)) {
      continue;
    }

    if (normalizedQuery.length === 0) {
      scored.push({
        record,
        score: record.item.stockBodega > 0 ? 10 : 1,
      });
      continue;
    }

    const refNorm = normalizeSearchText(record.item.ref);
    const displayNameNorm = normalizeSearchText(
      getInventoryDisplayName(record.item),
    );
    const haystack = normalizeSearchText(
      `${record.item.ref} ${record.item.nombreReal} ${record.item.nombreIber} ${record.item.brand} ${record.item.subCategory ?? ""}`,
    );

    if (!haystack.includes(normalizedQuery)) {
      continue;
    }

    let score = 20;
    if (refNorm === normalizedQuery) {
      score = 100;
    } else if (refNorm.startsWith(normalizedQuery)) {
      score = 80;
    } else if (displayNameNorm.startsWith(normalizedQuery)) {
      score = 60;
    } else if (refNorm.includes(normalizedQuery)) {
      score = 40;
    }

    if (record.item.stockBodega > 0) {
      score += 5;
    }

    scored.push({ record, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return getInventoryDisplayName(a.record.item).localeCompare(
      getInventoryDisplayName(b.record.item),
      "es",
    );
  });

  return scored.slice(0, maxResults).map((entry) => entry.record);
}

/**
 * Cuenta facturas por estado efectivo unificado para el Segmented Control.
 */
export function countInvoicesByEffectiveStatus(
  records: ReadonlyArray<AdminInvoiceRecord>,
): Record<InvoiceStatusFilter, number> {
  const counts: Record<InvoiceStatusFilter, number> = {
    ALL: records.length,
    BORRADOR: 0,
    ENVIADA: 0,
    RECIBIDA: 0,
    ANULADA: 0,
  };

  for (const record of records) {
    counts[record.effectiveStatus]++;
  }

  return counts;
}

/**
 * Filtra el historial unificado de facturas Admin por estado efectivo, sucursal
 * y texto libre (consecutivo, sucursal, notas, REF o nombre de producto).
 */
export function filterAdminInvoices(
  records: ReadonlyArray<AdminInvoiceRecord>,
  filters: AdminInvoiceFilterOptions,
): AdminInvoiceRecord[] {
  const normalizedQuery = normalizeSearchText(filters.search);

  return records.filter((record) => {
    if (
      filters.status !== "ALL" &&
      record.effectiveStatus !== filters.status
    ) {
      return false;
    }

    if (
      filters.branchId !== "ALL" &&
      filters.branchId.length > 0 &&
      record.invoice.branchId !== filters.branchId
    ) {
      return false;
    }

    if (normalizedQuery.length > 0) {
      const itemsText = record.invoice.items
        .map((line) => `${line.ref} ${line.name}`)
        .join(" ");
      const haystack = normalizeSearchText(
        `${record.invoice.consecutivo ?? "borrador"} ${record.invoice.branchName} ${record.invoice.notes} ${record.shipment?.receivedNotes ?? ""} ${itemsText}`,
      );
      if (!haystack.includes(normalizedQuery)) {
        return false;
      }
    }

    return true;
  });
}

/**
 * Formatea una fecha ISO en formato local legible (`DD/MM/YYYY` o `DD/MM/YYYY HH:mm`).
 */
export function formatInvoiceDate(
  iso: string | null,
  includeTime: boolean = false,
): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";

  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = date.getFullYear();

  if (!includeTime) {
    return `${day}/${month}/${year}`;
  }

  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${day}/${month}/${year} ${hours}:${minutes}`;
}
