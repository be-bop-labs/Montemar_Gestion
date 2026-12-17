import type { DraftLineRow } from "@/lib/invoices/invoice-ui-helpers";

const BACKUP_KEY_PREFIX = "montemar_active_invoice_backup_v1:";

export interface ActiveInvoiceLocalBackup {
  invoiceId: string | null;
  consecutivo: string | null;
  branchId: string;
  notes: string;
  rows: DraftLineRow[];
  savedAtIso: string;
}

function getBackupStorageKey(actorUid: string): string {
  return `${BACKUP_KEY_PREFIX}${actorUid.trim()}`;
}

export function readActiveInvoiceBackup(
  actorUid: string,
): ActiveInvoiceLocalBackup | null {
  if (typeof window === "undefined" || actorUid.trim().length === 0) {
    return null;
  }

  try {
    const raw = window.localStorage?.getItem(getBackupStorageKey(actorUid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveInvoiceLocalBackup>;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.rows)) {
      return null;
    }

    const hasMeaningfulContent =
      parsed.rows.length > 0 ||
      (typeof parsed.notes === "string" && parsed.notes.trim().length > 0);
    if (!hasMeaningfulContent) {
      return null;
    }

    return {
      invoiceId:
        typeof parsed.invoiceId === "string" && parsed.invoiceId.length > 0
          ? parsed.invoiceId
          : null,
      consecutivo:
        typeof parsed.consecutivo === "string" && parsed.consecutivo.length > 0
          ? parsed.consecutivo
          : null,
      branchId: typeof parsed.branchId === "string" ? parsed.branchId : "",
      notes: typeof parsed.notes === "string" ? parsed.notes : "",
      rows: parsed.rows,
      savedAtIso:
        typeof parsed.savedAtIso === "string"
          ? parsed.savedAtIso
          : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function writeActiveInvoiceBackup(
  actorUid: string,
  backup: Omit<ActiveInvoiceLocalBackup, "savedAtIso">,
): void {
  if (typeof window === "undefined" || actorUid.trim().length === 0) {
    return;
  }

  try {
    const payload: ActiveInvoiceLocalBackup = {
      ...backup,
      savedAtIso: new Date().toISOString(),
    };
    window.localStorage?.setItem(
      getBackupStorageKey(actorUid),
      JSON.stringify(payload),
    );
  } catch {
    // Ignora cuotas excedidas o modo privado estricto
  }
}

export function clearActiveInvoiceBackup(actorUid: string): void {
  if (typeof window === "undefined" || actorUid.trim().length === 0) {
    return;
  }

  try {
    window.localStorage?.removeItem(getBackupStorageKey(actorUid));
  } catch {
    // Ignora restricciones de localStorage
  }
}
