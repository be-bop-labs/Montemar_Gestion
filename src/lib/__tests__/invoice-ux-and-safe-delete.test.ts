import { describe, expect, it } from "vitest";
import type { AdminInventoryRecord } from "@/lib/inventory/inventory-helpers";
import {
  evaluateDraftLines,
  getDefaultCaptureUnitForUnitType,
  searchDispatchableInventory,
  sortEvaluatedDraftLinesForDisplay,
  upsertOrSumDraftLineRow,
} from "@/lib/invoices/invoice-ui-helpers";
import {
  updateBranchManagerSchema,
  userProfileDocSchema,
} from "@/lib/validators/auth";
import { saveDraftInvoiceInputSchema } from "@/lib/validators/invoice";

function makeMockRecord(
  overrides: Partial<AdminInventoryRecord["item"]> & { precio1Usd?: number },
): AdminInventoryRecord {
  const {
    precio1Usd = 34.5,
    id = "item-essence-1",
    ref = "2006666",
    category = "ESENCIA",
    unitType = category === "ESENCIA" ? "GRAM" : "UNIT",
    stockBodega = 5000,
    ...rest
  } = overrides;

  return {
    item: {
      id,
      ref,
      refNormalized: ref.trim().toUpperCase(),
      nombreIber: "",
      nombreReal: "212 VIP MEN",
      brand: "Carolina Herrera",
      category,
      subCategory: null,
      unitType,
      stockBodega,
      minStockBodega: 0,
      gender: "CABALLERO",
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
      updatedAt: "2026-12-17T00:00:00.000Z",
      ...rest,
    },
    cost: {
      itemId: id,
      ref,
      precioBaseUsd: null,
      precio1Usd,
      unitType,
      currency: "USD",
      updatedAt: "2026-12-17T00:00:00.000Z",
      updatedByUid: "admin-1",
    },
  };
}

describe("Hito 6 — Captura ágil, suma de duplicados y orden de referencias (QA-11)", () => {
  it("asigna kg por defecto en Esencias y Und en productos por unidad", () => {
    expect(getDefaultCaptureUnitForUnitType("GRAM")).toBe("kg");
    expect(getDefaultCaptureUnitForUnitType("UNIT")).toBe("Und");
  });

  it("suma cantidades repetidas entre kg y g preservando la unidad visual y el precio editado", () => {
    const essence = makeMockRecord({
      id: "ess-1",
      ref: "2006666",
      nombreReal: "212 VIP MEN",
      category: "ESENCIA",
      precio1Usd: 34.5,
    });

    const first = upsertOrSumDraftLineRow({
      rows: [],
      record: essence,
      inputQtyStr: "1",
      inputUnit: "kg",
    });

    expect(first.error).toBeNull();
    expect(first.mode).toBe("added");
    expect(first.rows).toHaveLength(1);
    expect(first.rows[0]?.inputQtyStr).toBe("1");
    expect(first.rows[0]?.inputUnit).toBe("kg");

    // Simula edición manual del precio unitario en la fila antes de volver a agregar
    const rowsWithEditedPrice = first.rows.map((r) => ({
      ...r,
      unitPriceUsdStr: "40.00",
    }));

    const second = upsertOrSumDraftLineRow({
      rows: rowsWithEditedPrice,
      record: essence,
      inputQtyStr: "500",
      inputUnit: "g",
    });

    expect(second.error).toBeNull();
    expect(second.mode).toBe("summed");
    expect(second.rows).toHaveLength(1);
    expect(second.rows[0]?.inputQtyStr).toBe("1.5");
    expect(second.rows[0]?.inputUnit).toBe("kg");
    expect(second.rows[0]?.unitPriceUsdStr).toBe("40.00");

    const evaluated = evaluateDraftLines(second.rows);
    expect(evaluated.totalUsd).toBe(60);
  });

  it("suma referencias por unidad entera y rechaza decimales inválidos en Und", () => {
    const bottle = makeMockRecord({
      id: "env-1",
      ref: "LZ-100",
      nombreReal: "Botella Lujo 100ml",
      category: "ENVASE",
      unitType: "UNIT",
      precio1Usd: 1.25,
      stockBodega: 200,
    });

    const first = upsertOrSumDraftLineRow({
      rows: [],
      record: bottle,
      inputQtyStr: "12",
      inputUnit: "Und",
    });
    const second = upsertOrSumDraftLineRow({
      rows: first.rows,
      record: bottle,
      inputQtyStr: "6",
      inputUnit: "Und",
    });

    expect(second.mode).toBe("summed");
    expect(second.rows[0]?.inputQtyStr).toBe("18");

    const invalidFraction = upsertOrSumDraftLineRow({
      rows: second.rows,
      record: bottle,
      inputQtyStr: "1.5",
      inputUnit: "Und",
    });
    expect(invalidFraction.error).not.toBeNull();
    expect(invalidFraction.rows[0]?.inputQtyStr).toBe("18");
  });

  it("permite encontrar en búsqueda referencias ya agregadas cuando no se excluyen", () => {
    const item = makeMockRecord({ id: "ess-99", ref: "990011" });
    const found = searchDispatchableInventory([item], "990011");
    expect(found).toHaveLength(1);
    expect(found[0]?.item.id).toBe("ess-99");
  });

  it("muestra últimos primero o primeros primero sin alterar el orden cronológico 1..N del payload", () => {
    const rec1 = makeMockRecord({ id: "i-1", ref: "REF-01", nombreReal: "Uno" });
    const rec2 = makeMockRecord({ id: "i-2", ref: "REF-02", nombreReal: "Dos" });
    const rec3 = makeMockRecord({
      id: "i-3",
      ref: "REF-03",
      nombreReal: "Tres",
    });

    let rows = upsertOrSumDraftLineRow({
      rows: [],
      record: rec1,
      inputQtyStr: "1",
      inputUnit: "kg",
    }).rows;
    rows = upsertOrSumDraftLineRow({
      rows,
      record: rec2,
      inputQtyStr: "1",
      inputUnit: "kg",
    }).rows;
    rows = upsertOrSumDraftLineRow({
      rows,
      record: rec3,
      inputQtyStr: "1",
      inputUnit: "kg",
    }).rows;

    const summary = evaluateDraftLines(rows);
    const newestFirst = sortEvaluatedDraftLinesForDisplay(
      summary.lines,
      "newest",
    );
    const oldestFirst = sortEvaluatedDraftLinesForDisplay(
      summary.lines,
      "oldest",
    );

    expect(newestFirst.map((l) => l.row.ref)).toEqual([
      "REF-03",
      "REF-02",
      "REF-01",
    ]);
    expect(oldestFirst.map((l) => l.row.ref)).toEqual([
      "REF-01",
      "REF-02",
      "REF-03",
    ]);
    // Payload de guardado/exportación siempre cronológico 1..N
    expect(summary.payloadItems.map((p) => p.ref)).toEqual([
      "REF-01",
      "REF-02",
      "REF-03",
    ]);
  });
});

describe("Hito 6 — Borradores sin PDV inicial y encargados desasignados (QA-10)", () => {
  it("permite guardar un borrador de factura aún sin Punto de Venta destino seleccionado", () => {
    const parsed = saveDraftInvoiceInputSchema.safeParse({
      branchId: "",
      items: [
        {
          itemId: "ess-1",
          ref: "2006666",
          name: "212 VIP MEN",
          category: "ESENCIA",
          inputQty: 1.5,
          inputUnit: "kg",
          unitType: "GRAM",
          unitPriceUsd: 34.5,
        },
      ],
      notes: "Borrador en captura",
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.branchId).toBe("");
      expect(parsed.data.totalUsd).toBe(51.75);
    }
  });

  it("permite encargados inactivos sin PDV tras eliminar sucursal, pero impide activarlos sin PDV", () => {
    const unassignedInactiveDoc = userProfileDocSchema.safeParse({
      email: "encargado@montemar.com",
      displayName: "Raison",
      role: "branch_manager",
      branchId: null,
      active: false,
    });
    expect(unassignedInactiveDoc.success).toBe(true);

    const unassignedActiveDoc = userProfileDocSchema.safeParse({
      email: "encargado@montemar.com",
      displayName: "Raison",
      role: "branch_manager",
      branchId: null,
      active: true,
    });
    expect(unassignedActiveDoc.success).toBe(false);

    const validUnassignUpdate = updateBranchManagerSchema.safeParse({
      displayName: "Raison",
      branchId: null,
      active: false,
    });
    expect(validUnassignUpdate.success).toBe(true);

    const invalidActivateWithoutBranch = updateBranchManagerSchema.safeParse({
      displayName: "Raison",
      branchId: "",
      active: true,
    });
    expect(invalidActivateWithoutBranch.success).toBe(false);
  });
});
