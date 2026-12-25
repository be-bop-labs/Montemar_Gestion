# 06 — Runbook Operativo y Entrega al Cliente (Handoff): Montemar_Gestion

* **Cliente:** Montemar Parfums
* **Arquitectura:** Golden Path A — Next.js Static PWA (`output: 'export'`) + Firebase (Staging en Spark \$0; Producción en Blaze con PITR + Budget Alert) + `MediaStorageAdapter` (Cloudinary Free en Staging → Cloudflare R2 en Producción)
* **Versión objetivo:** `v1.0.0`
* **Última actualización:** 2026-12-12

---

## 1. Inventario de Servicios y Entornos Aislados

| Entorno | Componente | Proveedor | Proyecto / Destino | Cuenta Propietaria |
| :--- | :--- | :--- | :--- | :--- |
| **Código** | Repositorio + CI/CD | GitHub Org (`be-bop-labs`) | `https://github.com/be-bop-labs/Montemar_Gestion` | **be-bop Labs** (`be-boplabs` / `bbp.bebop@gmail.com`) |
| **Staging (UAT)** | Hosting + Auth + Firestore | Firebase (Spark, \$0/mes) | `bebop-montemar-staging` (`https://bebop-montemar-staging.web.app`, región `us-east1`) *(Activo — desplegado 2026-12-12)* | **be-bop Labs** (`bbp.bebop@gmail.com`, aislado 1-a-1) |
| **Staging (UAT)** | Multimedia CDN | Cloudinary Free | Nube `chqu7cai` · preset `montemar_staging_unsigned` → carpeta `montemar/staging` (`webp,png`, `overwrite: false`, `disallow_public_id: true`) | Aislado Staging |
| **Producción** | Hosting + Auth + Firestore | Firebase (**Blaze + PITR 7 días + Budget Alert \$5**) | `bebop-montemar-prod` (`montemar.bebop.app` o dominio propio Nivel 2) | **be-bop Labs** (`bbp.bebop@gmail.com`, Custodia Gestionada Aislada) |
| **Producción** | Multimedia CDN | Cloudflare R2 (\$0 egreso) / Cloudinary | Bucket `bebop-montemar-media` vía `MediaStorageAdapter` | **be-bop Labs** (`bbp.bebop@gmail.com`, aislado) |

> **Reglas Innegociables:**
> * Nunca escribir contraseñas, API secrets ni tokens en este archivo ni en Git.
> * Jamás reutilizar proyectos Firebase de otros clientes para Staging o Producción ni crear recursos de clientes en cuentas personales.
> * `CLOUDINARY_API_SECRET` nunca se configura en el frontend ni en `.env`.

---

## 2. Provisionamiento de Staging (`bebop-montemar-staging`) para UAT (Fase 6)

> **Estado actual (2026-12-12):** Proyecto `bebop-montemar-staging` provisionado bajo `bbp.bebop@gmail.com` en plan Spark (`us-east1`), colaborador nominado IAM (`Editor`) configurado, Authentication Email/Password activo, primer usuario Admin registrado en Authentication + `users/{uid}`, `firestore.rules` + `firestore.indexes.json` + Hosting desplegados en `https://bebop-montemar-staging.web.app`, y smoke test visual verificado en vivo (`HTTP 200`, `0` errores de consola/red). Listo para entrar a `/login` → `/admin`, crear sucursales/encargados en `/admin/sucursales` y ejecutar UAT.

### 2.1 Creación de Proyecto Firebase (Plan Spark — \$0/mes)
1. En [Firebase Console](https://console.firebase.google.com/) bajo la cuenta bóveda **`bbp.bebop@gmail.com`**, crear el proyecto **`bebop-montemar-staging`** (Google Analytics desactivado) y agregar colaboradores técnicos con rol IAM **`Editor`**.
2. Activar **Authentication → Sign-in method → Email/Password** (deshabilitar auto-registro público desde la app; solo Admin crea encargados).
3. Activar **Cloud Firestore** en modo producción (región `us-east1`).
4. Activar **Firebase Hosting** y registrar la Web App `montemar-staging-web` para obtener las variables públicas `NEXT_PUBLIC_FIREBASE_*`.
5. Crear el primer usuario administrador en **Authentication** y crear manualmente su documento `users/{uid}` en Firestore *(nota: para `admin`, omitir `branchId` o dejarlo en `null` es igualmente válido en `firestore.rules` y Zod)*:
   ```json
   {
     "email": "admin@montemar.com",
     "displayName": "Admin Montemar",
     "role": "admin",
     "active": true
   }
   ```
   *(Los encargados de sucursal `branch_manager` se crean directamente desde la interfaz `/admin/sucursales`).*

### 2.2 Endurecimiento de Cloudinary Free (`montemar/staging/`)
1. En Cloudinary Console → *Settings → Upload → Upload presets*, crear un preset **Unsigned** dedicado para Staging:
   * **Folder:** `montemar/staging`
   * **Allowed formats:** `webp,png`
   * **Max file size:** `1048576` bytes (`1 MB`)
   * **Overwrite:** `false`
   * **Use filename / Unique filename:** `false` / `true` (nombres aleatorios no predecibles)

### 2.3 Variables de Entorno de Staging y Despliegue
1. Configurar las variables de compilación para Staging (`NEXT_PUBLIC_APP_ENV=staging`, `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=false`, `NEXT_PUBLIC_FIREBASE_*` reales de `bebop-montemar-staging`, `NEXT_PUBLIC_CLOUDINARY_*`, `NEXT_PUBLIC_CATALOG_BASE_URL=https://bebop-montemar-staging.web.app`). **Importante:** nunca compilar `out/` para Staging con un `.env.local` configurado en modo emulador (`NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true` o `demo-montemar-local`).
2. Ejecutar verificación completa y desplegar reglas, índices y hosting contra `bebop-montemar-staging`:
   ```powershell
   .\.agents\scripts\check_fitness.ps1
   npx next typegen
   npx tsc --noEmit
   npm run lint
   npm test
   npm run test:rules
   npm run build
   firebase deploy --project bebop-montemar-staging --only firestore:rules,firestore:indexes,hosting
   ```
3. Verificar cabeceras HTTP en vivo contra `https://bebop-montemar-staging.web.app` (`Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Content-Security-Policy` con `https://res.cloudinary.com` en `img-src` y `connect-src`, y `Cache-Control: no-cache, no-store` en `/sw.js`).
4. Opcional: descomentar el job `firebase-preview` en `.github/workflows/ci-web.yml` tras añadir `FIREBASE_SERVICE_ACCOUNT_STAGING` (Service Account de `bebop-montemar-staging`) en GitHub Secrets de `be-bop-labs/Montemar_Gestion`.

---

## 3. Checklist Pre-Despliegue a Producción (Fase 7)

* [ ] UAT aprobado explícitamente por Montemar Parfums en `bebop-montemar-staging` (`docs/05_TASKS_AND_QA.md` §3).
* [ ] Pull Request hacia `main` con CI 100% en verde (`secret-scan` Gitleaks, `typecheck`, `lint`, `tests`, `build`, `npm audit`, `firestore-rules`).
* [ ] Proyecto dedicado **`bebop-montemar-prod`** creado bajo **`bbp.bebop@gmail.com`** en **Plan Blaze** con **Backups automáticos + PITR 7 días + Budget Alert (\$5 USD)** (100% aislado de Staging).
* [ ] Almacenamiento multimedia de Producción configurado en **Cloudflare R2** (`bebop-montemar-media`, \$0 egreso) o preset endurecido (`montemar/prod/`, `webp`/`png`, `<= 1 MB`, `overwrite: false`) + `Cache-Control` configurado en `firebase.json`.
* [ ] Variables `PROD_*` configuradas en GitHub Secrets con `NEXT_PUBLIC_APP_ENV=production` y `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=false`.
* [ ] `firestore.rules` y `firestore.indexes.json` desplegados en `bebop-montemar-prod` antes de abrir tráfico.
* [ ] Confirmación humana explícita antes de ejecutar el release a `bebop-montemar-prod` (vía GitHub Actions con Service Account).
* [ ] Tag semántico creado tras confirmar Smoke Test: `git tag -a v1.0.0 -m "Release v1.0.0"`.

---

## 4. Procedimiento de Despliegue y Rollback (Producción)

### Despliegue Estándar (Solo con confirmación explícita)
1. Confirmar `main` limpio y sincronizado con CI en verde en `be-bop-labs/Montemar_Gestion`.
2. Compilar con variables de entorno de `bebop-montemar-prod` (`npm run build`) o disparar el workflow autorizado en GitHub Actions.
3. Desplegar reglas, índices y sitio estático:
   ```powershell
   firebase deploy --project bebop-montemar-prod --only firestore:rules,firestore:indexes,hosting
   ```
4. Ejecutar el **Smoke Test Post-Despliegue** (Sección 5).

### Procedimiento de Rollback
1. **Frontend (Firebase Hosting):** En *Firebase Console → Hosting → Release History*, pulsar **Rollback** sobre la versión estable anterior (efecto en < 1 minuto), o hacer checkout del tag previo (`git checkout v1.0.x`) y re-desplegar.
2. **Reglas de Firestore:** En *Firebase Console → Firestore → Rules → Version History*, restaurar la revisión anterior validada.
3. **Datos / Respaldos:** En `bebop-montemar-prod` (Plan Blaze), restaurar mediante **PITR 7 días** o backup diario programado (con Budget Alert al 50%, 80% y 100% de \$5 USD/mes). En Staging (Spark), los datos son de prueba recreables.

---

## 5. Smoke Test Post-Despliegue

* [ ] **Catálogo Público (`/`):** Carga en < 3s en móvil (`390 px`) sin errores de consola/red, muestra las 6 secciones (`Originales`, `Réplicas`, `Splash`, `Envases`, `Estuches`, `Esencias`), ficha olfativa, WhatsApp, descarga de Catálogo PDF y **cero** enlaces de login/admin ni precios internos (`precioBaseUsd`/`precio1Usd`).
* [ ] **Cabeceras de seguridad y PWA:** Confirmadas en respuesta HTTP de `/` (`Strict-Transport-Security >= 1 año`, `CSP`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`), `/manifest.webmanifest` (`application/manifest+json`) y `/sw.js` (`no-cache, no-store`).
* [ ] **Acceso Admin (`/login` → `/admin`):** Inicio de sesión exitoso, consulta de Resumen financiero, alertas de Bodega, inventario y generación de Código QR.
* [ ] **Aislamiento PDV (`/login` → `/pdv`):** Inicio de sesión con cuenta de encargado de prueba confirmando visibilidad exclusiva de su sucursal, recepción de envíos, alertas de stock bajo, devoluciones a Bodega y **cero** datos monetarios en pantalla o red.
* [ ] **Cierre de sesión:** Limpieza inmediata de sesión y cachés locales (`localStorage`/`sessionStorage`/`IndexedDB`).

---

## 6. Manual Rápido de Operación Diaria (Montemar Parfums)

### Administrador Central (`/login` → `/admin`)
1. **Inventario (`/admin/inventario`):** Importar `Inventario_Montemar_Limpio.xlsx` o `Inventario.xlsx` (con vista previa, doble precio `PRECIO BASE` + `PRECIO 1` y resolución de duplicados), crear/editar referencias de las 6 líneas (`Esencia`, `Envase`, `Original`, `Réplica`, `Splash`, `Estuche`), registrar entradas a Bodega y configurar el umbral de stock mínimo (`g`/`kg` en esencias, `Und` en resto). Usar el filtro rápido `Alertas` para revisar reposiciones.
2. **Facturación y Devoluciones (`/admin/facturas`):** Capturar referencias ágilmente por teclado (`kg`/`g` en esencias, `Und` en resto), crear referencias o ingresar stock sin salir de la factura, guardar borradores (incluso sin PDV inicial), emitir despachos con consecutivo `FAC-XXXX` (descuenta Bodega automáticamente), descargar Factura Interna en **PDF** o **Excel** sanitizado, anular con motivo auditable y confirmar/registrar devoluciones en la pestaña **Devoluciones**.
3. **Resumen Financiero (`/admin`):** Filtrar por período, Punto de Venta y estado para ver acumulados USD y cantidades; pulsar **Exportar Excel** para descargar el consolidado multi-hoja (`.xlsx`).
4. **Puntos de Venta (`/admin/sucursales`):** Administrar tarjetas integradas de Puntos de Venta y sus encargados asignados, reasignar o eliminar de forma segura (validando saldo cero y cero envíos en tránsito).
5. **Catálogo (`/admin/catalogo`):** Publicar/ocultar productos, cargar perfil olfativo y fotos PNG (compresión automática a `800×800` WebP), configurar WhatsApp y descargar el **Código QR** de alta resolución para imprimir en tienda.

### Encargado de Punto de Venta (`/login` → `/pdv`)
1. **Envíos:** Confirmar la recepción física de envíos pendientes (con observaciones opcionales) para sumar automáticamente al inventario de la tienda, y descargar el comprobante sin precios si se requiere.
2. **Inventario:** Registrar salidas rápidas (`Salida`), ajustes de conteo físico (`Conteo`), configurar alertas locales (`Mínimo`) y usar el botón `Alertas` para identificar productos agotados o bajos.
3. **Devoluciones:** Pulsar `Devolver` (o desde la pestaña `Devoluciones` en `Envíos`) para enviar mercancía de regreso a Bodega con trazabilidad completa hasta su confirmación en Bodega.

### Cliente Final (`/` o Código QR)
* Explora las 4 secciones (`Originales`, `Réplicas`, `Envases`, `Esencias`), filtra por género/capacidad/familia olfativa, abre la ficha editorial del aroma, consulta por WhatsApp o descarga el **Catálogo PDF** filtrando las secciones deseadas.
