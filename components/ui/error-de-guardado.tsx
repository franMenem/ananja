import Link from "next/link";

import { MensajeError } from "@/components/ui/campo";
import type { LugarCorte } from "@/lib/dominio/corte";

/**
 * Error de un guardado. Si fue un corte de red (`lugar`), suma el link para
 * mirar si quedó guardado: se abre aparte, así el formulario queda con lo
 * cargado.
 */
export function ErrorDeGuardado({ error }: { error: { mensaje: string; lugar?: LugarCorte } | null }) {
  if (!error) return null;
  return (
    <div className="flex flex-col gap-1">
      <MensajeError>{error.mensaje}</MensajeError>
      {error.lugar && (
        <>
          <Link
            prefetch={false}
            href={error.lugar.href}
            target="_blank"
            rel="noopener"
            className="inline-flex min-h-11 items-center self-start text-[15px] font-semibold text-accent underline underline-offset-2"
          >
            Abrir {error.lugar.nombre}
          </Link>
          <p className="text-[14px] text-text-muted">Si salís de esta pantalla, lo que cargaste se pierde.</p>
        </>
      )}
    </div>
  );
}
