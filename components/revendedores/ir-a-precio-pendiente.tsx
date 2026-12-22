"use client";

import { EVENTO_MOSTRAR_TODOS_MOVIMIENTOS } from "@/lib/eventos-cliente";

/**
 * "Cargar precios" del resumen de ganancia de una revendedora
 * (`/revendedores/[id]`): abre la fila de la venta sin precio en "Lo que pasó"
 * y deja el cursor en el precio para escribir. No es un link `#sin-precio`: si
 * la sección ya estaba a la vista no pasaba nada, y en mobile no scrolleaba
 * porque el contenido vive dentro de `<main>` con scroll propio.
 *
 * El destino es la fila de detalle de esa venta, que está en el DOM con
 * `hidden`. `EVENTO_MOSTRAR_TODOS_MOVIMIENTOS` la muestra en el mismo click
 * (`LoQuePasoFicha` usa `flushSync`), así el foco sigue siendo parte del toque
 * y iOS abre el teclado.
 */
export function IrAPrecioPendiente({ destinoId, children }: { destinoId: string; children: React.ReactNode }) {
  function irAlDestino() {
    window.dispatchEvent(new CustomEvent(EVENTO_MOSTRAR_TODOS_MOVIMIENTOS));
    const destino = document.getElementById(destinoId);
    if (!destino) return;
    const input = destino.querySelector<HTMLInputElement>("input");
    input?.focus({ preventScroll: true });
    destino.scrollIntoView({ behavior: "smooth", block: "center" });
    destino.classList.add("bg-surface-raised");
    window.setTimeout(() => destino.classList.remove("bg-surface-raised"), 1200);
  }

  return (
    <button type="button" onClick={irAlDestino} className="inline-flex min-h-11 items-center border-b border-mark text-text">
      {children}
    </button>
  );
}
