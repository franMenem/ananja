"use client";

import { BOTON_SECUNDARIO } from "@/components/ui/boton";
import { useState } from "react";
import { useRouter } from "next/navigation";

import { BotonAccion } from "@/components/boton-accion";
import { BottomSheet } from "@/components/bottom-sheet";
import { useEnvio } from "@/components/ui/use-envio";
import { conLimite } from "@/lib/con-limite";
import { esCorte, MENSAJE_CORTE_REPETIBLE } from "@/lib/dominio/corte";
import { createClient } from "@/lib/supabase/client";

type ClienteBajaButtonProps = {
  clienteId: string;
  /** Para el texto de la confirmación. */
  nombre: string;
  activo: boolean;
};

/**
 * Baja/reactivación lógica de un cliente (US7 — igual criterio que
 * `vendedores`: nunca se borra si tiene comprobantes asociados, así que no
 * hay delete, solo el flag `activo`). Pide confirmación en una hoja
 * inferior (acento para la baja, normal para reactivar).
 */
export function ClienteBajaButton({ clienteId, nombre, activo }: ClienteBajaButtonProps) {
  const router = useRouter();
  const [confirmando, setConfirmando] = useState(false);
  const envio = useEnvio();
  const saving = envio.ocupado;
  const [error, setError] = useState<string | null>(null);

  async function handleToggle() {
    if (!envio.empezar()) return;
    setError(null);

    const { error: updateError } = await conLimite(
      createClient().rpc("cambiar_estado_cliente", { p_cliente_id: clienteId, p_activo: !activo }),
    );

    envio.liberar();

    if (updateError) {
      setError(esCorte(updateError) ? MENSAJE_CORTE_REPETIBLE : "No se pudo actualizar. Probá de nuevo.");
      return;
    }

    setConfirmando(false);
    router.refresh();
  }

  const titulo = activo ? `¿Dar de baja a ${nombre}?` : `¿Reactivar a ${nombre}?`;

  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        onClick={() => {
          setError(null);
          setConfirmando(true);
        }}
        className={`min-h-12 w-full rounded-xl border bg-surface px-4 text-[16px] font-semibold ${
          activo ? "border-accent text-accent" : "border-[#d0cec8] text-text"
        }`}
      >
        {activo ? "Dar de baja" : "Reactivar"}
      </button>

      <BottomSheet open={confirmando} onClose={() => setConfirmando(false)} bloqueada={saving} ariaLabel={titulo} variant={activo ? "accent" : "mark"}>
        <h2 className="font-display text-[24px] leading-[1.25] text-text">{titulo}</h2>
        <p className="mt-2 text-[16px] text-text-muted">
          {activo
            ? "Deja de aparecer para elegirlo en ventas nuevas. Sus ventas quedan guardadas y lo podés reactivar cuando quieras."
            : "Vuelve a aparecer para elegirlo en ventas nuevas."}
        </p>

        {error && (
          <p role="alert" className="mt-3 text-[16px] text-accent">
            {error}
          </p>
        )}

        <div className="mt-5 flex gap-2">
          <BotonAccion
            cargando={saving}
            textoCargando="Guardando…"
            onClick={() => void handleToggle()}
            className={`min-h-12 flex-[1.6] rounded-xl px-4 text-[16px] font-semibold text-primary-foreground disabled:opacity-45 ${
              activo ? "bg-accent" : "bg-primary hover:bg-primary-hover"
            }`}
          >
            {activo ? "Sí, dar de baja" : "Sí, reactivar"}
          </BotonAccion>
          <button
            type="button"
            onClick={() => !saving && setConfirmando(false)}
            disabled={saving}
            className={`${BOTON_SECUNDARIO} flex-1 px-4`}
          >
            Volver
          </button>
        </div>
      </BottomSheet>
    </div>
  );
}
