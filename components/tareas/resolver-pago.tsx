"use client";

import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { BotonAccion } from "@/components/boton-accion";
import { useAccionRapida } from "@/components/tareas/use-accion-rapida";
import { MENSAJE_NO_SABEMOS_RECARGA } from "@/lib/dominio/corte";
import { MENSAJE_PAGO_YA_RESUELTO } from "@/lib/dominio/pagos-revendedor";
import { createClient } from "@/lib/supabase/client";

const ERRORES: Record<string, string> = {
  NO_AUTORIZADO: "No se pudo resolver este pago. Probá de nuevo en un rato.",
  PAGO_NO_ENCONTRADO: "No encontramos este pago.",
  PAGO_YA_RESUELTO: MENSAJE_PAGO_YA_RESUELTO,
  REVENDEDOR_INVALIDO: "Esta revendedora ya no está activa.",
  MEDIO_INVALIDO: "Ese medio de pago no corresponde para este destino.",
  MOTIVO_REQUERIDO: "Contale por qué lo rechazás.",
};

/**
 * Botones Confirmar / Rechazar de `/tareas/pagos/[id]` —
 * `confirmar_pago_revendedor` / `rechazar_pago_revendedor`
 * (0040_revendedores_pagos_precios.sql). Rechazar pide motivo (la
 * revendedora lo ve en `/mi`).
 */
export function ResolverPago({
  pagoId,
  explicacion,
  aviso,
}: {
  pagoId: string;
  explicacion: string;
  /** Si el pago se lo dieron a otra persona: la plata queda en sus manos al confirmar. */
  aviso?: string | null;
}) {
  const router = useRouter();
  const [rechazando, setRechazando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const { guardando: saving, error, setError, ejecutar } = useAccionRapida();

  function volverATareas() {
    router.push("/tareas");
    router.refresh();
  }

  async function handleConfirmar() {
    const supabase = createClient();
    await ejecutar(async () => supabase.rpc("confirmar_pago_revendedor", { p_pago_id: pagoId }), {
      erroresPorCodigo: ERRORES,
      mensajeErrorGenerico: "No se pudo guardar. Probá de nuevo.",
      mensajeSinRespuesta: MENSAJE_NO_SABEMOS_RECARGA,
      onExito: volverATareas,
    });
  }

  async function handleRechazar() {
    if (motivo.trim() === "") {
      setError("Contale por qué lo rechazás.");
      return;
    }
    const supabase = createClient();
    await ejecutar(
      async () => supabase.rpc("rechazar_pago_revendedor", { p_pago_id: pagoId, p_motivo: motivo.trim() }),
      {
        erroresPorCodigo: ERRORES,
        mensajeErrorGenerico: "No se pudo guardar. Probá de nuevo.",
        mensajeSinRespuesta: MENSAJE_NO_SABEMOS_RECARGA,
        onExito: volverATareas,
      },
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {aviso && (
        <p role="note" className="text-[16px] font-semibold text-text">
          {aviso}
        </p>
      )}
      <p className="text-[16px] text-text-muted">{explicacion}</p>

      {rechazando && (
        <div>
          <label htmlFor="motivo" className="block text-[15px] font-semibold text-text">
            ¿Por qué lo rechazás?
          </label>
          <textarea
            id="motivo"
            value={motivo}
            onChange={(event) => setMotivo(event.target.value)}
            rows={2}
            placeholder="Ej.: no me llegó la transferencia"
            className="mt-1.5 min-h-24 w-full border border-[#d0cec8] bg-surface px-3 py-3 text-[16px] text-text focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 rounded-xl"
          />
        </div>
      )}

      {error && (
        <p role="alert" className="text-[16px] text-accent">
          {error}
        </p>
      )}

      {rechazando ? (
        <div className="flex flex-col gap-2 sm:flex-row">
          <BotonAccion
            cargando={saving}
            textoCargando="Guardando…"
            type="button"
            onClick={handleRechazar}
            className="flex min-h-[52px] flex-[1.6] items-center justify-center bg-accent px-4 text-[16px] font-medium text-primary-foreground disabled:opacity-45"
          >
            Rechazar pago
          </BotonAccion>
          <button
            type="button"
            onClick={() => {
              setRechazando(false);
              setError(null);
            }}
            disabled={saving}
            className={`${BOTON_SECUNDARIO} flex flex-1 px-4`}
          >
            Cancelar
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row">
          <BotonAccion
            cargando={saving}
            textoCargando="Guardando…"
            type="button"
            onClick={handleConfirmar}
            className={`${BOTON_PRIMARIO} flex flex-[1.6] px-4`}
          >
            Confirmar que lo recibí
          </BotonAccion>
          <button
            type="button"
            onClick={() => setRechazando(true)}
            disabled={saving}
            className="flex min-h-[52px] flex-1 items-center justify-center border border-accent px-4 text-[16px] font-medium text-accent disabled:opacity-45 rounded-xl"
          >
            Rechazar
          </button>
        </div>
      )}
    </div>
  );
}
