"use client";

import { useCallback, useRef } from "react";

/**
 * Recuerda el path ya subido mientras el archivo elegido sea el mismo: sin
 * esto, cada intento sube de nuevo y el path distinto parece otro pedido.
 */
export function useFotoSubida() {
  const previa = useRef<{ archivo: File; path: string } | null>(null);
  return useCallback(async (archivo: File, subir: (archivo: File) => Promise<string>): Promise<string> => {
    if (previa.current?.archivo === archivo) return previa.current.path;
    const path = await subir(archivo);
    previa.current = { archivo, path };
    return path;
  }, []);
}
