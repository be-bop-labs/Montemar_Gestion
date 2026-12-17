"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, Eye, EyeOff, Loader2, Trash2, X } from "lucide-react";
import {
  createBranchManagerSchema,
  updateBranchManagerSchema,
} from "@/lib/validators/auth";
import {
  createBranchManagerUser,
  deleteBranchManagerProfile,
  updateBranchManagerAccess,
} from "@/services/branches.service";
import type { UserProfile } from "@/types/auth";
import type { Branch } from "@/types/branch";

interface BranchManagerModalProps {
  manager: UserProfile | null;
  branches: Branch[];
  preselectedBranchId?: string | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onDeleted?: (manager: UserProfile) => Promise<void> | void;
}

export function BranchManagerModal({
  manager,
  branches,
  preselectedBranchId = null,
  onClose,
  onSaved,
  onDeleted,
}: BranchManagerModalProps) {
  const isEditing = manager !== null;
  const managerHasValidBranch =
    manager?.branchId !== null &&
    manager?.branchId !== undefined &&
    branches.some((b) => b.id === manager.branchId);

  const defaultBranchId = isEditing
    ? managerHasValidBranch
      ? (manager?.branchId ?? "")
      : ""
    : (preselectedBranchId ??
      branches.find((b) => b.active)?.id ??
      branches[0]?.id ??
      "");

  const [displayName, setDisplayName] = useState(manager?.displayName ?? "");
  const [email, setEmail] = useState(manager?.email ?? "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [branchId, setBranchId] = useState(defaultBranchId);
  const [active, setActive] = useState(
    isEditing ? (managerHasValidBranch ? (manager?.active ?? true) : false) : true,
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const isBusy = saving || deleting;

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !isBusy) onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isBusy, onClose]);

  async function handleConfirmDelete() {
    if (!manager) return;
    setError(null);
    setDeleting(true);
    try {
      await deleteBranchManagerProfile(manager.uid);
      if (onDeleted) {
        await onDeleted(manager);
      } else {
        await onSaved();
      }
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible eliminar el encargado.",
      );
    } finally {
      setDeleting(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    setSaving(true);
    try {
      if (isEditing && manager) {
        const parsed = updateBranchManagerSchema.safeParse({
          displayName,
          branchId: branchId.trim().length > 0 ? branchId : null,
          active,
        });
        if (!parsed.success) {
          setError(
            parsed.error.issues[0]?.message ?? "Revisa los datos ingresados.",
          );
          setSaving(false);
          return;
        }
        await updateBranchManagerAccess(manager.uid, parsed.data);
      } else {
        const parsed = createBranchManagerSchema.safeParse({
          displayName,
          email,
          password,
          branchId,
        });
        if (!parsed.success) {
          setError(
            parsed.error.issues[0]?.message ?? "Revisa los datos ingresados.",
          );
          setSaving(false);
          return;
        }
        await createBranchManagerUser(parsed.data);
      }

      await onSaved();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible guardar el encargado.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manager-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl border border-border-subtle bg-surface p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="manager-modal-title"
              className="truncate font-display text-xl font-semibold text-text-primary"
            >
              {isEditing && manager
                ? manager.displayName
                : "Nuevo encargado de PDV"}
            </h2>
            {isEditing && manager && (
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                <span className="truncate">{manager.email}</span>
                <span
                  className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                    active
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : "border-rose-200 bg-rose-50 text-rose-700"
                  }`}
                >
                  {active ? "Activo" : "Inactivo"}
                </span>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label="Cerrar"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-muted hover:text-text-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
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

        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="manager-name"
              className="block text-sm font-medium text-text-primary"
            >
              Nombre completo
            </label>
            <input
              id="manager-name"
              type="text"
              required
              disabled={isBusy}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Ej. Laura Gómez"
              className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="manager-email"
              className="block text-sm font-medium text-text-primary"
            >
              Correo electrónico
            </label>
            <input
              id="manager-email"
              type="email"
              required
              disabled={isBusy || isEditing}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="pdv@montemarparfums.com"
              className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none disabled:bg-surface-muted disabled:text-text-secondary"
            />
          </div>

          {!isEditing && (
            <div>
              <label
                htmlFor="manager-password"
                className="block text-sm font-medium text-text-primary"
              >
                Contraseña inicial
              </label>
              <div className="relative mt-1.5">
                <input
                  id="manager-password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  disabled={isBusy}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                  className="min-h-11 w-full rounded-lg border border-border-subtle bg-surface pl-3.5 pr-11 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword ? "Ocultar contraseña" : "Mostrar contraseña"
                  }
                  className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-text-secondary hover:text-text-primary"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="manager-branch"
              className="block text-sm font-medium text-text-primary"
            >
              Punto de Venta
            </label>
            <select
              id="manager-branch"
              required={!isEditing || active}
              disabled={isBusy || branches.length === 0}
              value={branchId}
              onChange={(e) => {
                const next = e.target.value;
                setBranchId(next);
                if (isEditing && next.length > 0 && !branchId) {
                  setActive(true);
                }
                if (next.length === 0) {
                  setActive(false);
                }
              }}
              className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
            >
              {branches.length === 0 ? (
                <option value="">Crea primero un Punto de Venta</option>
              ) : (
                <>
                  {isEditing && (
                    <option value="">Sin Punto de Venta asignado</option>
                  )}
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name} ({branch.code})
                      {branch.active ? "" : " — Inactivo"}
                    </option>
                  ))}
                </>
              )}
            </select>
          </div>

          {isEditing && (
            <label
              className={`flex min-h-12 items-center justify-between gap-3 rounded-lg border border-border-subtle bg-canvas/60 px-4 py-2.5 text-sm text-text-primary ${
                branchId.length === 0
                  ? "cursor-not-allowed opacity-70"
                  : "cursor-pointer"
              }`}
            >
              <div>
                <span className="font-medium">Acceso activo</span>
                <p className="text-xs text-text-secondary">
                  {branchId.length === 0
                    ? "Asigna un Punto de Venta para activar el acceso"
                    : "Permite iniciar sesión y recibir despachos del PDV"}
                </p>
              </div>
              <input
                type="checkbox"
                checked={active}
                disabled={isBusy || branchId.length === 0}
                onChange={(e) => setActive(e.target.checked)}
                className="h-4 w-4 shrink-0 rounded border-border-subtle accent-brand-primary"
              />
            </label>
          )}

          {isEditing && manager && confirmingDelete ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50/75 p-3.5">
              <p className="text-xs font-medium text-rose-900">
                ¿Eliminar permanentemente el acceso de{" "}
                <span className="font-semibold">{manager.displayName}</span>?
                Sus recepciones históricas se conservarán.
              </p>
              <div className="mt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setConfirmingDelete(false)}
                  className="min-h-9 rounded-lg border border-border-subtle bg-surface px-3 text-xs font-medium text-text-primary hover:bg-surface-muted"
                >
                  No, conservar
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleConfirmDelete()}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-rose-700 px-3 text-xs font-medium text-white hover:bg-rose-800 disabled:opacity-60"
                >
                  {deleting && (
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin"
                      aria-hidden="true"
                    />
                  )}
                  <span>Sí, eliminar</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border-subtle pt-4">
              {isEditing && manager ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setConfirmingDelete(true)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  <span>Eliminar</span>
                </button>
              ) : (
                <span />
              )}

              <div className="ml-auto flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isBusy}
                  className="min-h-11 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary hover:bg-surface-muted"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isBusy || (!isEditing && branches.length === 0)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-primary-hover disabled:opacity-60"
                >
                  {saving && (
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                  )}
                  {isEditing ? "Guardar cambios" : "Crear encargado"}
                </button>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
