"use client";

import { useEffect, useRef } from "react";

/** El botón de guardar que está a la vista: el del formulario, o el de una
 * marcado (o dentro de una zona marcada) con `data-guardar` en las revisiones. */
function botonDeGuardar(): HTMLElement | undefined {
  return Array.from(document.querySelectorAll<HTMLElement>(
    "button[data-guardar]:not([disabled]), [data-guardar] button:not([disabled]), form button[type='submit']:not([disabled])",
  )).find(
    (boton) => !boton.closest("[hidden]"),
  );
}

/**
 * Al deshabilitar los campos el navegador les saca el foco: se anota dónde
 * estaba (llamando a lo que devuelve, antes de bloquear) y se devuelve al
 * volver a habilitar, si no se fue a otro lado. Si ese elemento ya no existe
 * (el "Guardar igual" de un aviso que se cerró), va al botón de guardar.
 */
export function useDevolverFoco(bloqueado: boolean) {
  const previo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (bloqueado) return;
    const anterior = previo.current;
    previo.current = null;
    if (!anterior || document.activeElement !== document.body) return;
    const destino = anterior.isConnected ? anterior : botonDeGuardar();
    destino?.focus({ preventScroll: true });
  }, [bloqueado]);

  return function recordar() {
    const foco = document.activeElement;
    if (foco instanceof HTMLElement && foco !== document.body) previo.current = foco;
  };
}
