# Bitácora Viva de Progreso entre Sesiones — Montemar_Gestion

* **Project ID:** `montemar-gestion` · **Organización:** `be-bop_Labs` · **ProDES:** `v4.2.1`
* **Propósito:** Permitir que cualquier sesión nueva de Antigravity (vía `SessionStart`) entienda en segundos el estado real, la evidencia literal verificada y el siguiente paso exacto.

> **Regla:** Al cerrar cada bloque de trabajo, añade una entrada breve arriba con fecha, rama, cambios cerrados, verificación literal y siguiente paso. **Nunca pegues secretos, PII ni tarifas privadas aquí.**

---

## 2026-12-25 — Adopción ProDES v4 (P8), Ola 1, 6 Categorías, Doble Precio y Ola 2 (PWA)
* **Rama:** `chore/alinear-prodes-v4` (`main` intacto en `ad954bda`)
* **Completado:**
  * **Auditoría P8 + Manifiesto:** creados `.prodes.json` (`Arquetipo A`, `Banda1_PyME_1_15_USD`, `Sensible`, `ASVS 5.0 L2`, `usaAgentesIA: false`, `faseActual: "F6"`) y `docs/seguimiento/feature_status.json` (`be-bopOS` reconoce `ProDES v4.2.1 | Hooks v4 | F6`).
  * **Ola 1 (`P8.1` — `passes: true`):** agregado `Strict-Transport-Security: max-age=31536000; includeSubDomains` en `firebase.json`; endurecido `.gitignore` a ProDES v4.2.1 (`Referencias/03_Datos_y_Plantillas/*` + grabaciones + certificados); alineados `docs/02_ARCHITECTURE.md`, `ADR-001` y `docs/04_SECURITY_PROTOCOL.md` (Blaze+PITR obligatorio en Prod, CSP L2 y control compensatorio de revocación); corregido falso positivo en comentario de `excel-importer.ts`.
  * **Evolución de Inventario e Importador:** ampliado dominio completo a **6 líneas comerciales** (`ESENCIA`, `ENVASE`, `ORIGINAL`, `REPLICA`, `SPLASH`, `ESTUCHE`) y doble precio segregado (`precioBaseUsd` + `precio1Usd`) exclusivamente en `inventory_costs` con bloqueo en `firestore.rules`. Generado `Referencias/03_Datos_y_Plantillas/Inventario_Montemar_Limpio.xlsx` (ignorado en Git: `661` filas limpias, `173/207` botellas empatadas con `Reporte SIRETT`, `0` duplicados, `0` errores).
  * **Ola 2 (`P8.2` — `passes: true`):** actualizados `AGENTS.md` (formato ProDES v4, 38 líneas) y `docs/03_DESIGN_SYSTEM.md`; creados `PROGRESS.md`, `evidencias/`, `reportes/` y `docs/references/README.md`; implementada PWA instalable real (`manifest.webmanifest`, 4 iconos PNG reales generados sobre `#022611`, `sw.js` seguro sin caché de datos autenticados/financieros, `offline.html`, `PwaRegistrar` y tokens `oklch` + `prefers-reduced-motion`); excluida `Referencias/02_Referencias_Visuales/Fotos_productos/*` en `.gitignore`.
  * **Despliegue y Verificación en Vivo de Staging (`1d4d9d2`):** corregidos 3 hallazgos detectados en vivo en `https://bebop-montemar-staging.web.app` (bloqueo de emulador también en `staging` en `env.ts` y guarda de `hostname` en `client.ts`; normalización de respuesta `200` sin redirección `cleanUrls` para `/offline.html` en `sw.js` `montemar-shell-v2`; lockup horizontal en `/login` sin recorte a `390 px`; generación local de `.env.production.local` ignorado por Git apuntando a `bebop-montemar-staging`). Evidencia literal archivada en `docs/seguimiento/evidencias/2026-12-25-verificacion-staging-prodes-v4.md` (`HSTS >= 1 año`, PWA + 4 iconos `200`, Cloud Firestore Staging real cargando `6` esencias con `0` errores de consola, `0` overflow en `390×844` y `1280×800`, `0` fuga de precios).
* **Verificación literal (Ola 1 + Ola 2 + Staging):** `check_fitness.ps1` **OK (0 errores, 0 advertencias)** · `npm test` **21/21 archivos (`126/126`)** · `npm run test:rules` **3/3 archivos (`32/32`)** · `npm run build` **10/10 páginas estáticas** · Staging live `HTTP 200` en `/`, `/offline`, `/login`, `/manifest.webmanifest` y `/sw.js`.
* **Estado comercial (`G1_5_Comercial: false`):** 50 % de abono de desarrollo aprobado; pendiente costear despliegue, almacenamiento y mantenimiento antes de Producción.
* **Siguiente paso (Ola 3):** (1) Commit de evidencia en `chore/alinear-prodes-v4` y PR a `main`; (2) correr auditoría cruzada independiente `P5` (solo lectura, modelo alterno) + UAT 1–9 con Montemar Parfums en Staging (incluyendo importación de `Inventario_Montemar_Limpio.xlsx` y carga masiva de fotos) para cerrar `G6.1`; (3) ejecutar `prodes-commercial` para cotizar OpEx/despliegue/mantenimiento (`G1_5_Comercial`); (4) solo tras confirmación explícita humana, provisionar y liberar `bebop-montemar-prod` (`Blaze + PITR 7d + Budget Alert $5 + R2`).

---

## 2026-12-17 — Hito 6 (Iteración UAT v1.1 en Staging)
* **Rama:** `main` (`ad954bda`)
* **Completado:** Identidad `MONTEMAR / PARFUMS` y sello `be-bop | LABS`, facturación ágil por teclado (`kg` por defecto en esencias, suma de repetidos, alta exprés), borradores sin PDV inicial, tarjetas integradas de Puntos de Venta/Encargados y eliminación segura (`T6.1`–`T6.6`, `QA-10`–`QA-12`).
* **Entorno:** Desplegado en Staging `https://bebop-montemar-staging.web.app`.

---

## 2026-12-03 — Cierre Hitos 0–5 y Gate 5 Pre-Staging (v3)
* **Rama:** `main`
* **Completado:** Setup, RBAC Firestore (`QA-01`), Inventario e importador (`QA-02`/`QA-03`), Facturas ACID y exportaciones (`QA-04`–`QA-06`), Catálogo Público WebP `800×800`, PDF y QR (`QA-07`/`QA-08`), funcionalidades SHOULD (`S1`–`S3`) y Gate 5 v3 (`8/8` APTO + `QA-09`).
