"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { MedioPagoChips } from "@/components/medio-pago-chips";
import { MontoInput } from "@/components/monto-input";
import { SetFormHeader } from "@/components/page-header-context";
import { AccionesForm } from "@/components/ui/acciones-form";
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { useClaveGuardado } from "@/components/ui/use-clave-guardado";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { useFotoSubida } from "@/components/ui/use-foto-subida";
import { MENSAJE_SUBIDA_FALLIDA, MENSAJE_SUBIDA_FALLIDA_CON_CORTE } from "@/lib/dominio/corte";
import type { ArgsUnaVez } from "@/lib/guardar-una-vez";
import {
  AreaTexto,
  CLASE_CAJA_MONTO,
  CLASE_ETIQUETA,
  CLASE_INPUT_MONTO_GRANDE,
  Campo,
  Entrada,
  MensajeError,
} from "@/components/ui/campo";
import { MasDatos, SeccionForm } from "@/components/ui/seccion-form";
import { traducirErrorRpc } from "@/lib/dominio/errores-rpc";
import { hoyISO } from "@/lib/fechas";
import { formatCentavos, formatMontoDisplay, parseMontoInput, mismoMonto } from "@/lib/money";
import { NEGOCIO } from "@/lib/negocio";
import {
  comprobanteObligatorio,
  mediosPermitidosPago,
  type EncargadoPago,
  type MedioPago,
} from "@/lib/dominio/pagos-revendedor";
import { argsInformarPago, informarPagoRevendedor } from "@/lib/revendedores";
import { ArchivoInvalidoError, subirComprobantePagoRevendedor } from "@/lib/storage";
import { createClient } from "@/lib/supabase/client";
import { useEnvio } from "@/components/ui/use-envio";

type PagoFormProps = {
  vendedorId: string;
  /** Su encargado (admin activo), o `null` = paga directo a la Cuenta Ananja. */
  encargado: EncargadoPago | null;
  /** `null` = no se pudo leer la deuda (se puede informar el pago igual). */
  debeCentavos: number | null;
  /** `null` = no se pudieron leer los pagos anteriores. */
  pendienteCentavos: number | null;
  /** Precarga del monto; solo se usa si se leyeron la deuda y los pagos. */
  sugeridoCentavos: number;
};

const ERRORES: Record<string, string> = {
  NO_AUTORIZADO: "No tenés permiso para esto.",
  MONTO_INVALIDO: "Revisá el monto.",
  MEDIO_INVALIDO: `A la cuenta de ${NEGOCIO.nombre} no se puede pagar en efectivo. Elegí Mercado Pago o Banco.`,
  FECHA_INVALIDA: "Revisá la fecha.",
  COMPROBANTE_REQUERIDO: "Subí el comprobante de la transferencia.",
  COMPROBANTE_INVALIDO: "No se pudo usar ese comprobante. Subilo de nuevo.",
};

/**
 * "Pagar a {encargado}" / "Pagar a Ananja" (`/mi/pagar`) — la revendedora
 * informa un pago (`informar_pago_revendedor`). Queda pendiente hasta que el
 * encargado (o un admin, si fue a la Cuenta Ananja) lo confirma; recién ahí
 * baja lo que le debe a Ananja. El comprobante se sube a
 * `revendedores/<vendedorId>/…` al guardar; es obligatorio salvo en efectivo.
 */
export function PagoForm({
  vendedorId,
  encargado,
  debeCentavos,
  pendienteCentavos,
  sugeridoCentavos,
}: PagoFormProps) {
  const router = useRouter();
  const opciones = mediosPermitidosPago(encargado);
  const destino = encargado?.nombre ?? NEGOCIO.nombre;

  const sabeCuanto = debeCentavos !== null && pendienteCentavos !== null;
  const [monto, setMonto] = useState(
    sabeCuanto && sugeridoCentavos > 0 ? formatMontoDisplay(sugeridoCentavos) : "",
  );
  const [medioPago, setMedioPago] = useState<MedioPago | null>(null);
  const [fecha, setFecha] = useState(hoyISO());
  const [archivo, setArchivo] = useState<File | null>(null);
  const [nota, setNota] = useState("");
  const envio = useEnvio();
  const saving = envio.ocupado;
  const [error, setError] = useState<string | null>(null);
  const c = useClaveGuardado<ArgsUnaVez<"informar_pago_revendedor">>();
  const subirFoto = useFotoSubida();
  const recordarFoco = useDevolverFoco(saving);

  /** Valida, sube el comprobante y arma lo que se manda; `null` si no se
   * puede seguir (el error ya está a la vista). */
  async function armar(): Promise<ArgsUnaVez<"informar_pago_revendedor"> | null> {
    const centavos = parseMontoInput(monto);
    if (centavos === null || centavos <= 0) {
      setError("Ingresá un monto válido.");
      return null;
    }
    if (!medioPago) {
      setError("Elegí cómo pagaste.");
      return null;
    }
    if (comprobanteObligatorio(medioPago) && !archivo) {
      setError("Subí el comprobante de la transferencia.");
      return null;
    }

    let imagenPath: string | null = null;
    if (archivo) {
      try {
        imagenPath = await subirFoto(archivo, (f) => subirComprobantePagoRevendedor(f, vendedorId));
      } catch (err) {
        setError(
          err instanceof ArchivoInvalidoError
            ? err.message
            : c.cortePendiente
              ? MENSAJE_SUBIDA_FALLIDA_CON_CORTE
              : MENSAJE_SUBIDA_FALLIDA,
        );
        return null;
      }
    }

    return argsInformarPago({
      montoCentavos: centavos,
      medioPago,
      fecha,
      imagenPath,
      nota: nota.trim() || null,
    });
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!envio.empezar()) return;
    recordarFoco();
    setError(null);

    // Reintentar no vuelve a validar ni a subir: manda lo mismo que se cortó.
    const args = c.envioAReintentar() ?? (await armar());
    if (!args) {
      envio.liberar();
      return;
    }

    const { error: rpcError } = await informarPagoRevendedor(createClient(), c.clave(), args);
    const que = c.recibir(rpcError, args, { nombre: "tu inicio", href: "/mi" });
    if (que === "exito") {
      envio.completar();
      router.push("/mi");
      router.refresh();
      return;
    }
    if (que === "error") {
      setError(traducirErrorRpc(rpcError!.message, ERRORES, "No se pudo guardar el pago. Probá de nuevo."));
    }
    envio.liberar();
  }

  /** Cambia un campo: tras un corte, el botón vuelve a decir "Guardar". */
  function tocar<T>(poner: (valor: T) => void) {
    return (valor: T) => {
      poner(valor);
      c.editar();
    };
  }

  function vaciarCampos() {
    setMonto("");
    setMedioPago(null);
    setFecha(hoyISO());
    setArchivo(null);
    setNota("");
  }

  return (
    <>
      <SetFormHeader title={`Pagarle a ${destino}`} backHref="/mi" backLabel="Volver al inicio" />

      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <div className="flex flex-col gap-1 text-[16px]">
          <span className="text-text">
            Le debés a {NEGOCIO.nombre}{" "}
            <span className="font-semibold tabular-nums text-accent">
              {debeCentavos === null ? "—" : formatCentavos(debeCentavos)}
            </span>
          </span>
          {debeCentavos === null && (
            <MensajeError>No se pudo cargar tu deuda. Podés informar el pago igual.</MensajeError>
          )}
          {pendienteCentavos === null && (
            <MensajeError>No se pudieron cargar tus pagos anteriores: si ya avisaste este pago, no lo repitas.</MensajeError>
          )}
          {pendienteCentavos !== null && pendienteCentavos > 0 && (
            <span className="text-text-muted">
              Ya informaste{" "}
              <span className="font-semibold tabular-nums text-text">
                {formatCentavos(pendienteCentavos)}
              </span>{" "}
              que todavía no te confirmaron.
            </span>
          )}
          <span className="text-[14px] text-text-muted">
            {encargado
              ? `Cuando ${encargado.nombre} confirme que la recibió, se descuenta de lo que le debés.`
              : `Transferí a la cuenta de ${NEGOCIO.nombre} y subí el comprobante. Cuando lo confirmen, se descuenta de lo que le debés.`}
          </span>
        </div>

        <CamposBloqueables bloqueado={saving}>
        <SeccionForm titulo="Monto y comprobante">
          <MontoInput
            id="monto"
            label="Monto"
            value={monto}
            onChange={(texto) => {
              setMonto(texto);
              if (!mismoMonto(monto, texto)) c.editar();
            }}
            required
            placeholder="$ 0,00"
            simbolo={null}
            cajaClassName={CLASE_CAJA_MONTO}
            inputClassName={CLASE_INPUT_MONTO_GRANDE}
          />

          <MedioPagoChips value={medioPago} onChange={tocar(setMedioPago)} opciones={opciones} />

          <div className="flex flex-col gap-1.5">
            <span className={CLASE_ETIQUETA}>
              Comprobante
              {medioPago === "efectivo" && <span className="font-normal text-text-muted"> (opcional)</span>}
            </span>
            <input
              id="comprobante-pago"
              type="file"
              accept="image/*,.pdf,.heic"
              className="peer sr-only"
              onChange={(event) => {
                const elegido = event.target.files?.[0] ?? null;
                // Volver a elegir el mismo archivo tiene que avisar de nuevo.
                event.target.value = "";
                tocar(setArchivo)(elegido);
              }}
            />
            <label
              htmlFor="comprobante-pago"
              className="flex min-h-12 items-center justify-center rounded-xl border border-dashed border-[#d0cec8] px-3 text-center text-[16px] text-text hover:border-primary peer-focus-visible:border-primary peer-focus-visible:ring-2 peer-focus-visible:ring-primary/30"
            >
              <span className="break-all">{archivo ? archivo.name : "Sacar foto o elegir archivo"}</span>
            </label>
            {archivo && (
              <button
                type="button"
                onClick={() => tocar(setArchivo)(null)}
                className="inline-flex min-h-11 items-center self-start text-[15px] font-semibold text-text-muted"
              >
                Quitar archivo
              </button>
            )}
          </div>
        </SeccionForm>

        <MasDatos abierto={nota.trim() !== "" || (fecha !== "" && fecha !== hoyISO())}>
          <Campo id="fecha" etiqueta="Fecha del pago">
            <Entrada
              type="date"
              required
              value={fecha}
              onChange={(event) => tocar(setFecha)(event.target.value)}
              className="tabular-nums"
            />
          </Campo>
          <Campo id="nota" etiqueta="Nota" opcional>
            <AreaTexto value={nota} onChange={(event) => tocar(setNota)(event.target.value)} rows={2} />
          </Campo>
        </MasDatos>

        </CamposBloqueables>

        <ErrorDeGuardado
          error={error ? { mensaje: error } : null}
          guardado={c}
          ocupado={saving}
          onCargarOtro={() => {
            c.cargarOtro(vaciarCampos);
            setError(null);
          }}
        />

        <AccionesForm
          etiqueta={c.reintentar ? "Reintentar" : "Avisar que pagué"}
          cargando={saving}
          cancelarHref="/mi"
        />
      </form>
    </>
  );
}
