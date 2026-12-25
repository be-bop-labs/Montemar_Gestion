# Evidencia de Verificación en Vivo — Staging (`bebop-montemar-staging`)

* **Fecha:** 2026-12-25
* **URL verificada:** `https://bebop-montemar-staging.web.app`
* **Rama / Commit:** `chore/alinear-prodes-v4` (`1d4d9d2`)
* **Nivel ProDES:** `v4.2.1` · `Arquetipo A` · `ASVS 5.0 L2` · `usaAgentesIA: false`
* **Alcance:** Verificación post-despliegue de Ola 1 + Ola 2 + fixes de Staging (cabeceras HTTP, PWA instalable, Service Worker aislado, diseño `390 px` + `1280 px`, conexión real a Cloud Firestore `bebop-montemar-staging` y cero fuga de precios). *(No sustituye la auditoría independiente de solo lectura con cambio de familia de modelo requerida por Gate 5 `P5` ni la aprobación UAT 1–9 del cliente).*

---

## 1. Cabeceras HTTP de Seguridad (OWASP ASVS 5.0 L2)

Verificadas en respuesta `HTTP 200` sobre `https://bebop-montemar-staging.web.app/`:

| Cabecera | Valor observado en vivo | Estado |
| :--- | :--- | :--- |
| `Strict-Transport-Security` | `max-age=31556926; includeSubDomains; preload` (`>= 1 año`, `ASVS 5.0 V3.4.1`) | **OK** |
| `Content-Security-Policy` | `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob: https://res.cloudinary.com; connect-src 'self' https://*.googleapis.com ...` | **OK** |
| `X-Content-Type-Options` | `nosniff` | **OK** |
| `X-Frame-Options` | `DENY` | **OK** |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | **OK** |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` | **OK** |

---

## 2. PWA Instalable y Aislamiento de Service Worker (`RN-01`)

| Recurso | Estado HTTP | Cabeceras / Contenido verificado | Estado |
| :--- | :--- | :--- | :--- |
| `<link rel="manifest">` en `/` | Presente | `href="/manifest.webmanifest"` | **OK** |
| `/manifest.webmanifest` | `200` | `Content-Type: application/manifest+json; charset=utf-8` · `display: standalone` · `theme_color: #022611` · `background_color: #FAF9F6` | **OK** |
| `/sw.js` | `200` | `Cache-Control: no-cache, no-store, must-revalidate` · `montemar-shell-v2` · `precacheOfflineFallback` (normaliza `301` de `cleanUrls`) · bloquea `/admin`, `/pdv`, `/login` y orígenes externos | **OK** |
| `/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png` | `200` (4/4) | `Content-Type: image/png` · dimensiones exactas validadas por `pwa-manifest.test.ts` | **OK** |
| `/offline` (`/offline.html` vía `cleanUrls`) | `200` | Render limpio en `390×844` · `0` peticiones externas · `0` errores de consola | **OK** |

---

## 3. Verificación Funcional, Visual (`390 px` y `1280 px`) y Cero Fuga de Precios

* **Conexión real a Cloud Firestore (`bebop-montemar-staging`):**
  * `0` peticiones a `127.0.0.1:8080` (bloqueo de emulador validado en `env.ts` y `client.ts`).
  * `4/4` canales a `firestore.googleapis.com` (`projects/bebop-montemar-staging`) en `HTTP 200`.
  * `0` errores de consola en `/`, `/offline` y `/login`; `0` peticiones fallidas en escritorio (`1280×800`).
* **Catálogo público (`6` secciones) y privacidad (`RN-01` / `RN-06`):**
  * Pestañas visibles: `Originales (0)`, `Réplicas (0)`, `Splash (0)`, `Envases (0)`, `Estuches (0)`, `Esencias (6)` (auto-seleccionada).
  * Ítems reales renderizados desde Staging: `212 CH`, `212 HEROES FOREVER`, `212 HEROES MEN`, `212 MEN`, `212 SEXY FEM`, `212 SEXY MEN`.
  * `0` coincidencias de `precioBaseUsd`, `precio1Usd`, `PRECIO BASE`, `PRECIO 1`, `USD` o `$` en el DOM público; `0` enlaces a `/login` o `/admin`.
* **Layout sin desbordamiento horizontal:**
  * `/` móvil (`390×844`): ancho `375 px` (`<= 390 px`, barra vertical `15 px`, `0` overflow horizontal).
  * `/offline` móvil (`390×844`): `390×844` (`0` overflow horizontal).
  * `/login` móvil (`390×844`): `390×844` (`0` overflow horizontal); lockup horizontal `logotipo.png` + `montemar-parfums-vertical.png` centrado y sin recorte.
  * `/` escritorio (`1280×800`): `1280×800` (`0` overflow horizontal, cuadrícula de 3 columnas).

---

## 4. Pendientes para Cerrar `G6.1` (`gates.G6 = true`)

1. Ejecutar **Prompt P5 (Auditoría Independiente de Solo Lectura)** en conversación limpia con modelo cruzado (`Claude Sonnet 5.5` / `Opus 5.5`) + `npm audit --audit-level=high` y archivar veredicto `APTO` en esta misma carpeta.
2. Importar `Inventario_Montemar_Limpio.xlsx` (`661` filas, 6 líneas) y completar aprobación explícita del **Checklist UAT 1–9** con Montemar Parfums en `https://bebop-montemar-staging.web.app`.
