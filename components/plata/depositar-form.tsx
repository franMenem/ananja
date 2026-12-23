"use client";

import { BOTON_SECUNDARIO } from "@/components/ui/boton";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { BotonAccion } from "@/components/boton-accion";
import { AccionesForm } from "@/components/ui/acciones-form";
import { BOTON_PRIMARIO } from "@/components/ui/boton";
import { AreaTexto, Campo, Entrada, Selector } from "@/components/ui/campo";
import { MasDatos, SeccionForm } from "@/components/ui/seccion-form";
import { MontoInput } from "@/components/monto-input";
import { BottomSheet } from "@/components/bottom-sheet";
import { MedioPagoChips } from "@/components/medio-pago-chips";
import { SetFormHeader } from "@/components/page-header-context";
import { type MedioPago } from "@/lib/dominio/caja";
import { traducirErrorRpc } from "@/lib/dominio/errores-rpc";
import { hoyISO } from "@/lib/fechas";
import { formatCentavos, formatMontoDisplay, parseMontoInput, mismoMonto } from "@/lib/money";
import { createClient } from "@/lib/supabase/client";
import { MEDIOS_DESTINO_TRANSFERENCIA } from "@/lib/dominio/transferencias";
import { CLASE_CAJA_MONTO, CLASE_ETIQUETA, CLASE_INPUT_MONTO_GRANDE } from "@/components/ui/campo";
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { useClaveGuardado } from "@/components/ui/use-clave-guardado";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { EN_PLATA } from "@/lib/dominio/corte";
import { guardarUnaVez, type ArgsUnaVez } from "@/lib/guardar-una-vez";
import { useGuardadoConAviso } from "@/components/ui/use-guardado-con-aviso";

type Persona = { id: string; nombre: string };

type DepositarFormProps = {
  personas: Persona[];
  /** Cuánto tiene cada persona en mano ahora mismo
   * (`v_plata_en_manos.total_centavos`) — se usa para precargar el monto
   * cada vez que se cambia de persona en el selector. */
  montosPorPersona: Record<string, number>;
  tenedorInicial: string | null;
};

const ERRORES: Record<string, string> = {
  NO_AUTORIZADO: "No tenés permiso para esto.",
  TENEDOR_INVALIDO: "Esa persona no es un admin ni un coordinador activo.",
  MEDIO_INVALIDO: "Elegí Mercado Pago o Banco.",
  MONTO_INVALIDO: "Revisá el monto.",
};

/** Todo lo que manda un depósito: el aviso y "Reintentar" lo guardan entero. */
type Intento = ArgsUnaVez<"registrar_deposito_cuenta">;

/**
 * Formulario "Pasar a la cuenta" (`/plata/depositar`) — RPC
 * `registrar_deposito_cuenta` (`supabase/migrations/0037_plata_en_manos.sql`):
 * una persona (normalmente el propio admin, pero cualquier admin puede
 * cargar el depósito de otro) deposita lo que tiene en mano en la Cuenta
 * Ananja real (Mercado Pago o Banco — nunca "Efectivo": `medio_pago <>
 * 'efectivo'` es un CHECK de `depositos_cuenta`). `SALDO_INSUFICIENTE` no
 * es un error terminal: se resuelve con un `BottomSheet` "Guardar igual"
 * (reintenta con `p_permitir_negativo: true`), mismo patrón que
 * `TransferirForm`/`ComprobanteForm`.
 */
export function DepositarForm({
  personas,
  montosPorPersona,
  tenedorInicial,
}: DepositarFormProps) {
  const router = useRouter();

  const [tenedorId, setTenedorId] = useState<string | null>(
    tenedorInicial ?? personas[0]?.id ?? null,
  );
  const [medioPago, setMedioPago] = useState<MedioPago | null>(null);
  const [montoInput, setMontoInput] = useState(() => {
    const inicial = tenedorInicial ? montosPorPersona[tenedorInicial] : undefined;
    // Nunca se precarga un monto <= 0: en 0 no hay nada que depositar, y
    // uno negativo (`v_plata_en_manos.total_centavos < 0`, ver
    // `app/(app)/plata/page.tsx`) es un dato roto que un admin no debería
    // depositar "tal cual" — se deja el campo vacío para que lo complete
    // a mano si igual quiere registrar algo.
    return inicial && inicial > 0 ? formatMontoDisplay(inicial) : "";
  });
  const [fecha, setFecha] = useState(hoyISO());
  const [nota, setNota] = useState("");
  // Aviso "saldo insuficiente" → "Guardar igual" (ver `use-guardado-con-aviso.ts`).
  const guardado = useGuardadoConAviso<{ disponibleCentavos: number | null; intento: Intento }>();
  const c = useClaveGuardado<Intento>();
  const saving = guardado.ocupado;
  const recordarFoco = useDevolverFoco(saving);
  // La hoja sigue abierta mientras corre "Guardar igual": el loader se ve en
  // el botón que se tocó.
  const saldoInsuficiente = guardado.avisoVisible;

  function handlePersonaChange(id: string) {
    setTenedorId(id);
    const disponible = montosPorPersona[id];
    // Mismo criterio que el estado inicial: nunca precargar <= 0.
    setMontoInput(disponible && disponible > 0 ? formatMontoDisplay(disponible) : "");
    c.editar();
  }

  async function enviar(intento: Intento) {
    if (!guardado.empezar()) return;
    recordarFoco();

    const { error: rpcError } = await guardarUnaVez(createClient(), c.clave(), "registrar_deposito_cuenta", intento);
    const que = c.recibir(rpcError, intento, EN_PLATA);

    if (que === "exito") {
      guardado.completar();
      router.push("/plata");
      router.refresh();
      return;
    }
    if (que !== "error") {
      // El mensaje, "Reintentar" y "Cargar otro" los pone `c`.
      guardado.liberar();
      return;
    }
    if (rpcError!.message === "SALDO_INSUFICIENTE") {
      let disponibleCentavos: number | null = null;
      try {
        const detalle = JSON.parse(rpcError!.details || "{}") as { disponible?: number };
        if (typeof detalle.disponible === "number") disponibleCentavos = detalle.disponible;
      } catch {
        // sin detalle parseable, el aviso sale sin números
      }
      guardado.avisar({ disponibleCentavos, intento });
      return;
    }
    guardado.fallar(traducirErrorRpc(rpcError!.message, ERRORES, "No se pudo guardar el depósito. Probá de nuevo."));
  }

  /** Valida y arma lo que se manda; `null` si hay un error (ya a la vista). */
  function armar(): Intento | null {
    const montoCentavos = parseMontoInput(montoInput);
    const invalido = !tenedorId
      ? "Elegí de quién es la plata."
      : !medioPago
        ? "Elegí Mercado Pago o Banco."
        : montoCentavos === null || montoCentavos <= 0
          ? "Revisá el monto."
          : null;
    if (invalido) {
      guardado.fallar(invalido);
      return null;
    }
    return {
      p_tenedor_id: tenedorId!,
      p_medio_pago: medioPago!,
      p_monto_centavos: montoCentavos!,
      p_fecha: fecha,
      p_nota: nota.trim() || undefined,
      p_permitir_negativo: false,
    };
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    guardado.limpiarError();
    // Reintentar no vuelve a validar: manda lo mismo que se cortó.
    const intento = c.envioAReintentar() ?? armar();
    if (intento) await enviar(intento);
  }

  /** "Guardar igual": manda lo que se avisó, sin releer el formulario. */
  async function handleGuardarIgual() {
    const intento = guardado.avisoVisible?.intento;
    if (intento) await enviar({ ...intento, p_permitir_negativo: true });
  }

  function vaciarCampos() {
    const id = tenedorInicial ?? personas[0]?.id ?? null;
    setTenedorId(id);
    const disponible = id ? montosPorPersona[id] : undefined;
    setMontoInput(disponible && disponible > 0 ? formatMontoDisplay(disponible) : "");
    setMedioPago(null);
    setFecha(hoyISO());
    setNota("");
  }

  return (
    <>
      <SetFormHeader title="Pasar a la cuenta" backHref="/plata" backLabel="Volver a Plata" />

      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <CamposBloqueables bloqueado={saving}>
          <SeccionForm titulo="¿De quién es la plata y cuánto es?">
            <Campo id="deposito-persona" etiqueta="Quién tenía la plata">
              <Selector value={tenedorId ?? ""} onChange={(event) => handlePersonaChange(event.target.value)}>
                {personas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                    {montosPorPersona[p.id] > 0 ? ` · ${formatCentavos(montosPorPersona[p.id])} en mano` : ""}
                  </option>
                ))}
              </Selector>
            </Campo>

            <MontoInput
              id="deposito-monto"
              label="Monto"
              value={montoInput}
              onChange={(valor) => {
                setMontoInput(valor);
                if (!mismoMonto(montoInput, valor)) c.editar();
              }}
              required
              placeholder="$ 0,00"
              simbolo={null}
              cajaClassName={CLASE_CAJA_MONTO}
              inputClassName={CLASE_INPUT_MONTO_GRANDE}
            />

            <div>
              <span className={CLASE_ETIQUETA}>¿A qué cuenta llegó?</span>
              <MedioPagoChips
                value={medioPago}
                onChange={(medio) => {
                  setMedioPago(medio);
                  c.editar();
                }}
                opciones={MEDIOS_DESTINO_TRANSFERENCIA}
                ocultarRotulo
                className="mt-1.5"
              />
            </div>
          </SeccionForm>

          <MasDatos abierto={nota.trim() !== "" || (fecha !== "" && fecha !== hoyISO())}>
            <Campo id="deposito-fecha" etiqueta="Fecha">
              <Entrada
                type="date"
                required
                value={fecha}
                onChange={(event) => {
                  setFecha(event.target.value);
                  c.editar();
                }}
                className="tabular-nums"
              />
            </Campo>
            <Campo id="deposito-nota" etiqueta="Nota" opcional>
              <AreaTexto value={nota} onChange={(event) => {
                  setNota(event.target.value);
                  c.editar();
                }} rows={2} />
            </Campo>
          </MasDatos>
        </CamposBloqueables>

        <ErrorDeGuardado
          error={guardado.error}
          guardado={c}
          ocupado={saving}
          onCargarOtro={() => {
            c.cargarOtro(vaciarCampos);
            guardado.limpiarError();
          }}
        />

        <AccionesForm etiqueta={c.reintentar ? "Reintentar" : "Guardar depósito"} cargando={saving} cancelarHref="/plata" />
      </form>

      <BottomSheet
        open={saldoInsuficiente !== null}
        ariaLabel="Saldo insuficiente"
        variant="accent"
        onClose={guardado.descartarAviso}
        bloqueada={saving}
      >
        <h2 className="font-display text-[24px] text-text">
          {typeof saldoInsuficiente?.disponibleCentavos === "number"
            ? `Tiene ${formatCentavos(saldoInsuficiente.disponibleCentavos)} en mano`
            : "No le alcanza lo que tiene en mano"}
        </h2>
        <p className="mt-2 text-[16px] text-text-muted">Si guardás igual, queda negativo.</p>
        <div className="mt-5 flex gap-2">
          <BotonAccion
            cargando={saving}
            textoCargando="Guardando…"
            type="button"
            onClick={handleGuardarIgual}
            className={`${BOTON_PRIMARIO} flex flex-[1.6] px-4`}
          >
            Guardar igual
          </BotonAccion>
          <button
            type="button"
            onClick={() => !saving && guardado.descartarAviso()}
            disabled={saving}
            className={`${BOTON_SECUNDARIO} flex-1 px-4`}
          >
            Cancelar
          </button>
        </div>
      </BottomSheet>
    </>
  );
}
