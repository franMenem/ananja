import type { ReactNode } from "react";

/**
 * Bloque plegable de una pantalla: una fila "título ›" que abre el contenido.
 * Por defecto el contenido ya es una tarjeta con su propio título (se oculta
 * para no repetirlo); con `conTarjeta` se le pone la tarjeta acá.
 */
export function Plegado({
  titulo,
  conTarjeta = false,
  children,
}: {
  titulo: ReactNode;
  conTarjeta?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="group min-w-0">
      <summary className="flex min-h-[52px] cursor-pointer items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 py-2 text-[16px] font-semibold text-text select-none lg:px-5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 break-words">{titulo}</span>
        <span aria-hidden className="inline-block text-text-muted transition-transform group-open:rotate-90">
          ›
        </span>
      </summary>
      <div
        className={
          conTarjeta
            ? "mt-2 rounded-2xl border border-border bg-surface px-4 py-3 lg:px-5"
            : "mt-2 [&_h2]:sr-only"
        }
      >
        {children}
      </div>
    </details>
  );
}
