import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import {
  buildExtendedTemplateWorkbook,
  ExcelImportError,
  MAX_EXCEL_FILE_BYTES,
  MAX_EXCEL_ROWS,
  previewExcelImport,
  resolveExcelImportDuplicates,
  resolveFragranceIntensity,
  resolveFragranceOccasion,
  resolveOlfactoryFamily,
} from "@/lib/inventory/excel-importer";
import { FORBIDDEN_FINANCIAL_FIELDS } from "@/types/inventory";

const REAL_INVENTARIO_PATH = path.resolve(
  process.cwd(),
  "Referencias/03_Datos_y_Plantillas/Inventario.xlsx",
);

const CLEAN_INVENTARIO_PATH = path.resolve(
  process.cwd(),
  "Referencias/03_Datos_y_Plantillas/Inventario_Montemar_Limpio.xlsx",
);

async function workbookToArrayBuffer(
  workbook: ExcelJS.Workbook,
): Promise<ArrayBuffer> {
  const raw = await workbook.xlsx.writeBuffer();
  const bytes = new Uint8Array(raw);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function createSyntheticInventarioWorkbook(): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Hoja1");

  // Fila 1: Banner combinado real de Inventario.xlsx
  ws.mergeCells("A1:D1");
  ws.getCell("A1").value =
    "PRECIO 1 DE TODAS LAS REFERENCIAS (ESENCIAS P1 x KG y FRASCOS, splash x Und)";

  // Fila 2: Encabezados exactos de 4 columnas
  ws.addRow(["REF", "NOMBRE IBER", "NOMBRE REAL", "PRECIO 1"]);

  // Esencias (REF numérico y string, 3 niveles de precio)
  ws.addRow([2006666, "ADRIANA", "212 CH", 34.5]);
  ws.addRow(["2006228", "VICARO", "212 VIP MEN", 45]);
  ws.addRow([2005742, "WILDA", "212 VIP WILD PARTY FEM", 52]);

  // Envases / Insumos con espacios finales, puntos y sub-centavo
  ws.addRow(["LZ-653 ", "BOTELLAS", null, 0.9356409]);
  ws.addRow(["LZ-698-100ML", "BOTELLAS", null, 1.39795758]);
  ws.addRow(["A629-100ML.", "BOTELLAS", null, 0.85]);
  ws.addRow(["TIRA", "TIRA OLFATIVA", null, 0.0027396544000000004]);
  ws.addRow(["GRAFADORA-2", "GRAFADORA", null, 42]);
  ws.addRow(["VL9056-338", "SPLASH", null, 1.8]);
  ws.addRow(["VL9059-114", "ESTUCHE", null, 2]);

  // Los 3 REF duplicados reales con espacio final en la primera ocurrencia y precios distintos
  ws.addRow(["LZ-579 ", "BOTELLAS", null, 0.61091847]);
  ws.addRow(["LZ-303 ", "BOTELLAS", null, 0.54303864]);
  ws.addRow(["LZ-565 ", "BOTELLAS", null, 0.35224128]);
  ws.addRow(["LZ-303", "BOTELLAS", null, 0.49]);
  ws.addRow(["LZ-565", "BOTELLAS", null, 0.33]);
  ws.addRow(["LZ-579", "BOTELLAS", null, 0.64]);

  return workbookToArrayBuffer(wb);
}

describe("QA-03: importador exceljs — formato Inventario.xlsx, duplicados y validaciones (T2.2)", () => {
  it("parsea estructura de 4 columnas, recorta espacios, auto-clasifica y bloquea duplicados LZ-579/LZ-303/LZ-565", async () => {
    const buffer = await createSyntheticInventarioWorkbook();
    const preview = await previewExcelImport(buffer, {
      fileName: "Inventario.xlsx",
      existingRefs: new Map([["2006666", "existing-doc-2006666"]]),
    });

    expect(preview.detectedFormat).toBe("INVENTARIO_BASE");
    expect(preview.headerRowNumber).toBe(2);
    expect(preview.summary.totalRows).toBe(16);
    expect(preview.summary.validRows).toBe(16);
    expect(preview.summary.invalidRows).toBe(0);
    expect(preview.summary.byCategory.ESENCIA).toBe(3);
    expect(preview.summary.byCategory.ENVASE).toBe(11);
    expect(preview.summary.byCategory.SPLASH).toBe(1);
    expect(preview.summary.byCategory.ESTUCHE).toBe(1);
    expect(preview.summary.trimmedRefsCount).toBe(4);
    expect(preview.summary.updatesCount).toBe(1);
    expect(preview.summary.createsCount).toBe(15);

    // Bloqueo obligatorio RN-07 mientras existan duplicados sin resolver
    expect(preview.hasBlockingDuplicates).toBe(true);
    expect(preview.canCommit).toBe(false);
    expect(preview.duplicates).toHaveLength(3);

    const dupRefs = preview.duplicates.map((d) => d.ref).sort();
    expect(dupRefs).toEqual(["LZ-303", "LZ-565", "LZ-579"]);

    const lz579 = preview.duplicates.find((d) => d.ref === "LZ-579");
    expect(lz579?.hasPriceConflict).toBe(true);
    expect(lz579?.occurrences.map((o) => o.precio1Usd)).toEqual([0.6109, 0.64]);

    // Precisión sub-centavo preservada en TIRA y capacityMl extraído en LZ-698-100ML
    const tira = preview.rows.find((r) => r.ref === "TIRA");
    expect(tira?.costPayload.precioBaseUsd).toBeNull();
    expect(tira?.costPayload.precio1Usd).toBe(0.0027);
    expect(tira?.itemPayload.subCategory).toBe("TIRA OLFATIVA");

    const splash = preview.rows.find((r) => r.ref === "VL9056-338");
    expect(splash?.itemPayload.category).toBe("SPLASH");
    expect(splash?.itemPayload.unitType).toBe("UNIT");

    const estuche = preview.rows.find((r) => r.ref === "VL9059-114");
    expect(estuche?.itemPayload.category).toBe("ESTUCHE");
    expect(estuche?.itemPayload.unitType).toBe("UNIT");

    const bottle100 = preview.rows.find((r) => r.ref === "LZ-698-100ML");
    expect(bottle100?.itemPayload.capacityMl).toBe(100);
    expect(bottle100?.hasExplicitStock).toBe(false);

    // Segregación financiera RN-01: itemPayload jamás incluye campos monetarios
    for (const row of preview.rows) {
      for (const forbidden of FORBIDDEN_FINANCIAL_FIELDS) {
        expect(forbidden in row.itemPayload).toBe(false);
      }
    }
  });

  it("resuelve duplicados explícitamente (KEEP_ROW, KEEP_LAST, SKIP) y bloquea resoluciones incompletas", async () => {
    const buffer = await createSyntheticInventarioWorkbook();
    const preview = await previewExcelImport(buffer, {
      fileName: "Inventario.xlsx",
      existingRefs: new Map([["2006666", "existing-doc-2006666"]]),
    });

    // Resolución incompleta: falta LZ-565
    const partial = resolveExcelImportDuplicates(preview, {
      "LZ-579": { strategy: "KEEP_LAST" },
      "LZ-303": { strategy: "KEEP_FIRST" },
    });
    expect(partial.isReady).toBe(false);
    expect(partial.unresolvedDuplicateRefs).toEqual(["LZ-565"]);

    // Resolución con rowNumber inexistente para LZ-579
    const invalidRowChoice = resolveExcelImportDuplicates(preview, {
      "LZ-579": { strategy: "KEEP_ROW", rowNumber: 999 },
      "LZ-303": { strategy: "KEEP_FIRST" },
      "LZ-565": { strategy: "SKIP" },
    });
    expect(invalidRowChoice.isReady).toBe(false);
    expect(invalidRowChoice.invalidResolutionRefs).toEqual(["LZ-579"]);

    // Resolución completa y válida
    const lz579Group = preview.duplicates.find((d) => d.ref === "LZ-579");
    const secondOccurrenceRow = lz579Group?.occurrences[1]?.rowNumber ?? 0;

    const resolved = resolveExcelImportDuplicates(preview, {
      "LZ-579": { strategy: "KEEP_ROW", rowNumber: secondOccurrenceRow },
      "LZ-303": { strategy: "KEEP_FIRST" },
      "LZ-565": { strategy: "SKIP" },
    });

    expect(resolved.isReady).toBe(true);
    expect(resolved.unresolvedDuplicateRefs).toEqual([]);
    expect(resolved.invalidResolutionRefs).toEqual([]);
    expect(resolved.skippedDuplicatesCount).toBe(1);
    // 16 filas originales - 3 duplicadas (2 conservadas de 4, 1 omitida de 2) = 12 únicas
    expect(resolved.readyCount).toBe(12);
    expect(resolved.updatesCount).toBe(1);
    expect(resolved.createsCount).toBe(11);

    const resolved579 = resolved.entries.find((e) => e.ref === "LZ-579");
    expect(resolved579?.costPayload.precio1Usd).toBe(0.64);

    const resolved303 = resolved.entries.find((e) => e.ref === "LZ-303");
    expect(resolved303?.costPayload.precio1Usd).toBe(0.543);

    expect(resolved.entries.find((e) => e.ref === "LZ-565")).toBeUndefined();

    // Preserva docId existente en UPDATE y genera docId determinista en CREATE
    const updatedEsencia = resolved.entries.find((e) => e.ref === "2006666");
    expect(updatedEsencia?.docId).toBe("existing-doc-2006666");
    expect(updatedEsencia?.action).toBe("UPDATE");
  });

  it("soporta plantilla extendida con las 6 líneas comerciales, doble precio y perfil olfativo completo", async () => {
    const templateBuffer = await buildExtendedTemplateWorkbook();
    const preview = await previewExcelImport(templateBuffer, {
      fileName: "Plantilla_Montemar.xlsx",
    });

    expect(preview.detectedFormat).toBe("PLANTILLA_EXTENDIDA");
    expect(preview.canCommit).toBe(true);
    expect(preview.summary.validRows).toBe(6);
    expect(preview.summary.invalidRows).toBe(0);
    expect(preview.summary.byCategory).toEqual({
      ESENCIA: 1,
      ENVASE: 1,
      ORIGINAL: 1,
      REPLICA: 1,
      SPLASH: 1,
      ESTUCHE: 1,
    });

    const esencia = preview.rows.find((r) => r.ref === "2006666");
    expect(esencia?.itemPayload.unitType).toBe("GRAM");
    expect(esencia?.itemPayload.stockBodega).toBe(2500);
    expect(esencia?.costPayload.precioBaseUsd).toBe(34.5);
    expect(esencia?.costPayload.precio1Usd).toBe(41.4);
    expect(esencia?.itemPayload.olfactoryFamily).toBe("FLORAL");
    expect(esencia?.itemPayload.gender).toBe("DAMA");
    expect(esencia?.itemPayload.intensity).toBe("MODERADA");
    expect(esencia?.itemPayload.occasion).toBe("DIA");
    expect(esencia?.hasExplicitStock).toBe(true);

    const envase = preview.rows.find((r) => r.ref === "LZ-698-100ML");
    expect(envase?.itemPayload.nombreReal).toBe("Envase Initio 100ml");
    expect(envase?.costPayload.precioBaseUsd).toBe(1.398);
    expect(envase?.costPayload.precio1Usd).toBe(1.68);

    const original = preview.rows.find((r) => r.ref === "ORIG-LAT-001");
    expect(original?.itemPayload.brand).toBe("Lattafa");
    expect(original?.itemPayload.capacityMl).toBe(100);
    expect(original?.itemPayload.olfactoryFamily).toBe("ORIENTAL_AMBAR");
    expect(original?.itemPayload.topNotes).toContain("Canela");
    expect(original?.costPayload.precioBaseUsd).toBe(26.67);
    expect(original?.costPayload.precio1Usd).toBe(32);
    expect(original?.catalogFields.publicPriceUsd).toBe(55);
    expect(original?.catalogFields.showPublicPrice).toBe(false);
    expect(original?.catalogFields.isPublished).toBe(true);

    const replica = preview.rows.find((r) => r.ref === "REP-PDR-001");
    expect(replica?.itemPayload.olfactoryFamily).toBe("AROMATICA_FOUGERE");
    expect(replica?.catalogFields.isPublished).toBe(false);

    const splash = preview.rows.find((r) => r.ref === "BMZ002");
    expect(splash?.itemPayload.category).toBe("SPLASH");
    expect(splash?.itemPayload.capacityMl).toBe(250);
    expect(splash?.costPayload.precioBaseUsd).toBe(1.8);
    expect(splash?.costPayload.precio1Usd).toBe(2.16);

    const estuche = preview.rows.find((r) => r.ref === "BTM003");
    expect(estuche?.itemPayload.category).toBe("ESTUCHE");
    expect(estuche?.costPayload.precioBaseUsd).toBe(2);
    expect(estuche?.costPayload.precio1Usd).toBe(2.4);
  });

  it("separa correctamente PRECIO BASE y PRECIO 1 (+20%) en formato Archivo MM de 5 columnas", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Archivo MM");
    ws.addRow([
      "REF",
      "NOMBRE IBER",
      "NOMBRE REAL",
      " PRECIO BASE",
      "PRECIO 1 (+20%)",
    ]);
    ws.addRow([2006666, "ADRIANA", "212 CH", 34.5, 41.4]);
    ws.addRow(["LZ-698-100ML", "BOTELLAS", null, 1.398, 1.68]);
    ws.addRow(["BMZ002", "SPLASH", null, 1.8, 2.16]);
    ws.addRow(["BTM003", "ESTUCHE", null, 2.0, 2.4]);

    const preview = await previewExcelImport(await workbookToArrayBuffer(wb), {
      fileName: "Archivo_MM.xlsx",
    });

    expect(preview.detectedFormat).toBe("INVENTARIO_BASE");
    expect(preview.headerRowNumber).toBe(1);
    expect(preview.canCommit).toBe(true);
    expect(preview.summary.byCategory).toEqual({
      ESENCIA: 1,
      ENVASE: 1,
      ORIGINAL: 0,
      REPLICA: 0,
      SPLASH: 1,
      ESTUCHE: 1,
    });

    const esencia = preview.rows.find((r) => r.ref === "2006666");
    expect(esencia?.costPayload.precioBaseUsd).toBe(34.5);
    expect(esencia?.costPayload.precio1Usd).toBe(41.4);

    const botella = preview.rows.find((r) => r.ref === "LZ-698-100ML");
    expect(botella?.costPayload.precioBaseUsd).toBe(1.398);
    expect(botella?.costPayload.precio1Usd).toBe(1.68);
  });

  it("normaliza subfamilias olfativas, intensidades y ocasiones compuestas de perfumería rechazando valores inválidos", () => {
    // Subfamilias compuestas reales de perfumería
    expect(resolveOlfactoryFamily("Floral Almizclado")).toBe("FLORAL");
    expect(resolveOlfactoryFamily("Floral Frutal")).toBe("FLORAL");
    expect(resolveOlfactoryFamily("Almizcle Floral Amaderado")).toBe("FLORAL");
    expect(resolveOlfactoryFamily("Aromático Frutal")).toBe("AROMATICA_FOUGERE");
    expect(resolveOlfactoryFamily("Aromático Fougère")).toBe("AROMATICA_FOUGERE");
    expect(resolveOlfactoryFamily("Amaderado Floral Almizclado")).toBe("AMADERADA");
    expect(resolveOlfactoryFamily("Cuero")).toBe("AMADERADA");
    expect(resolveOlfactoryFamily("Oriental Floral")).toBe("ORIENTAL_AMBAR");
    expect(resolveOlfactoryFamily("Oriental Vainilla")).toBe("ORIENTAL_AMBAR");
    expect(resolveOlfactoryFamily("Floral Frutal Gourmand")).toBe("GOURMAND_DULCE");
    expect(resolveOlfactoryFamily("Floral Dulce")).toBe("GOURMAND_DULCE");
    expect(resolveOlfactoryFamily("Aromático Acuático")).toBe("FRESCA_ACUATICA");
    expect(resolveOlfactoryFamily("Amaderado Ozónico")).toBe("FRESCA_ACUATICA");
    expect(resolveOlfactoryFamily("Aromático Frutal Fresco")).toBe("FRESCA_ACUATICA");
    expect(resolveOlfactoryFamily("Cítrico Amaderado")).toBe("CITRICA");
    expect(resolveOlfactoryFamily("Frutal Amaderado")).toBe("FRUTAL");
    expect(resolveOlfactoryFamily("Chipre Frutal")).toBe("CHIPRE");
    expect(resolveOlfactoryFamily("Desconocida XYZ")).toBeNull();

    // Intensidades con rangos
    expect(resolveFragranceIntensity("Baja-Media")).toBe("SUAVE");
    expect(resolveFragranceIntensity("Media")).toBe("MODERADA");
    expect(resolveFragranceIntensity("Media-Alta")).toBe("INTENSA");
    expect(resolveFragranceIntensity("Muy Alta")).toBe("INTENSA");
    expect(resolveFragranceIntensity("Ultrafuerte")).toBeNull();

    // Ocasiones compuestas con barra / contexto
    expect(resolveFragranceOccasion("Día / Oficina")).toBe("DIA");
    expect(resolveFragranceOccasion("Día / Casual")).toBe("DIA");
    expect(resolveFragranceOccasion("Diario / Casual")).toBe("DIA");
    expect(resolveFragranceOccasion("Día / Versátil")).toBe("VERSATIL");
    expect(resolveFragranceOccasion("Día y Noche / Fiesta")).toBe("VERSATIL");
    expect(resolveFragranceOccasion("Diario / Noche")).toBe("VERSATIL");
    expect(resolveFragranceOccasion("Hogar / Ambiente")).toBe("VERSATIL");
    expect(resolveFragranceOccasion("Noche / Citas")).toBe("NOCHE");
    expect(resolveFragranceOccasion("Tarde / Citas")).toBe("NOCHE");
    expect(resolveFragranceOccasion("Marte / Neptuno")).toBeNull();
  });

  it("marca filas inválidas (REF vacío, precio negativo, texto no numérico, error fórmula) y lee RichText/fórmulas válidas", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Validacion");
    ws.addRow(["REF", "NOMBRE IBER", "NOMBRE REAL", "PRECIO 1"]);

    // Válida con RichText y fórmula evaluada
    ws.addRow([
      { richText: [{ text: "200" }, { text: "9999 " }] },
      "IBER OK",
      "AROMA FORMULA",
      { formula: "30+4.5", result: 34.5 },
    ]);
    // Inválida: REF vacío
    ws.addRow(["   ", "BOTELLAS", null, 1.2]);
    // Inválida: precio negativo
    ws.addRow(["BAD-NEG", "BOTELLAS", null, -5]);
    // Inválida: precio no numérico
    ws.addRow(["BAD-TXT", "BOTELLAS", null, "gratis"]);
    // Inválida: error de fórmula Excel
    ws.addRow(["BAD-ERR", "BOTELLAS", null, { error: "#VALUE!" }]);

    const buffer = await workbookToArrayBuffer(wb);
    const preview = await previewExcelImport(buffer, {
      fileName: "errores.xlsx",
    });

    expect(preview.summary.totalRows).toBe(5);
    expect(preview.summary.validRows).toBe(1);
    expect(preview.summary.invalidRows).toBe(4);
    expect(preview.hasInvalidRows).toBe(true);
    expect(preview.canCommit).toBe(false);

    expect(preview.rows[0]?.ref).toBe("2009999");
    expect(preview.rows[0]?.costPayload.precio1Usd).toBe(34.5);

    const invalidRefs = preview.invalidRows.map((r) => r.rawRef.trim());
    expect(invalidRefs).toEqual(["", "BAD-NEG", "BAD-TXT", "BAD-ERR"]);

    // Por defecto bloquea guardado si existen filas inválidas (HU-2.1 CA-2)
    const strictResolved = resolveExcelImportDuplicates(preview, {});
    expect(strictResolved.isReady).toBe(false);

    // Con confirmación explícita de omitir inválidas, entrega solo la fila válida
    const partialResolved = resolveExcelImportDuplicates(
      preview,
      {},
      { ignoreInvalidRows: true },
    );
    expect(partialResolved.isReady).toBe(true);
    expect(partialResolved.readyCount).toBe(1);
  });

  it("aplica límites de seguridad (archivo vacío, >10 MB, >5000 filas, libro corrupto, encabezados faltantes)", async () => {
    await expect(
      previewExcelImport(new ArrayBuffer(0)),
    ).rejects.toMatchObject({ code: "FILE_EMPTY" });

    const validSmall = await buildExtendedTemplateWorkbook();
    await expect(
      previewExcelImport(validSmall, {
        fileSizeBytes: MAX_EXCEL_FILE_BYTES + 1,
      }),
    ).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });

    const corrupted = new TextEncoder().encode("esto no es un archivo xlsx");
    await expect(previewExcelImport(corrupted)).rejects.toThrow(
      ExcelImportError,
    );

    const noHeadersWb = new ExcelJS.Workbook();
    const s1 = noHeadersWb.addWorksheet("SinEncabezados");
    s1.addRow(["COL_A", "COL_B"]);
    s1.addRow(["X", "Y"]);
    await expect(
      previewExcelImport(await workbookToArrayBuffer(noHeadersWb)),
    ).rejects.toMatchObject({ code: "MISSING_HEADERS" });

    const tooManyRowsWb = new ExcelJS.Workbook();
    const s2 = tooManyRowsWb.addWorksheet("Masivo");
    s2.addRow(["REF", "NOMBRE IBER", "NOMBRE REAL", "PRECIO 1"]);
    for (let i = 1; i <= MAX_EXCEL_ROWS + 1; i++) {
      s2.addRow([`R-${i}`, "BOTELLAS", null, 1]);
    }
    await expect(
      previewExcelImport(await workbookToArrayBuffer(tooManyRowsWb)),
    ).rejects.toMatchObject({ code: "TOO_MANY_ROWS" });
  });

  it.skipIf(!fs.existsSync(REAL_INVENTARIO_PATH))(
    "QA-03 integración local: valida el archivo real Inventario.xlsx (666 filas, 6 categorías y 3 duplicados)",
    async () => {
      const startedAt = Date.now();
      const rawFile = fs.readFileSync(REAL_INVENTARIO_PATH);
      const preview = await previewExcelImport(rawFile, {
        fileName: "Inventario.xlsx",
      });
      const elapsedMs = Date.now() - startedAt;

      expect(preview.detectedFormat).toBe("INVENTARIO_BASE");
      expect([1, 2]).toContain(preview.headerRowNumber);
      expect(preview.summary.totalRows).toBe(666);
      expect(preview.summary.validRows).toBe(666);
      expect(preview.summary.invalidRows).toBe(0);
      expect(preview.summary.byCategory.ESENCIA).toBe(313);
      expect(preview.summary.byCategory.ENVASE).toBe(212);
      expect(preview.summary.byCategory.SPLASH).toBe(111);
      expect(preview.summary.byCategory.ESTUCHE).toBe(30);

      // Exactamente los 3 códigos REF duplicados documentados
      expect(preview.hasBlockingDuplicates).toBe(true);
      expect(preview.canCommit).toBe(false);
      expect(preview.duplicates.map((d) => d.ref).sort()).toEqual([
        "LZ-303",
        "LZ-565",
        "LZ-579",
      ]);

      // Resolución completa produce exactamente 663 referencias únicas listas
      const resolved = resolveExcelImportDuplicates(preview, {
        "LZ-579": { strategy: "KEEP_LAST" },
        "LZ-303": { strategy: "KEEP_FIRST" },
        "LZ-565": { strategy: "KEEP_FIRST" },
      });
      expect(resolved.isReady).toBe(true);
      expect(resolved.readyCount).toBe(663);

      // Cumple sobradamente el KPI del PRD (< 30 segundos)
      expect(elapsedMs).toBeLessThan(10_000);
    },
  );

  it.skipIf(!fs.existsSync(CLEAN_INVENTARIO_PATH))(
    "QA-03 integración local: valida el archivo limpio Inventario_Montemar_Limpio.xlsx (661 filas, 0 duplicados, doble precio)",
    async () => {
      const startedAt = Date.now();
      const rawFile = fs.readFileSync(CLEAN_INVENTARIO_PATH);
      const preview = await previewExcelImport(rawFile, {
        fileName: "Inventario_Montemar_Limpio.xlsx",
        sheetName: "Plantilla_Montemar",
      });
      const elapsedMs = Date.now() - startedAt;

      expect(preview.detectedFormat).toBe("PLANTILLA_EXTENDIDA");
      expect(preview.headerRowNumber).toBe(1);
      expect(preview.canCommit).toBe(true);
      expect(preview.hasBlockingDuplicates).toBe(false);
      expect(preview.hasInvalidRows).toBe(false);
      expect(preview.summary.totalRows).toBe(661);
      expect(preview.summary.validRows).toBe(661);
      expect(preview.summary.trimmedRefsCount).toBe(0);
      expect(preview.summary.byCategory).toEqual({
        ESENCIA: 313,
        ENVASE: 207,
        ORIGINAL: 0,
        REPLICA: 0,
        SPLASH: 111,
        ESTUCHE: 30,
      });

      // Todas las filas llevan nombre comercial poblado y doble precio válido
      for (const row of preview.rows) {
        expect(row.itemPayload.nombreReal.length).toBeGreaterThan(0);
        expect(row.costPayload.precioBaseUsd).not.toBeNull();
        expect(row.costPayload.precio1Usd).toBeGreaterThan(0);
      }

      // Verifica resolución por precio más alto en los 3 duplicados originales
      expect(
        preview.rows.find((r) => r.ref === "LZ-579")?.costPayload.precioBaseUsd,
      ).toBe(0.64);
      expect(
        preview.rows.find((r) => r.ref === "LZ-303")?.costPayload.precioBaseUsd,
      ).toBe(0.543);
      expect(
        preview.rows.find((r) => r.ref === "LZ-565")?.costPayload.precioBaseUsd,
      ).toBe(0.3522);

      // Verifica insumos excluidos (TIRA y GRAFADORA-2)
      expect(preview.rows.find((r) => r.ref === "TIRA")).toBeUndefined();
      expect(preview.rows.find((r) => r.ref === "GRAFADORA-2")).toBeUndefined();

      expect(elapsedMs).toBeLessThan(10_000);
    },
  );
});
