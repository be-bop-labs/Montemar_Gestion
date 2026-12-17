"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpDown,
  Check,
  FileDown,
  FileSpreadsheet,
  Package,
  PackagePlus,
  Plus,
  Save,
  Search,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { BodegaEntryModal } from "@/components/inventory/BodegaEntryModal";
import { InvoiceStatusBadge } from "@/components/invoices/InvoiceStatusBadge";
import { QuickInventoryProductModal } from "@/components/invoices/QuickInventoryProductModal";
import { UnsavedInvoiceModal } from "@/components/invoices/UnsavedInvoiceModal";
import { useRegisterNavigationGuard } from "@/contexts/UnsavedChangesContext";
import {
  downloadAdminInvoiceExcel,
  downloadAdminInvoicePdf,
  type AdminInvoiceExportInput,
} from "@/lib/exports/admin-invoice-exports";
import {
  formatUnitCostUsd,
  getInventoryDisplayName,
  type AdminInventoryRecord,
} from "@/lib/inventory/inventory-helpers";
import {
  formatStorageQuantity,
  formatUsd,
} from "@/lib/inventory/units-and-money";
import {
  clearActiveInvoiceBackup,
  writeActiveInvoiceBackup,
  type ActiveInvoiceLocalBackup,
} from "@/lib/invoices/draft-local-backup";
import {
  convertDraftLineUnit,
  createDraftRowsFromInvoice,
  evaluateDraftLines,
  getDefaultCaptureUnitForUnitType,
  searchDispatchableInventory,
  sortEvaluatedDraftLinesForDisplay,
  upsertOrSumDraftLineRow,
  type DraftLineRow,
  type DraftLinesSortDirection,
} from "@/lib/invoices/invoice-ui-helpers";
import {
  deleteDraftInvoice,
  emitInvoice,
  saveDraftInvoice,
  type EmitInvoiceResult,
} from "@/services/invoices.service";
import type { Branch } from "@/types/branch";
import {
  INVENTORY_CATEGORY_LABELS,
  type InputUnit,
  type InventoryItem,
} from "@/types/inventory";
import type { Invoice, InvoiceItem } from "@/types/invoice";

const EMPTY_EXCLUDED_IDS: ReadonlySet<string> = new Set();

interface InvoiceBuilderProps {
  initialDraft: Invoice | null;
  restoredBackup?: ActiveInvoiceLocalBackup | null;
  branches: Branch[];
  inventoryRecords: AdminInventoryRecord[];
  actorUid: string;
  onCancel: () => void;
  onDraftSaved: (invoice: Invoice) => Promise<void> | void;
  onDraftDeleted: () => Promise<void> | void;
  onEmitted: (result: EmitInvoiceResult) => Promise<void> | void;
  onInventoryMutated: () => Promise<AdminInventoryRecord[]>;
}

function serializeDraftState(
  branchId: string,
  notes: string,
  rows: ReadonlyArray<DraftLineRow>,
): string {
  return JSON.stringify({
    branchId,
    notes: notes.trim(),
    rows: rows.map((row) => ({
      itemId: row.itemId,
      inputQtyStr: row.inputQtyStr.trim(),
      inputUnit: row.inputUnit,
      unitPriceUsdStr: row.unitPriceUsdStr.trim(),
    })),
  });
}

export function InvoiceBuilder({
  initialDraft,
  restoredBackup = null,
  branches,
  inventoryRecords,
  actorUid,
  onCancel,
  onDraftSaved,
  onDraftDeleted,
  onEmitted,
  onInventoryMutated,
}: InvoiceBuilderProps) {
  const activeBranches = useMemo(
    () => branches.filter((branch) => branch.active),
    [branches],
  );

  const inventoryByItemId = useMemo(() => {
    const map = new Map<string, AdminInventoryRecord>();
    for (const record of inventoryRecords) {
      map.set(record.item.id, record);
    }
    return map;
  }, [inventoryRecords]);

  const defaultBranchId =
    restoredBackup?.branchId ??
    initialDraft?.branchId ??
    (activeBranches.length === 1 ? (activeBranches[0]?.id ?? "") : "");

  const [currentInvoiceId, setCurrentInvoiceId] = useState<string | null>(
    restoredBackup?.invoiceId ?? initialDraft?.id ?? null,
  );
  const [branchId, setBranchId] = useState<string>(defaultBranchId);
  const [notes, setNotes] = useState<string>(
    restoredBackup?.notes ?? initialDraft?.notes ?? "",
  );
  const [rows, setRows] = useState<DraftLineRow[]>(() => {
    if (restoredBackup) {
      return restoredBackup.rows.map((row, idx) => ({
        ...row,
        stockBodegaAvailable:
          inventoryByItemId.get(row.itemId)?.item.stockBodega ??
          row.stockBodegaAvailable,
        entryOrder: row.entryOrder ?? idx + 1,
      }));
    }
    return initialDraft
      ? createDraftRowsFromInvoice(initialDraft, inventoryByItemId)
      : [];
  });

  // Snapshot del último estado persistido en Firestore (un backup restaurado inicia dirty)
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() => {
    if (restoredBackup) {
      return "__RESTORED_UNSAVED_BACKUP__";
    }
    const baseRows = initialDraft
      ? createDraftRowsFromInvoice(initialDraft, inventoryByItemId)
      : [];
    return serializeDraftState(
      initialDraft?.branchId ??
        (activeBranches.length === 1 ? (activeBranches[0]?.id ?? "") : ""),
      initialDraft?.notes ?? "",
      baseRows,
    );
  });

  // Barra rápida de captura teclado-primero (b.1 y b.2)
  const [itemQuery, setItemQuery] = useState("");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [stagedRecord, setStagedRecord] =
    useState<AdminInventoryRecord | null>(null);
  const [captureQtyStr, setCaptureQtyStr] = useState("1");
  const [captureUnit, setCaptureUnit] = useState<InputUnit>("Und");
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [captureNotice, setCaptureNotice] = useState<string | null>(null);

  // Orden visual de referencias (b.5: por defecto del último al primero)
  const [sortDirection, setSortDirection] =
    useState<DraftLinesSortDirection>("newest");

  // Acciones, guardado y modales rápidos (b.3 y b.4)
  const [busyAction, setBusyAction] = useState<
    "save" | "emit" | "delete" | "pdf" | "excel" | "leave-save" | null
  >(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savedFeedback, setSavedFeedback] = useState(false);

  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [quickCreateSeed, setQuickCreateSeed] = useState("");
  const [stockEntryTarget, setStockEntryTarget] = useState<{
    item: InventoryItem;
    stageAfterSave: boolean;
  } | null>(null);

  const [pendingLeaveAction, setPendingLeaveAction] = useState<
    (() => void) | null
  >(null);
  const [unsavedModalError, setUnsavedModalError] = useState<string | null>(
    null,
  );

  const searchInputRef = useRef<HTMLInputElement>(null);
  const quantityInputRef = useRef<HTMLInputElement>(null);
  const unitSelectRef = useRef<HTMLSelectElement>(null);

  const existingRowByItemId = useMemo(() => {
    const map = new Map<string, DraftLineRow>();
    for (const row of rows) {
      map.set(row.itemId, row);
    }
    return map;
  }, [rows]);

  // No excluye ítems ya agregados para permitir sumarlos nuevamente (b.2)
  const searchResults = useMemo(
    () =>
      searchDispatchableInventory(
        inventoryRecords,
        stagedRecord ? "" : itemQuery,
        EMPTY_EXCLUDED_IDS,
        12,
      ),
    [inventoryRecords, itemQuery, stagedRecord],
  );

  const summary = useMemo(() => evaluateDraftLines(rows), [rows]);

  const displayedLines = useMemo(
    () => sortEvaluatedDraftLinesForDisplay(summary.lines, sortDirection),
    [sortDirection, summary.lines],
  );

  const selectedBranch = useMemo(
    () => branches.find((branch) => branch.id === branchId) ?? null,
    [branches, branchId],
  );

  const isSelectedBranchInactive =
    selectedBranch !== null && !selectedBranch.active;

  const currentSnapshot = useMemo(
    () => serializeDraftState(branchId, notes, rows),
    [branchId, notes, rows],
  );

  const hasMeaningfulContent =
    currentInvoiceId !== null ||
    rows.length > 0 ||
    notes.trim().length > 0 ||
    stagedRecord !== null;

  const isDirty = hasMeaningfulContent && currentSnapshot !== savedSnapshot;

  // Interceptor global al cambiar de módulo en el panel lateral (b.3)
  useRegisterNavigationGuard(isDirty, (proceed) => {
    setUnsavedModalError(null);
    setPendingLeaveAction(() => proceed);
  });

  // Protección ante cierre o recarga accidental de pestaña (b.3)
  useEffect(() => {
    if (!isDirty) return;
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  // Respaldo automático local sin escrituras innecesarias a Firestore (b.3)
  useEffect(() => {
    if (!actorUid) return;
    if (!isDirty) return;

    const hasContentToBackup = rows.length > 0 || notes.trim().length > 0;
    if (!hasContentToBackup) {
      clearActiveInvoiceBackup(actorUid);
      return;
    }

    const timer = window.setTimeout(() => {
      writeActiveInvoiceBackup(actorUid, {
        invoiceId: currentInvoiceId,
        consecutivo: initialDraft?.consecutivo ?? null,
        branchId,
        notes,
        rows,
      });
    }, 220);

    return () => window.clearTimeout(timer);
  }, [
    actorUid,
    branchId,
    currentInvoiceId,
    initialDraft?.consecutivo,
    isDirty,
    notes,
    rows,
  ]);

  const stageInventoryRecord = useCallback((record: AdminInventoryRecord) => {
    const defaultUnit = getDefaultCaptureUnitForUnitType(record.item.unitType);
    setStagedRecord(record);
    setItemQuery(
      `${record.item.ref} — ${getInventoryDisplayName(record.item)}`,
    );
    setCaptureUnit(defaultUnit);
    setCaptureQtyStr("1");
    setCaptureError(null);
    setDropdownOpen(false);

    window.requestAnimationFrame(() => {
      quantityInputRef.current?.focus();
      quantityInputRef.current?.select();
    });
  }, []);

  function clearCaptureBarAndFocusSearch() {
    setStagedRecord(null);
    setItemQuery("");
    setCaptureQtyStr("1");
    setCaptureUnit("Und");
    setCaptureError(null);
    setHighlightedIndex(0);
    window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
  }

  function handleCommitStagedItem() {
    if (!stagedRecord) {
      searchInputRef.current?.focus();
      return;
    }

    const result = upsertOrSumDraftLineRow({
      rows,
      record: stagedRecord,
      inputQtyStr: captureQtyStr,
      inputUnit: captureUnit,
    });

    if (result.error || !result.resultingRow) {
      setCaptureError(result.error ?? "Cantidad inválida.");
      quantityInputRef.current?.focus();
      quantityInputRef.current?.select();
      return;
    }

    setRows(result.rows);
    setErrorMessage(null);
    setSavedFeedback(false);
    if (result.mode === "summed") {
      setCaptureNotice(
        `Cantidad sumada a ${result.resultingRow.ref} (Total: ${result.resultingRow.inputQtyStr} ${result.resultingRow.inputUnit})`,
      );
    } else {
      setCaptureNotice(null);
    }

    clearCaptureBarAndFocusSearch();
  }

  function handleRemoveRow(itemId: string) {
    setRows((prev) => prev.filter((row) => row.itemId !== itemId));
    setErrorMessage(null);
    setSavedFeedback(false);
  }

  function handleQtyChange(itemId: string, value: string) {
    setRows((prev) =>
      prev.map((row) =>
        row.itemId === itemId ? { ...row, inputQtyStr: value } : row,
      ),
    );
    setErrorMessage(null);
    setSavedFeedback(false);
  }

  function handleUnitSwitch(itemId: string, nextUnit: "g" | "kg") {
    setRows((prev) =>
      prev.map((row) =>
        row.itemId === itemId ? convertDraftLineUnit(row, nextUnit) : row,
      ),
    );
    setErrorMessage(null);
    setSavedFeedback(false);
  }

  function handlePriceChange(itemId: string, value: string) {
    setRows((prev) =>
      prev.map((row) =>
        row.itemId === itemId ? { ...row, unitPriceUsdStr: value } : row,
      ),
    );
    setErrorMessage(null);
    setSavedFeedback(false);
  }

  async function persistDraftToFirestore(): Promise<Invoice> {
    if (isSelectedBranchInactive) {
      throw new Error(
        "El Punto de Venta seleccionado está inactivo. Elige un Punto de Venta activo.",
      );
    }
    if (summary.hasInvalidLines) {
      throw new Error(
        "Corrige las cantidades o precios inválidos en la lista antes de guardar el borrador.",
      );
    }

    const saved = await saveDraftInvoice(
      {
        invoiceId: currentInvoiceId ?? undefined,
        branchId,
        items: summary.payloadItems,
        notes,
      },
      actorUid,
    );

    setCurrentInvoiceId(saved.id);
    setSavedSnapshot(currentSnapshot);
    clearActiveInvoiceBackup(actorUid);
    setSavedFeedback(true);
    await onDraftSaved(saved);
    return saved;
  }

  async function handleSaveDraft() {
    setBusyAction("save");
    setErrorMessage(null);
    setSavedFeedback(false);
    try {
      await persistDraftToFirestore();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "No fue posible guardar el borrador.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveAndLeave() {
    if (!pendingLeaveAction) return;
    setBusyAction("leave-save");
    setUnsavedModalError(null);
    try {
      await persistDraftToFirestore();
      const proceed = pendingLeaveAction;
      setPendingLeaveAction(null);
      proceed();
    } catch (err) {
      setUnsavedModalError(
        err instanceof Error
          ? err.message
          : "No fue posible guardar el borrador.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  function handleDiscardAndLeave() {
    if (!pendingLeaveAction) return;
    clearActiveInvoiceBackup(actorUid);
    setSavedSnapshot(currentSnapshot);
    const proceed = pendingLeaveAction;
    setPendingLeaveAction(null);
    proceed();
  }

  function handleBackClick() {
    if (isDirty) {
      setUnsavedModalError(null);
      setPendingLeaveAction(() => onCancel);
      return;
    }
    clearActiveInvoiceBackup(actorUid);
    onCancel();
  }

  async function handleEmitInvoice() {
    if (!branchId) {
      setErrorMessage("Selecciona un Punto de Venta destino antes de emitir.");
      return;
    }
    if (isSelectedBranchInactive) {
      setErrorMessage(
        "El Punto de Venta seleccionado está inactivo. Elige un Punto de Venta activo.",
      );
      return;
    }
    if (summary.linesCount === 0) {
      setErrorMessage("Agrega al menos un producto antes de emitir el envío.");
      return;
    }
    if (summary.hasInvalidLines) {
      setErrorMessage("Corrige las líneas inválidas antes de emitir el envío.");
      return;
    }
    if (summary.hasStockShortages) {
      setErrorMessage(
        "Ajusta las cantidades o ingresa stock en las líneas que superan Bodega.",
      );
      return;
    }

    setBusyAction("emit");
    setErrorMessage(null);
    setSavedFeedback(false);
    try {
      const saved = await saveDraftInvoice(
        {
          invoiceId: currentInvoiceId ?? undefined,
          branchId,
          items: summary.payloadItems,
          notes,
        },
        actorUid,
      );
      setCurrentInvoiceId(saved.id);

      const emitted = await emitInvoice({ invoiceId: saved.id }, actorUid);
      clearActiveInvoiceBackup(actorUid);
      setSavedSnapshot(currentSnapshot);
      await onEmitted(emitted);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "No fue posible emitir la factura interna.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDeleteDraft() {
    if (!currentInvoiceId) return;
    setBusyAction("delete");
    setErrorMessage(null);
    try {
      await deleteDraftInvoice(currentInvoiceId);
      clearActiveInvoiceBackup(actorUid);
      setSavedSnapshot(currentSnapshot);
      await onDraftDeleted();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "No fue posible eliminar el borrador.",
      );
      setConfirmingDelete(false);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleQuickProductCreated(created: AdminInventoryRecord) {
    const updatedList = await onInventoryMutated();
    const fresh =
      updatedList.find((rec) => rec.item.id === created.item.id) ?? created;
    stageInventoryRecord(fresh);
  }

  async function handleStockEntrySaved() {
    const target = stockEntryTarget;
    const updatedList = await onInventoryMutated();
    const freshById = new Map<string, AdminInventoryRecord>();
    for (const rec of updatedList) {
      freshById.set(rec.item.id, rec);
    }

    setRows((prev) =>
      prev.map((row) => {
        const fresh = freshById.get(row.itemId);
        return fresh
          ? { ...row, stockBodegaAvailable: fresh.item.stockBodega }
          : row;
      }),
    );

    if (target?.stageAfterSave) {
      const freshTarget = freshById.get(target.item.id);
      if (freshTarget) {
        stageInventoryRecord(freshTarget);
      }
    }
  }

  function buildCurrentDraftExportInput(): AdminInvoiceExportInput {
    // summary.lines siempre preserva el orden cronológico 1..N (b.5)
    const items: InvoiceItem[] = [];
    for (const evaluated of summary.lines) {
      if (
        evaluated.isValid &&
        evaluated.storageQty !== null &&
        evaluated.unitPriceUsd !== null &&
        evaluated.lineTotalUsd !== null
      ) {
        items.push({
          itemId: evaluated.row.itemId,
          ref: evaluated.row.ref,
          name: evaluated.row.name,
          category: evaluated.row.category,
          qty: evaluated.storageQty,
          inputUnit: evaluated.row.inputUnit,
          unitType: evaluated.row.unitType,
          unitPriceUsd: evaluated.unitPriceUsd,
          lineTotalUsd: evaluated.lineTotalUsd,
        });
      }
    }

    return {
      consecutivo: initialDraft?.consecutivo ?? null,
      branchName:
        selectedBranch?.name ?? initialDraft?.branchName ?? "Sin destino",
      effectiveStatus: "BORRADOR",
      dateIso: initialDraft?.createdAt ?? new Date().toISOString(),
      items,
      totalUsd: summary.totalUsd,
      notes,
    };
  }

  async function handleExportDraft(format: "pdf" | "excel") {
    if (summary.linesCount === 0 || summary.hasInvalidLines) {
      setErrorMessage("Agrega líneas válidas antes de descargar el documento.");
      return;
    }

    setBusyAction(format);
    setErrorMessage(null);
    try {
      const exportInput = buildCurrentDraftExportInput();
      if (format === "pdf") {
        await downloadAdminInvoicePdf(exportInput);
      } else {
        await downloadAdminInvoiceExcel(exportInput);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "No fue posible generar el archivo de descarga.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  const isBusy = busyAction !== null;
  const canSaveDraft =
    !isBusy &&
    !isSelectedBranchInactive &&
    !summary.hasInvalidLines &&
    (rows.length > 0 ||
      notes.trim().length > 0 ||
      branchId.length > 0 ||
      currentInvoiceId !== null);
  const canExportDraft =
    !isBusy && summary.linesCount > 0 && !summary.hasInvalidLines;
  const canEmit =
    !isBusy &&
    branchId.length > 0 &&
    !isSelectedBranchInactive &&
    summary.linesCount > 0 &&
    !summary.hasInvalidLines &&
    !summary.hasStockShortages;

  const trimmedSearchQuery = stagedRecord ? "" : itemQuery.trim();
  const safeHighlightIndex =
    searchResults.length === 0
      ? 0
      : Math.min(highlightedIndex, searchResults.length - 1);

  return (
    <div>
      {/* Encabezado de 1 sola línea */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleBackClick}
            disabled={isBusy}
            aria-label="Volver al historial de facturación"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-border-subtle bg-surface text-text-primary transition-colors hover:bg-surface-muted disabled:opacity-50"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>

          <h1 className="font-display text-2xl font-semibold tracking-[-0.01em] text-text-primary sm:text-[28px]">
            {currentInvoiceId ? "Editar borrador" : "Nueva factura interna"}
          </h1>

          <InvoiceStatusBadge status="BORRADOR" />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {currentInvoiceId && !confirmingDelete && (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              disabled={isBusy}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3.5 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4 text-rose-700" aria-hidden="true" />
              <span>Eliminar</span>
            </button>
          )}

          {currentInvoiceId && confirmingDelete && (
            <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-surface px-3 py-1.5">
              <span className="text-xs font-medium text-rose-700">
                ¿Eliminar borrador?
              </span>
              <button
                type="button"
                onClick={handleDeleteDraft}
                disabled={isBusy}
                className="min-h-8 rounded-md bg-rose-700 px-2.5 text-xs font-medium text-white hover:bg-rose-800 disabled:opacity-50"
              >
                Sí, eliminar
              </button>
              <button
                type="button"
                onClick={() => setConfirmingDelete(false)}
                disabled={isBusy}
                className="min-h-8 rounded-md border border-border-subtle px-2.5 text-xs font-medium text-text-primary hover:bg-surface-muted"
              >
                Cancelar
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleSaveDraft}
            disabled={!canSaveDraft}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50"
          >
            {savedFeedback && !isDirty ? (
              <Check className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            ) : (
              <Save
                className="h-4 w-4 text-brand-accent-text"
                aria-hidden="true"
              />
            )}
            <span>
              {busyAction === "save"
                ? "Guardando..."
                : savedFeedback && !isDirty
                  ? "Guardado"
                  : "Guardar borrador"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleExportDraft("pdf")}
            disabled={!canExportDraft}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3.5 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50"
          >
            <FileDown
              className="h-4 w-4 text-brand-accent-text"
              aria-hidden="true"
            />
            <span>{busyAction === "pdf" ? "PDF..." : "PDF"}</span>
          </button>

          <button
            type="button"
            onClick={() => handleExportDraft("excel")}
            disabled={!canExportDraft}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3.5 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50"
          >
            <FileSpreadsheet
              className="h-4 w-4 text-brand-accent-text"
              aria-hidden="true"
            />
            <span>{busyAction === "excel" ? "Excel..." : "Excel"}</span>
          </button>
        </div>
      </div>

      {/* Layout de 2 columnas: Izquierda = Barra rápida + Lista | Derecha = PDV Destino + Resumen (b.6) */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_348px] lg:items-start">
        {/* Columna izquierda: Barra rápida de captura sin mouse + Tabla de referencias */}
        <section className="rounded-lg border border-border-subtle bg-surface">
          <div className="border-b border-border-subtle p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="invoice-item-search"
                className="block text-xs font-medium uppercase tracking-[0.08em] text-text-secondary"
              >
                Agregar productos
              </label>

              <button
                type="button"
                onClick={() => {
                  setQuickCreateSeed(trimmedSearchQuery);
                  setQuickCreateOpen(true);
                }}
                disabled={isBusy}
                className="inline-flex items-center gap-1 text-xs font-medium text-brand-primary hover:underline disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Nueva referencia rápida</span>
              </button>
            </div>

            {/* Barra horizontal ágil: [Buscador] + [Cantidad] + [Unidad] + [+] (b.1) */}
            <div className="mt-2.5 flex flex-col gap-2.5 sm:flex-row sm:items-start">
              {/* 1. Buscador de referencias */}
              <div className="relative min-w-0 flex-1">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary"
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  id="invoice-item-search"
                  type="text"
                  autoComplete="off"
                  value={itemQuery}
                  onFocus={() => {
                    if (!stagedRecord) {
                      setDropdownOpen(true);
                    }
                  }}
                  onBlur={() => {
                    window.setTimeout(() => setDropdownOpen(false), 180);
                  }}
                  onChange={(event) => {
                    const nextVal = event.target.value;
                    if (stagedRecord) {
                      setStagedRecord(null);
                    }
                    setItemQuery(nextVal);
                    setHighlightedIndex(0);
                    setCaptureError(null);
                    setCaptureNotice(null);
                    setDropdownOpen(true);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowDown") {
                      event.preventDefault();
                      if (stagedRecord) return;
                      setDropdownOpen(true);
                      setHighlightedIndex((prev) =>
                        searchResults.length === 0
                          ? 0
                          : Math.min(searchResults.length - 1, prev + 1),
                      );
                    } else if (event.key === "ArrowUp") {
                      event.preventDefault();
                      if (stagedRecord) return;
                      setDropdownOpen(true);
                      setHighlightedIndex((prev) => Math.max(0, prev - 1));
                    } else if (event.key === "Enter") {
                      event.preventDefault();
                      if (stagedRecord) {
                        quantityInputRef.current?.focus();
                        quantityInputRef.current?.select();
                        return;
                      }
                      const candidate =
                        searchResults[safeHighlightIndex] ?? searchResults[0];
                      if (candidate) {
                        stageInventoryRecord(candidate);
                      } else if (itemQuery.trim().length > 0) {
                        setQuickCreateSeed(itemQuery.trim());
                        setDropdownOpen(false);
                        setQuickCreateOpen(true);
                      }
                    } else if (event.key === "Escape") {
                      if (stagedRecord) {
                        event.preventDefault();
                        clearCaptureBarAndFocusSearch();
                      } else {
                        setDropdownOpen(false);
                      }
                    }
                  }}
                  placeholder="Buscar por REF o nombre (↑/↓ y Enter)"
                  disabled={isBusy}
                  className={`h-11 w-full rounded-lg border bg-surface pl-10 pr-9 text-sm text-text-primary outline-none transition-colors placeholder:text-text-secondary/70 focus:border-brand-primary ${
                    stagedRecord
                      ? "border-brand-primary/60 bg-brand-accent-soft/35 font-medium"
                      : "border-border-subtle"
                  }`}
                />
                {itemQuery.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      clearCaptureBarAndFocusSearch();
                    }}
                    aria-label="Limpiar selección"
                    className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-text-secondary hover:bg-surface-muted hover:text-text-primary"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}

                {/* Desplegable de resultados con soporte para repetidos, ingreso de stock y alta rápida */}
                {dropdownOpen && !stagedRecord && (
                  <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 overflow-hidden rounded-lg border border-border-subtle bg-surface shadow-lg">
                    <div className="max-h-72 overflow-y-auto">
                      {searchResults.length === 0 ? (
                        <div className="px-4 py-4 text-center text-sm text-text-secondary">
                          No se encontró esa referencia en el inventario.
                        </div>
                      ) : (
                        <ul role="listbox" aria-label="Resultados de productos">
                          {searchResults.map((record, index) => {
                            const displayName = getInventoryDisplayName(
                              record.item,
                            );
                            const noStock = record.item.stockBodega <= 0;
                            const existingRow = existingRowByItemId.get(
                              record.item.id,
                            );
                            const isHighlighted = index === safeHighlightIndex;

                            return (
                              <li
                                key={record.item.id}
                                role="option"
                                aria-selected={isHighlighted}
                                onMouseEnter={() => setHighlightedIndex(index)}
                                className={`flex min-h-12 items-center justify-between gap-2 border-b border-border-subtle px-3.5 py-2 transition-colors last:border-b-0 ${
                                  isHighlighted
                                    ? "bg-surface-muted"
                                    : "hover:bg-surface-muted/60"
                                }`}
                              >
                                <button
                                  type="button"
                                  onMouseDown={(event) => {
                                    event.preventDefault();
                                    stageInventoryRecord(record);
                                  }}
                                  className="min-w-0 flex-1 text-left"
                                >
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="tabular-nums text-xs font-medium text-text-secondary">
                                      {record.item.ref}
                                    </span>
                                    <span className="truncate text-sm font-medium text-text-primary">
                                      {displayName}
                                    </span>
                                    {existingRow && (
                                      <span className="tabular-nums rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                                        En lista: {existingRow.inputQtyStr}{" "}
                                        {existingRow.inputUnit}
                                      </span>
                                    )}
                                  </div>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                                    <span>
                                      {
                                        INVENTORY_CATEGORY_LABELS[
                                          record.item.category
                                        ]
                                      }
                                    </span>
                                    <span>·</span>
                                    <span
                                      className={`tabular-nums ${
                                        noStock
                                          ? "font-medium text-rose-700"
                                          : ""
                                      }`}
                                    >
                                      Bodega:{" "}
                                      {formatStorageQuantity(
                                        record.item.stockBodega,
                                        record.item.unitType,
                                      )}
                                    </span>
                                    <span>·</span>
                                    <span className="tabular-nums font-medium text-text-primary">
                                      {formatUnitCostUsd(
                                        record.cost?.precio1Usd,
                                        record.item.unitType,
                                      )}
                                    </span>
                                  </div>
                                </button>

                                {noStock && (
                                  <button
                                    type="button"
                                    onMouseDown={(event) => {
                                      event.preventDefault();
                                      event.stopPropagation();
                                      setDropdownOpen(false);
                                      setStockEntryTarget({
                                        item: record.item,
                                        stageAfterSave: true,
                                      });
                                    }}
                                    className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md border border-border-subtle bg-surface px-2.5 text-xs font-medium text-brand-primary hover:bg-canvas"
                                  >
                                    <PackagePlus
                                      className="h-3.5 w-3.5"
                                      aria-hidden="true"
                                    />
                                    <span>+ Stock</span>
                                  </button>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>

                    {/* Pie fijo del desplegable para crear referencia sin salir de Facturación (b.4) */}
                    <div className="border-t border-border-subtle bg-canvas px-3.5 py-2">
                      <button
                        type="button"
                        onMouseDown={(event) => {
                          event.preventDefault();
                          setQuickCreateSeed(trimmedSearchQuery);
                          setDropdownOpen(false);
                          setQuickCreateOpen(true);
                        }}
                        className="flex min-h-9 w-full items-center justify-center gap-1.5 rounded-md text-xs font-medium text-brand-primary transition-colors hover:bg-surface-muted"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {trimmedSearchQuery.length > 0
                            ? `Crear nueva referencia "${trimmedSearchQuery}"`
                            : "Crear nueva referencia rápida"}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 2. Casilla Cantidad + Selector Unidad + Botón "+" */}
              <div className="flex shrink-0 items-center gap-2">
                <input
                  ref={quantityInputRef}
                  id="invoice-capture-qty"
                  type="text"
                  inputMode="decimal"
                  aria-label="Cantidad a facturar"
                  placeholder="Cant."
                  value={stagedRecord ? captureQtyStr : ""}
                  disabled={!stagedRecord || isBusy}
                  onChange={(event) => {
                    setCaptureQtyStr(event.target.value);
                    setCaptureError(null);
                  }}
                  onKeyDown={(event) => {
                    if (
                      stagedRecord?.item.unitType === "GRAM" &&
                      (event.key === "g" || event.key === "G")
                    ) {
                      event.preventDefault();
                      setCaptureUnit("g");
                      return;
                    }
                    if (
                      stagedRecord?.item.unitType === "GRAM" &&
                      (event.key === "k" || event.key === "K")
                    ) {
                      event.preventDefault();
                      setCaptureUnit("kg");
                      return;
                    }
                    if (event.key === "Enter") {
                      event.preventDefault();
                      handleCommitStagedItem();
                    } else if (event.key === "Escape") {
                      event.preventDefault();
                      clearCaptureBarAndFocusSearch();
                    }
                  }}
                  className={`h-11 w-24 rounded-lg border bg-surface px-3 text-right text-sm tabular-nums text-text-primary outline-none transition-colors focus:border-brand-primary disabled:bg-surface-muted/50 disabled:text-text-secondary ${
                    captureError ? "border-rose-300" : "border-border-subtle"
                  }`}
                />

                {stagedRecord?.item.unitType === "GRAM" ? (
                  <select
                    ref={unitSelectRef}
                    aria-label="Unidad de medida"
                    value={captureUnit}
                    disabled={isBusy}
                    onChange={(event) => {
                      setCaptureUnit(event.target.value as "kg" | "g");
                      setCaptureError(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        handleCommitStagedItem();
                      } else if (event.key === "Escape") {
                        event.preventDefault();
                        clearCaptureBarAndFocusSearch();
                      }
                    }}
                    className="h-11 w-20 rounded-lg border border-border-subtle bg-surface px-2.5 text-sm font-medium text-text-primary outline-none transition-colors focus:border-brand-primary"
                  >
                    <option value="kg">kg</option>
                    <option value="g">g</option>
                  </select>
                ) : (
                  <select
                    aria-label="Unidad de medida"
                    value="Und"
                    disabled
                    className="h-11 w-20 rounded-lg border border-border-subtle bg-surface-muted/60 px-2.5 text-sm font-medium text-text-secondary"
                  >
                    <option value="Und">Und</option>
                  </select>
                )}

                <button
                  type="button"
                  onClick={handleCommitStagedItem}
                  disabled={!stagedRecord || isBusy}
                  aria-label="Agregar referencia a la factura"
                  title="Agregar a la lista (Enter)"
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-brand-primary text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Plus className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {captureError && (
              <p className="mt-2 text-xs text-rose-700">{captureError}</p>
            )}

            {!captureError && captureNotice && (
              <p className="mt-2 text-xs font-medium text-emerald-700">
                {captureNotice}
              </p>
            )}
          </div>

          {/* Barra discreta de ordenamiento cuando hay referencias (b.5) */}
          {rows.length > 0 && (
            <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-canvas/55 px-5 py-2.5">
              <span className="tabular-nums text-xs text-text-secondary">
                {rows.length}{" "}
                {rows.length === 1
                  ? "referencia en lista"
                  : "referencias en lista"}
              </span>

              <button
                type="button"
                onClick={() =>
                  setSortDirection((prev) =>
                    prev === "newest" ? "oldest" : "newest",
                  )
                }
                className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-border-subtle bg-surface px-2.5 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-muted hover:text-text-primary"
              >
                <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {sortDirection === "newest"
                    ? "Últimos primero"
                    : "Primeros primero"}
                </span>
              </button>
            </div>
          )}

          {/* Líneas de la factura */}
          {rows.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <Package
                className="mx-auto h-7 w-7 text-text-secondary/60"
                aria-hidden="true"
              />
              <p className="mt-3 text-sm font-medium text-text-primary">
                Aún no hay productos en la factura
              </p>
            </div>
          ) : (
            <>
              {/* Vista escritorio */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border-subtle text-xs font-medium uppercase tracking-[0.06em] text-text-secondary">
                      <th className="px-5 py-3">Producto</th>
                      <th className="px-3 py-3">Cantidad</th>
                      <th className="px-3 py-3 text-right">Precio USD</th>
                      <th className="px-3 py-3 text-right">Subtotal</th>
                      <th className="w-12 px-3 py-3 text-right">
                        <span className="sr-only">Eliminar</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {displayedLines.map((evaluated) => {
                      const { row } = evaluated;
                      const isEssence = row.unitType === "GRAM";
                      const invRecord = inventoryByItemId.get(row.itemId);

                      return (
                        <tr key={row.itemId} className="align-top">
                          <td className="px-5 py-3.5">
                            <div className="font-medium text-text-primary">
                              {row.name}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                              <span className="tabular-nums">{row.ref}</span>
                              <span>·</span>
                              <span
                                className={`tabular-nums ${
                                  evaluated.exceedsStock
                                    ? "font-medium text-rose-700"
                                    : ""
                                }`}
                              >
                                Disp.:{" "}
                                {formatStorageQuantity(
                                  row.stockBodegaAvailable,
                                  row.unitType,
                                )}
                              </span>
                            </div>
                          </td>

                          <td className="px-3 py-3.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                inputMode="decimal"
                                aria-label={`Cantidad para ${row.name}`}
                                value={row.inputQtyStr}
                                onChange={(event) =>
                                  handleQtyChange(
                                    row.itemId,
                                    event.target.value,
                                  )
                                }
                                disabled={isBusy}
                                className={`h-10 w-24 rounded-lg border bg-surface px-2.5 text-right text-sm tabular-nums text-text-primary outline-none transition-colors focus:border-brand-primary ${
                                  evaluated.error || evaluated.exceedsStock
                                    ? "border-rose-300"
                                    : "border-border-subtle"
                                }`}
                              />

                              {isEssence ? (
                                <div
                                  role="group"
                                  aria-label={`Unidad para ${row.name}`}
                                  className="inline-flex rounded-lg bg-surface-muted p-0.5"
                                >
                                  {(["kg", "g"] as const).map((unit) => (
                                    <button
                                      key={unit}
                                      type="button"
                                      onClick={() =>
                                        handleUnitSwitch(row.itemId, unit)
                                      }
                                      disabled={isBusy}
                                      className={`h-9 min-w-9 rounded-md px-2 text-xs font-medium transition-colors ${
                                        row.inputUnit === unit
                                          ? "bg-surface text-text-primary shadow-xs"
                                          : "text-text-secondary hover:text-text-primary"
                                      }`}
                                    >
                                      {unit}
                                    </button>
                                  ))}
                                </div>
                              ) : (
                                <span className="inline-flex h-10 items-center px-1.5 text-xs font-medium text-text-secondary">
                                  Und
                                </span>
                              )}
                            </div>

                            {evaluated.error && (
                              <p className="mt-1 text-xs text-rose-700">
                                {evaluated.error}
                              </p>
                            )}
                            {!evaluated.error && evaluated.exceedsStock && (
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                                <span className="text-rose-700">
                                  Supera stock en Bodega
                                </span>
                                {invRecord && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setStockEntryTarget({
                                        item: invRecord.item,
                                        stageAfterSave: false,
                                      })
                                    }
                                    className="font-medium text-brand-primary underline-offset-2 hover:underline"
                                  >
                                    + Ingresar stock
                                  </button>
                                )}
                              </div>
                            )}
                          </td>

                          <td className="px-3 py-3.5 text-right">
                            <div className="inline-flex items-center justify-end gap-1">
                              <span className="text-xs text-text-secondary">
                                $
                              </span>
                              <input
                                type="text"
                                inputMode="decimal"
                                aria-label={`Precio USD para ${row.name}`}
                                value={row.unitPriceUsdStr}
                                onChange={(event) =>
                                  handlePriceChange(
                                    row.itemId,
                                    event.target.value,
                                  )
                                }
                                disabled={isBusy}
                                className="h-10 w-24 rounded-lg border border-border-subtle bg-surface px-2.5 text-right text-sm tabular-nums text-text-primary outline-none transition-colors focus:border-brand-primary"
                              />
                            </div>
                            <div className="mt-0.5 text-[11px] text-text-secondary">
                              {isEssence ? "/ kg" : "/ Und"}
                            </div>
                          </td>

                          <td className="px-3 py-3.5 text-right font-medium tabular-nums text-text-primary">
                            {evaluated.lineTotalUsd !== null
                              ? formatUsd(evaluated.lineTotalUsd)
                              : "—"}
                          </td>

                          <td className="px-3 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleRemoveRow(row.itemId)}
                              disabled={isBusy}
                              aria-label={`Eliminar ${row.name}`}
                              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-muted hover:text-rose-700 disabled:opacity-50"
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Vista móvil apilada */}
              <div className="divide-y divide-border-subtle md:hidden">
                {displayedLines.map((evaluated) => {
                  const { row } = evaluated;
                  const isEssence = row.unitType === "GRAM";
                  const invRecord = inventoryByItemId.get(row.itemId);

                  return (
                    <div key={row.itemId} className="space-y-3 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-medium text-text-primary">
                            {row.name}
                          </p>
                          <p className="mt-0.5 text-xs text-text-secondary tabular-nums">
                            {row.ref} · Disp.:{" "}
                            <span
                              className={
                                evaluated.exceedsStock
                                  ? "font-medium text-rose-700"
                                  : ""
                              }
                            >
                              {formatStorageQuantity(
                                row.stockBodegaAvailable,
                                row.unitType,
                              )}
                            </span>
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(row.itemId)}
                          disabled={isBusy}
                          aria-label={`Eliminar ${row.name}`}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-muted hover:text-rose-700"
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs text-text-secondary">
                            Cantidad
                          </label>
                          <div className="mt-1 flex items-center gap-1.5">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={row.inputQtyStr}
                              onChange={(event) =>
                                handleQtyChange(
                                  row.itemId,
                                  event.target.value,
                                )
                              }
                              disabled={isBusy}
                              className={`h-11 w-full rounded-lg border bg-surface px-2.5 text-right text-sm tabular-nums text-text-primary outline-none focus:border-brand-primary ${
                                evaluated.error || evaluated.exceedsStock
                                  ? "border-rose-300"
                                  : "border-border-subtle"
                              }`}
                            />
                            {isEssence ? (
                              <div className="inline-flex shrink-0 rounded-lg bg-surface-muted p-0.5">
                                {(["kg", "g"] as const).map((unit) => (
                                  <button
                                    key={unit}
                                    type="button"
                                    onClick={() =>
                                      handleUnitSwitch(row.itemId, unit)
                                    }
                                    disabled={isBusy}
                                    className={`h-10 min-w-9 rounded-md px-2 text-xs font-medium ${
                                      row.inputUnit === unit
                                        ? "bg-surface text-text-primary shadow-xs"
                                        : "text-text-secondary"
                                    }`}
                                  >
                                    {unit}
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <span className="text-xs text-text-secondary">
                                Und
                              </span>
                            )}
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs text-text-secondary">
                            Precio ({isEssence ? "$/kg" : "$/Und"})
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.unitPriceUsdStr}
                            onChange={(event) =>
                              handlePriceChange(
                                row.itemId,
                                event.target.value,
                              )
                            }
                            disabled={isBusy}
                            className="mt-1 h-11 w-full rounded-lg border border-border-subtle bg-surface px-2.5 text-right text-sm tabular-nums text-text-primary outline-none focus:border-brand-primary"
                          />
                        </div>
                      </div>

                      {(evaluated.error || evaluated.exceedsStock) && (
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="text-rose-700">
                            {evaluated.error ??
                              "Supera stock disponible en Bodega"}
                          </span>
                          {!evaluated.error &&
                            evaluated.exceedsStock &&
                            invRecord && (
                              <button
                                type="button"
                                onClick={() =>
                                  setStockEntryTarget({
                                    item: invRecord.item,
                                    stageAfterSave: false,
                                  })
                                }
                                className="font-medium text-brand-primary underline-offset-2 hover:underline"
                              >
                                + Ingresar stock
                              </button>
                            )}
                        </div>
                      )}

                      <div className="flex items-center justify-between border-t border-border-subtle pt-2.5 text-sm">
                        <span className="text-text-secondary">Subtotal</span>
                        <span className="font-semibold tabular-nums text-text-primary">
                          {evaluated.lineTotalUsd !== null
                            ? formatUsd(evaluated.lineTotalUsd)
                            : "—"}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>

        {/* Columna derecha: Selector Punto de Venta destino justo sobre el Resumen (b.6) */}
        <aside className="rounded-lg border border-border-subtle bg-surface p-5 lg:sticky lg:top-6">
          <div>
            <label
              htmlFor="invoice-branch-select"
              className="block text-xs font-medium uppercase tracking-[0.08em] text-text-secondary"
            >
              Punto de Venta destino
            </label>

            {activeBranches.length === 0 ? (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-canvas px-3.5 py-2.5 text-xs text-text-secondary">
                <span>Sin Puntos de Venta activos.</span>
                <Link
                  href="/admin/sucursales"
                  className="font-medium text-brand-primary underline-offset-4 hover:underline"
                >
                  Crear PDV
                </Link>
              </div>
            ) : (
              <select
                id="invoice-branch-select"
                value={branchId}
                onChange={(event) => {
                  setBranchId(event.target.value);
                  setErrorMessage(null);
                  setSavedFeedback(false);
                }}
                disabled={isBusy}
                className="mt-2 h-11 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary outline-none transition-colors focus:border-brand-primary disabled:opacity-60"
              >
                <option value="">Selecciona un Punto de Venta...</option>
                {activeBranches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name} ({branch.code})
                  </option>
                ))}
                {isSelectedBranchInactive && selectedBranch && (
                  <option value={selectedBranch.id} disabled>
                    {selectedBranch.name} ({selectedBranch.code}) — Inactivo
                  </option>
                )}
              </select>
            )}

            {isSelectedBranchInactive && (
              <p className="mt-2 text-xs text-rose-700">
                El Punto de Venta asignado está inactivo. Selecciona uno activo.
              </p>
            )}
          </div>

          <div className="mt-5 border-t border-border-subtle pt-5">
            <h2 className="text-xs font-medium uppercase tracking-[0.08em] text-text-secondary">
              Resumen del pedido
            </h2>

            <dl className="mt-3.5 space-y-2 text-sm">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-text-secondary">Referencias</dt>
                <dd className="font-medium tabular-nums text-text-primary">
                  {summary.linesCount}
                </dd>
              </div>
            </dl>

            <div className="mt-3.5 border-t border-border-subtle pt-3.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-medium text-text-secondary">
                  Total USD
                </span>
                <span className="font-display text-2xl font-semibold tabular-nums text-text-primary">
                  {formatUsd(summary.totalUsd)}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-5">
            <label
              htmlFor="invoice-notes"
              className="block text-xs font-medium uppercase tracking-[0.08em] text-text-secondary"
            >
              Observaciones
            </label>
            <textarea
              id="invoice-notes"
              rows={3}
              maxLength={500}
              value={notes}
              onChange={(event) => {
                setNotes(event.target.value);
                setSavedFeedback(false);
              }}
              disabled={isBusy}
              placeholder="Instrucciones de entrega u observaciones..."
              className="mt-2 w-full resize-none rounded-lg border border-border-subtle bg-surface px-3 py-2.5 text-sm text-text-primary outline-none transition-colors placeholder:text-text-secondary/70 focus:border-brand-primary"
            />
          </div>

          {summary.hasStockShortages && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>
                {summary.shortageCount === 1
                  ? "1 línea supera el stock disponible en Bodega."
                  : `${summary.shortageCount} líneas superan el stock disponible en Bodega.`}
              </span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{errorMessage}</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleEmitInvoice}
            disabled={!canEmit}
            className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>
              {busyAction === "emit" ? "Emitiendo envío..." : "Emitir envío"}
            </span>
          </button>
        </aside>
      </div>

      {/* Modal exprés de alta de producto sin salir de Facturación (b.4) */}
      {quickCreateOpen && (
        <QuickInventoryProductModal
          initialSearchText={quickCreateSeed}
          actorUid={actorUid}
          onClose={() => setQuickCreateOpen(false)}
          onCreated={handleQuickProductCreated}
        />
      )}

      {/* Modal rápido de ingreso de stock a Bodega (b.4) */}
      {stockEntryTarget && (
        <BodegaEntryModal
          item={stockEntryTarget.item}
          actorUid={actorUid}
          onClose={() => setStockEntryTarget(null)}
          onSaved={handleStockEntrySaved}
        />
      )}

      {/* Modal de confirmación al intentar salir con cambios sin guardar (b.3) */}
      {pendingLeaveAction && (
        <UnsavedInvoiceModal
          saving={busyAction === "leave-save"}
          error={unsavedModalError}
          onSaveAndLeave={() => void handleSaveAndLeave()}
          onDiscardAndLeave={handleDiscardAndLeave}
          onStay={() => {
            setUnsavedModalError(null);
            setPendingLeaveAction(null);
          }}
        />
      )}
    </div>
  );
}
