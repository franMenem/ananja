"use client";

import { useRouter } from "next/navigation";

import { BotonAccion } from "@/components/boton-accion";
import { BottomSheet } from "@/components/bottom-sheet";
import { useConfirmacion } from "@/components/ui/use-confirmacion";
import { eliminarCobro } from "@/lib/cobros";
import { traducirErrorRpc } from "@/lib/dominio/errores-rpc";
import { formatCentavos } from "@/lib/money";
import { createClient } from "@/lib/supabase/client";
import { lanzarSiEsCorte } from "@/lib/dominio/corte";

type CobroDeleteButtonProps = {
  cobroId: string;
  montoCentavos: number;
};

const ERRORES: Record<string, string> = {
  COBRO_NO_ENCONTRADO: "Este cobro ya no existe.",
  NO_AUTORIZADO: "No tenés permiso para esto.",
};

/**
 * Botón + hoja inferior de confirmación para borrar un cobro — mismo
 * patrón que `ComprobanteDeleteButton` (design/handoff README § Modales): la deuda de la
 * venta que lo originó vuelve a subir por el monto eliminado.
 */
export function CobroDeleteButton({ cobroId, montoCentavos }: CobroDeleteButtonProps) {
  const router = useRouter();
  const confirmacion = useConfirmacion();

  function handleDelete() {
    return confirmacion.confirmar(
      async () => {
        const supabase = createClient();
        const { error: rpcError } = await eliminarCobro(supabase, cobroId);
        lanzarSiEsCorte(rpcError);
        return rpcError ? traducirErrorRpc(rpcError.message, ERRORES, "No se pudo eliminar el cobro. Probá de nuevo.") : null;
      },
      { alExito: () => router.refresh() },
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={confirmacion.abrir}
        className="min-h-11 min-w-11 text-[13px] text-text-muted hover:text-accent"
      >
        Eliminar
      </button>

      <BottomSheet open={confirmacion.abierta} onClose={confirmacion.cancelar} ariaLabel="Eliminar cobro" variant="accent">
        <span className="text-[13px] font-medium text-accent">
          Eliminar cobro
        </span>
        <p className="mt-3 text-[16px] text-text">
          Se elimina el cobro de {formatCentavos(montoCentavos)}. La deuda de la
          venta vuelve a subir por ese monto.
        </p>
        {confirmacion.error && (
          <p role="alert" className="mt-2 text-[14px] text-accent">
            {confirmacion.error}
          </p>
        )}
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={confirmacion.cancelar}
            disabled={confirmacion.ocupada}
            className="min-h-11 flex-1 border border-primary px-4 text-[16px] font-medium text-primary disabled:opacity-45 rounded-xl"
          >
            Cancelar
          </button>
          <BotonAccion
            cargando={confirmacion.ocupada}
            textoCargando="Eliminando…"
            type="button"
            onClick={() => void handleDelete()}
            className="min-h-11 flex-1 bg-accent px-4 text-[16px] font-medium text-primary-foreground disabled:opacity-45"
          >
            Eliminar
          </BotonAccion>
        </div>
      </BottomSheet>
    </>
  );
}
