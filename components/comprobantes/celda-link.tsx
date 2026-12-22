import Link from "next/link";
import type { ReactNode } from "react";

import { CELDA_CON_LINK, LINK_CELDA } from "@/components/ui/tabla";
import { formatCentavos } from "@/lib/money";

/**
 * Celda de una fila que entera lleva al detalle: cada celda es un link, pero
 * solo el de la primera columna entra en el orden del teclado.
 */
export function CeldaLink({
  href,
  numero = false,
  className = "",
  tdClassName = "",
  children,
}: {
  href: string;
  numero?: boolean;
  className?: string;
  tdClassName?: string;
  children: ReactNode;
}) {
  return (
    <td className={`${CELDA_CON_LINK} h-px ${tdClassName}`}>
      <Link
        prefetch={false}
        href={href}
        tabIndex={-1}
        className={`${LINK_CELDA} h-full ${numero ? "justify-end text-right tabular-nums" : ""} ${className}`}
      >
        {children}
      </Link>
    </td>
  );
}

/*
 * En tarjeta angosta (celular) cada tabla deja la primera columna, la plata y,
 * si hay, el botón: nada se desliza. Lo demás pasa a una sublínea de la primera
 * columna (`SOLO_ANGOSTO`) y su columna se oculta (`SOLO_ANCHO`). Encabezado,
 * cuerpo y pie de una columna usan las mismas clases para quedar alineados.
 */
export const SOLO_ANCHO = "@max-md:hidden";
export const SOLO_ANGOSTO = "@md:hidden";
export const PRIMERA = "@max-md:max-w-none @max-md:pl-3 @max-md:pr-2";
export const PLATA = "@max-md:pl-1.5 @max-md:pr-2 @max-md:text-[14px]";
/** La fecha: en angosto, si no entra, el año baja de renglón. */
export const FECHA = "whitespace-nowrap tabular-nums @max-md:whitespace-normal";
/** La sublínea, dentro de una primera columna que va en negrita. */
export const SUBLINEA = `${SOLO_ANGOSTO} flex min-w-0 flex-col gap-0.5 text-[14px] font-normal text-text-muted [overflow-wrap:anywhere]`;

/** Lo que debe, debajo del monto, en angosto. */
export function DebeAngosto({ centavos, alDia }: { centavos: number | null; alDia: string }) {
  // "Debe" puede bajar de renglón; el monto no se corta.
  const clase = `${SOLO_ANGOSTO} block text-[13px] whitespace-normal`;
  if (centavos === null) return <span className={`${clase} font-normal text-text-muted`}>Debe —</span>;
  return centavos > 0 ? (
    <span className={`${clase} font-bold text-accent`}>
      Debe <span className="whitespace-nowrap">{formatCentavos(centavos)}</span>
    </span>
  ) : (
    <span className={`${clase} font-semibold text-secondary`}>{alDia}</span>
  );
}
