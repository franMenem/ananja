import type { ReactNode } from "react";

import { Tarjeta } from "@/components/ui/tarjeta";

/**
 * Estilos y envoltorio comunes de las tablas de Pedidos (mismo patrón que
 * `components/stock/tabla-botellas-por-pedido.tsx`): la tarjeta lleva la tabla
 * con scroll horizontal DENTRO de ella, la primera columna queda fija.
 * Regla de alineación: una celda nunca mezcla `px-2.5` y `p-0` (las celdas con
 * link usan `CELDA_CON_BOTON` y el padding lo pone el hijo).
 */
export const ENCABEZADO = "border-b border-line px-2.5 py-2 text-right text-[14px] font-normal whitespace-normal text-text-muted";
export const ENCABEZADO_IZQ = "border-b border-line px-2.5 py-2 text-left text-[14px] font-normal whitespace-normal text-text-muted";
export const ENCABEZADO_PRIMERO =
  "sticky left-0 z-10 border-b border-line bg-surface px-4 py-2 text-left text-[14px] font-normal whitespace-normal text-text-muted lg:px-5";
export const CELDA = "whitespace-nowrap border-b border-line px-2.5 py-2 text-right align-middle tabular-nums";
export const CELDA_IZQ = "border-b border-line px-2.5 py-2 text-left align-middle";
export const CELDA_CON_BOTON = "border-b border-line p-0 text-left align-middle";
export const PRIMERA_CELDA =
  "sticky left-0 z-10 border-b border-line bg-surface px-4 py-2 text-left align-middle font-semibold whitespace-nowrap text-text lg:px-5";
export const PRIMERA_CELDA_CON_BOTON =
  "sticky left-0 z-10 border-b border-line bg-surface p-0 text-left align-middle font-semibold text-text";
export const BOTON_CELDA =
  "flex min-h-11 w-full items-center px-2.5 py-1 transition-colors hover:bg-background";
/** Link de la primera columna (el padding lo pone él, la celda va en `p-0`). */
export const LINK_PRIMERA_CELDA =
  "flex min-h-11 w-full items-center px-4 py-1 whitespace-nowrap text-primary underline decoration-mark underline-offset-4 transition-colors hover:bg-background lg:px-5";
export const PIE = "whitespace-nowrap px-2.5 py-2 text-right font-semibold tabular-nums text-text";
export const PIE_IZQ = "px-2.5 py-2 text-left font-semibold text-text";
export const PIE_PRIMERO = "sticky left-0 z-10 bg-background px-4 py-2 text-left font-semibold text-text lg:px-5";
export const SUB = "block whitespace-nowrap text-[12px] leading-tight font-normal text-text-muted";
export const SUB_13 = "block whitespace-nowrap text-[13px] leading-tight font-normal text-text-muted";

/** Texto de un monto "falta": rojo si es mayor que cero, gris si no. */
export function tonoFalta(centavos: number): string {
  return centavos > 0 ? "font-semibold text-accent" : "text-text-muted";
}

export function TablaTarjeta({
  titulo,
  tituloOculto = false,
  id,
  minWidth,
  conPista = true,
  children,
  pie,
}: {
  titulo: string;
  /** El título queda solo para lectores de pantalla (la pantalla ya lo muestra arriba). */
  tituloOculto?: boolean;
  id: string;
  /** Clase de ancho mínimo de la tabla, p. ej. `min-w-[820px]`. */
  minWidth: string;
  conPista?: boolean;
  children: ReactNode;
  pie?: ReactNode;
}) {
  return (
    <Tarjeta como="section" aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className={tituloOculto ? "sr-only" : "text-[20px] leading-tight font-semibold text-text"}>
        {titulo}
      </h2>
      {/* `@container` evita que `min-w-*` de la tabla ensanche la página: el scroll queda dentro de la tarjeta. */}
      <div className="@container">
        <div className="isolate -mx-4 overflow-x-auto lg:-mx-5">
          <table className={`w-full ${minWidth} border-separate border-spacing-0 text-[16px]`}>{children}</table>
        </div>
      </div>
      {conPista && (
        <p className="text-[13px] text-text-muted xl:hidden">
          Deslizá la tabla hacia los costados. La primera columna queda fija.
        </p>
      )}
      {pie}
    </Tarjeta>
  );
}
