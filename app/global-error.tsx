"use client";

import { useEffect } from "react";

import "./globals.css";

import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { NEGOCIO } from "@/lib/negocio";

/** Error del layout raíz: reemplaza todo, así que trae `html`, `body` y estilos. */
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="es-AR" data-negocio={NEGOCIO.id}>
      <body className="min-h-dvh bg-background text-text">
        <title>Algo falló</title>
        <div role="alert" className="mx-auto flex w-full max-w-md flex-col items-center gap-4 px-4 py-16 text-center">
          <h1 className="text-[24px]">Algo falló</h1>
          <p className="text-[16px] text-text-muted">Probá de nuevo. Si estabas guardando algo, fijate si quedó.</p>
          <button type="button" onClick={() => retry()} className={`${BOTON_PRIMARIO} min-h-11 px-6`}>
            Probar de nuevo
          </button>
          {/* Carga completa a propósito: la app quedó rota. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" className={`${BOTON_SECUNDARIO} inline-flex min-h-11 items-center justify-center px-6`}>
            Ir a Inicio
          </a>
        </div>
      </body>
    </html>
  );
}
