"use client";

import { useEffect } from "react";
import { AlertCircle, Loader2, Save, Trash2, X } from "lucide-react";

interface UnsavedInvoiceModalProps {
  saving: boolean;
  error: string | null;
  onSaveAndLeave: () => void;
  onDiscardAndLeave: () => void;
  onStay: () => void;
}

export function UnsavedInvoiceModal({
  saving,
  error,
  onSaveAndLeave,
  onDiscardAndLeave,
  onStay,
}: UnsavedInvoiceModalProps) {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) {
        onStay();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onStay, saving]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="unsaved-invoice-title"
    >
      <div className="w-full max-w-md rounded-xl border border-border-subtle bg-surface p-6">
        <div className="flex items-center justify-between gap-4">
          <h2
            id="unsaved-invoice-title"
            className="font-display text-xl font-semibold text-text-primary"
          >
            Factura con cambios sin guardar
          </h2>
          <button
            type="button"
            onClick={onStay}
            disabled={saving}
            aria-label="Seguir editando"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-muted hover:text-text-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-2.5 text-sm text-text-secondary">
          Guarda el borrador para retomarlo más adelante o descarta los cambios
          actuales antes de salir.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{error}</span>
          </div>
        )}

        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onSaveAndLeave}
            disabled={saving}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover disabled:opacity-60"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="h-4 w-4" aria-hidden="true" />
            )}
            <span>
              {saving ? "Guardando borrador..." : "Guardar borrador y salir"}
            </span>
          </button>

          <button
            type="button"
            onClick={onDiscardAndLeave}
            disabled={saving}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>Descartar cambios y salir</span>
          </button>

          <button
            type="button"
            onClick={onStay}
            disabled={saving}
            className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:opacity-50"
          >
            Seguir editando
          </button>
        </div>
      </div>
    </div>
  );
}
