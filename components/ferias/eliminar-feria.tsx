"use client";

import { useRouter } from "next/navigation";

import { BotonAccion } from "@/components/boton-accion";
import { BottomSheet } from "@/components/bottom-sheet";
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { MensajeError } from "@/components/ui/campo";
import { useConfirmacion } from "@/components/ui/use-confirmacion";
import type { FeriaRow, ParticipanteFeriaRow } from "@/lib/data/ferias";
import { lanzarSiEsCorte } from "@/lib/dominio/corte";
import { mensajeErrorFeria } from "@/lib/dominio/feria";
import { personasDeFeria, textoEliminarPersona, type CuentasFeria } from "@/lib/dominio/feria-precio-eliminar";
import { feriaEliminar } from "@/lib/ferias";
import { createClient } from "@/lib/supabase/client";

/** "Eliminar feria", con la hoja que dice qué pasa con lo de cada persona. */
export function EliminarFeria({
  feria,
  participantes,
  cuentas,
}: {
  feria: FeriaRow;
  participantes: ParticipanteFeriaRow[];
  cuentas: CuentasFeria;
}) {
  const router = useRouter();
  const confirmacion = useConfirmacion();
  const personas = personasDeFeria(participantes, cuentas);

  function eliminar() {
    return confirmacion.confirmar(
      async () => {
        const { error } = await feriaEliminar(createClient(), feria.id, personas);
        lanzarSiEsCorte(error);
        // Lo que se vio es viejo: se relee, y la hoja muestra cómo quedó.
        if (error?.message === "FERIA_CAMBIO") router.refresh();
        return error ? mensajeErrorFeria(error.message, error.details) : null;
      },
      {
        seguirOcupada: true,
        alExito: () => {
          router.push("/ferias");
          router.refresh();
        },
      },
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={confirmacion.abrir}
        className="inline-flex min-h-11 min-w-11 items-center text-[15px] font-semibold text-accent"
      >
        Eliminar feria
      </button>
      <BottomSheet
        open={confirmacion.abierta}
        onClose={confirmacion.cancelar}
        bloqueada={confirmacion.ocupada}
        ariaLabel="Eliminar feria"
        variant="accent"
      >
        <div className="flex flex-col gap-4">
          <h2 className="text-[18px] font-semibold break-words text-text">¿Eliminar {feria.nombre}?</h2>
          {personas.length > 0 && (
            <ul className="flex flex-col gap-2 text-[15px] break-words text-text-muted">
              {personas.map((p) => (
                <li key={p.vendedorId}>{textoEliminarPersona(p)}</li>
              ))}
            </ul>
          )}
          <p className="text-[15px] text-text-muted">No se puede deshacer.</p>
          {confirmacion.error && <MensajeError>{confirmacion.error}</MensajeError>}
          <div className="flex flex-col gap-2">
            <BotonAccion
              cargando={confirmacion.ocupada}
              textoCargando="Eliminando…"
              onClick={() => void eliminar()}
              className={`${BOTON_PRIMARIO} flex w-full px-4`}
            >
              Sí, eliminar
            </BotonAccion>
            <button
              type="button"
              disabled={confirmacion.ocupada}
              onClick={confirmacion.cancelar}
              className={`${BOTON_SECUNDARIO} flex w-full px-4`}
            >
              Cancelar
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
