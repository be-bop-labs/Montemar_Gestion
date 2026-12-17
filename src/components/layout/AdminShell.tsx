"use client";

import { useState, type MouseEvent, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Store,
  X,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import {
  UnsavedChangesProvider,
  useUnsavedChanges,
} from "@/contexts/UnsavedChangesContext";

interface NavItem {
  label: string;
  href: string;
  icon: typeof LayoutDashboard;
}

export const ADMIN_NAV_ITEMS: readonly NavItem[] = [
  { label: "Resumen", href: "/admin", icon: LayoutDashboard },
  { label: "Facturación", href: "/admin/facturas", icon: FileText },
  { label: "Inventario", href: "/admin/inventario", icon: Package },
  { label: "Puntos de Venta", href: "/admin/sucursales", icon: Store },
  { label: "Catálogo", href: "/admin/catalogo", icon: BookOpen },
];

function isPrimaryPlainClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

function AdminShellContent({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { profile, signOut } = useAuth();
  const { hasUnsavedChanges, attemptNavigation } = useUnsavedChanges();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  async function executeSignOut() {
    await signOut();
    router.replace("/login");
  }

  function handleGuardedSignOut() {
    setMobileMenuOpen(false);
    attemptNavigation(() => {
      void executeSignOut();
    });
  }

  function isItemActive(href: string): boolean {
    if (href === "/admin") {
      return pathname === "/admin" || pathname === "/admin/";
    }
    return pathname.startsWith(href);
  }

  function handleNavClick(
    event: MouseEvent<HTMLAnchorElement>,
    targetHref: string,
  ) {
    setMobileMenuOpen(false);
    if (isItemActive(targetHref) || !isPrimaryPlainClick(event)) {
      return;
    }
    if (hasUnsavedChanges()) {
      event.preventDefault();
      attemptNavigation(() => {
        router.push(targetHref);
      });
    }
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-brand-primary text-white">
      <div className="flex h-20 items-center justify-between border-b border-white/10 px-4">
        <Link
          href="/admin"
          className="flex min-w-0 items-center gap-2.5"
          onClick={(event) => handleNavClick(event, "/admin")}
        >
          <Image
            src="/brand/logotipo.png"
            alt=""
            width={36}
            height={36}
            className="h-8 w-auto shrink-0 object-contain md:h-9"
          />
          <Image
            src="/brand/montemar-parfums-vertical.png"
            alt="Montemar Parfums"
            width={134}
            height={36}
            className="h-8 w-auto object-contain md:h-9"
          />
        </Link>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Cerrar menú"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white/80 hover:bg-white/10 hover:text-white md:hidden"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <nav aria-label="Navegación principal" className="flex-1 space-y-1 p-3">
        {ADMIN_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = isItemActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={(event) => handleNavClick(event, item.href)}
              className={`flex min-h-11 items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors ${
                active
                  ? "bg-white/12 text-white"
                  : "text-white/75 hover:bg-white/8 hover:text-white"
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  active ? "text-brand-accent" : "text-white/60"
                }`}
                aria-hidden="true"
              />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-white/10 p-3">
        {profile && (
          <div className="mb-2 truncate px-3.5 text-xs text-white/65">
            {profile.displayName}
          </div>
        )}
        <button
          type="button"
          onClick={handleGuardedSignOut}
          className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium text-white/80 transition-colors hover:bg-white/10 hover:text-white"
        >
          <LogOut
            className="h-4 w-4 shrink-0 text-brand-accent"
            aria-hidden="true"
          />
          <span>Cerrar sesión</span>
        </button>

        <div className="mt-2.5 flex justify-center border-t border-white/10 pt-2.5">
          <a
            href="https://beboplabs.co"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="por be-bop Labs"
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-3 py-1.5 opacity-80 transition-all hover:bg-white/8 hover:opacity-100"
          >
            <span className="text-xs tracking-wide text-white/75">
              por
            </span>
            <Image
              src="/brand/bebop-labs-dark.png"
              alt="be-bop Labs"
              width={112}
              height={32}
              className="h-[22px] w-auto object-contain"
            />
          </a>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-canvas">
      {/* Sidebar escritorio */}
      <aside className="hidden w-[232px] shrink-0 md:fixed md:inset-y-0 md:left-0 md:block">
        {sidebarContent}
      </aside>

      {/* Drawer móvil */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-[256px] max-w-[82vw]">
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col md:pl-[232px]">
        {/* Barra superior móvil */}
        <header className="flex h-16 items-center justify-between border-b border-border-subtle bg-brand-primary px-4 text-white md:hidden">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Abrir menú"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-white hover:bg-white/10"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <div className="flex items-center gap-2">
            <Image
              src="/brand/logotipo.png"
              alt=""
              width={28}
              height={28}
              className="h-7 w-auto object-contain"
            />
            <Image
              src="/brand/montemar-parfums-vertical.png"
              alt="Montemar Parfums"
              width={104}
              height={28}
              className="h-7 w-auto object-contain"
            />
          </div>
          <button
            type="button"
            onClick={handleGuardedSignOut}
            aria-label="Cerrar sesión"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-white/85 hover:bg-white/10"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 md:px-8 md:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}

export function AdminShell({ children }: { children: ReactNode }) {
  return (
    <UnsavedChangesProvider>
      <AdminShellContent>{children}</AdminShellContent>
    </UnsavedChangesProvider>
  );
}
