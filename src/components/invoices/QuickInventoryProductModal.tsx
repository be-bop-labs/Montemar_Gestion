"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AlertCircle, Loader2, X } from "lucide-react";
import {
  isPackagingCategory,
  type AdminInventoryRecord,
} from "@/lib/inventory/inventory-helpers";
import {
  getDefaultUnitTypeForCategory,
  toStorageQuantity,
} from "@/lib/inventory/units-and-money";
import { saveInventoryProduct } from "@/services/inventory.service";
import {
  INVENTORY_CATEGORIES,
  INVENTORY_CATEGORY_LABELS,
  type InputUnit,
  type InventoryCategory,
} from "@/types/inventory";

interface QuickInventoryProductModalProps {
  initialSearchText: string;
  actorUid: string;
  onClose: () => void;
  onCreated: (record: AdminInventoryRecord) => Promise<void> | void;
}

function looksLikeRefCode(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 24) return false;
  if (/\s/.test(trimmed)) return false;
  return /\d/.test(trimmed) || /^[A-Z0-9_-]+$/i.test(trimmed);
}

export function QuickInventoryProductModal({
  initialSearchText,
  actorUid,
  onClose,
  onCreated,
}: QuickInventoryProductModalProps) {
  const trimmedSeed = initialSearchText.trim();
  const seedIsRef = looksLikeRefCode(trimmedSeed);

  const [category, setCategory] = useState<InventoryCategory>("ESENCIA");
  const [ref, setRef] = useState(seedIsRef ? trimmedSeed.toUpperCase() : "");
  const [name, setName] = useState(seedIsRef ? "" : trimmedSeed);
  const [precio1Input, setPrecio1Input] = useState("");
  const [initialStockInput, setInitialStockInput] = useState("1");
  const [initialStockUnit, setInitialStockUnit] = useState<"kg" | "g">("kg");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  const unitType = getDefaultUnitTypeForCategory(category);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (seedIsRef) {
        nameInputRef.current?.focus();
      } else {
        refInputRef.current?.focus();
      }
    }, 30);
    return () => window.clearTimeout(timer);
  }, [seedIsRef]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, saving]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const trimmedRef = ref.trim();
    const trimmedName = name.trim();
    if (trimmedRef.length === 0) {
      setError("Ingresa el código REF.");
      return;
    }
    if (trimmedName.length === 0) {
      setError("Ingresa el nombre del producto.");
      return;
    }

    const parsedPrice = Number(precio1Input.trim().replace(",", "."));
    if (
      precio1Input.trim().length === 0 ||
      !Number.isFinite(parsedPrice) ||
      parsedPrice < 0
    ) {
      setError("Ingresa un PRECIO 1 válido mayor o igual a 0.");
      return;
    }

    const rawStock = Number(initialStockInput.trim().replace(",", ".") || "0");
    if (!Number.isFinite(rawStock) || rawStock < 0) {
      setError("El stock inicial debe ser un número mayor o igual a 0.");
      return;
    }

    const chosenUnit: InputUnit =
      unitType === "GRAM" ? initialStockUnit : "Und";

    let stockBodega = 0;
    try {
      stockBodega = toStorageQuantity(rawStock, chosenUnit, unitType);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Cantidad de stock inicial inválida.",
      );
      return;
    }

    setSaving(true);
    try {
      const created = await saveInventoryProduct({
        existingItemId: null,
        precioBaseUsd: null,
        precio1Usd: parsedPrice,
        actorUid,
        itemInput: {
          ref: trimmedRef,
          nombreReal: trimmedName,
          nombreIber: isPackagingCategory(category) ? trimmedName : "",
          brand: "",
          category,
          subCategory: null,
          unitType,
          stockBodega,
          minStockBodega: 0,
          gender: null,
          capacityMl: null,
          olfactoryFamily: null,
          aromaDescription: "",
          topNotes: "",
          heartNotes: "",
          baseNotes: "",
          intensity: null,
          occasion: null,
          imageUrl: "",
          isPublished: false,
          active: true,
        },
      });
      await onCreated(created);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible crear el producto.",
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
      aria-labelledby="quick-product-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-border-subtle bg-surface p-6">
        <div className="flex items-center justify-between gap-4">
          <h2
            id="quick-product-modal-title"
            className="font-display text-xl font-semibold text-text-primary"
          >
            Alta rápida de producto
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Cerrar"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-muted hover:text-text-primary"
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
          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="quick-inv-cat"
                className="block text-sm font-medium text-text-primary"
              >
                Línea comercial
              </label>
              <select
                id="quick-inv-cat"
                value={category}
                disabled={saving}
                onChange={(e) =>
                  setCategory(e.target.value as InventoryCategory)
                }
                className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
              >
                {INVENTORY_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {INVENTORY_CATEGORY_LABELS[cat]} (
                    {cat === "ESENCIA" ? "kg / g" : "Und"})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="quick-inv-ref"
                className="block text-sm font-medium text-text-primary"
              >
                Código REF
              </label>
              <input
                ref={refInputRef}
                id="quick-inv-ref"
                type="text"
                required
                disabled={saving}
                value={ref}
                onChange={(e) => setRef(e.target.value)}
                placeholder={category === "ESENCIA" ? "2006666" : "LZ-698"}
                className="tabular-nums mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="quick-inv-name"
              className="block text-sm font-medium text-text-primary"
            >
              Nombre del producto
            </label>
            <input
              ref={nameInputRef}
              id="quick-inv-name"
              type="text"
              required
              disabled={saving}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                category === "ESENCIA"
                  ? "Ej. 212 VIP MEN"
                  : category === "ENVASE"
                    ? "Ej. Envase Initio 100ml"
                    : category === "ESTUCHE"
                      ? "Ej. Estuche BTM003"
                      : category === "SPLASH"
                        ? "Ej. Splash BMZ002"
                        : "Ej. Khamrah Eau de Parfum"
              }
              className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
            />
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="quick-inv-price"
                className="block text-sm font-medium text-text-primary"
              >
                {unitType === "GRAM"
                  ? "PRECIO 1 (USD / kg)"
                  : "PRECIO 1 (USD / Und)"}
              </label>
              <input
                id="quick-inv-price"
                type="number"
                step="0.0001"
                min="0"
                required
                disabled={saving}
                value={precio1Input}
                onChange={(e) => setPrecio1Input(e.target.value)}
                placeholder={unitType === "GRAM" ? "34.50" : "0.64"}
                className="tabular-nums mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="quick-inv-stock"
                className="block text-sm font-medium text-text-primary"
              >
                Stock inicial Bodega
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="quick-inv-stock"
                  type="number"
                  min="0"
                  step={
                    unitType === "GRAM" && initialStockUnit === "kg"
                      ? "0.001"
                      : "1"
                  }
                  disabled={saving}
                  value={initialStockInput}
                  onChange={(e) => setInitialStockInput(e.target.value)}
                  className="tabular-nums min-h-11 min-w-0 flex-1 rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                />
                {unitType === "GRAM" ? (
                  <div className="inline-flex shrink-0 rounded-lg bg-surface-muted p-1">
                    {(["kg", "g"] as const).map((unit) => (
                      <button
                        key={unit}
                        type="button"
                        disabled={saving}
                        onClick={() => setInitialStockUnit(unit)}
                        className={`min-h-9 rounded-md px-2.5 text-xs font-medium ${
                          initialStockUnit === unit
                            ? "bg-surface text-text-primary shadow-xs"
                            : "text-text-secondary hover:text-text-primary"
                        }`}
                      >
                        {unit}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="inline-flex min-h-11 items-center rounded-lg border border-border-subtle bg-surface-muted px-3 text-xs font-medium text-text-secondary">
                    Und
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="min-h-11 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary hover:bg-surface-muted"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-primary-hover disabled:opacity-60"
            >
              {saving && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              Crear y seleccionar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
