# Referencias Técnicas e Índices `llms.txt` — Montemar_Gestion

Índices oficiales de documentación consultables bajo demanda para mantener precisión técnica sin alucinaciones de API (ProDES v4):

| Tecnología / Capa | Documentación Oficial / Índice `llms.txt` | Uso en el Proyecto |
| :--- | :--- | :--- |
| **Next.js 16 (Static Export)** | `https://nextjs.org/docs/llms.txt` | App Router con `output: "export"`, `next/font/google`, metadata PWA |
| **React 19** | `https://react.dev/reference/react` | Componentes cliente, `AuthContext`, estado de formularios y modales |
| **Tailwind CSS v4** | `https://tailwindcss.com/docs` | Compilación local vía `@tailwindcss/postcss`, `@theme inline`, tokens `oklch` |
| **Firebase Web SDK / Firestore Rules** | `https://firebase.google.com/docs/firestore/security/get-started` | Auth Email/Password, Firestore ACID (`runTransaction`), `firestore.rules`, Emulator Suite |
| **Zod v4** | `https://zod.dev/llms.txt` | Validación en límites de entrada (`ASVS 5.0 V2.1.1`) |
| **Vitest** | `https://vitest.dev/llms.txt` | Pruebas unitarias (`src/lib/__tests__/`) y `@firebase/rules-unit-testing` |
| **ExcelJS** | `https://github.com/exceljs/exceljs` | Importación masiva `.xlsx` y exportaciones sanitizadas anti-Formula Injection |
| **Cloudflare R2 (Producción)** | `https://developers.cloudflare.com/r2/llms.txt` | Almacenamiento multimedia de producción (`bebop-montemar-media`, \$0 egreso) vía `MediaStorageAdapter` |
| **OWASP ASVS 5.0** | `https://owasp.org/www-project-application-security-verification-standard/` | Estándar de seguridad aplicado en nivel `L2` (`HSTS >= 1 año`, RBAC en BD) |
| **Modern Web Guidance 1.0** | Plugin oficial `modern-web-guidance` (Chrome) | PWA, tokens `oklch`, `prefers-reduced-motion`, accesibilidad WCAG 2.1 AA |
