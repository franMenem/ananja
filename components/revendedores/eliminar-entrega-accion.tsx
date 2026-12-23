"use client";

import { useRouter } from "next/navigation";

import { BotonAccion } from "@/components/boton-accion";
import { BottomSheet } from "@/components/bottom-sheet";
import { BOTON_SECUNDARIO } from "@/components/ui/boton";
import { useConfirmacion } from "@/components/ui/use-confirmacion";
import { textoConfirmarEliminar, textoErrorEntrega } from "@/lib/dominio/corregir-entrega";
import { hoyISO } from "@/lib/fechas";
import { createClient } from "@/lib/supabase/client";
import { lanzarSiEsCorte } from "@/lib/dominio/corte";

/** "Eliminar" de una entrega o devolución cargada a mano, con su hoja. */
export function EliminarEntregaAccion({
  entregaId,
  tipo,
  botellas,
  fecha,
  nombre,
}: {
  entregaId: string;
  tipo: "entrega" | "devolucion";
  /** "3 × Botella 500 ml" (`textoBotellas`). */
  botellas: string;
  fecha: string;
  /** De quién son las botellas. */
  nombre: string;
}) {
  const router = useRouter();
  const confirmacion = useConfirmacion();
  const hoy = hoyISO();
  const { titulo, texto } = textoConfirmarEliminar({ tipo, botellas, fecha, hoy, nombre });

  function eliminar() {
    return confirmacion.confirmar(
      async () => {
        const { error } = await createClient().rpc("eliminar_entrega_revendedor", { p_entrega_id: entregaId });
        lanzarSiEsCorte(error);
        return error ? textoErrorEntrega(error, { accion: "eliminar", tipo, hoy }) : null;
      },
      { alExito: () => router.refresh() },
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={confirmacion.abrir}
        className="inline-flex min-h-11 min-w-11 items-center text-[15px] font-semibold text-accent"
      >
        Eliminar
      </button>
      <BottomSheet open={confirmacion.abierta} onClose={confirmacion.cancelar} ariaLabel={titulo} variant="accent">
        <h2 className="font-display text-[24px] text-text">{titulo}</h2>
        <p className="mt-2 text-[16px] break-words text-text-muted">{texto}</p>
        {confirmacion.error && (
          <p role="alert" className="mt-3 text-[16px] text-accent">
            {confirmacion.error}
          </p>
        )}
        <div className="mt-5 flex gap-2">
          <BotonAccion
            cargando={confirmacion.ocupada}
            textoCargando="Eliminando…"
            onClick={() => void eliminar()}
            className="min-h-11 flex-[1.6] bg-accent px-4 text-[16px] font-medium text-primary-foreground disabled:opacity-45"
          >
            Sí, eliminar
          </BotonAccion>
          <button
            type="button"
            onClick={confirmacion.cancelar}
            disabled={confirmacion.ocupada}
            className={`${BOTON_SECUNDARIO} flex-1 px-4`}
          >
            Cancelar
          </button>
        </div>
      </BottomSheet>
    </>
  );
}
