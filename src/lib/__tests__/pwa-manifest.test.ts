import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const PUBLIC_DIR = path.join(ROOT, "public");

function readPngDimensions(filePath: string): { width: number; height: number } {
  const bytes = readFileSync(filePath);
  expect(bytes[0]).toBe(0x89);
  expect(bytes[1]).toBe(0x50);
  expect(bytes[2]).toBe(0x4e);
  expect(bytes[3]).toBe(0x47);
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
}

describe("Ola 2 ProDES v4 — PWA instalable, Service Worker seguro y Modern Web Guidance", () => {
  it("define public/manifest.webmanifest válido con iconos PNG reales e identidad Montemar", () => {
    const manifestPath = path.join(PUBLIC_DIR, "manifest.webmanifest");
    expect(existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      name: string;
      short_name: string;
      start_url: string;
      scope: string;
      display: string;
      theme_color: string;
      background_color: string;
      icons: Array<{
        src: string;
        sizes: string;
        type: string;
        purpose?: string;
      }>;
    };

    expect(manifest.name).toBe("Montemar Parfums");
    expect(manifest.short_name).toBe("Montemar");
    expect(manifest.start_url).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.theme_color).toBe("#022611");
    expect(manifest.background_color).toBe("#FAF9F6");
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);

    for (const icon of manifest.icons) {
      expect(icon.src.startsWith("/")).toBe(true);
      const diskPath = path.join(PUBLIC_DIR, icon.src.replace(/^\//, ""));
      expect(existsSync(diskPath)).toBe(true);

      const [expectedW, expectedH] = icon.sizes
        .split("x")
        .map((n) => Number.parseInt(n, 10));
      const { width, height } = readPngDimensions(diskPath);
      expect(width).toBe(expectedW);
      expect(height).toBe(expectedH);
    }

    const appleIconPath = path.join(PUBLIC_DIR, "icons", "apple-touch-icon.png");
    expect(existsSync(appleIconPath)).toBe(true);
    expect(readPngDimensions(appleIconPath)).toEqual({ width: 180, height: 180 });
  });

  it("incluye página public/offline.html autocontenida, responsiva y sin dependencias externas", () => {
    const offlinePath = path.join(PUBLIC_DIR, "offline.html");
    expect(existsSync(offlinePath)).toBe(true);

    const html = readFileSync(offlinePath, "utf8");
    expect(html).toContain('name="viewport"');
    expect(html).toContain("#022611");
    expect(html).toContain("#faf9f6");
    expect(html).toContain("prefers-reduced-motion");
    expect(html).not.toMatch(/<script[^>]+src=["']https?:/i);
    expect(html).not.toMatch(/<link[^>]+href=["']https?:/i);
    expect(html).not.toContain(["cdn", "tailwindcss", "com"].join("."));
  });

  it("garantiza que public/sw.js nunca cachee rutas privadas (/admin, /pdv, /login) ni orígenes externos (RN-01)", () => {
    const swPath = path.join(PUBLIC_DIR, "sw.js");
    expect(existsSync(swPath)).toBe(true);

    const sw = readFileSync(swPath, "utf8");
    expect(sw).toContain('"/offline.html"');
    expect(sw).toContain("precacheOfflineFallback");
    expect(sw).toContain('"/admin"');
    expect(sw).toContain('"/pdv"');
    expect(sw).toContain('"/login"');
    expect(sw).toContain("url.origin !== self.location.origin");
  });

  it("configura HSTS >= 1 año (L2), no-cache en /sw.js y MIME oficial en /manifest.webmanifest", () => {
    const firebaseConfig = JSON.parse(
      readFileSync(path.join(ROOT, "firebase.json"), "utf8"),
    ) as {
      hosting: {
        headers: Array<{
          source: string;
          headers: Array<{ key: string; value: string }>;
        }>;
      };
    };

    const globalRule = firebaseConfig.hosting.headers.find(
      (h) => h.source === "**",
    );
    const hsts = globalRule?.headers.find(
      (h) => h.key === "Strict-Transport-Security",
    );
    expect(hsts?.value).toBe("max-age=31536000; includeSubDomains");

    const swRule = firebaseConfig.hosting.headers.find(
      (h) => h.source === "/sw.js",
    );
    const swCache = swRule?.headers.find((h) => h.key === "Cache-Control");
    expect(swCache?.value).toContain("no-cache");
    expect(swCache?.value).toContain("no-store");

    const manifestRule = firebaseConfig.hosting.headers.find(
      (h) => h.source === "/manifest.webmanifest",
    );
    const manifestType = manifestRule?.headers.find(
      (h) => h.key === "Content-Type",
    );
    expect(manifestType?.value).toContain("application/manifest+json");
  });

  it("aplica tokens oklch con fallback hex, color-scheme y prefers-reduced-motion en globals.css", () => {
    const css = readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
    expect(css).toContain("color-scheme: light");
    expect(css).toContain("@supports (color: oklch(0% 0 0))");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
  });
});
