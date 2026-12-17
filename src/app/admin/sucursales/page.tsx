"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  MapPin,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Store,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { BranchFormModal } from "@/components/branches/BranchFormModal";
import { BranchManagerModal } from "@/components/branches/BranchManagerModal";
import { DeleteBranchModal } from "@/components/branches/DeleteBranchModal";
import { AdminShell } from "@/components/layout/AdminShell";
import {
  deleteBranchManagerProfile,
  listBranchManagers,
  listBranches,
  toggleBranchActive,
  updateBranchManagerAccess,
  type DeleteBranchSafeResult,
} from "@/services/branches.service";
import type { UserProfile } from "@/types/auth";
import type { Branch } from "@/types/branch";

type ActiveSegment = "branches" | "managers";

function StatusBadge({ active }: { active: boolean }) {
  return active ? (
    <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
      Activo
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-700">
      Inactivo
    </span>
  );
}

export default function AdminBranchesPage() {
  const [segment, setSegment] = useState<ActiveSegment>("branches");
  const [branches, setBranches] = useState<Branch[]>([]);
  const [managers, setManagers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [managerSearch, setManagerSearch] = useState("");

  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [deletingBranch, setDeletingBranch] = useState<Branch | null>(null);

  const [managerModalOpen, setManagerModalOpen] = useState(false);
  const [editingManager, setEditingManager] = useState<UserProfile | null>(
    null,
  );
  const [preselectedBranchId, setPreselectedBranchId] = useState<string | null>(
    null,
  );

  const [confirmDeleteManagerUid, setConfirmDeleteManagerUid] = useState<
    string | null
  >(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [loadedBranches, loadedManagers] = await Promise.all([
        listBranches(),
        listBranchManagers(),
      ]);
      setBranches(loadedBranches);
      setManagers(loadedManagers);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible cargar los Puntos de Venta.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listBranches(), listBranchManagers()])
      .then(([loadedBranches, loadedManagers]) => {
        if (cancelled) return;
        setBranches(loadedBranches);
        setManagers(loadedManagers);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof Error
            ? err.message
            : "No fue posible cargar los Puntos de Venta.",
        );
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const branchNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const branch of branches) {
      map.set(branch.id, `${branch.name} (${branch.code})`);
    }
    return map;
  }, [branches]);

  const managersByBranchId = useMemo(() => {
    const map = new Map<string, UserProfile[]>();
    for (const manager of managers) {
      if (manager.branchId && branchNameById.has(manager.branchId)) {
        const list = map.get(manager.branchId) ?? [];
        list.push(manager);
        map.set(manager.branchId, list);
      }
    }
    return map;
  }, [branchNameById, managers]);

  const unassignedManagers = useMemo(
    () =>
      managers.filter(
        (m) => !m.branchId || !branchNameById.has(m.branchId),
      ),
    [branchNameById, managers],
  );

  const filteredManagers = useMemo(() => {
    const q = managerSearch.trim().toLowerCase();
    if (!q) return managers;
    return managers.filter((m) => {
      const pdvLabel =
        (m.branchId && branchNameById.get(m.branchId)) || "sin asignar";
      return `${m.displayName} ${m.email} ${pdvLabel}`
        .toLowerCase()
        .includes(q);
    });
  }, [branchNameById, managerSearch, managers]);

  function openNewManagerForBranch(targetBranchId: string | null = null) {
    setEditingManager(null);
    setPreselectedBranchId(targetBranchId);
    setManagerModalOpen(true);
  }

  function openEditManager(manager: UserProfile) {
    setEditingManager(manager);
    setPreselectedBranchId(null);
    setManagerModalOpen(true);
  }

  async function handleToggleBranch(branch: Branch) {
    setBusyId(branch.id);
    setError(null);
    try {
      await toggleBranchActive(branch.id, !branch.active);
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible actualizar el Punto de Venta.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleManager(manager: UserProfile) {
    if (!manager.branchId || !branchNameById.has(manager.branchId)) {
      openEditManager(manager);
      return;
    }
    setBusyId(manager.uid);
    setError(null);
    try {
      await updateBranchManagerAccess(manager.uid, {
        displayName: manager.displayName,
        branchId: manager.branchId,
        active: !manager.active,
      });
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible actualizar el estado del encargado.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteManager(manager: UserProfile) {
    setBusyId(manager.uid);
    setError(null);
    try {
      await deleteBranchManagerProfile(manager.uid);
      setConfirmDeleteManagerUid(null);
      setBanner(`Encargado "${manager.displayName}" eliminado.`);
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible eliminar el encargado.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleBranchDeleted(
    result: DeleteBranchSafeResult,
    deletedBranch: Branch,
  ) {
    const extraNotes: string[] = [];
    if (result.unassignedManagersCount > 0) {
      extraNotes.push(
        `${result.unassignedManagersCount} encargado(s) pasaron a Inactivo / Sin asignar`,
      );
    }
    if (result.deletedManagersCount > 0) {
      extraNotes.push(
        `${result.deletedManagersCount} encargado(s) eliminados`,
      );
    }
    setBanner(
      extraNotes.length > 0
        ? `Punto de Venta "${deletedBranch.name}" eliminado (${extraNotes.join(", ")}).`
        : `Punto de Venta "${deletedBranch.name}" eliminado.`,
    );
    await loadData();
  }

  return (
    <RoleGuard allowedRoles={["admin"]}>
      <AdminShell>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.01em] text-text-primary sm:text-[28px]">
            Puntos de Venta
          </h1>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => openNewManagerForBranch(null)}
              disabled={branches.length === 0}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50"
            >
              <UserPlus
                className="h-4 w-4 text-brand-accent-text"
                aria-hidden="true"
              />
              <span>Nuevo encargado</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingBranch(null);
                setBranchModalOpen(true);
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Nuevo PDV</span>
            </button>
          </div>
        </div>

        {/* Segmented Control: Puntos de Venta (antes Sucursales) | Encargados */}
        <div
          role="tablist"
          aria-label="Secciones de Puntos de Venta"
          className="mt-6 inline-flex rounded-lg bg-surface-muted p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={segment === "branches"}
            onClick={() => setSegment("branches")}
            className={`min-h-11 rounded-md px-4 text-sm font-medium transition-colors ${
              segment === "branches"
                ? "bg-surface text-text-primary shadow-xs"
                : "text-text-secondary hover:text-text-primary"
            }`}
          >
            Puntos de Venta ({branches.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={segment === "managers"}
            onClick={() => setSegment("managers")}
            className={`min-h-11 rounded-md px-4 text-sm font-medium transition-colors ${
              segment === "managers"
                ? "bg-surface text-text-primary shadow-xs"
                : "text-text-secondary hover:text-text-primary"
            }`}
          >
            Encargados ({managers.length})
          </button>
        </div>

        {banner && (
          <div
            role="status"
            className="mt-5 flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2
                className="h-4 w-4 shrink-0 text-emerald-700"
                aria-hidden="true"
              />
              <span>{banner}</span>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              aria-label="Cerrar aviso"
              className="flex h-8 w-8 items-center justify-center rounded-md text-emerald-700 hover:bg-emerald-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-rose-200 bg-white px-3 text-xs font-medium text-rose-700 hover:bg-rose-50"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Reintentar
            </button>
          </div>
        )}

        {loading ? (
          <div
            className="mt-5 grid gap-4 lg:grid-cols-2"
            aria-busy="true"
          >
            <div className="h-44 animate-pulse rounded-xl bg-surface-muted" />
            <div className="h-44 animate-pulse rounded-xl bg-surface-muted" />
          </div>
        ) : segment === "branches" ? (
          <div className="mt-5 space-y-5">
            {/* Encargados huérfanos / sin Punto de Venta asignado */}
            {unassignedManagers.length > 0 && (
              <section className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-amber-900">
                  <AlertTriangle className="h-4 w-4 text-amber-700" />
                  <span>
                    Encargados sin Punto de Venta asignado (
                    {unassignedManagers.length})
                  </span>
                </div>
                <div className="mt-3 divide-y divide-amber-200/70 rounded-lg border border-amber-200 bg-surface">
                  {unassignedManagers.map((manager) => (
                    <div
                      key={manager.uid}
                      className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-text-primary">
                          {manager.displayName}
                        </p>
                        <p className="truncate text-xs text-text-secondary">
                          {manager.email}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {confirmDeleteManagerUid === manager.uid ? (
                          <>
                            <button
                              type="button"
                              disabled={busyId === manager.uid}
                              onClick={() => void handleDeleteManager(manager)}
                              className="min-h-8 rounded-md bg-rose-700 px-2.5 text-xs font-medium text-white hover:bg-rose-800 disabled:opacity-50"
                            >
                              Eliminar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteManagerUid(null)}
                              className="min-h-8 rounded-md border border-border-subtle px-2.5 text-xs font-medium text-text-primary hover:bg-surface-muted"
                            >
                              No
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditManager(manager)}
                              className="min-h-8 rounded-md bg-brand-primary px-3 text-xs font-medium text-white hover:bg-brand-primary-hover"
                            >
                              Asignar PDV
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDeleteManagerUid(manager.uid)
                              }
                              aria-label={`Eliminar ${manager.displayName}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border-subtle text-rose-700 hover:bg-rose-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {branches.length === 0 ? (
              <section className="rounded-xl border border-border-subtle bg-surface px-6 py-12 text-center">
                <Store
                  className="mx-auto h-7 w-7 text-text-secondary/70"
                  aria-hidden="true"
                />
                <p className="mt-3 text-sm font-medium text-text-primary">
                  Aún no hay Puntos de Venta registrados
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setEditingBranch(null);
                    setBranchModalOpen(true);
                  }}
                  className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-primary-hover"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Nuevo PDV
                </button>
              </section>
            ) : (
              /* Tarjetas editoriales integradas por Punto de Venta (b.7) */
              <div className="grid gap-4 lg:grid-cols-2">
                {branches.map((branch) => {
                  const assigned = managersByBranchId.get(branch.id) ?? [];

                  return (
                    <article
                      key={branch.id}
                      className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-5"
                    >
                      <div>
                        {/* Cabecera del Punto de Venta */}
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <Store
                                className="h-4 w-4 shrink-0 text-brand-accent-text"
                                aria-hidden="true"
                              />
                              <h2 className="font-display text-lg font-semibold text-text-primary">
                                {branch.name}
                              </h2>
                              <span className="tabular-nums rounded-md bg-surface-muted px-2 py-0.5 text-xs font-medium text-text-secondary">
                                {branch.code}
                              </span>
                              <StatusBadge active={branch.active} />
                            </div>

                            {(branch.address || branch.phone) && (
                              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-secondary">
                                {branch.address && (
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin
                                      className="h-3.5 w-3.5 shrink-0"
                                      aria-hidden="true"
                                    />
                                    <span>{branch.address}</span>
                                  </span>
                                )}
                                {branch.phone && (
                                  <span className="tabular-nums inline-flex items-center gap-1">
                                    <Phone
                                      className="h-3.5 w-3.5 shrink-0"
                                      aria-hidden="true"
                                    />
                                    <span>{branch.phone}</span>
                                  </span>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingBranch(branch);
                                setBranchModalOpen(true);
                              }}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-2.5 text-xs font-medium text-text-primary transition-colors hover:bg-surface-muted"
                            >
                              <Pencil className="h-3.5 w-3.5 text-brand-accent-text" />
                              <span>Editar</span>
                            </button>

                            <button
                              type="button"
                              disabled={busyId === branch.id}
                              onClick={() => void handleToggleBranch(branch)}
                              className="inline-flex min-h-9 items-center rounded-lg border border-border-subtle bg-surface px-2.5 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-muted hover:text-text-primary disabled:opacity-50"
                            >
                              {branch.active ? "Desactivar" : "Activar"}
                            </button>

                            <button
                              type="button"
                              onClick={() => setDeletingBranch(branch)}
                              aria-label={`Eliminar Punto de Venta ${branch.name}`}
                              title="Eliminar Punto de Venta"
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border-subtle bg-surface text-rose-700 transition-colors hover:bg-rose-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Bloque integrado de Encargados de este Punto de Venta */}
                        <div className="mt-4 rounded-lg border border-border-subtle bg-canvas/75 p-3.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium uppercase tracking-[0.07em] text-text-secondary">
                              Encargados ({assigned.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => openNewManagerForBranch(branch.id)}
                              className="inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-brand-primary transition-colors hover:bg-surface-muted"
                            >
                              <UserPlus className="h-3.5 w-3.5" />
                              <span>+ Asignar encargado</span>
                            </button>
                          </div>

                          {assigned.length === 0 ? (
                            <p className="mt-2 text-xs text-text-secondary">
                              Sin encargados asignados a este Punto de Venta.
                            </p>
                          ) : (
                            <ul className="mt-2.5 divide-y divide-border-subtle rounded-lg border border-border-subtle bg-surface">
                              {assigned.map((manager) => (
                                <li
                                  key={manager.uid}
                                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2">
                                      <span className="truncate text-sm font-medium text-text-primary">
                                        {manager.displayName}
                                      </span>
                                      <StatusBadge active={manager.active} />
                                    </div>
                                    <p className="truncate text-xs text-text-secondary">
                                      {manager.email}
                                    </p>
                                  </div>

                                  <div className="flex items-center gap-1">
                                    {confirmDeleteManagerUid === manager.uid ? (
                                      <>
                                        <button
                                          type="button"
                                          disabled={busyId === manager.uid}
                                          onClick={() =>
                                            void handleDeleteManager(manager)
                                          }
                                          className="min-h-8 rounded-md bg-rose-700 px-2.5 text-xs font-medium text-white hover:bg-rose-800 disabled:opacity-50"
                                        >
                                          Confirmar
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setConfirmDeleteManagerUid(null)
                                          }
                                          className="min-h-8 rounded-md border border-border-subtle px-2 text-xs font-medium text-text-primary hover:bg-surface-muted"
                                        >
                                          No
                                        </button>
                                      </>
                                    ) : (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            openEditManager(manager)
                                          }
                                          aria-label={`Editar ${manager.displayName}`}
                                          title="Editar encargado"
                                          className="inline-flex h-8 items-center gap-1 rounded-md border border-border-subtle bg-surface px-2 font-medium text-text-primary hover:bg-surface-muted"
                                        >
                                          <Pencil className="h-3 w-3 text-brand-accent-text" />
                                          <span>Editar</span>
                                        </button>
                                        <button
                                          type="button"
                                          disabled={busyId === manager.uid}
                                          onClick={() =>
                                            void handleToggleManager(manager)
                                          }
                                          className="inline-flex h-8 items-center rounded-md border border-border-subtle bg-surface px-2 font-medium text-text-secondary hover:bg-surface-muted hover:text-text-primary disabled:opacity-50"
                                        >
                                          {manager.active
                                            ? "Desactivar"
                                            : "Activar"}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setConfirmDeleteManagerUid(
                                              manager.uid,
                                            )
                                          }
                                          aria-label={`Eliminar ${manager.displayName}`}
                                          title="Eliminar encargado"
                                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border-subtle bg-surface text-rose-700 hover:bg-rose-50"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        ) : managers.length === 0 ? (
          <section className="mt-5 rounded-xl border border-border-subtle bg-surface px-6 py-12 text-center">
            <Users
              className="mx-auto h-7 w-7 text-text-secondary/70"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-medium text-text-primary">
              Aún no hay encargados registrados
            </p>
            {branches.length > 0 && (
              <button
                type="button"
                onClick={() => openNewManagerForBranch(null)}
                className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-primary-hover"
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                Nuevo encargado
              </button>
            )}
          </section>
        ) : (
          /* Pestaña directorio Encargados */
          <div className="mt-5 space-y-4">
            <div className="relative max-w-md">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary"
                aria-hidden="true"
              />
              <input
                type="search"
                value={managerSearch}
                onChange={(e) => setManagerSearch(e.target.value)}
                placeholder="Buscar por nombre, correo o Punto de Venta..."
                aria-label="Buscar encargados"
                className="h-11 w-full rounded-lg border border-border-subtle bg-surface pl-10 pr-9 text-sm text-text-primary outline-none transition-colors focus:border-brand-primary"
              />
              {managerSearch.length > 0 && (
                <button
                  type="button"
                  onClick={() => setManagerSearch("")}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-text-secondary hover:bg-surface-muted hover:text-text-primary"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {filteredManagers.length === 0 ? (
              <section className="rounded-xl border border-border-subtle bg-surface px-6 py-10 text-center text-sm text-text-secondary">
                Ningún encargado coincide con la búsqueda.
              </section>
            ) : (
              <>
                {/* Tabla escritorio encargados */}
                <div className="hidden overflow-hidden rounded-xl border border-border-subtle bg-surface md:block">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-border-subtle bg-surface-muted/60 text-xs uppercase tracking-[0.08em] text-text-secondary">
                        <th className="px-4 py-3 font-medium">Encargado</th>
                        <th className="px-4 py-3 font-medium">Correo</th>
                        <th className="px-4 py-3 font-medium">
                          Punto de Venta
                        </th>
                        <th className="px-4 py-3 font-medium">Estado</th>
                        <th className="px-4 py-3 text-right font-medium">
                          Acciones
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {filteredManagers.map((manager) => {
                        const branchLabel =
                          manager.branchId &&
                          branchNameById.get(manager.branchId);

                        return (
                          <tr
                            key={manager.uid}
                            className="hover:bg-surface-muted/35"
                          >
                            <td className="px-4 py-3.5 font-medium text-text-primary">
                              {manager.displayName}
                            </td>
                            <td className="px-4 py-3.5 text-text-secondary">
                              {manager.email}
                            </td>
                            <td className="px-4 py-3.5 text-text-primary">
                              {branchLabel ? (
                                branchLabel
                              ) : (
                                <span className="text-xs font-medium text-amber-800">
                                  Sin asignar
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3.5">
                              <StatusBadge active={manager.active} />
                            </td>
                            <td className="px-4 py-3.5 text-right">
                              {confirmDeleteManagerUid === manager.uid ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <span className="mr-1 text-xs text-rose-700">
                                    ¿Eliminar?
                                  </span>
                                  <button
                                    type="button"
                                    disabled={busyId === manager.uid}
                                    onClick={() =>
                                      void handleDeleteManager(manager)
                                    }
                                    className="min-h-9 rounded-md bg-rose-700 px-2.5 text-xs font-medium text-white hover:bg-rose-800 disabled:opacity-50"
                                  >
                                    Sí, eliminar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmDeleteManagerUid(null)
                                    }
                                    className="min-h-9 rounded-md border border-border-subtle px-2.5 text-xs font-medium text-text-primary hover:bg-surface-muted"
                                  >
                                    Cancelar
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => openEditManager(manager)}
                                    className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-subtle bg-surface px-3 text-xs font-medium text-text-primary hover:bg-surface-muted"
                                  >
                                    <Pencil
                                      className="h-3.5 w-3.5 text-brand-accent-text"
                                      aria-hidden="true"
                                    />
                                    Editar
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyId === manager.uid}
                                    onClick={() =>
                                      void handleToggleManager(manager)
                                    }
                                    className="inline-flex min-h-9 items-center rounded-md border border-border-subtle bg-surface px-3 text-xs font-medium text-text-secondary hover:bg-surface-muted hover:text-text-primary disabled:opacity-50"
                                  >
                                    {!branchLabel
                                      ? "Asignar PDV"
                                      : manager.active
                                        ? "Desactivar"
                                        : "Activar"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmDeleteManagerUid(manager.uid)
                                    }
                                    aria-label={`Eliminar ${manager.displayName}`}
                                    title="Eliminar encargado"
                                    className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border-subtle bg-surface text-rose-700 hover:bg-rose-50"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Tarjetas móvil encargados */}
                <div className="space-y-3 md:hidden">
                  {filteredManagers.map((manager) => {
                    const branchLabel =
                      manager.branchId && branchNameById.get(manager.branchId);

                    return (
                      <article
                        key={manager.uid}
                        className="rounded-xl border border-border-subtle bg-surface p-4"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h2 className="truncate font-medium text-text-primary">
                              {manager.displayName}
                            </h2>
                            <p className="truncate text-xs text-text-secondary">
                              {manager.email}
                            </p>
                          </div>
                          <StatusBadge active={manager.active} />
                        </div>
                        <p className="mt-2 text-xs text-text-primary">
                          {branchLabel ?? (
                            <span className="font-medium text-amber-800">
                              Sin Punto de Venta asignado
                            </span>
                          )}
                        </p>

                        {confirmDeleteManagerUid === manager.uid ? (
                          <div className="mt-4 flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busyId === manager.uid}
                              onClick={() => void handleDeleteManager(manager)}
                              className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg bg-rose-700 px-3 text-sm font-medium text-white disabled:opacity-50"
                            >
                              Confirmar eliminación
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteManagerUid(null)}
                              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-primary"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <div className="mt-4 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openEditManager(manager)}
                              className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-primary hover:bg-surface-muted"
                            >
                              <Pencil className="h-4 w-4 text-brand-accent-text" />
                              Editar
                            </button>
                            <button
                              type="button"
                              disabled={busyId === manager.uid}
                              onClick={() => void handleToggleManager(manager)}
                              className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-secondary hover:bg-surface-muted"
                            >
                              {!branchLabel
                                ? "Asignar PDV"
                                : manager.active
                                  ? "Desactivar"
                                  : "Activar"}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDeleteManagerUid(manager.uid)
                              }
                              aria-label={`Eliminar ${manager.displayName}`}
                              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-surface text-rose-700 hover:bg-rose-50"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {branchModalOpen && (
          <BranchFormModal
            key={editingBranch?.id ?? "new-branch"}
            branch={editingBranch}
            onClose={() => setBranchModalOpen(false)}
            onSaved={loadData}
          />
        )}

        {deletingBranch && (
          <DeleteBranchModal
            branch={deletingBranch}
            onClose={() => setDeletingBranch(null)}
            onDeleted={handleBranchDeleted}
          />
        )}

        {managerModalOpen && (
          <BranchManagerModal
            key={`${editingManager?.uid ?? "new-manager"}-${preselectedBranchId ?? "default"}`}
            manager={editingManager}
            branches={branches}
            preselectedBranchId={preselectedBranchId}
            onClose={() => setManagerModalOpen(false)}
            onSaved={loadData}
          />
        )}
      </AdminShell>
    </RoleGuard>
  );
}
