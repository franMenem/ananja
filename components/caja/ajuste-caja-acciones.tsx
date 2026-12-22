"use client";

import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { BotonAccion } from "@/components/boton-accion";
import { BottomSheet } from "@/components/bottom-sheet";
import { MEDIO_PAGO_LABELS, mensajeEliminarAjuste, type MedioPago } from "@/lib/dominio/caja";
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
  const [sheet, setSheet] = useState<"editar" | "eliminar" | null>(null);
  const [fechaInput, setFechaInput] = useState(fecha);
  const [notaInput, setNotaInput] = useState(nota);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function abrirEditar() {
    setFechaInput(fecha);
    setNotaInput(nota);
    setError(null);
    setSheet("editar");
  }

  function abrirEliminar() {
    setError(null);
    setSheet("eliminar");
  }

  function cerrar() {
    if (saving) return;
    setSheet(null);
    setError(null);
  }

  async function handleGuardar(event: React.FormEvent) {
    event.preventDefault();
    if (!notaInput.trim()) {
      setError("La nota es obligatoria: contá por qué cambiás el ajuste.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const supabase = createClient();
      const { error: rpcError } = await supabase.rpc("editar_ajuste_caja", {
        p_ajuste_id: ajusteId,
        p_fecha: fechaInput,
        p_nota: notaInput.trim(),
      });

      if (rpcError) {
        setError(traducirErrorRpc(rpcError.message, ERRORES_EDITAR, "No se pudo guardar. Probá de nuevo."));
        setSaving(false);
        return;
      }

      setSaving(false);
      setSheet(null);
      router.refresh();
    } catch {
      setSaving(false);
      setError("No se pudo conectar. Verificá tu conexión e intentá de nuevo.");
    }
  }

  async function handleEliminar() {
    setSaving(true);
    setError(null);
    try {
      const supabase = createClient();
      const { error: rpcError } = await supabase.rpc("eliminar_ajuste_caja", {
        p_ajuste_id: ajusteId,
      });

      if (rpcError) {
        setError(traducirErrorRpc(rpcError.message, ERRORES_ELIMINAR, "No se pudo eliminar. Probá de nuevo."));
        setSaving(false);
        return;
      }

      setSaving(false);
      setSheet(null);
      router.refresh();
    } catch {
      setSaving(false);
      setError("No se pudo conectar. Verificá tu conexión e intentá de nuevo.");
    }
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
          onClick={abrirEliminar}
          className="inline-flex min-h-11 min-w-11 items-center justify-center text-[14px] text-text-muted hover:text-accent"
        >
          Eliminar
        </button>
      </div>

      <BottomSheet open={sheet === "editar"} onClose={cerrar} bloqueada={saving} ariaLabel="Editar ajuste" variant="mark">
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

      <BottomSheet open={sheet === "eliminar"} onClose={cerrar} bloqueada={saving} ariaLabel="Eliminar ajuste" variant="accent">
        <span className="text-[14px] font-medium text-accent">
          Eliminar ajuste
        </span>
        <p className="mt-3 text-[16px] text-text">
          {mensajeEliminarAjuste(medioPago, montoCentavos)}
        </p>
        {nota && <p className="mt-2 text-[16px] text-text-muted">{nota}</p>}
        {error && (
          <p role="alert" className="mt-2 text-[14px] text-accent">
            {error}
          </p>
        )}
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={cerrar}
            disabled={saving}
            className="min-h-11 flex-1 border border-primary px-4 text-[16px] font-medium text-primary disabled:opacity-45 rounded-xl"
          >
            Cancelar
          </button>
          <BotonAccion
            cargando={saving}
            textoCargando="Eliminando…"
            type="button"
            onClick={() => void handleEliminar()}
            className="min-h-11 flex-1 bg-accent px-4 text-[16px] font-medium text-primary-foreground disabled:opacity-45"
          >
            Eliminar
          </BotonAccion>
        </div>
      </BottomSheet>
    </>
  );
}
