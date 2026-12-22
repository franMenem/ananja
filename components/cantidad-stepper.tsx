"use client";

import { useLayoutEffect, useRef, useState } from "react";

type CantidadStepperProps = {
  value: number;
  onChange: (value: number) => void;
  /** Cota inferior (inclusive). Default 0. */
  min?: number;
  /** Cota superior (inclusive). Sin tope si se omite. */
  max?: number;
  /**
   * Sufijo para los `aria-label` de los botones "−"/"+" y del input
   * (`Restar una unidad${sufijo}` / `Sumar una unidad${sufijo}` /
   * `Cantidad${sufijo}`), p. ej. " de Botella 250 ml" cuando hay varios
   * steppers en la misma pantalla (uno por producto). Vacío por default (un
   * solo stepper en la pantalla).
   */
  ariaLabelSufijo?: string;
  /** Reemplaza el `aria-label` completo del botón "−" (default: `Restar una unidad${ariaLabelSufijo}`). */
  ariaLabelRestar?: string;
  /** Reemplaza el `aria-label` completo del botón "+" (default: `Sumar una unidad${ariaLabelSufijo}`). */
  ariaLabelSumar?: string;
  /** Tamaño de los botones y del valor: "md" (48px, default) o "sm" (44px). */
  size?: "sm" | "md";
  /**
   * Si es `false`, el valor se muestra como texto no editable (ej.
   * comprobante-form) en lugar de un `<input>` numérico. Default `true`.
   */
  editable?: boolean;
  /**
   * Si es `false`, el botón "−" nunca se deshabilita al llegar al mínimo
   * (comportamiento previo de lote-form, entrega-form y movimiento-form).
   * Default `true`.
   */
  disableAtMin?: boolean;
};

const DIMENSIONES = {
  md: {
    boton: "h-12 w-12",
    textoBoton: "text-xl",
    valorAncho: "h-12 w-[52px]",
    valorTexto: "text-[26px]",
  },
  sm: {
    boton: "h-11 w-11",
    textoBoton: "text-lg",
    valorAncho: "h-11 w-[48px]",
    valorTexto: "text-[20px]",
  },
} as const;

/**
 * Stepper táctil "−  valor  +" — antes duplicado en
 * `components/stock/lote-form.tsx`, `components/revendedores/entrega-form.tsx`,
 * `components/comprobante-form.tsx` y `components/stock/movimiento-form.tsx`,
 * cada uno con pequeñas variaciones (tamaño, si el valor es editable o solo
 * texto, si el botón "−" se deshabilita al llegar al mínimo). Esas variaciones
 * se exponen acá como props (`size`, `editable`, `disableAtMin`) en vez de
 * duplicar el componente, para no cambiar el comportamiento ni el aspecto de
 * ninguna de las copias originales.
 */
export function CantidadStepper({
  value,
  onChange,
  min = 0,
  max,
  ariaLabelSufijo = "",
  ariaLabelRestar,
  ariaLabelSumar,
  size = "md",
  editable = true,
  disableAtMin = true,
}: CantidadStepperProps) {
  function clamp(n: number): number {
    const conMinimo = Math.max(min, n);
    return max !== undefined ? Math.min(max, conMinimo) : conMinimo;
  }

  // El campo muestra siempre el valor del formulario (nunca vacío ni otro
  // número). Si eso no es lo que se escribió, queda seleccionado entero: la
  // próxima tecla lo reemplaza en vez de pegarse.
  const inputRef = useRef<HTMLInputElement>(null);
  // Objeto nuevo en cada tecla: fuerza el render aunque el valor no cambie
  // (con 1, borrar deja 1 y React repondría el texto sin renderizar).
  const [escrito, setEscrito] = useState<{ texto: string } | null>(null);
  useLayoutEffect(() => {
    const input = inputRef.current;
    // Un cero adelante ("012" → 12) no cuenta como distinto.
    if (!escrito || !input || input.value === escrito.texto.replace(/^0+(?=\d)/, "")) return;
    input.select();
  }, [escrito]);
  /** El toque en curso es el que dio el foco: el `mouseup` no debe deshacer la selección. */
  const entrando = useRef(false);

  const dim = DIMENSIONES[size];
  const colorResta = editable ? "text-text" : "text-primary";
  const anchoFijo = editable ? " shrink-0" : "";
  const restaDeshabilitada = disableAtMin && value <= min;
  const sumaDeshabilitada = max !== undefined && value >= max;

  return (
    <div className="flex w-fit shrink-0 items-center overflow-hidden rounded-xl border border-[#d0cec8]">
      <button
        type="button"
        aria-label={ariaLabelRestar ?? `Restar una unidad${ariaLabelSufijo}`}
        onClick={() => onChange(clamp(value - 1))}
        disabled={restaDeshabilitada}
        className={`flex ${dim.boton}${anchoFijo} items-center justify-center border-r border-border ${dim.textoBoton} ${colorResta} disabled:opacity-45`}
      >
        −
      </button>
      {editable ? (
        <input
          ref={inputRef}
          inputMode="numeric"
          aria-label={`Cantidad${ariaLabelSufijo}`}
          value={value}
          onChange={(event) => {
            const texto = event.target.value;
            const parsed = Number.parseInt(texto, 10);
            onChange(clamp(Number.isFinite(parsed) ? parsed : min));
            setEscrito({ texto });
          }}
          onMouseDown={(event) => {
            entrando.current = document.activeElement !== event.currentTarget;
          }}
          onFocus={(event) => event.currentTarget.select()}
          onMouseUp={(event) => {
            if (!entrando.current) return;
            entrando.current = false;
            event.preventDefault();
            event.currentTarget.select();
          }}
          className={`font-display ${dim.valorAncho} shrink-0 bg-transparent text-center ${dim.valorTexto} text-text tabular-nums`}
        />
      ) : (
        <span
          className={`font-display ${dim.valorAncho} text-center ${dim.valorTexto} text-text tabular-nums`}
        >
          {value}
        </span>
      )}
      <button
        type="button"
        aria-label={ariaLabelSumar ?? `Sumar una unidad${ariaLabelSufijo}`}
        onClick={() => onChange(clamp(value + 1))}
        disabled={sumaDeshabilitada}
        className={`flex ${dim.boton}${anchoFijo} items-center justify-center bg-primary ${dim.textoBoton} text-primary-foreground disabled:opacity-45`}
      >
        +
      </button>
    </div>
  );
}
