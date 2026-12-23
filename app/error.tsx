"use client";

import Link from "next/link";
import { useEffect } from "react";

import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";

/** Error no atrapado de una pantalla, en lugar de la pantalla genérica de Next. */
export default function Error({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert" className="mx-auto flex w-full max-w-md flex-col items-center gap-4 px-4 py-16 text-center">
      <h1 className="font-display text-[24px] text-text">Algo falló</h1>
      <p className="text-[16px] text-text-muted">Probá de nuevo. Si estabas guardando algo, fijate si quedó.</p>
      <button type="button" onClick={() => retry()} className={`${BOTON_PRIMARIO} min-h-11 px-6`}>
        Probar de nuevo
      </button>
      <Link href="/" className={`${BOTON_SECUNDARIO} inline-flex min-h-11 items-center justify-center px-6`}>
        Ir a Inicio
      </Link>
    </div>
  );
}
