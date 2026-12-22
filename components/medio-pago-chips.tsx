"use client";

import { CLASE_ETIQUETA } from "@/components/ui/campo";
import { ETIQUETA_MEDIO_PAGO, type MedioPago } from "@/lib/etiquetas/medio-pago";

const OPTIONS: { value: MedioPago; label: string }[] = (
  ["banco", "mercado_pago", "efectivo"] as const
).map((value) => ({ value, label: ETIQUETA_MEDIO_PAGO[value] }));

type MedioPagoChipsProps = {
  value: MedioPago | null;
  onChange: (medio: MedioPago) => void;
  className?: string;
  /**
   * Restringe qué medios se muestran (ej. una transferencia a destino:
   * solo Banco y Mercado Pago — el enum `medio_pago` no cambia). Default:
   * los tres medios, en el orden de siempre.
   */
  opciones?: MedioPago[];
  /**
   * Oculta el rótulo interno "Medio de pago" cuando el formulario que lo
   * usa ya dibuja su propio encabezado numerado (ver
   * `components/comprobante-form.tsx`, sección "3 · Medio de pago").
   * Default: false (lo muestra, como en /gastos).
   */
  ocultarRotulo?: boolean;
};

/**
 * Selector de medio de pago como chips táctiles — compartido entre el alta
 * y edición de gastos (`app/(app)/gastos/nuevo`, `app/(app)/gastos/[id]`),
 * `ComprobanteForm` y varias pantallas de transferencias, que restringen
 * las opciones vía `opciones`. Antes era una copia local en cada lugar
 * (`app/(app)/gastos/medio-pago-chips.tsx`).
 */
export function MedioPagoChips({
  value,
  onChange,
  className,
  opciones,
  ocultarRotulo = false,
}: MedioPagoChipsProps) {
  const options = opciones
    ? OPTIONS.filter((o) => opciones.includes(o.value))
    : OPTIONS;

  return (
    <div className={className} role="group" aria-label="Medio de pago">
      {!ocultarRotulo && <span className={CLASE_ETIQUETA}>Medio de pago</span>}
      {/*
        `@container`: el apilado depende del ancho de ESTE bloque (no de la
        pantalla), porque a veces va anidado en una tarjeta dentro de un
        renglón desplegable y el ancho útil es mucho menor que el de la
        página. Bajo ~`UMBRAL_FILA` los botones se apilan; desde ahí van en
        fila y cada uno crece desde lo que mide su texto (sin partir
        "Mercado Pago"). Sin `overflow-hidden`: el redondeo va en los
        botones de los extremos para que nada quede recortado.
      */}
      <div className={`@container ${ocultarRotulo ? "" : "mt-1.5"}`}>
        <div className="flex flex-col gap-px rounded-xl border border-[#d0cec8] bg-border @[18rem]:flex-row">
          {options.map((option) => {
            const selected = value === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => onChange(option.value)}
                aria-pressed={selected}
                className={`min-h-12 flex-auto whitespace-nowrap px-2 text-[16px] font-medium transition-colors first:rounded-t-[11px] last:rounded-b-[11px] @[18rem]:first:rounded-l-[11px] @[18rem]:first:rounded-tr-none @[18rem]:last:rounded-r-[11px] @[18rem]:last:rounded-bl-none ${
                  selected
                    ? "bg-primary text-primary-foreground"
                    : "bg-surface-raised text-text"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
