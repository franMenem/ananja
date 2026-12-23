"use client";

import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { BotonAccion } from "@/components/boton-accion";
import { BottomSheet } from "@/components/bottom-sheet";
import { CantidadStepper } from "@/components/cantidad-stepper";
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { useClaveGuardado, type ClaveGuardado } from "@/components/ui/use-clave-guardado";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { useEnvio } from "@/components/ui/use-envio";
import { conLimite, esRespuestaCorte } from "@/lib/con-limite";
import { argsVentaCoordinador, listarLotesDisponiblesCoordinador } from "@/lib/coordinador";
import { enLaFicha } from "@/lib/dominio/corte";
import {
  avisoVentaCoordinadorAdmin,
  avisoVentaCoordinadoraPropia,
  cantidadValidaVentaCoordinador,
  leerResultadoVentaCoordinador,
  loteInicialVentaCoordinador,
  lotesParaVentaCoordinador,
  mensajeErrorVentaCoordinador,
  rotuloLoteVenta,
  textoVentaPropiaGuardada,
  type LoteVentaCoordinador,
} from "@/lib/dominio/venta-coordinador";
import { hoyISO } from "@/lib/fechas";
import { guardarUnaVez, type ArgsUnaVez } from "@/lib/guardar-una-vez";
import { NEGOCIO } from "@/lib/negocio";
import { createClient } from "@/lib/supabase/client";

type Producto = { id: string; nombre: string };

/** Lote con stock de un producto, como lo lee un admin (con costo). */
export type LoteDepositoAdmin = {
  loteId: string;
  productoId: string;
  fecha: string;
  quedan: number;
  costoAnanjaCentavos: number | null;
};

/** Lo que hay que recuperar si la hoja se cierra con un corte sin resolver. */
type Campos = {
  productoId: string;
  loteElegido: string | null;
  cantidad: number;
  fecha: string;
  nota: string;
  /** El lote que se mandó: se sigue mostrando aunque ya no tenga botellas. */
  loteEnviado: LoteVentaCoordinador | null;
};

type Clave = ClaveGuardado<ArgsUnaVez<"registrar_venta_coordinador">, Campos>;

type VentaCoordinadorProps = {
  /** La coordinadora que vendió (en `/mi`, la propia persona logueada). */
  coordinadorId: string;
  coordinadorNombre: string;
  productos: Producto[];
  /** `admin`: carga un admin por ella (ve el costo y el monto antes de
   * guardar). `propia`: la propia coordinadora (no ve costos). */
  modo: "admin" | "propia";
  /** Solo `admin`: lotes con stock de todos los productos, con costo. */
  lotesAdmin?: LoteDepositoAdmin[];
  /** No se pudieron leer los productos o (admin) los lotes: la hoja avisa en
   * vez de decir que no hay botellas. */
  errorCarga?: string | null;
  /** Texto del botón que abre la hoja ("Vendió ella" / "Vendí yo"). */
  etiqueta: string;
  className?: string;
};

const CAMPO = "mt-1.5 min-h-12 w-full border border-border bg-surface px-3 text-base text-text focus:border-primary";
const ROTULO = "text-[13px] text-text-muted";

/**
 * Botón + hoja "La coordinadora vendió N botellas" (`registrar_venta_coordinador`,
 * supabase/migrations/0073_venta_directa_y_venta_coordinador.sql): producto,
 * lote (uno solo por carga), cantidad (tope = lo que queda del lote), fecha
 * y nota. Las botellas bajan del depósito y a ella le suma N × costo Ananja
 * a lo que tiene que pasar a Ananja; el precio al que las vendió no importa.
 *
 * Lo usa el admin en la ficha de la coordinadora (ve el costo del lote y el
 * monto antes de guardar) y la propia coordinadora en `/mi` (no ve costos:
 * los lotes salen de `lotes_disponibles_coordinador`; el monto se le muestra
 * DESPUÉS de guardar, con lo que responde el servidor).
 *
 * La hoja se desmonta al cerrar, así que la clave contra duplicados (que es
 * también el `p_grupo_id` de la venta) y el corte sin resolver viven acá: al
 * reabrir siguen los datos, el mensaje, "Reintentar" y "Cargar otro", y
 * reintentar manda exactamente lo mismo aunque el stock haya cambiado.
 */
export function VentaCoordinador({
  coordinadorId,
  coordinadorNombre,
  productos,
  modo,
  lotesAdmin = [],
  errorCarga,
  etiqueta,
  className,
}: VentaCoordinadorProps) {
  const [abierto, setAbierto] = useState(false);
  const clave = useClaveGuardado<ArgsUnaVez<"registrar_venta_coordinador">, Campos>();
  function cerrar() {
    clave.cerrar();
    setAbierto(false);
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className={
          className ??
          "flex min-h-11 items-center justify-center border border-primary px-4 text-[14px] font-medium text-primary"
        }
      >
        {etiqueta}
      </button>
      {abierto && (
        <VentaCoordinadorSheet
          coordinadorId={coordinadorId}
          coordinadorNombre={coordinadorNombre}
          productos={productos}
          modo={modo}
          lotesAdmin={lotesAdmin}
          errorCarga={errorCarga}
          clave={clave}
          onClose={cerrar}
        />
      )}
    </>
  );
}

function VentaCoordinadorSheet({
  coordinadorId,
  coordinadorNombre,
  productos,
  modo,
  lotesAdmin,
  errorCarga,
  clave,
  onClose,
}: Omit<VentaCoordinadorProps, "etiqueta" | "className"> & {
  lotesAdmin: LoteDepositoAdmin[];
  clave: Clave;
  onClose: () => void;
}) {
  const router = useRouter();
  const esAdmin = modo === "admin";

  // Lotes elegibles por producto. Admin: ya vienen del server. Propia: se
  // piden al abrir (RPC sin costos); `null` mientras carga.
  const [lotesPropia, setLotesPropia] = useState<Record<string, LoteVentaCoordinador[]> | null>(null);
  const [errorLotes, setErrorLotes] = useState<string | null>(null);
  /** "Cargar otro" vuelve a leer el stock. */
  const [lectura, setLectura] = useState(0);

  function inicial(): Campos {
    // Admin: los lotes ya están al montar, así que arranca en el primer producto
    // con stock. Propia: arranca en el primero y se corrige al llegar los lotes.
    const conStock = productos.find((p) => lotesDe(p.id).length > 0)?.id;
    return {
      productoId: conStock ?? productos[0]?.id ?? "",
      loteElegido: null,
      cantidad: 1,
      fecha: hoyISO(),
      nota: "",
      loteEnviado: null,
    };
  }
  const [campos, setCampos] = useState<Campos>(() => clave.borrador ?? inicial());
  const { productoId, loteElegido, cantidad, fecha, nota } = campos;

  /** Un cambio de la persona: queda guardado para reabrir y vuelve a "Confirmar". */
  function cambiar(cambios: Partial<Campos>) {
    const nuevos = { ...campos, ...cambios };
    setCampos(nuevos);
    clave.guardarBorrador(nuevos);
    clave.editar();
    setError(null);
  }

  useEffect(() => {
    if (esAdmin) return;
    let cancelado = false;
    async function cargar() {
      const supabase = createClient();
      const entradas = await conLimite(
        Promise.all(
          productos.map(async (p) => [p.id, await listarLotesDisponiblesCoordinador(supabase, p.id)] as const),
        ),
      );
      if (cancelado) return;
      if (esRespuestaCorte(entradas)) {
        setErrorLotes("No pudimos consultar el stock disponible. Probá de nuevo.");
        return;
      }
      const falla = entradas.find(([, r]) => r.error !== null);
      if (falla) {
        setErrorLotes(falla[1].error);
        return;
      }
      const porProducto = Object.fromEntries(
        entradas.map(([id, r]) => [
          id,
          lotesParaVentaCoordinador(
            r.data.map((l) => ({ loteId: l.loteId, fecha: l.fecha, quedan: l.quedan })),
            false,
          ),
        ]),
      );
      setErrorLotes(null);
      setLotesPropia(porProducto);
      // Si el producto con el que arrancó no tiene stock, pasa al primero que sí.
      // No si se está recuperando lo que ya se cargó.
      if (clave.borrador) return;
      setCampos((actual) =>
        (porProducto[actual.productoId]?.length ?? 0) > 0
          ? actual
          : {
              ...actual,
              productoId:
                productos.find((p) => (porProducto[p.id]?.length ?? 0) > 0)?.id ?? actual.productoId,
            },
      );
    }
    void cargar();
    return () => {
      cancelado = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `productos` es estable mientras la hoja está abierta.
  }, [lectura]);

  function lotesDe(productoId: string): LoteVentaCoordinador[] {
    if (esAdmin) {
      return lotesParaVentaCoordinador(
        lotesAdmin
          .filter((l) => l.productoId === productoId)
          .map((l) => ({
            loteId: l.loteId,
            fecha: l.fecha,
            quedan: l.quedan,
            costoAnanjaCentavos: l.costoAnanjaCentavos,
          })),
        true,
      );
    }
    return lotesPropia?.[productoId] ?? [];
  }

  const listo = esAdmin || lotesPropia !== null;
  const envio = useEnvio();
  const saving = envio.ocupado;
  const [error, setError] = useState<string | null>(null);
  const [guardado, setGuardado] = useState<string | null>(null);
  const recordarFoco = useDevolverFoco(saving);
  const lugar = esAdmin ? enLaFicha(coordinadorId) : undefined;

  // Con un corte sin resolver, el lote que se mandó sigue a la vista aunque ya
  // no tenga botellas o no se hayan podido leer los lotes.
  const enviado = clave.cortePendiente ? campos.loteEnviado : null;
  const leidos = lotesDe(productoId);
  const lotes =
    enviado && campos.loteElegido === enviado.loteId && !leidos.some((l) => l.loteId === enviado.loteId)
      ? [...leidos, enviado]
      : leidos;
  // Si no eligió ninguno (o el elegido ya no existe), el más viejo con stock.
  const lote = lotes.find((l) => l.loteId === loteElegido) ?? loteInicialVentaCoordinador(lotes);
  // Al reintentar se muestra lo que se mandó, sin recortarlo a lo que queda.
  const cantidadEfectiva =
    lote && !clave.reintentar ? Math.min(Math.max(cantidad, 1), lote.quedan) : cantidad;
  const valida = cantidadValidaVentaCoordinador(cantidadEfectiva, lote);
  const costo = lote?.costoAnanjaCentavos ?? null;

  function armar() {
    if (!lote || !valida) return null;
    // Queda a la vista el lote que sale de verdad, no "el más viejo".
    const enviados = { ...campos, loteElegido: lote.loteId, cantidad: cantidadEfectiva, loteEnviado: lote };
    setCampos(enviados);
    clave.guardarBorrador(enviados);
    return argsVentaCoordinador({
      coordinadorId,
      productoId,
      cantidad: cantidadEfectiva,
      loteId: lote.loteId,
      fecha,
      nota: nota.trim() || null,
      grupoId: clave.clave(),
    });
  }

  async function guardar() {
    recordarFoco();
    if (!envio.empezar()) return;
    setError(null);
    const args = clave.envioAReintentar() ?? armar();
    if (!args) {
      envio.liberar();
      return;
    }

    const { data, error: rpcError } = await guardarUnaVez(
      createClient(),
      clave.clave(),
      "registrar_venta_coordinador",
      args,
    );
    const resultado = clave.recibir(rpcError, args, lugar);

    if (resultado !== "exito") {
      if (resultado === "error") {
        setError(mensajeErrorVentaCoordinador(rpcError!.message, rpcError!.details));
      }
      envio.liberar();
      return;
    }

    if (esAdmin) {
      envio.completar();
      onClose();
      router.refresh();
      return;
    }
    // Ella no ve costos: se le dice cuánto se sumó con lo que responde el servidor.
    envio.liberar();
    setGuardado(textoVentaPropiaGuardada(leerResultadoVentaCoordinador(data).montoCentavos));
    router.refresh();
  }

  function cargarOtro() {
    clave.cargarOtro(() => setCampos(inicial()));
    setError(null);
    setLectura((n) => n + 1);
    // Sin red Next recargaría la página entera.
    if (navigator.onLine) router.refresh();
  }

  const titulo = esAdmin ? `${coordinadorNombre} vendió botellas` : "Vendí botellas";

  if (guardado !== null) {
    return (
      <BottomSheet open onClose={onClose} ariaLabel="Venta guardada">
        <h2 className="font-display text-[24px] text-text">Venta guardada</h2>
        <p className="mt-2 text-[16px] text-text">{guardado}</p>
        <button
          type="button"
          onClick={onClose}
          className={`${BOTON_PRIMARIO} mt-5 w-full px-4`}
        >
          Listo
        </button>
      </BottomSheet>
    );
  }

  return (
    <BottomSheet open onClose={onClose} bloqueada={saving} ariaLabel={titulo}>
      <h2 className="font-display text-[24px] text-text">{titulo}</h2>
      <p className="mt-1 text-[16px] text-text-muted">
        Las botellas salen del depósito y se suman a lo que {esAdmin ? `${coordinadorNombre} tiene` : "tenés"} que
        pasar a {NEGOCIO.nombre}. El precio al que las {esAdmin ? "vendió" : "vendiste"} no hace falta.
      </p>

      <CamposBloqueables bloqueado={saving}>
      {(errorCarga || errorLotes) && (
        <p role="alert" className="mt-3 text-[16px] text-accent">
          {errorCarga || errorLotes}
        </p>
      )}
      {!enviado && (errorCarga || errorLotes) ? null : !enviado && !listo ? (
        <p className="mt-3 text-[16px] text-text-muted">Consultando disponible…</p>
      ) : (
        <>
          <div className="mt-4">
            <span className={ROTULO}>Producto</span>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {productos.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    if (p.id !== productoId) cambiar({ productoId: p.id, loteElegido: null, cantidad: 1 });
                  }}
                  aria-pressed={productoId === p.id}
                  className={`min-h-11 px-4 text-[16px] font-medium ${
                    productoId === p.id ? "bg-primary text-primary-foreground" : "border border-border text-text"
                  }`}
                >
                  {p.nombre}
                </button>
              ))}
            </div>
          </div>

          {lotes.length === 0 ? (
            <p className="mt-4 text-[16px] text-text-muted">
              No hay botellas de este producto en el depósito{esAdmin ? " (o sus pedidos todavía no tienen costos cargados)" : ""}.
            </p>
          ) : (
            <>
              <div className="mt-4">
                <label htmlFor="lote-venta-coordinador" className={ROTULO}>
                  Pedido
                </label>
                {lotes.length === 1 ? (
                  <p className="mt-1.5 text-[16px] text-text">{rotuloLoteVenta(lotes[0])}</p>
                ) : (
                  <select
                    id="lote-venta-coordinador"
                    value={lote?.loteId ?? ""}
                    onChange={(event) => cambiar({ loteElegido: event.target.value })}
                    className={CAMPO}
                  >
                    {lotes.map((l) => (
                      <option key={l.loteId} value={l.loteId}>
                        {rotuloLoteVenta(l)}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="mt-4">
                <span className={ROTULO}>Cantidad (quedan {lote?.quedan ?? 0} en el pedido)</span>
                <div className="mt-1.5">
                  <CantidadStepper
                    value={cantidadEfectiva}
                    onChange={(v) => cambiar({ cantidad: v })}
                    min={1}
                    max={lote?.quedan}
                  />
                </div>
              </div>

              <div className="mt-4">
                <label htmlFor="fecha-venta-coordinador" className={ROTULO}>
                  Fecha
                </label>
                <input
                  id="fecha-venta-coordinador"
                  type="date"
                  required
                  max={hoyISO()}
                  value={fecha}
                  onChange={(event) => cambiar({ fecha: event.target.value })}
                  className={CAMPO}
                />
              </div>

              <div className="mt-4">
                <label htmlFor="nota-venta-coordinador" className={ROTULO}>
                  Nota (opcional)
                </label>
                <textarea
                  id="nota-venta-coordinador"
                  value={nota}
                  onChange={(event) => cambiar({ nota: event.target.value })}
                  rows={2}
                  className="mt-1.5 min-h-24 w-full border border-[#d0cec8] bg-surface px-3 py-3 text-[16px] text-text focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 rounded-xl"
                />
              </div>

              {valida && (
                <p className="mt-4 border-y border-border py-3 text-[16px] text-text">
                  {esAdmin && costo !== null
                    ? avisoVentaCoordinadorAdmin({
                        cantidad: cantidadEfectiva,
                        coordinadorNombre,
                        costoAnanjaCentavos: costo,
                      })
                    : avisoVentaCoordinadoraPropia(cantidadEfectiva)}
                </p>
              )}
            </>
          )}
        </>
      )}

      </CamposBloqueables>

      <div className="mt-3">
        <ErrorDeGuardado
          error={error ? { mensaje: error } : null}
          guardado={clave}
          ocupado={saving}
          onCargarOtro={cargarOtro}
        />
      </div>

      <div className="mt-5 flex gap-2">
        <BotonAccion
          cargando={saving}
          textoCargando="Guardando…"
          disabled={!clave.reintentar && (Boolean(errorCarga) || !listo || !valida || fecha === "")}
          onClick={() => void guardar()}
          className={`${BOTON_PRIMARIO} flex-[1.6] px-4`}
        >
          {clave.reintentar ? "Reintentar" : "Confirmar"}
        </BotonAccion>
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          className={`${BOTON_SECUNDARIO} flex-1 px-4`}
        >
          Cancelar
        </button>
      </div>
    </BottomSheet>
  );
}
