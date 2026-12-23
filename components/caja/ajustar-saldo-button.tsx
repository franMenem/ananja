"use client";

import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { BotonAccion } from "@/components/boton-accion";
import { MontoInput } from "@/components/monto-input";
import { BottomSheet } from "@/components/bottom-sheet";
import { MEDIO_PAGO_LABELS, MEDIOS_CAJA, type MedioPago } from "@/lib/dominio/caja";
import { traducirErrorRpc } from "@/lib/dominio/errores-rpc";
import { hoyISO } from "@/lib/fechas";
import { createClient } from "@/lib/supabase/client";
import { parseMontoInput, mismoMonto } from "@/lib/money";
import { useVendedorActual } from "@/lib/vendedor-actual";
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { useClaveGuardado } from "@/components/ui/use-clave-guardado";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { useEnvio } from "@/components/ui/use-envio";
import { EN_PLATA } from "@/lib/dominio/corte";
import { guardarUnaVez, type ArgsUnaVez } from "@/lib/guardar-una-vez";
import { CLASE_CAJA_MONTO, CLASE_INPUT_MONTO_GRANDE } from "@/components/ui/campo";

type Signo = "suma" | "resta";

const ERRORES: Record<string, string> = {
  NOTA_REQUERIDA: "La nota es obligatoria: contá por qué ajustás el saldo.",
  MONTO_INVALIDO: "Ingresá un monto válido, distinto de cero.",
  VENDEDOR_NO_REGISTRADO: "Tu usuario no está vinculado a un vendedor. Pedile al dueño que te dé de alta.",
};

type AjustarSaldoButtonProps = {
  /** Preselecciona la caja destino (ej. al abrir desde /plata/cuenta/[medio]). */
  medioInicial?: MedioPago;
  className?: string;
  /** Texto del botón disparador. Default: "Ajustar saldo". */
  label?: string;
};

/**
 * Botón + modal para registrar un ajuste de caja (T026). Inserta vía RPC
 * `crear_ajuste_caja` (única vía permitida — ver contracts/database.md):
 * el monto se arma con signo a partir de un toggle sumar/restar + un monto
 * siempre positivo, para que el usuario nunca tenga que escribir "-".
 *
 * `fecha` (default hoy, editable — `supabase/migrations/0033_fecha_ajuste_caja.sql`):
 * antes el ajuste quedaba fechado siempre a `created_at` (hoy), sin forma
 * de cargar, por ejemplo, el saldo inicial real del negocio en la fecha en
 * que arrancó en vez de en la fecha en que se lo termina cargando al
 * sistema.
 *
 * `supabase/migrations/0034_editar_ajuste_caja.sql` habilitó editar
 * (solo fecha/nota) y eliminar un ajuste ya cargado — ver
 * `components/caja/ajuste-caja-acciones.tsx`, que ofrece esas acciones
 * desde cada fila del historial en `/plata` y `/plata/cuenta/[medio]`.
 * Este componente sigue siendo solo para el ALTA.
 */
export function AjustarSaldoButton({
  medioInicial,
  className,
  label = "Ajustar saldo",
}: AjustarSaldoButtonProps) {
  const router = useRouter();
  const { vendedor, loading: vendedorLoading } = useVendedorActual();

  const [open, setOpen] = useState(false);
  const [medioPago, setMedioPago] = useState<MedioPago>(
    medioInicial ?? "efectivo",
  );
  const [signo, setSigno] = useState<Signo>("suma");
  const [montoInput, setMontoInput] = useState("");
  const [fecha, setFecha] = useState(hoyISO());
  const [nota, setNota] = useState("");
  const envio = useEnvio();
  const c = useClaveGuardado<ArgsUnaVez<"crear_ajuste_caja">>({ aLaVista: open });
  const saving = envio.ocupado;
  const recordarFoco = useDevolverFoco(saving);
  const [error, setError] = useState<string | null>(null);

  function resetForm() {
    setMedioPago(medioInicial ?? "efectivo");
    setSigno("suma");
    setMontoInput("");
    setFecha(hoyISO());
    setNota("");
    setError(null);
  }

  /** Con un corte sin resolver, cerrar y reabrir conserva lo escrito. */
  function handleClose() {
    if (saving) return;
    setOpen(false);
    if (c.cerrar()) resetForm();
    else setError(null);
  }

  /** Valida y arma lo que se manda; `null` si hay un error (ya a la vista). */
  function armar(): ArgsUnaVez<"crear_ajuste_caja"> | null {
    const montoAbs = parseMontoInput(montoInput);
    if (montoAbs === null || montoAbs <= 0) {
      setError("Ingresá un monto válido, mayor a cero.");
      return null;
    }
    if (!nota.trim()) {
      setError("La nota es obligatoria: contá por qué ajustás el saldo.");
      return null;
    }
    return {
      p_medio_pago: medioPago,
      p_monto_centavos: signo === "resta" ? -montoAbs : montoAbs,
      p_nota: nota.trim(),
      p_fecha: fecha,
    };
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const args = c.envioAReintentar() ?? armar();
    if (!args || !envio.empezar()) return;
    recordarFoco();

    const { error: rpcError } = await guardarUnaVez(createClient(), c.clave(), "crear_ajuste_caja", args);
    const que = c.recibir(rpcError, args, EN_PLATA);
    envio.liberar();
    if (que === "exito") {
      setOpen(false);
      resetForm();
      router.refresh();
    } else if (que === "error") {
      setError(traducirErrorRpc(rpcError!.message, ERRORES, "No se pudo guardar el ajuste. Probá de nuevo."));
    }
  }

  /** Cambia un campo: tras un corte, el botón vuelve a decir "Guardar". */
  function tocar<T>(poner: (valor: T) => void) {
    return (valor: T) => {
      poner(valor);
      c.editar();
    };
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          className ??
          "flex min-h-11 items-center justify-center border border-primary px-4 text-base font-semibold text-primary"
        }
      >
        {label}
      </button>

      <BottomSheet open={open} onClose={handleClose} bloqueada={saving} ariaLabel="Ajustar saldo" variant="mark">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-[26px] text-text">
            Ajustar saldo
          </h2>
          <button
            type="button"
            onClick={handleClose}
            disabled={saving}
            className="text-[14px] text-text-muted"
          >
            Cerrar
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-5">
          <CamposBloqueables bloqueado={saving}>
          <div>
            <span className="text-[14px] text-text-muted">
              Medio
            </span>
            <div className="mt-1.5 flex gap-px overflow-hidden rounded-xl border border-border bg-border">
              {MEDIOS_CAJA.map((medio) => {
                const selected = medioPago === medio;
                return (
                  <button
                    key={medio}
                    type="button"
                    onClick={() => tocar(setMedioPago)(medio)}
                    aria-pressed={selected}
                    className={`min-h-11 flex-1 px-2 text-[14px] font-medium transition-colors ${
                      selected
                        ? "bg-primary text-primary-foreground"
                        : "bg-surface-raised text-text"
                    }`}
                  >
                    {MEDIO_PAGO_LABELS[medio]}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span className="text-[14px] text-text-muted">
              Tipo de ajuste
            </span>
            <div className="mt-1.5 flex gap-px overflow-hidden rounded-xl border border-border bg-border">
              <button
                type="button"
                onClick={() => tocar(setSigno)("suma")}
                aria-pressed={signo === "suma"}
                className={`min-h-11 flex-1 px-3 text-[16px] font-semibold transition-colors ${
                  signo === "suma"
                    ? "bg-primary text-primary-foreground"
                    : "bg-surface-raised text-text"
                }`}
              >
                + Sumar
              </button>
              <button
                type="button"
                onClick={() => tocar(setSigno)("resta")}
                aria-pressed={signo === "resta"}
                className={`min-h-11 flex-1 px-3 text-[16px] font-semibold transition-colors ${
                  signo === "resta"
                    ? "bg-surface-raised text-accent"
                    : "bg-surface-raised text-text"
                }`}
              >
                − Restar
              </button>
            </div>
          </div>

          <MontoInput
            id="ajuste-monto"
            label="Monto"
            value={montoInput}
            onChange={(texto) => {
              setMontoInput(texto);
              if (!mismoMonto(montoInput, texto)) c.editar();
            }}
            required
            placeholder="$ 0,00"
            simbolo={null}
            cajaClassName={CLASE_CAJA_MONTO}
            inputClassName={CLASE_INPUT_MONTO_GRANDE}
          />

          <div>
            <label
              htmlFor="ajuste-fecha"
              className="block text-[15px] font-semibold text-text"
            >
              Fecha
            </label>
            <input
              id="ajuste-fecha"
              type="date"
              required
              value={fecha}
              onChange={(event) => tocar(setFecha)(event.target.value)}
              className="mt-1.5 min-h-12 w-full border border-[#d0cec8] bg-surface px-3.5 text-[16px] text-text tabular-nums focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 rounded-xl"
            />
          </div>

          <div>
            <label
              htmlFor="ajuste-nota"
              className="block text-[15px] font-semibold text-text"
            >
              Nota (obligatoria)
            </label>
            <textarea
              id="ajuste-nota"
              required
              value={nota}
              onChange={(event) => tocar(setNota)(event.target.value)}
              rows={2}
              placeholder="Ej. conteo inicial demo"
              className="mt-1.5 min-h-24 w-full border border-[#d0cec8] bg-surface px-3 py-3 text-[16px] text-text focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 rounded-xl"
            />
          </div>

          </CamposBloqueables>

          {!vendedorLoading && vendedor && (
            <p className="text-[14px] text-text-muted">
              Registrando como{" "}
              <span className="font-medium">{vendedor.nombre}</span>
            </p>
          )}
          {!vendedorLoading && !vendedor && (
            <p role="alert" className="text-[14px] text-accent">
              Tu usuario no está vinculado a un vendedor. Pedile al dueño
              que te dé de alta desde el dashboard de Supabase.
            </p>
          )}

          <ErrorDeGuardado
            error={error ? { mensaje: error } : null}
            guardado={c}
            ocupado={saving}
            onCargarOtro={() => {
              c.cargarOtro(resetForm);
              setError(null);
            }}
          />

          <div className="flex gap-2">
            <BotonAccion
              cargando={saving}
              textoCargando="Guardando…"
              type="submit"
              className={`${BOTON_PRIMARIO} flex-[1.6] px-4`}
            >
              {c.reintentar ? "Reintentar" : "Guardar ajuste"}
            </BotonAccion>
            <button
              type="button"
              onClick={handleClose}
              disabled={saving}
              className={`${BOTON_SECUNDARIO} flex-1 px-4`}
            >
              Cancelar
            </button>
          </div>

          <p className="text-center text-[14px] text-text-muted">
            Después de guardarlo podés editar la fecha/nota o eliminarlo
            desde el historial de la cuenta.
          </p>
        </form>
      </BottomSheet>
    </>
  );
}
