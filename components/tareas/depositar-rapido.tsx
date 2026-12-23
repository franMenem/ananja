"use client";

import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { BotonAccion } from "@/components/boton-accion";
import { MedioPagoChips } from "@/components/medio-pago-chips";
import { MontoInput } from "@/components/monto-input";
import { useRefrescarTareas } from "@/components/tareas-badge";
import { AccionRapida } from "@/components/tareas/accion-rapida";
import { useAccionRapidaMonto } from "@/components/tareas/use-accion-rapida-monto";
import type { MedioPago } from "@/lib/dominio/caja";
import { formatFecha, hoyISO } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import { NEGOCIO } from "@/lib/negocio";
import { validarMontoDeposito } from "@/lib/dominio/tareas";
import { MEDIOS_DESTINO_TRANSFERENCIA } from "@/lib/dominio/transferencias";
import { Aviso } from "@/components/ui/aviso";
import { CLASE_CAJA_MONTO, CLASE_INPUT_MONTO_GRANDE } from "@/components/ui/campo";
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { EN_PLATA } from "@/lib/dominio/corte";

const ERRORES: Record<string, string> = {
  NO_AUTORIZADO: "No tenés permiso para esto.",
  TENEDOR_INVALIDO: "Esa persona no es un admin activo.",
  MEDIO_INVALIDO: "Elegí Mercado Pago o Banco.",
  MONTO_INVALIDO: "Revisá el monto.",
};

type DepositarRapidoProps = {
  tenedorId: string;
  /** Lo que tiene en mano ahora: precarga el monto y es el tope sin
   * "Guardar igual". */
  montoCentavos: number;
  /** Nombre de quien tiene la plata si NO es quien mira (otro admin registra
   * que la pasó); `null`/sin definir = es mi plata. */
  tenedorNombre?: string | null;
  /** Cuenta preseleccionada (`cajas.destino_efectivo`); `null` = no se pudo
   * leer: no se marca ninguna y se avisa. */
  medioInicial: MedioPago | null;
};

/**
 * "Pasar a la cuenta" de un toque (Inicio y Tareas): hoja con el monto
 * precargado con lo que tiene en mano pero editable (se puede pasar solo una
 * parte), la cuenta preseleccionada y la fecha de hoy, y el mismo RPC que
 * `/plata/depositar` (`registrar_deposito_cuenta`). Sirve para mi plata
 * ("Pasar a la cuenta") y para la de otro admin ("Registrar que lo pasó",
 * con su nombre: el RPC deja que cualquier admin cargue el depósito de
 * otro). El monto tiene que ser > 0; si supera lo que tiene en mano (según
 * la pantalla o, si cambió mientras tanto, según el RPC con
 * `SALDO_INSUFICIENTE`), ofrece "Usar $ disponible" o "Guardar igual".
 * Un ref evita mandar el depósito dos veces con un doble toque. Para
 * cambiar la fecha o agregar una nota, link al formulario completo.
 */
export function DepositarRapido({
  tenedorId,
  montoCentavos,
  tenedorNombre = null,
  medioInicial,
}: DepositarRapidoProps) {
  const propia = tenedorNombre === null;
  const tituloHoja = propia ? "Pasar a la cuenta" : `Registrar que ${tenedorNombre} lo pasó`;
  const router = useRouter();
  const refrescarTareas = useRefrescarTareas();
  const medioPorDefecto =
    medioInicial !== null && MEDIOS_DESTINO_TRANSFERENCIA.includes(medioInicial) ? medioInicial : null;
  const [medio, setMedio] = useState<MedioPago | null>(medioPorDefecto);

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
    excedeCentavos: saldoInsuficiente,
    enviar,
    usarExcedente: usarDisponible,
    descartarExceso,
  } = useAccionRapidaMonto({
    operacion: "registrar_deposito_cuenta",
    hoy: hoyISO,
    lugar: EN_PLATA,
    vaciar: () => setMedio(medioPorDefecto),
    montoInicialCentavos: montoCentavos,
    validar: (texto, tope, permitirExceso) => {
      const validacion = validarMontoDeposito(texto, tope, permitirExceso);
      return validacion.tipo === "excede"
        ? { tipo: "excede", centavos: validacion.centavos, topeCentavos: validacion.disponibleCentavos }
        : validacion;
    },
    armar: async ({ centavos, permitirExceso, fecha }) => {
      if (!medio) return { mensaje: "Elegí Mercado Pago o Banco." };
      return {
        args: {
          p_tenedor_id: tenedorId,
          p_medio_pago: medio,
          p_monto_centavos: centavos,
          p_fecha: fecha,
          p_permitir_negativo: permitirExceso,
        },
      };
    },
    codigoExcede: "SALDO_INSUFICIENTE",
    campoTopeEnDetalle: "disponible",
    erroresPorCodigo: ERRORES,
    mensajeErrorGenerico: "No se pudo guardar el depósito. Probá de nuevo.",
    onOk: () => {
      refrescarTareas();
      router.refresh();
    },
  });

  const recordarFoco = useDevolverFoco(guardando);

  function guardar() {
    // Reintentar no vuelve a validar.
    if (!clave.envioAReintentar() && !medio) {
      setError("Elegí Mercado Pago o Banco.");
      return;
    }
    recordarFoco();
    void enviar();
  }

  return (
    <AccionRapida
      triggerLabel={propia ? "Pasar a la cuenta" : "Registrar que lo pasó"}
      triggerAriaLabel={propia ? undefined : `Registrar que ${tenedorNombre} pasó su plata a la cuenta`}
      ariaLabel={tituloHoja}
      abierto={abierto}
      onAbrir={abrir}
      onCerrar={cerrar}
      guardando={guardando}
    >
      <h2 className="font-display text-[24px] break-words text-text">{tituloHoja}</h2>
      <p className="mt-1 text-[16px] text-text-muted">
        {propia
          ? `Registrá cuánto de la plata que tenés en mano (${formatCentavos(montoCentavos)}) ya está en la cuenta de ${NEGOCIO.nombre}.`
          : `Registrá cuánto de la plata que tiene ${tenedorNombre} en mano (${formatCentavos(montoCentavos)}) ya está en la cuenta de ${NEGOCIO.nombre}.`}{" "}
        Fecha: {formatFecha(hoyISO())}.
      </p>

      <CamposBloqueables bloqueado={guardando}>
      <div className="mt-4 flex flex-col gap-4">
        <MontoInput
          id={`deposito-rapido-${tenedorId}`}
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
          {medioInicial === null && (
            <Aviso role="alert" className="mt-1.5">
              No pudimos leer la cuenta del efectivo. Elegí dónde la pasaste.
            </Aviso>
          )}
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

      {saldoInsuficiente !== null ? (
        <div className="mt-4 border-t-2 border-accent pt-3">
          <p className="text-[16px] text-text">
            {propia ? "Tenés" : `${tenedorNombre} tiene`} {formatCentavos(saldoInsuficiente)} en mano. Si guardás
            el monto escrito, queda negativo.
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            {saldoInsuficiente > 0 && (
              <BotonAccion
                cargando={guardando}
                textoCargando="Guardando…"
                onClick={() => usarDisponible()}
                className={`${BOTON_PRIMARIO} flex-[1.6] px-4`}
              >
                Usar {formatCentavos(saldoInsuficiente)}
              </BotonAccion>
            )}
            <BotonAccion
              cargando={guardando}
              textoCargando="Guardando…"
              onClick={() => enviar({ permitirExceso: true })}
              className="min-h-[52px] flex-1 bg-accent px-4 text-[16px] font-medium text-primary-foreground disabled:opacity-45"
            >
              Guardar igual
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
            {clave.reintentar ? "Reintentar" : "Guardar depósito"}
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

      <Link
        prefetch={false}
        href={`/plata/depositar?tenedor=${tenedorId}&monto=${montoCentavos}`}
        className="mt-4 inline-block border-b border-mark text-[14px] text-text"
      >
        Otra fecha o con nota →
      </Link>
    </AccionRapida>
  );
}
