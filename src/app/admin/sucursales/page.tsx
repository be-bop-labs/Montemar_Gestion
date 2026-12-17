"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Store,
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
  listBranchManagers,
  listBranches,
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

  function openEditBranch(branch: Branch) {
    setEditingBranch(branch);
    setBranchModalOpen(true);
  }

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

  async function handleManagerDeleted(deletedManager: UserProfile) {
    setBanner(`Encargado "${deletedManager.displayName}" eliminado.`);
    await loadData();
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
        {/* Encabezado limpio y responsivo (2 columnas simétricas en móvil) */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.01em] text-text-primary sm:text-[28px]">
            Puntos de Venta
          </h1>

          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center sm:gap-2.5">
            <button
              type="button"
              onClick={() => openNewManagerForBranch(null)}
              disabled={branches.length === 0}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-text-primary transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50 sm:px-4"
            >
              <UserPlus
                className="h-4 w-4 shrink-0 text-brand-accent-text"
                aria-hidden="true"
              />
              <span className="truncate">Nuevo encargado</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingBranch(null);
                setBranchModalOpen(true);
              }}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-brand-primary px-3 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover sm:px-4"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">Nuevo PDV</span>
            </button>
          </div>
        </div>

        {/* Segmented Control: 100% de ancho en móvil, inline en escritorio */}
        <div
          role="tablist"
          aria-label="Secciones de Puntos de Venta"
          className="mt-6 grid w-full grid-cols-2 rounded-lg bg-surface-muted p-1 sm:inline-flex sm:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={segment === "branches"}
            onClick={() => setSegment("branches")}
            className={`min-h-11 rounded-md px-3 text-sm font-medium transition-colors sm:px-4 ${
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
            className={`min-h-11 rounded-md px-3 text-sm font-medium transition-colors sm:px-4 ${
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
            {/* Encargados sin Punto de Venta asignado — filas clicables */}
            {unassignedManagers.length > 0 && (
              <section className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-amber-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
                  <span>
                    Encargados sin Punto de Venta asignado (
                    {unassignedManagers.length})
                  </span>
                </div>
                <div className="mt-3 divide-y divide-amber-200/70 overflow-hidden rounded-lg border border-amber-200 bg-surface">
                  {unassignedManagers.map((manager) => (
                    <button
                      key={manager.uid}
                      type="button"
                      onClick={() => openEditManager(manager)}
                      className="group flex min-h-12 w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-sm transition-colors hover:bg-amber-50/60 active:bg-amber-100/50"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-text-primary">
                          {manager.displayName}
                        </p>
                        <p className="truncate text-xs text-text-secondary">
                          {manager.email}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-brand-primary">
                        <span>Asignar PDV</span>
                        <ChevronRight
                          className="h-4 w-4 text-text-secondary/60 transition-transform group-hover:translate-x-0.5 group-hover:text-text-primary"
                          aria-hidden="true"
                        />
                      </div>
                    </button>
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
              /* Tarjetas editoriales limpias por Punto de Venta (cabecera y encargados clicables) */
              <div className="grid gap-4 lg:grid-cols-2">
                {branches.map((branch) => {
                  const assigned = managersByBranchId.get(branch.id) ?? [];

                  return (
                    <article
                      key={branch.id}
                      className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-4 sm:p-5"
                    >
                      <div>
                        {/* Cabecera clicable del Punto de Venta */}
                        <button
                          type="button"
                          onClick={() => openEditBranch(branch)}
                          className="group -m-1.5 flex w-[calc(100%+0.75rem)] items-start justify-between gap-3 rounded-lg p-1.5 text-left transition-colors hover:bg-surface-muted/45 active:bg-surface-muted/65"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Store
                                className="h-4 w-4 shrink-0 text-brand-accent-text"
                                aria-hidden="true"
                              />
                              <h2 className="truncate font-display text-lg font-semibold text-text-primary">
                                {branch.name}
                              </h2>
                              <span className="tabular-nums shrink-0 rounded-md bg-surface-muted px-2 py-0.5 text-xs font-medium text-text-secondary">
                                {branch.code}
                              </span>
                            </div>

                            {(branch.address || branch.phone) && (
                              <div className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-text-secondary">
                                {branch.address && (
                                  <span className="inline-flex min-w-0 items-center gap-1">
                                    <MapPin
                                      className="h-3.5 w-3.5 shrink-0"
                                      aria-hidden="true"
                                    />
                                    <span className="truncate">
                                      {branch.address}
                                    </span>
                                  </span>
                                )}
                                {branch.phone && (
                                  <span className="tabular-nums inline-flex shrink-0 items-center gap-1">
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

                          <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
                            <StatusBadge active={branch.active} />
                            <ChevronRight
                              className="h-4 w-4 text-text-secondary/60 transition-transform group-hover:translate-x-0.5 group-hover:text-text-primary"
                              aria-hidden="true"
                            />
                          </div>
                        </button>

                        {/* Sub-sección de Encargados asignados */}
                        <div className="mt-4 rounded-lg border border-border-subtle bg-canvas/75 p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-medium uppercase tracking-[0.07em] text-text-secondary">
                              Encargados ({assigned.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => openNewManagerForBranch(branch.id)}
                              className="inline-flex min-h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs font-medium text-brand-primary transition-colors hover:bg-surface-muted"
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Asignar</span>
                            </button>
                          </div>

                          {assigned.length === 0 ? (
                            <p className="mt-2 text-xs text-text-secondary">
                              Sin encargados asignados a este Punto de Venta.
                            </p>
                          ) : (
                            <div className="mt-2.5 divide-y divide-border-subtle overflow-hidden rounded-lg border border-border-subtle bg-surface">
                              {assigned.map((manager) => (
                                <button
                                  key={manager.uid}
                                  type="button"
                                  onClick={() => openEditManager(manager)}
                                  className="group flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-surface-muted/45 active:bg-surface-muted/65"
                                >
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-medium text-text-primary">
                                      {manager.displayName}
                                    </p>
                                    <p className="truncate text-xs text-text-secondary">
                                      {manager.email}
                                    </p>
                                  </div>

                                  <div className="flex shrink-0 items-center gap-1.5">
                                    <StatusBadge active={manager.active} />
                                    <ChevronRight
                                      className="h-4 w-4 text-text-secondary/60 transition-transform group-hover:translate-x-0.5 group-hover:text-text-primary"
                                      aria-hidden="true"
                                    />
                                  </div>
                                </button>
                              ))}
                            </div>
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
          /* Pestaña directorio Encargados — filas y tarjetas clicables */
          <div className="mt-5 space-y-4">
            <div className="relative w-full sm:max-w-md">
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
                {/* Tabla escritorio encargados — filas clicables */}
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
                        <th className="w-10 px-3 py-3">
                          <span className="sr-only">Detalle</span>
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
                            role="button"
                            tabIndex={0}
                            aria-label={`Editar encargado ${manager.displayName}`}
                            onClick={() => openEditManager(manager)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                openEditManager(manager);
                              }
                            }}
                            className="group cursor-pointer transition-colors hover:bg-surface-muted/45 focus-visible:bg-surface-muted/55 focus-visible:outline-none"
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
                            <td className="px-3 py-3.5 text-right">
                              <ChevronRight
                                className="inline h-4 w-4 text-text-secondary/60 transition-transform group-hover:translate-x-0.5 group-hover:text-text-primary"
                                aria-hidden="true"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Tarjetas móvil encargados — clicables */}
                <div className="space-y-2.5 md:hidden">
                  {filteredManagers.map((manager) => {
                    const branchLabel =
                      manager.branchId && branchNameById.get(manager.branchId);

                    return (
                      <button
                        key={manager.uid}
                        type="button"
                        onClick={() => openEditManager(manager)}
                        className="group block w-full rounded-xl border border-border-subtle bg-surface p-4 text-left transition-colors hover:border-brand-primary/35 active:bg-surface-muted/40"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <h2 className="truncate font-medium text-text-primary">
                              {manager.displayName}
                            </h2>
                            <p className="truncate text-xs text-text-secondary">
                              {manager.email}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <StatusBadge active={manager.active} />
                            <ChevronRight
                              className="h-4 w-4 text-text-secondary/60 transition-transform group-hover:translate-x-0.5 group-hover:text-text-primary"
                              aria-hidden="true"
                            />
                          </div>
                        </div>
                        <p className="mt-2 truncate text-xs text-text-primary">
                          {branchLabel ?? (
                            <span className="font-medium text-amber-800">
                              Sin Punto de Venta asignado
                            </span>
                          )}
                        </p>
                      </button>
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
            onRequestDelete={(branchToDelete) => {
              setBranchModalOpen(false);
              setDeletingBranch(branchToDelete);
            }}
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
            onDeleted={handleManagerDeleted}
          />
        )}
      </AdminShell>
    </RoleGuard>
  );
}
