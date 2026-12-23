"use client";

import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { BotonAccion } from "@/components/boton-accion";
import { BottomSheet } from "@/components/bottom-sheet";
import { MedioPagoChips } from "@/components/medio-pago-chips";
import { MontoInput } from "@/components/monto-input";
import { useAccionRapidaMonto } from "@/components/tareas/use-accion-rapida-monto";
import type { MedioPago } from "@/lib/dominio/caja";
import { hoyISO } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import { NEGOCIO } from "@/lib/negocio";
import { subirComprobanteDepositoCoordinador, validarArchivoComprobante } from "@/lib/storage";
import { validarMontoDeposito } from "@/lib/dominio/tareas";
import { MEDIOS_DESTINO_TRANSFERENCIA } from "@/lib/dominio/transferencias";
import { CLASE_CAJA_MONTO, CLASE_INPUT_MONTO_GRANDE } from "@/components/ui/campo";
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { useFotoSubida } from "@/components/ui/use-foto-subida";
import { MENSAJE_SUBIDA_FALLIDA, MENSAJE_SUBIDA_FALLIDA_CON_CORTE } from "@/lib/dominio/corte";

const ERRORES: Record<string, string> = {
  NO_AUTORIZADO: "No tenés permiso para esto.",
  MEDIO_INVALIDO: "Elegí Mercado Pago o Banco.",
  MONTO_INVALIDO: "Revisá el monto.",
  FECHA_INVALIDA: "Revisá la fecha.",
  // Un solo aviso pendiente por vez (0057, revisión adversarial): ya hay
  // uno esperando que un admin lo confirme o lo rechace.
  AVISO_PENDIENTE: "Ya avisaste un depósito y está esperando confirmación.",
  // Comprobante (0071): siempre es una transferencia, así que la UI lo exige.
  // `COMPROBANTE_REQUERIDO` lo arma este componente (no viene de la base).
  COMPROBANTE_REQUERIDO: "Adjuntá el comprobante de la transferencia.",
  COMPROBANTE_INVALIDO: "No se pudo usar ese comprobante. Elegilo de nuevo.",
};

type InformarDepositoCoordinadorProps = {
  /** Lo que tiene que pasar a la cuenta de Ananja ahora mismo
   * (`v_plata_en_manos.total_centavos` propio, ya sin su margen propio
   * desde 0058): precarga el monto y es el tope sin "Guardar igual". */
  montoCentavos: number;
  /** Id de la coordinadora logueada: el comprobante se sube a
   * `coordinadores/<vendedorId>/` (la única carpeta donde puede escribir). */
  vendedorId: string;
};

/**
 * "Avisé que la pasé" de un coordinador (0057_coordinador_plata_stock.sql):
 * el coordinador NO carga ni ve nada de Plata (pedido del dueño, sin cambios)
 * pero puede avisar que pasó su plata en mano a la cuenta de
 * {NEGOCIO.nombre} — queda pendiente hasta que un admin lo confirma (o lo
 * rechaza) desde Tareas, mismo patrón que "informar un pago" de una
 * revendedora. Mismo hook que `DepositarRapido` (`useAccionRapidaMonto`):
 * monto precargado pero editable, con "Usar $ disponible"/"Guardar igual"
 * si escribe de más. Sin fecha editable (siempre hoy) ni nota: esta
 * pantalla es la única que ve un coordinador (`/mi` a secas, sin subrutas),
 * así que no hay un formulario más completo al que mandarlo.
 *
 * Comprobante (0071_comprobante_deposito_informado.sql): obligatorio en la
 * UI (siempre es una transferencia). Al enviar se sube primero el archivo y
 * recién después se llama a la base con `p_imagen_path`. Si eso falla, el
 * archivo ya está en Storage: `useFotoSubida` recuerda el path mientras el
 * `File` elegido sea el mismo, para no volver a subirlo ni dejar archivos
 * huérfanos.
 */
export function InformarDepositoCoordinador({ montoCentavos, vendedorId }: InformarDepositoCoordinadorProps) {
  const router = useRouter();
  const [medio, setMedio] = useState<MedioPago | null>(null);
  const [archivo, setArchivo] = useState<File | null>(null);
  const subirFoto = useFotoSubida();

  const {
    clave,
    cargarOtro,
    abierto,
    abrir,
    cerrar,
    monto,
    setMonto,
    guardando,
    error,
    setError,
    excedeCentavos,
    enviar,
    usarExcedente: usarDisponible,
    descartarExceso,
  } = useAccionRapidaMonto({
    operacion: "informar_deposito_cuenta",
    hoy: hoyISO,
    lugar: { nombre: "tu inicio", href: "/mi" },
    vaciar: () => {
      setMedio(null);
      setArchivo(null);
    },
    // La base no aceptó ese archivo: hay que elegirlo de nuevo (se sube otra vez).
    alError: (codigo) => {
      if (codigo === "COMPROBANTE_INVALIDO") setArchivo(null);
    },
    montoInicialCentavos: montoCentavos,
    validar: (texto, tope, permitirExceso) => {
      const validacion = validarMontoDeposito(texto, tope, permitirExceso);
      return validacion.tipo === "excede"
        ? { tipo: "excede", centavos: validacion.centavos, topeCentavos: validacion.disponibleCentavos }
        : validacion;
    },
    armar: async ({ centavos, fecha, cortePendiente }) => {
      if (!medio) return { mensaje: "Elegí Mercado Pago o Banco." };
      if (!archivo) return { mensaje: ERRORES.COMPROBANTE_REQUERIDO };
      let path: string;
      try {
        path = await subirFoto(archivo, (f) => subirComprobanteDepositoCoordinador(f, vendedorId));
      } catch {
        return { mensaje: cortePendiente ? MENSAJE_SUBIDA_FALLIDA_CON_CORTE : MENSAJE_SUBIDA_FALLIDA };
      }
      return {
        args: { p_medio_pago: medio, p_monto_centavos: centavos, p_fecha: fecha, p_imagen_path: path },
      };
    },
    codigoExcede: "SALDO_INSUFICIENTE",
    campoTopeEnDetalle: "disponible",
    erroresPorCodigo: ERRORES,
    mensajeErrorGenerico: "No se pudo avisar el depósito. Probá de nuevo.",
    onOk: () => router.refresh(),
  });

  function elegirArchivo(event: React.ChangeEvent<HTMLInputElement>) {
    const elegido = event.target.files?.[0] ?? null;
    // Se limpia el input para poder volver a elegir el mismo archivo.
    event.target.value = "";
    if (!elegido) return;
    const problema = validarArchivoComprobante(elegido);
    if (problema) {
      setError(problema);
      return;
    }
    setError(null);
    setArchivo(elegido);
    clave.editar();
  }

  const recordarFoco = useDevolverFoco(guardando);

  function guardar() {
    // Reintentar no vuelve a validar ni a subir.
    if (!clave.envioAReintentar()) {
      if (!medio) {
        setError("Elegí Mercado Pago o Banco.");
        return;
      }
      if (!archivo) {
        setError(ERRORES.COMPROBANTE_REQUERIDO);
        return;
      }
    }
    recordarFoco();
    void enviar();
  }

  return (
    <>
      <button
        type="button"
        onClick={abrir}
        className="mt-1 flex min-h-11 items-center justify-center border border-primary px-4 text-[14px] font-medium text-primary rounded-xl"
      >
        Avisé que la pasé
      </button>

      <BottomSheet open={abierto} onClose={cerrar} bloqueada={guardando} ariaLabel="Avisar depósito">
        <h2 className="font-display text-[24px] text-text">Avisar depósito</h2>
        <p className="mt-1 text-[16px] text-text-muted">
          Registrá cuánto de lo que tenés que pasar ({formatCentavos(montoCentavos)}) ya pasaste a la
          cuenta de {NEGOCIO.nombre} y adjuntá el comprobante de la transferencia. Un admin lo va a
          confirmar.
        </p>

        <CamposBloqueables bloqueado={guardando}>
        <div className="mt-4 flex flex-col gap-4">
          <MontoInput
            id="informar-deposito-monto"
            label="Monto"
            value={monto}
            onChange={setMonto}
            required
            simbolo={null}
            cajaClassName={CLASE_CAJA_MONTO}
            inputClassName={CLASE_INPUT_MONTO_GRANDE}
          />
          <div>
            <span className="text-[15px] font-semibold text-text">Cuenta destino</span>
            <MedioPagoChips
              value={medio}
              onChange={(nuevo) => {
                setMedio(nuevo);
                clave.editar();
              }}
              opciones={MEDIOS_DESTINO_TRANSFERENCIA}
              ocultarRotulo
              className="mt-1.5"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[14px] text-text-muted">
              Comprobante de la transferencia
            </span>
            <label
              htmlFor="informar-deposito-comprobante"
              className="flex min-h-12 flex-col items-center justify-center gap-0.5 border border-dashed border-border px-3 py-2 text-center text-[16px] break-all text-text hover:border-primary"
            >
              {archivo ? archivo.name : "Sacar foto o elegir archivo"}
              {archivo && (
                <span className="text-[14px] text-text-muted">Tocá para cambiarlo</span>
              )}
            </label>
            <input
              id="informar-deposito-comprobante"
              type="file"
              accept="image/*,.pdf,.heic"
              className="sr-only"
              onChange={elegirArchivo}
            />
          </div>
        </div>

        </CamposBloqueables>

        <div className="mt-3 empty:hidden">
          <ErrorDeGuardado
            error={error ? { mensaje: error } : null}
            guardado={clave}
            ocupado={guardando}
            onCargarOtro={cargarOtro}
          />
        </div>

        {excedeCentavos !== null ? (
          // A diferencia de `DepositarRapido`, acá no hay "Guardar igual":
          // `informar_deposito_cuenta` no tiene `p_permitir_negativo` — un
          // coordinador nunca puede avisar más de lo que tiene en mano
          // (decisión a propósito, evita un aviso que después ningún admin
          // pueda confirmar sin dejarlo en negativo).
          <div className="mt-4 border-t-2 border-accent pt-3">
            <p className="text-[16px] text-text">
              Tenés {formatCentavos(excedeCentavos)} en mano — no podés avisar más que eso.
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <BotonAccion
                cargando={guardando}
                textoCargando="Guardando…"
                onClick={() => usarDisponible()}
                className={`${BOTON_PRIMARIO} flex-[1.6] px-4`}
              >
                Usar {formatCentavos(excedeCentavos)}
              </BotonAccion>
              <button
                type="button"
                onClick={descartarExceso}
                disabled={guardando}
                className={`${BOTON_SECUNDARIO} flex-1 px-4`}
              >
                Revisar
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 flex gap-2">
            <BotonAccion
              cargando={guardando}
              textoCargando="Guardando…"
              onClick={guardar}
              className={`${BOTON_PRIMARIO} flex flex-[1.6] px-4`}
            >
              {clave.reintentar ? "Reintentar" : "Avisar"}
            </BotonAccion>
            <button
              type="button"
              onClick={cerrar}
              disabled={guardando}
              className={`${BOTON_SECUNDARIO} flex flex-1 px-4`}
            >
              Cancelar
            </button>
          </div>
        )}
      </BottomSheet>
    </>
  );
}
