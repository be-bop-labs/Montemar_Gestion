"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, AlertTriangle, Loader2, Trash2, X } from "lucide-react";
import { formatStorageQuantity } from "@/lib/inventory/units-and-money";
import {
  deleteBranchSafe,
  inspectBranchDeletionEligibility,
  type BranchDeletionEligibility,
  type DeleteBranchSafeResult,
} from "@/services/branches.service";
import type { Branch } from "@/types/branch";

interface DeleteBranchModalProps {
  branch: Branch;
  onClose: () => void;
  onDeleted: (result: DeleteBranchSafeResult, branch: Branch) => Promise<void>;
}

export function DeleteBranchModal({
  branch,
  onClose,
  onDeleted,
}: DeleteBranchModalProps) {
  const [eligibility, setEligibility] =
    useState<BranchDeletionEligibility | null>(null);
  const [loadingCheck, setLoadingCheck] = useState(true);
  const [alsoDeleteManagers, setAlsoDeleteManagers] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    inspectBranchDeletionEligibility(branch.id)
      .then((res) => {
        if (!cancelled) {
          setEligibility(res);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "No fue posible verificar el estado del Punto de Venta.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingCheck(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [branch.id]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !deleting) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [deleting, onClose]);

  async function handleConfirmDelete() {
    if (!eligibility?.canDelete) return;
    setDeleting(true);
    setError(null);
    try {
      const result = await deleteBranchSafe({
        branchId: branch.id,
        alsoDeleteManagers,
      });
      await onDeleted(result, branch);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible eliminar el Punto de Venta.",
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-branch-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-border-subtle bg-surface p-6">
        <div className="flex items-center justify-between gap-4">
          <h2
            id="delete-branch-modal-title"
            className="font-display text-xl font-semibold text-text-primary"
          >
            Eliminar Punto de Venta
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={deleting}
            aria-label="Cerrar"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-muted hover:text-text-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-3 rounded-lg border border-border-subtle bg-canvas px-4 py-3">
          <p className="text-sm font-semibold text-text-primary">
            {branch.name}{" "}
            <span className="tabular-nums font-normal text-text-secondary">
              ({branch.code})
            </span>
          </p>
          {branch.address && (
            <p className="mt-0.5 text-xs text-text-secondary">
              {branch.address}
            </p>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{error}</span>
          </div>
        )}

        {loadingCheck ? (
          <div className="mt-5 space-y-2.5" aria-busy="true">
            <div className="h-12 animate-pulse rounded-lg bg-surface-muted" />
            <div className="h-12 animate-pulse rounded-lg bg-surface-muted" />
          </div>
        ) : eligibility && !eligibility.canDelete ? (
          <div className="mt-4 space-y-4">
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                  aria-hidden="true"
                />
                <div className="space-y-2">
                  <p className="font-medium">
                    Para proteger tus registros e inventario, resuelve primero
                    lo siguiente:
                  </p>
                  <ul className="list-disc space-y-1 pl-4 text-xs">
                    {eligibility.inTransitShipmentsCount > 0 && (
                      <li>
                        Tiene{" "}
                        <strong>
                          {eligibility.inTransitShipmentsCount} envío(s) en
                          tránsito
                        </strong>{" "}
                        pendiente(s) de recibir o anular.
                      </li>
                    )}
                    {eligibility.pendingReturnsCount > 0 && (
                      <li>
                        Tiene{" "}
                        <strong>
                          {eligibility.pendingReturnsCount} devolución(es)
                          pendiente(s)
                        </strong>{" "}
                        de confirmar ingreso en Bodega.
                      </li>
                    )}
                    {eligibility.positiveStockItems.length > 0 && (
                      <li>
                        Aún registra{" "}
                        <strong>
                          {eligibility.positiveStockItems.length} referencia(s)
                          con stock físico &gt; 0
                        </strong>{" "}
                        en el Punto de Venta (regístralas como devolución a
                        Bodega o ajuste de conteo a 0).
                      </li>
                    )}
                  </ul>
                </div>
              </div>

              {eligibility.positiveStockItems.length > 0 && (
                <div className="mt-3 max-h-32 overflow-y-auto rounded-md border border-amber-200/80 bg-white/80 px-3 py-2 text-xs">
                  {eligibility.positiveStockItems.slice(0, 8).map((item) => (
                    <div
                      key={item.itemId}
                      className="flex items-center justify-between gap-2 py-1"
                    >
                      <span className="truncate text-text-primary">
                        <span className="tabular-nums text-text-secondary">
                          {item.ref}
                        </span>{" "}
                        · {item.name}
                      </span>
                      <span className="tabular-nums shrink-0 font-medium text-text-primary">
                        {formatStorageQuantity(item.quantity, item.unitType)}
                      </span>
                    </div>
                  ))}
                  {eligibility.positiveStockItems.length > 8 && (
                    <p className="pt-1 text-[11px] text-text-secondary">
                      Y {eligibility.positiveStockItems.length - 8} más...
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <Link
                href="/admin/facturas"
                onClick={onClose}
                className="inline-flex min-h-11 items-center rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-brand-primary hover:bg-surface-muted"
              >
                Ir a Facturación / Devoluciones
              </Link>
              <button
                type="button"
                onClick={onClose}
                className="min-h-11 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-primary-hover"
              >
                Entendido
              </button>
            </div>
          </div>
        ) : eligibility ? (
          <div className="mt-4 space-y-4">
            <div className="space-y-2 text-sm text-text-secondary">
              <p>
                Esta acción eliminará el Punto de Venta del listado operativo.
              </p>
              {eligibility.historicalInvoicesCount > 0 && (
                <p className="rounded-lg border border-border-subtle bg-canvas px-3.5 py-2.5 text-xs text-text-primary">
                  Las{" "}
                  <strong className="tabular-nums">
                    {eligibility.historicalInvoicesCount}
                  </strong>{" "}
                  facturas históricas asociadas conservarán intacto el nombre{" "}
                  <strong>{branch.name}</strong> en Facturación y Resumen.
                </p>
              )}
              {eligibility.openDraftsCount > 0 && (
                <p className="text-xs text-text-secondary">
                  • {eligibility.openDraftsCount} borrador(es) sin emitir
                  quedarán como &ldquo;Sin destino&rdquo; para que puedas
                  elegir otro Punto de Venta.
                </p>
              )}
            </div>

            {eligibility.assignedManagers.length > 0 && (
              <div className="rounded-lg border border-border-subtle bg-canvas p-3.5">
                <p className="text-xs font-medium text-text-primary">
                  Encargados asignados actualmente (
                  {eligibility.assignedManagers.length}):
                </p>
                <ul className="mt-1.5 space-y-1 text-xs text-text-secondary">
                  {eligibility.assignedManagers.map((m) => (
                    <li key={m.uid} className="truncate">
                      • {m.displayName} ({m.email})
                    </li>
                  ))}
                </ul>

                <label className="mt-3 flex cursor-pointer items-start gap-2.5 border-t border-border-subtle pt-2.5 text-xs text-text-primary">
                  <input
                    type="checkbox"
                    checked={alsoDeleteManagers}
                    disabled={deleting}
                    onChange={(e) => setAlsoDeleteManagers(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-border-subtle accent-rose-700"
                  />
                  <span>
                    Eliminar también permanentemente los perfiles de estos
                    encargados{" "}
                    <span className="text-text-secondary">
                      (si no marcas esta casilla, quedarán Inactivos y Sin
                      asignar para reasignarlos después).
                    </span>
                  </span>
                </label>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                disabled={deleting}
                className="min-h-11 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary hover:bg-surface-muted"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                disabled={deleting}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-rose-700 px-4 text-sm font-medium text-white hover:bg-rose-800 disabled:opacity-60"
              >
                {deleting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {deleting ? "Eliminando..." : "Eliminar Punto de Venta"}
                </span>
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
