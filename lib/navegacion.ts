import type { ComponentType } from "react";

import {
  IconBilletera,
  IconHome,
  IconPersonas,
  IconStock,
} from "@/components/icons";

/**
 * Navegación de la app — única fuente de verdad para el rail de
 * escritorio (`components/app-rail.tsx`), la tab bar móvil
 * (`components/tab-bar.tsx`), el nombre de pantalla del header móvil
 * (`components/app-header.tsx`) y los chips de secciones hermanas
 * (`components/sector-tabs.tsx`).
 *
 * Cuatro lugares — Inicio, Botellas, Personas y Plata — y adentro de cada
 * uno sus secciones, que se muestran como pestañas arriba de la pantalla
 * (salvo en los formularios, ver `rutaSinPestanas`). Cambia solo cómo se
 * agrupan y cómo se llega: ninguna ruta se movió ni se borró. Cargar algo nuevo se hace con el botón "+"
 * (`components/cargar/`), que no es un sector.
 *
 * Los tabs llevan directo a la primera sección del sector (ver
 * `destinoDeSector`).
 */

export type IconComponent = ComponentType<{ className?: string }>;

export interface Seccion {
  id: string;
  label: string;
  href: string;
}

export interface Sector {
  id: string;
  label: string;
  /** Raíz del sector (igual al href de su primera sección). */
  href: string;
  Icon: IconComponent;
  secciones: Seccion[];
}

export const SECTORES: readonly Sector[] = [
  {
    id: "hoy",
    label: "Inicio",
    href: "/",
    Icon: IconHome,
    secciones: [
      { id: "resumen", label: "Resumen", href: "/" },
      { id: "para-hacer", label: "Para hacer", href: "/tareas" },
    ],
  },
  {
    id: "botellas",
    label: "Botellas",
    href: "/stock",
    Icon: IconStock,
    secciones: [
      { id: "deposito", label: "Stock", href: "/stock" },
      { id: "pedidos", label: "Pedidos", href: "/stock/lotes" },
      { id: "movimientos", label: "Movimientos", href: "/stock/movimientos" },
      { id: "insumos", label: "Insumos", href: "/stock/insumos" },
    ],
  },
  {
    id: "personas",
    label: "Personas",
    href: "/revendedores",
    Icon: IconPersonas,
    secciones: [
      {
        id: "revendedores",
        label: "Revendedoras",
        href: "/revendedores",
      },
      { id: "ferias", label: "Ferias", href: "/ferias" },
      { id: "clientes", label: "Clientes", href: "/clientes" },
      { id: "material", label: "Material", href: "/material" },
    ],
  },
  {
    id: "plata",
    label: "Plata",
    href: "/plata",
    Icon: IconBilletera,
    secciones: [
      { id: "cuenta", label: "Cuenta", href: "/plata" },
      { id: "ventas", label: "Ventas", href: "/comprobantes" },
      { id: "gastos", label: "Gastos", href: "/gastos" },
      { id: "ganancia", label: "Ganancia", href: "/ganancia" },
    ],
  },
] as const;

export interface Ubicacion {
  sector: Sector;
  /** Sección activa. Toda ruta que cae en un sector cae también en una de
   * sus secciones (el href del sector es el de su primera sección). */
  seccion: Seccion;
}

interface Candidato {
  href: string;
  sector: Sector;
  seccion: Seccion;
}

/**
 * `/` solo matchea exacto (si no, matchearía cualquier ruta); el resto,
 * exacto o por prefijo `href + "/"`.
 */
function coincideRuta(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

const CANDIDATOS: Candidato[] = SECTORES.flatMap((sector) =>
  sector.secciones.map((seccion) => ({ href: seccion.href, sector, seccion })),
);

/**
 * Resuelve el sector + sección activos a partir del pathname actual, por
 * coincidencia de prefijo MÁS LARGO entre los `href` de las secciones — así
 * "/stock/lotes/123" resuelve a Pedidos y no a Depósito, "/stock" a
 * Depósito, "/tareas/transferir" a Hoy › Para hacer, "/clientes/abc" a
 * Personas › Clientes y "/plata/deudas" a Plata › Cuenta. `null` si el
 * pathname no cae en ningún sector (ej. `/cambiar-password`, `/login`).
 *
 * Pura: sin `usePathname` ni ningún otro hook — cada consumidor le pasa
 * el pathname que ya tiene.
 */
export function resolverNavegacion(pathname: string): Ubicacion | null {
  let mejor: Candidato | null = null;
  for (const c of CANDIDATOS) {
    if (!coincideRuta(pathname, c.href)) continue;
    if (!mejor || c.href.length > mejor.href.length) mejor = c;
  }
  return mejor ? { sector: mejor.sector, seccion: mejor.seccion } : null;
}

/**
 * A dónde navega el tab al elegir un sector: su primera sección (Hoy → `/`,
 * Botellas → `/stock`, Personas → `/revendedores`, Plata → `/plata`).
 */
export function destinoDeSector(sector: Sector): string {
  return sector.secciones[0].href;
}

/**
 * `aria-current` del link de una sección o pestaña ACTIVA: "page" si la URL
 * es exactamente la del link, "true" si se está en una subpantalla.
 */
export function ariaActual(pathname: string, href: string): "page" | "true" {
  return pathname === href ? "page" : "true";
}

/**
 * Formularios (pantallas con flecha "volver" en la cabecera), más
 * `/tareas/pagos/[id]`, que es de confirmar o rechazar. `*` es un segmento
 * cualquiera. Se decide por la ruta y no por `useFormHeader()`, que se
 * registra en un efecto: las pestañas aparecerían y desaparecerían.
 */
const RUTAS_SIN_PESTANAS: readonly string[] = [
  "/tareas/transferir",
  "/tareas/pagos/*",
  "/stock/nuevo",
  "/stock/proveedor",
  "/stock/lotes/nuevo",
  "/stock/lotes/*/costos",
  "/stock/lotes/*/actualizar-costos",
  "/stock/lotes/*/pago",
  "/stock/insumos/nuevo",
  "/stock/insumos/ajuste",
  "/stock/insumos/factura",
  "/revendedores/invitar",
  "/revendedores/*/carga",
  "/revendedores/*/devolucion",
  "/revendedores/*/entregas/*/corregir",
  "/revendedores/*/ventas/*/editar",
  "/ferias/nueva",
  "/ferias/*/editar",
  "/ferias/*/entregar/*",
  "/ferias/*/cerrar/*",
  "/clientes/nuevo",
  "/clientes/*/editar",
  "/material/nuevo",
  "/material/*",
  "/plata/cuenta/*",
  "/plata/depositar",
  "/plata/deudas/nueva",
  "/plata/deudas/*/pago",
  "/plata/en-manos/*",
  "/comprobantes/nuevo",
  "/comprobantes/*/cobro",
  "/comprobantes/*/editar",
  "/gastos/nuevo",
  "/gastos/*",
];

const PATRONES_SIN_PESTANAS = RUTAS_SIN_PESTANAS.map(
  (ruta) => new RegExp(`^${ruta.replaceAll("*", "[^/]+")}$`),
);

/** `true` si en esa ruta no se muestran las pestañas de la sección. */
export function rutaSinPestanas(pathname: string): boolean {
  return PATRONES_SIN_PESTANAS.some((patron) => patron.test(pathname));
}
