/**
 * Lleva a la vista un bloque que apareció fuera de la pantalla (el aviso de
 * guardados sin confirmar, que va arriba del contenido). No lo mueve si ya se
 * ve entero o si la persona está escribiendo; con una hoja abierta espera a
 * que se cierren todas. Respeta "reducir movimiento". Los márgenes para lo
 * fijo (encabezado, barra de abajo) van en el `scroll-margin` del bloque.
 */

/** Después de que la hoja que se cierra devuelva el foco y el scroll, y de que
 * Next acomode la página al navegar. */
const ESPERA_MS = 100;

const hayHoja = () => document.querySelector('[role="dialog"]') !== null;

function escribiendo(): boolean {
  const activo = document.activeElement;
  return activo instanceof HTMLElement && activo.matches('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
}

/** Devuelve cómo cancelar el pedido si todavía no se cumplió. */
export function traerALaVista(elemento: () => HTMLElement | null): () => void {
  let reloj: ReturnType<typeof setTimeout> | undefined;
  let mirador: MutationObserver | undefined;

  function intentar() {
    const bloque = elemento();
    if (!bloque) return;
    if (hayHoja()) {
      // Las hojas se dibujan como hijas de `body`.
      mirador = new MutationObserver(() => {
        if (hayHoja()) return;
        mirador?.disconnect();
        programar();
      });
      mirador.observe(document.body, { childList: true });
      return;
    }
    if (escribiendo()) return;
    const estilo = getComputedStyle(bloque);
    const { top, bottom } = bloque.getBoundingClientRect();
    const arriba = parseFloat(estilo.scrollMarginTop) || 0;
    // Sin scroll no hay encabezado que lo tape: está donde se dibujó.
    const tapado = top < arriba && window.scrollY > 0;
    if (top >= 0 && !tapado && bottom <= window.innerHeight) return;
    const sinMovimiento = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    bloque.scrollIntoView?.({ block: "start", behavior: sinMovimiento ? "auto" : "smooth" });
  }
  function programar() {
    reloj = setTimeout(intentar, ESPERA_MS);
  }

  programar();
  return () => {
    clearTimeout(reloj);
    mirador?.disconnect();
  };
}
