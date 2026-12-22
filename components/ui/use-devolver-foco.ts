"use client";

import { useEffect, useRef } from "react";

/**
 * Al deshabilitar los campos el navegador les saca el foco: se anota dónde
 * estaba (llamando a lo que devuelve, antes de bloquear) y se devuelve al
 * volver a habilitar, si no se fue a otro lado.
 */
export function useDevolverFoco(bloqueado: boolean) {
  const previo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (bloqueado) return;
    const anterior = previo.current;
    previo.current = null;
    if (anterior?.isConnected && document.activeElement === document.body) anterior.focus({ preventScroll: true });
  }, [bloqueado]);

  return function recordar() {
    const foco = document.activeElement;
    if (foco instanceof HTMLElement && foco !== document.body) previo.current = foco;
  };
}
