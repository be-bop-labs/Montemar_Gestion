# Montemar_Gestion — Mapa del Agente y Reglas Operativas (ProDES v4.2.1)

* **Espacio:** `be-bop_Labs` (Laboral) · **Escala:** `Completo` · **Cliente:** Montemar Parfums
* **Arquetipo:** `A` (`A-Firebase-Hosting-Cloudinary`) · **Presupuesto:** `Banda1_PyME_1_15_USD` · **Seguridad:** `Sensible` (**OWASP ASVS 5.0 L2**) · **Agentes IA:** `false` · **Manifiesto:** [`.prodes.json`](.prodes.json)

## 1. Mapa de Documentos (Carga Selectiva — Lee SOLO tu capa)

1. **[`docs/01_PRD.md`](docs/01_PRD.md):** Alcance MoSCoW, 6 líneas comerciales (`Esencias`, `Envases`, `Originales`, `Réplicas`, `Splash`, `Estuches`), roles y reglas `RN-01`–`RN-10`.
2. **[`docs/02_ARCHITECTURE.md`](docs/02_ARCHITECTURE.md), [`docs/adr/`](docs/adr/) y [`docs/references/`](docs/references/):** Stack, segregación física Firestore, `MediaStorageAdapter`, Blaze+PITR obligatorio en Prod e índices `llms.txt`.
3. **[`docs/03_DESIGN_SYSTEM.md`](docs/03_DESIGN_SYSTEM.md):** Paleta *Editorial de Lujo Montemar* (`#022611` + `#EAC559`, tokens `oklch` + fallback hex), cero subtexto redundante, Modern Web Guidance 1.0 y móvil `390 px`.
4. **[`docs/04_SECURITY_PROTOCOL.md`](docs/04_SECURITY_PROTOCOL.md):** RBAC en `firestore.rules`, **ASVS 5.0 L2** (`HSTS >= 1 año`, CSP, aislamiento de `PRECIO BASE` y `PRECIO 1`), anti-escalamiento y Cloudinary endurecido.
5. **[`docs/05_TASKS_AND_QA.md`](docs/05_TASKS_AND_QA.md):** Backlog de hitos (`T0.1`–`T6.6`), pruebas `QA-01`–`QA-12` y checklist UAT.
6. **[`docs/seguimiento/PROGRESS.md`](docs/seguimiento/PROGRESS.md) y [`feature_status.json`](docs/seguimiento/feature_status.json):** Memoria viva entre sesiones, criterios inmutables (`passes`) y evidencias (`evidencias/`, `reportes/`).
7. **[`docs/06_RUNBOOK_HANDOFF.md`](docs/06_RUNBOOK_HANDOFF.md):** Despliegue Staging/Producción, PITR 7d, Budget Alert `\$5` y manual operativo.

---

## 2. Reglas Operativas Innegociables

* **Spec-First y cero suposiciones:** actualiza primero `docs/` si cambia una regla; marca dudas con `[NEEDS CLARIFICATION]`.
* **Aislamiento total (`be-bop_Labs`):** jamás mezcles cuentas, repos (`be-bop-labs`), dominios ni secretos con `hilo_nativo` o `C_Rpo`. Cero datos reales (`03_Datos_y_Plantillas/*`) ni cotizaciones (`05_Cotizacion_y_Comercial/*`) en Git.
* **Aislamiento financiero (`RN-01`):** `precioBaseUsd`, `precio1Usd`, costos y totales USD viven únicamente en `inventory_costs` e `invoices` (solo `admin` en `firestore.rules`). Nunca exponerlos a `branch_manager`, `public` ni caché offline del Service Worker.
* **Git y Producción seguros:** trabaja en ramas cortas (`feature/<id>-<slug>`, `fix/<slug>`, `chore/<slug>`), nunca directo en `main`. **PROHIBIDO** desplegar a `bebop-montemar-prod` sin confirmación humana explícita.
* **Dependencias e integridad:** usa `exceljs` con sanitización anti-fórmulas (`=`, `+`, `-`, `@`, `\t`, `\r`); prohibido `xlsx@0.18.5` y `cdn.tailwindcss.com`. Esencias siempre en gramos (`g`) con redondeo determinista USD.
* **Pruebas y criterios honestos:** **PROHIBIDO** borrar, omitir (`.skip`) o debilitar pruebas ni criterios de `feature_status.json`. Tras 2 fallos seguidos → detente y reporta causa raíz.

---

## 3. Verificación Obligatoria Antes de Cerrar Cualquier Bloque

1. **Pruebas unitarias y reglas BD:** `npm test` *(y `npm run test:rules` al tocar `firestore.rules` o servicios críticos)*
2. **Tipado, linter y build estático:** `npx next typegen && npm run typecheck && npm run lint && npm run build`
3. **Integridad estructural ProDES v4 (0 tokens):** `powershell -NoProfile -ExecutionPolicy Bypass -File .agents\scripts\check_fitness.ps1`
4. **Cierre limpio:** actualiza `docs/seguimiento/PROGRESS.md` y `docs/seguimiento/feature_status.json` (`passes: true` solo con evidencia literal) y confirma `git status` libre de `.env`, `.xlsx` o secretos.
