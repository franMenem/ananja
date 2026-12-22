"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { useTareasPendientes } from "@/components/tareas-badge";
import { ariaActual, resolverNavegacion, rutaSinPestanas } from "@/lib/navegacion";

/**
 * Pestañas con las secciones del sector actual, arriba de la pantalla, en
 * celular y en escritorio. Son links (no `role="tab"`): cada una es otra
 * página. En los formularios no se muestran (`rutaSinPestanas`): estorban
 * y un toque sin querer pierde lo cargado. No leen datos: el número de
 * "Para hacer" es el mismo del badge.
 */
export function SectorTabs() {
  const pathname = usePathname();
  const cantidadTareas = useTareasPendientes();
  const ubicacion = resolverNavegacion(pathname);

  if (!ubicacion || rutaSinPestanas(pathname)) return null;

  const { sector, seccion: activa } = ubicacion;

  return (
    <nav
      aria-label={`Pestañas de ${sector.label}`}
      className="flex shrink-0 overflow-x-auto border-b border-border bg-surface lg:gap-1 lg:bg-transparent lg:px-[var(--page-px)] lg:pt-3"
    >
      {sector.secciones.map((seccion) => {
        const active = seccion.id === activa.id;
        const conNumero = seccion.id === "para-hacer" && cantidadTareas > 0;
        return (
          <Link
            prefetch={false}
            key={seccion.id}
            href={seccion.href}
            aria-current={active ? ariaActual(pathname, seccion.href) : undefined}
            className={`flex min-h-12 flex-auto items-center justify-center gap-1 whitespace-nowrap border-b-[3px] px-0.5 text-[13px] lg:flex-none lg:px-4 lg:text-[16px] ${
              active
                ? "border-primary font-bold text-primary"
                : "border-transparent font-medium text-text-muted hover:text-text"
            }`}
          >
            {seccion.label}
            {conNumero && <span aria-label={`${cantidadTareas} para hacer`}>({cantidadTareas})</span>}
          </Link>
        );
      })}
    </nav>
  );
}
