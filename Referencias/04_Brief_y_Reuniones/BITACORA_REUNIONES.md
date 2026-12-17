# Bitácora de Reuniones y Solicitudes del Cliente — Montemar Parfums (`Montemar_Gestion`)

Registro cronológico de sesiones de levantamiento, revisión en Staging (UAT) y solicitudes de cambio acordadas con **Montemar Parfums** (`Modo Empresa · be-bop Labs`).

---

## Sesión 1 — Discovery Inicial y Alcance v1.0 (`2026-12-02`)

* **Participantes:** Cliente (Montemar Parfums) y Equipo Técnico (`be-bop Labs`).
* **Documento de respaldo:** [00_DISCOVERY_MONTEMAR_PARFUMS.md](./00_DISCOVERY_MONTEMAR_PARFUMS.md)
* **Acuerdos y solicitudes principales:**
  * Centralizar inventario de Bodega y Puntos de Venta para las 4 líneas (`Esencias`, `Envases/Insumos`, `Perfumes Originales`, `Réplicas`) con importación desde `Inventario.xlsx`.
  * Emitir Facturas Internas (`Borrador → Enviada → Recibida → Anulada`) con aislamiento financiero absoluto (`PRECIO 1` y totales USD visibles únicamente para `admin`).
  * Publicar Catálogo Digital Público sin carrito, con fotos `800×800` WebP, consulta por WhatsApp, PDF editorial por sección y Código QR descargable.
* **Estado:** `[x]` Implementado en Hitos 0–5 (`v1.0` desplegada en Staging el `2026-12-12`).

---

## Sesión 2 — Revisión UAT en Staging: Mejoras Estéticas, Facturación Ágil y Gestión de PDV (`2026-12-17`)

* **Entorno revisado:** `https://bebop-montemar-staging.web.app`
* **Trazabilidad técnica:** Hito 6 (`T6.1`–`T6.5`, `QA-10`–`QA-12` en [`docs/05_TASKS_AND_QA.md`](../../docs/05_TASKS_AND_QA.md)).

### A. Cambios Estéticos y de Identidad de Marca
1. **`a.1` Orden y nombres del panel lateral:** Reorganizar la navegación en orden operativo: **`Resumen` → `Facturación`** *(renombrado desde Facturas)* **→ `Inventario` → `Puntos de Venta` → `Catálogo`** *(sin `& QR`)*.
2. **`a.2` Wordmark vertical en panel lateral:** Sustituir el texto simple *"Montemar"* por la versión gráfica en 2 líneas **`MONTEMAR / PARFUMS`** ocupando exactamente la misma altura vertical que el isotipo de la palmera.
3. **`a.3` Marca de desarrollador y visibilidad en Catálogo Público:**
   * En el **Catálogo Público**, reemplazar el logo pequeño en la esquina superior izquierda por el lockup horizontal de alta visibilidad (`Isotipo + MONTEMAR / PARFUMS` en 2 líneas).
   * Incorporar la firma sutil **`be-bop | LABS`** (con enlace discreto a `beboplabs.co`) debajo de *Cerrar sesión* en el panel lateral (adaptada para contraste sobre verde `#022611`) y en el pie del Catálogo Público en sus colores originales.

### B. Cambios Funcionales en Facturación, Inventario y Puntos de Venta
1. **`b.1` Barra de captura ágil sin mouse:** Junto al buscador de referencias, agregar casilla de **Cantidad** (salto de foco automático al elegir referencia con valor `"1"` preseleccionado), selector de **Unidad** (`kg` por defecto en Esencias con opción `g`/`kg` vía teclado/desplegable, y `Und` fijo en el resto), más botón **`+`** / `Enter` que agrega la línea y devuelve el foco al buscador (sin repetir precio ni stock de Bodega en la barra).
2. **`b.2` Suma de referencias repetidas:** Permitir volver a buscar y seleccionar una referencia ya presente en la factura; al agregarla, sumar su cantidad exacta en la misma fila conservando el precio unitario editado.
3. **`b.3` Protección contra pérdida de factura en curso:** Esquema combinado de respaldo automático local en navegador + modal de confirmación al cambiar de módulo o salir (*Guardar borrador y salir / Descartar cambios / Seguir editando*), permitiendo guardar borradores en Firestore incluso si aún no se selecciona el PDV destino.
4. **`b.4` Alta rápida e ingreso de stock sin salir de Facturación:** Habilitar creación exprés de nuevas referencias (5 campos esenciales precargando el texto buscado) e ingreso rápido de stock para referencias agotadas o con saldo insuficiente en Bodega, seleccionando el producto y saltando directo a Cantidad al guardar.
5. **`b.5` Orden de ingreso en la factura:** Mostrar por defecto las referencias **del último al primero** (para revisar o ajustar el recién agregado sin desplazarse al final) con botón discreto para alternar a *Primeros primero*, preservando el orden cronológico normal (`1..N`) en PDF y Excel.
6. **`b.6` Reubicación del selector de PDV destino:** Ubicar el selector de **Punto de Venta destino** en la columna derecha justo encima de *Resumen del pedido* para limpiar y aprovechar mejor el espacio de captura.
7. **`b.7` Rediseño y eliminación segura en Puntos de Venta:**
   * Renombrar la pestaña *Sucursales* por **`Puntos de Venta`**.
   * Presentar tarjetas editoriales integradas por Punto de Venta mostrando sus datos y sus encargados asignados con botón directo `+ Asignar encargado`, conservando la pestaña directorio `Encargados` con buscador.
   * Habilitar eliminación permanente de **Puntos de Venta** (bloqueada solo si tienen envíos/devoluciones en tránsito o `stock > 0`; desactivando y desasignando automáticamente sus encargados con opción de borrarlos también) y de **Encargados**, manteniendo intactos los nombres históricos en facturas y reportes.

* **Estado:** `[x]` Implementado en PR #21 (`main`) y desplegado en Staging.

---

## Sesión 3 — Revisión Visual en Móvil: Sello `be-bop Labs`, Responsividad y Listas Clicables (`2026-12-17`)

* **Entorno revisado:** `https://bebop-montemar-staging.web.app` (dispositivo móvil)
* **Solicitudes de ajuste (`v1.1.1` / `T6.6`):**
  1. **Sello `be-bop | LABS`:** Aumentar ligeramente el tamaño del logo/botón, centrarlo horizontalmente en la franja inferior del panel lateral Admin y usar únicamente la palabra **`por`** (en lugar de *"Desarrollado por"*) en el Catálogo Público.
  2. **Responsividad móvil y patrón de listas clicables (`Inventario`, `Puntos de Venta` y `Encargados`):**
     * Corregir alineación móvil de botones de cabecera, ocultar barras de scroll horizontales en rieles de pestañas, equilibrar filtros en grilla de 2 columnas y evitar solapamientos en filas de encargados dentro de tarjetas de PDV.
     * Eliminar los botones de acción de las listas generales y hacer que cada elemento (producto, Punto de Venta o encargado) sea clicable para abrir su modal unificado con todas las acciones integradas sin saturar la interfaz.
* **Estado:** `[x]` Implementado en `fix/T6.6-responsividad-listas-clicables` (`v1.1.1`).
