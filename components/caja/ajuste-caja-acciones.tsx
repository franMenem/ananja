"use client";

import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { BotonAccion } from "@/components/boton-accion";
import { BottomSheet } from "@/components/bottom-sheet";
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { useConfirmacion } from "@/components/ui/use-confirmacion";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { useEnvio } from "@/components/ui/use-envio";
import { conLimite } from "@/lib/con-limite";
import { MEDIO_PAGO_LABELS, mensajeEliminarAjuste, type MedioPago } from "@/lib/dominio/caja";
import { esCorte, lanzarSiEsCorte } from "@/lib/dominio/corte";
import { traducirErrorRpc } from "@/lib/dominio/errores-rpc";
import { formatCentavos } from "@/lib/money";
import { createClient } from "@/lib/supabase/client";

type AjusteCajaAccionesProps = {
  ajusteId: string;
  medioPago: MedioPago;
  montoCentavos: number;
  nota: string;
  fecha: string;
  className?: string;
};

const ERRORES_EDITAR: Record<string, string> = {
  NOTA_REQUERIDA: "La nota es obligatoria: contá por qué cambiás el ajuste.",
  AJUSTE_INVALIDO: "Este ajuste ya no existe.",
  NO_AUTORIZADO: "No tenés permiso para esto.",
};

const ERRORES_ELIMINAR: Record<string, string> = {
  AJUSTE_INVALIDO: "Este ajuste ya no existe.",
  NO_AUTORIZADO: "No tenés permiso para esto.",
};

/**
 * "Editar"/"Eliminar" para una fila de `ajustes_caja` — mismo patrón de
 * botón + `BottomSheet` de confirmación que `PagoDeudaDeleteButton`
 * (`components/deudas/pago-deuda-delete-button.tsx`).
 *
 * `supabase/migrations/0034_editar_ajuste_caja.sql` habilita editar SOLO
 * fecha/nota (nunca monto ni medio de pago, para que el saldo no se pueda
 * reescribir en silencio) y eliminar la fila entera (única vía para
 * corregir un monto/medio mal cargado). Ambas RPCs son admin-only —
 * `AJUSTE_INVALIDO`/`NOTA_REQUERIDA`/`NO_AUTORIZADO` se traducen acá a
 * mensajes en español.
 *
 * Componente cliente autocontenido (un Server Component no
 * puede pasarle funciones como props a un Client Component) — recibe solo
 * datos serializables del ajuste y arma sus propios sheets/estado.
 */
export function AjusteCajaAcciones({
  ajusteId,
  medioPago,
  montoCentavos,
  nota,
  fecha,
  className,
}: AjusteCajaAccionesProps) {
  const router = useRouter();
  const [editando, setEditando] = useState(false);
  const eliminacion = useConfirmacion();
  const [fechaInput, setFechaInput] = useState(fecha);
  const [notaInput, setNotaInput] = useState(nota);
  const envio = useEnvio();
  const saving = envio.ocupado;
  const recordarFoco = useDevolverFoco(saving);
  const [error, setError] = useState<string | null>(null);

  function abrirEditar() {
    setFechaInput(fecha);
    setNotaInput(nota);
    setError(null);
    setEditando(true);
  }

  function cerrar() {
    if (saving) return;
    setEditando(false);
    setError(null);
  }

  async function handleGuardar(event: React.FormEvent) {
    event.preventDefault();
    if (!notaInput.trim()) {
      setError("La nota es obligatoria: contá por qué cambiás el ajuste.");
      return;
    }
    if (!envio.empezar()) return;
    recordarFoco();
    setError(null);

    const { error: rpcError } = await conLimite(
      createClient().rpc("editar_ajuste_caja", {
        p_ajuste_id: ajusteId,
        p_fecha: fechaInput,
        p_nota: notaInput.trim(),
      }),
    );
    envio.liberar();

    if (rpcError) {
      setError(
        esCorte(rpcError)
          ? "Se cortó la conexión y no sabemos si quedó guardado. Podés guardar de nuevo: no se duplica."
          : traducirErrorRpc(rpcError.message, ERRORES_EDITAR, "No se pudo guardar. Probá de nuevo."),
      );
      return;
    }

    setEditando(false);
    router.refresh();
  }

  async function eliminar(): Promise<string | null> {
    const { error: rpcError } = await createClient().rpc("eliminar_ajuste_caja", { p_ajuste_id: ajusteId });
    lanzarSiEsCorte(rpcError);
    return rpcError
      ? traducirErrorRpc(rpcError.message, ERRORES_ELIMINAR, "No se pudo eliminar. Probá de nuevo.")
      : null;
  }

  return (
    <>
      <div className={className ?? "flex gap-3"}>
        <button
          type="button"
          onClick={abrirEditar}
          className="inline-flex min-h-11 min-w-11 items-center justify-center text-[14px] text-text-muted hover:text-primary"
        >
          Editar
        </button>
        <button
          type="button"
          onClick={eliminacion.abrir}
          className="inline-flex min-h-11 min-w-11 items-center justify-center text-[14px] text-text-muted hover:text-accent"
        >
          Eliminar
        </button>
      </div>

      <BottomSheet open={editando} onClose={cerrar} bloqueada={saving} ariaLabel="Editar ajuste" variant="mark">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-[26px] text-text">Editar ajuste</h2>
          <button
            type="button"
            onClick={cerrar}
            disabled={saving}
            className="text-[14px] text-text-muted"
          >
            Cerrar
          </button>
        </div>
        <p className="mt-2 text-[16px] text-text-muted">
          {formatCentavos(Math.abs(montoCentavos))} en {MEDIO_PAGO_LABELS[medioPago]} — el
          monto y el medio no se pueden cambiar acá; si están mal, eliminá este
          ajuste y cargá uno nuevo.
        </p>

        <form onSubmit={handleGuardar} className="mt-5 flex flex-col gap-5">
          <CamposBloqueables bloqueado={saving}>
          <div>
            <label
              htmlFor="ajuste-editar-fecha"
              className="block text-[15px] font-semibold text-text"
            >
              Fecha
            </label>
            <input
              id="ajuste-editar-fecha"
              type="date"
              required
              value={fechaInput}
              onChange={(event) => setFechaInput(event.target.value)}
              className="mt-1.5 min-h-12 w-full border border-[#d0cec8] bg-surface px-3.5 text-[16px] text-text tabular-nums focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 rounded-xl"
            />
          </div>

          <div>
            <label
              htmlFor="ajuste-editar-nota"
              className="block text-[15px] font-semibold text-text"
            >
              Nota (obligatoria)
            </label>
            <textarea
              id="ajuste-editar-nota"
              required
              value={notaInput}
              onChange={(event) => setNotaInput(event.target.value)}
              rows={2}
              className="mt-1.5 min-h-24 w-full border border-[#d0cec8] bg-surface px-3 py-3 text-[16px] text-text focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 rounded-xl"
            />
          </div>

          </CamposBloqueables>

          {error && (
            <p role="alert" className="text-[16px] text-accent">
              {error}
            </p>
          )}

          <div className="flex gap-2">
            <BotonAccion
              cargando={saving}
              textoCargando="Guardando…"
              type="submit"
              className={`${BOTON_PRIMARIO} flex-[1.6] px-4`}
            >
              Guardar cambios
            </BotonAccion>
            <button
              type="button"
              onClick={cerrar}
              disabled={saving}
              className={`${BOTON_SECUNDARIO} flex-1 px-4`}
            >
              Cancelar
            </button>
          </div>
        </form>
      </BottomSheet>

      <BottomSheet
        open={eliminacion.abierta}
        onClose={eliminacion.cancelar}
        bloqueada={eliminacion.ocupada}
        ariaLabel="Eliminar ajuste"
        variant="accent"
      >
        <span className="text-[14px] font-medium text-accent">
          Eliminar ajuste
        </span>
        <p className="mt-3 text-[16px] text-text">
          {mensajeEliminarAjuste(medioPago, montoCentavos)}
        </p>
        {nota && <p className="mt-2 text-[16px] text-text-muted">{nota}</p>}
        {eliminacion.error && (
          <p role="alert" className="mt-2 text-[14px] text-accent">
            {eliminacion.error}
          </p>
        )}
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={eliminacion.cancelar}
            disabled={eliminacion.ocupada}
            className="min-h-11 flex-1 border border-primary px-4 text-[16px] font-medium text-primary disabled:opacity-45 rounded-xl"
          >
            Cancelar
          </button>
          <BotonAccion
            cargando={eliminacion.ocupada}
            textoCargando="Eliminando…"
            type="button"
            onClick={() => void eliminacion.confirmar(eliminar, { alExito: () => router.refresh() })}
            className="min-h-11 flex-1 bg-accent px-4 text-[16px] font-medium text-primary-foreground disabled:opacity-45"
          >
            Eliminar
          </BotonAccion>
        </div>
      </BottomSheet>
    </>
  );
}
