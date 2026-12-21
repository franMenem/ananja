"use client";

import Link, { useLinkStatus } from "next/link";
import type { ComponentProps } from "react";

/** Hijo del `Link` (`useLinkStatus` solo anda en un descendiente): atenúa el contenido mientras navega. */
function Atenuado({ children }: { children: React.ReactNode }) {
  const { pending } = useLinkStatus();
  return <span className={`inline-flex items-center gap-1 transition-opacity ${pending ? "opacity-50" : ""}`}>{children}</span>;
}

/**
 * Link de filtro de `/stock/movimientos` (chips de período, celdas del
 * cuadre, chip "Filtrado"): sin prefetch, sin saltar al inicio de la página
 * y con el contenido atenuado mientras llega la pantalla nueva.
 */
export function LinkFiltro({ children, ...rest }: ComponentProps<typeof Link>) {
  return (
    <Link prefetch={false} scroll={false} {...rest}>
      <Atenuado>{children}</Atenuado>
    </Link>
  );
}
