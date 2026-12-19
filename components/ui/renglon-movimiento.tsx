import type { ReactNode } from "react";

import { Pastilla, type VariantePastilla } from "@/components/ui/pastilla";
import { formatDiaMes, formatFecha } from "@/lib/fechas";

/** Color del ícono del renglón (colores del tema). */
export type TonoIcono = "info" | "warning" | "success" | "neutro" | "accent";

// Las clases van completas (no armadas con template) para que Tailwind las encuentre.
const CLASES_TONO: Record<TonoIcono, string> = {
  info: "bg-info-tint text-info",
  warning: "bg-warning-tint text-warning",
  success: "bg-success-tint text-secondary",
  neutro: "bg-line text-text",
  accent: "bg-accent-tint text-accent",
};

/** Color de la plata del renglón: el signo manda (`positivo` = entra, verde). */
export type TonoMonto = "neutro" | "positivo" | "negativo";

const CLASES_MONTO: Record<TonoMonto, string> = {
  neutro: "text-text",
  positivo: "text-secondary",
  negativo: "text-text",
};

/** Cómo se ve el estado de un renglón en la versión angosta. */
export type EstadoAngosto =
  | { tipo: "punto"; texto: string; clase: string }
  | { tipo: "palabra"; texto: string; clase: string }
  | null;

export interface RenglonMovimientoProps {
  /** Glifo (un carácter) y color del círculo de la izquierda. */
  icono: { glifo: string; tono: TonoIcono };
  /** "yyyy-mm-dd": se muestra como D/M (el día completo va en el `title`). */
  fecha: string;
  /** Frase del renglón ancho. Sin links ni botones: va dentro del `<summary>`. */
  frase: string;
  /** Frase del renglón angosto (hasta 2 líneas). Por defecto, `frase`. */
  fraseAngosta?: string;
  /** Texto gris a continuación de la frase (solo ancho), p. ej. "Pedido del 3/11". */
  sufijo?: string;
  /** Columna de botellas (solo ancho), p. ej. "+6". Si ningún renglón la usa, queda vacía. */
  cantidad?: string | null;
  /** Plata, p. ej. "$ 1.200,00". */
  monto?: string | null;
  /** Plata del renglón angosto (p. ej. sin ",00"). Por defecto, `monto`. */
  montoAngosto?: string | null;
  /** Color de la plata. Por defecto neutro. */
  tonoMonto?: TonoMonto;
  /** Pastilla de estado del renglón ancho. */
  estado?: { variante: VariantePastilla; texto: string } | null;
  /** Estado del renglón angosto. Por defecto, la palabra de `estado.texto`. */
  estadoAngosto?: EstadoAngosto;
  /** `id` del elemento raíz (ancla; lleva `scroll-mt-24`). */
  id?: string;
  /**
   * Detalle desplegable (acciones, links, lote…). Si falta, el renglón NO es un
   * `<details>`: es un bloque fijo sin ⋯ ni cursor.
   */
  children?: ReactNode;
}

function IconoTipo({ glifo, tono }: { glifo: string; tono: TonoIcono }) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[14px] leading-none font-semibold ${CLASES_TONO[tono]}`}
    >
      {glifo}
    </span>
  );
}

/**
 * Lista de renglones: pone el `@container` que necesita `RenglonMovimiento`
 * para elegir entre la versión angosta y la ancha (desde `@3xl`). Usarla (o
 * poner `@container` en un ancestro) alrededor de los renglones.
 */
export function ListaRenglones({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`@container flex flex-col divide-y divide-line ${className}`.trim()}>{children}</div>;
}

/**
 * Un movimiento en un renglón. Con `children` es un `<details>` cuyo
 * `<summary>` es el renglón entero (clic o Enter en cualquier parte lo abre) y
 * el contenido es el detalle con las acciones; dentro del `<summary>` no va
 * ningún link ni botón. Sin `children` es un bloque fijo. Debajo de `@3xl` el
 * renglón es angosto (ícono · frase hasta 2 líneas · plata arriba y fecha +
 * estado abajo); desde `@3xl` es el renglón completo en columnas alineadas.
 *
 * El grupo se llama `renglon` para que el ⋯ gire solo con SU `<details>`
 * (hay historiales con `<details>` anidados). No usa márgenes negativos: no
 * depende del padding del ancestro.
 */
export function RenglonMovimiento({
  icono,
  fecha,
  frase,
  fraseAngosta,
  sufijo,
  cantidad = null,
  monto = null,
  montoAngosto,
  tonoMonto = "neutro",
  estado = null,
  estadoAngosto,
  id,
  children,
}: RenglonMovimientoProps) {
  const ea: EstadoAngosto =
    estadoAngosto !== undefined ? estadoAngosto : estado ? { tipo: "palabra", texto: estado.texto, clase: "text-text-muted" } : null;
  const plataAngosta = montoAngosto !== undefined ? montoAngosto : monto;
  const colorMonto = CLASES_MONTO[tonoMonto];
  const tieneDetalle = children !== undefined && children !== null && children !== false;

  const contenido = (
    <>
      {/* Angosto */}
      <span className="grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-start gap-x-2 @3xl:hidden">
        <IconoTipo {...icono} />
        <span className="line-clamp-2 min-w-0 text-[16px] break-words text-text">{fraseAngosta ?? frase}</span>
        <span className="flex flex-col items-end text-right">
          {plataAngosta && (
            <span className={`text-[16px] font-semibold whitespace-nowrap tabular-nums ${colorMonto}`}>{plataAngosta}</span>
          )}
          <span className="flex flex-col items-end text-[13px] text-text-muted">
            <span className="tabular-nums" title={formatFecha(fecha)}>
              {formatDiaMes(fecha)}
            </span>
            {ea?.tipo === "punto" && (
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true" className={`h-2 w-2 rounded-full ${ea.clase}`} />
                <span className="sr-only">{ea.texto}</span>
              </span>
            )}
            {ea?.tipo === "palabra" && <span className={`font-semibold ${ea.clase}`}>{ea.texto}</span>}
          </span>
        </span>
      </span>
      {/* Ancho */}
      <span className="hidden grid-cols-[1.75rem_3rem_minmax(0,1fr)_4.5rem_10.5rem_11rem_1rem] items-center gap-x-3 @3xl:grid">
        <IconoTipo {...icono} />
        <span className="text-[14px] tabular-nums text-text-muted" title={formatFecha(fecha)}>
          {formatDiaMes(fecha)}
        </span>
        <span className="min-w-0 text-[16px] break-words text-text">
          {frase}
          {sufijo && <span className="text-text-muted"> · {sufijo}</span>}
        </span>
        <span className="text-right text-[16px] tabular-nums text-text">{cantidad}</span>
        <span className={`text-right text-[16px] font-semibold whitespace-nowrap tabular-nums ${colorMonto}`}>{monto}</span>
        <span className="flex justify-end">{estado && <Pastilla variante={estado.variante}>{estado.texto}</Pastilla>}</span>
        <span aria-hidden="true" className="text-text-muted group-open/renglon:rotate-90">
          {tieneDetalle ? "⋯" : ""}
        </span>
      </span>
    </>
  );

  if (!tieneDetalle) {
    return (
      <div id={id} className="scroll-mt-24 block min-h-11 py-2">
        {contenido}
      </div>
    );
  }

  return (
    <details id={id} className="group/renglon scroll-mt-24">
      <summary className="block min-h-11 cursor-pointer list-none rounded-lg py-2 hover:bg-background [&::-webkit-details-marker]:hidden">
        {contenido}
      </summary>
      <div className="flex flex-col gap-2 pb-3 text-[14px] break-words text-text-muted @3xl:pl-[2.75rem]">
        {/* La frase del renglón angosto puede quedar cortada: acá va completa (solo en angosto). */}
        <p className="text-[16px] text-text @3xl:hidden">
          {frase}
          {sufijo && <span className="text-text-muted"> · {sufijo}</span>}
        </p>
        {children}
      </div>
    </details>
  );
}
