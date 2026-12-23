"use client";

import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useCallback, useEffect, useRef, useState } from "react";

import { CategoriaSelect, MENSAJE_ALTA_ABIERTA } from "@/app/(app)/gastos/categoria-select";
import { FormPage } from "@/components/app/form-page";
import { BotonAccion } from "@/components/boton-accion";
import { FacturaGastoSeccion } from "@/components/gastos/factura-gasto-seccion";
import { MedioPagoChips } from "@/components/medio-pago-chips";
import { MontoInput } from "@/components/monto-input";
import { BottomSheet } from "@/components/bottom-sheet";
import { obtenerGasto, type GastoRow, type ResultadoGasto } from "@/lib/data/gastos";
import { etiquetaMedioPago, type MedioPago } from "@/lib/etiquetas/medio-pago";
import { formatFecha } from "@/lib/fechas";
import { insumoDeMovimientos, tituloGasto } from "@/lib/dominio/gastos";
import { createClient } from "@/lib/supabase/client";
import { useConfirmacion } from "@/components/ui/use-confirmacion";
import { useEnvio } from "@/components/ui/use-envio";
import { conLimite, esRespuestaCorte } from "@/lib/con-limite";
import { esCorte, lanzarSiEsCorte, MENSAJE_CORTE_REPETIBLE, MENSAJE_NO_SABEMOS } from "@/lib/dominio/corte";
import { formatCentavos, parseMontoInput } from "@/lib/money";
import { useVendedorActual } from "@/lib/vendedor-actual";
import { AccionesForm } from "@/components/ui/acciones-form";
import {
  AreaTexto,
  CLASE_CAJA_MONTO,
  CLASE_INPUT_MONTO_GRANDE,
  CLASE_SIMBOLO_MONTO_GRANDE,
  Campo,
  Entrada,
  MensajeError,
} from "@/components/ui/campo";
import { NumeroGrande } from "@/components/ui/numero-grande";
import { MasDatos, SeccionForm } from "@/components/ui/seccion-form";
import { Tarjeta } from "@/components/ui/tarjeta";

type GastoDetallePageProps = {
  params: Promise<{ id: string }>;
};

const volver = { href: "/gastos", label: "Volver a gastos" };

export default function GastoDetallePage({ params }: GastoDetallePageProps) {
  const { id } = use(params);
  const router = useRouter();

  const { vendedor } = useVendedorActual();
  const isAdmin = vendedor?.rol === "admin";

  // Unión discriminada: cargando | listo | no_encontrado | error.
  const [carga, setCarga] = useState<{ estado: "cargando" } | ResultadoGasto>({ estado: "cargando" });
  const [reintento, setReintento] = useState(0);
  const gasto = carga.estado === "listo" ? carga.gasto : null;

  const [editing, setEditing] = useState(false);
  const [monto, setMonto] = useState("");
  const [categoriaId, setCategoriaId] = useState<string | null>(null);
  const [medioPago, setMedioPago] = useState<MedioPago | null>(null);
  const [fecha, setFecha] = useState("");
  const [nota, setNota] = useState("");

  const envio = useEnvio();
  const saving = envio.ocupado;
  const [altaCategoria, setAltaCategoria] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cambioAlta = useCallback((abierta: boolean) => {
    setAltaCategoria(abierta);
    if (!abierta) setError((e) => (e === MENSAJE_ALTA_ABIERTA ? null : e));
  }, []);

  /** Se cortó un guardado y todavía no se volvió a leer. */
  const sinSaber = useRef(false);

  const borrado = useConfirmacion();

  // Fetch "puro": no toca estado de React, así se puede reutilizar tanto
  // desde el efecto de carga inicial como desde handleGuardar (tras editar)
  // sin disparar setState síncrono dentro del cuerpo del efecto.
  async function fetchGasto(): Promise<ResultadoGasto> {
    const supabase = createClient();
    return obtenerGasto(supabase, id);
  }

  /** Abre la edición con lo último que se leyó. */
  function editar(row: GastoRow) {
    setMonto(formatCentavos(row.monto_centavos).replace("$ ", ""));
    setCategoriaId(row.categoria_id);
    setMedioPago(row.medio_pago);
    setFecha(row.fecha);
    setNota(row.nota ?? "");
    setError(null);
    setEditing(true);
  }

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setCarga({ estado: "cargando" });
      setError(null);

      const resultado = await conLimite(fetchGasto());
      if (cancelled) return;
      setCarga(esRespuestaCorte(resultado) ? { estado: "error" } : resultado);
    }

    load();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, reintento]);

  /** Vuelve a leer desde cero. Mientras lee (o si no puede) no muestra lo
   * viejo: editar encima de eso desharía lo recién guardado. */
  function releer() {
    sinSaber.current = false;
    setReintento((n) => n + 1);
  }

  function cerrarBorrado() {
    const sinRespuesta = borrado.error === MENSAJE_NO_SABEMOS;
    borrado.cancelar();
    if (sinRespuesta) releer();
  }

  function cancelarEdicion() {
    setEditing(false);
    // Tras un corte se muestra lo que diga la base.
    if (sinSaber.current) releer();
    setError(null);
  }

  async function handleGuardar(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const montoCentavos = parseMontoInput(monto);
    if (montoCentavos === null || montoCentavos <= 0) {
      setError("Ingresá un monto válido.");
      return;
    }
    if (!categoriaId) {
      setError("Elegí una categoría.");
      return;
    }
    if (!medioPago) {
      setError("Elegí un medio de pago.");
      return;
    }
    if (!fecha) {
      setError("Ingresá una fecha.");
      return;
    }

    if (altaCategoria) {
      setError(MENSAJE_ALTA_ABIERTA);
      return;
    }
    if (!envio.empezar()) return;

    const { error: updateError } = await conLimite(
      createClient().rpc("editar_gasto", {
        p_gasto_id: id,
        p_monto_centavos: montoCentavos,
        p_categoria_id: categoriaId,
        p_medio_pago: medioPago,
        p_fecha: fecha,
        p_nota: nota.trim() || undefined,
      }),
    );

    if (updateError) {
      envio.liberar();
      if (esCorte(updateError)) sinSaber.current = true;
      setError(esCorte(updateError) ? MENSAJE_CORTE_REPETIBLE : "No pudimos guardar los cambios. Intentá de nuevo.");
      return;
    }

    envio.liberar();
    setEditing(false);
    releer();
  }

  async function eliminar(): Promise<string | null> {
    const { error: deleteError } = await createClient().rpc("eliminar_gasto", { p_gasto_id: id });
    lanzarSiEsCorte(deleteError);
    return deleteError ? "No pudimos eliminar el gasto. Intentá de nuevo." : null;
  }

  if (carga.estado === "cargando") {
    return <p className="py-6 text-[16px] text-text-muted">Cargando…</p>;
  }

  if (carga.estado === "error") {
    return (
      <div className="flex flex-col items-center gap-3 px-8 py-16 text-center">
        <span aria-hidden="true" className="h-0.5 w-10 bg-accent" />
        <p role="alert" className="font-display text-[28px] leading-[1.2] text-text">
          No se pudo cargar el gasto.
        </p>
        <button
          type="button"
          onClick={() => setReintento((n) => n + 1)}
          className={`${BOTON_SECUNDARIO} flex px-4`}
        >
          Probar de nuevo
        </button>
        <Link
          prefetch={false}
          href={volver.href}
          className="text-[16px] font-medium text-accent"
        >
          {volver.label}
        </Link>
      </div>
    );
  }

  if (!gasto) {
    return (
      <div className="flex flex-col items-center gap-3 px-8 py-16 text-center">
        <span aria-hidden="true" className="h-0.5 w-10 bg-accent" />
        <p className="font-display text-[28px] leading-[1.2] text-text">
          No encontramos este gasto.
        </p>
        <Link
          prefetch={false}
          href={volver.href}
          className="text-[16px] font-medium text-accent"
        >
          {volver.label}
        </Link>
      </div>
    );
  }

  // Qué fue el gasto (insumo comprado, concepto pagado del pedido) — la
  // categoría queda como dato aparte, ver `tituloGasto` (lib/gastos.ts).
  const { titulo } = tituloGasto({
    categoriaNombre: gasto.categorias_gasto?.nombre,
    conceptoPago: gasto.concepto_pago,
    presentacionMl: gasto.productos?.presentacion_ml,
    insumoNombre: insumoDeMovimientos(gasto.movimientos_insumo),
  });

  return (
    <FormPage
      title={editing ? "Editar gasto" : "Detalle del gasto"}
      pregunta={editing ? "¿Qué hay que corregir de este gasto?" : undefined}
      backHref={volver.href}
      backLabel={volver.label}
      maxWidth={760}
      pb
    >
      {error && <MensajeError>{error}</MensajeError>}

      {editing ? (
        <form onSubmit={handleGuardar} className="flex flex-col gap-5">
          <SeccionForm titulo="¿Cuánto fue?">
            <MontoInput
              id="monto"
              label="Monto"
              value={monto}
              onChange={setMonto}
              required
              cajaClassName={CLASE_CAJA_MONTO}
              simboloClassName={CLASE_SIMBOLO_MONTO_GRANDE}
              inputClassName={CLASE_INPUT_MONTO_GRANDE}
            />

            <CategoriaSelect value={categoriaId} onChange={setCategoriaId} onAltaAbierta={cambioAlta} />
          </SeccionForm>

          <SeccionForm titulo="¿De qué cuenta salió la plata?">
            <MedioPagoChips value={medioPago} onChange={setMedioPago} ocultarRotulo />
          </SeccionForm>

          <MasDatos abierto>
            <Campo id="fecha" etiqueta="Fecha">
              <Entrada
                type="date"
                required
                value={fecha}
                onChange={(event) => setFecha(event.target.value)}
                className="tabular-nums"
              />
            </Campo>

            <Campo id="nota" etiqueta="Nota" opcional>
              <AreaTexto value={nota} onChange={(event) => setNota(event.target.value)} rows={3} />
            </Campo>
          </MasDatos>

          <AccionesForm
            etiqueta="Guardar cambios"
            cargando={saving}
            type="submit"
            fija
            onCancelar={cancelarEdicion}
          />
        </form>
      ) : (
        <div className="flex flex-col gap-5">
          <Tarjeta className="flex flex-col gap-4">
            <NumeroGrande etiqueta={titulo} tono="debe">
              {formatCentavos(gasto.monto_centavos)}
            </NumeroGrande>

            <dl className="flex flex-col">
              <div className="flex items-baseline justify-between gap-3 border-t border-border py-3">
                <dt className="text-[15px] text-text-muted">Categoría</dt>
                <dd className="text-right text-[16px] text-text">
                  {gasto.categorias_gasto?.nombre ?? "Sin categoría"}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 border-t border-border py-3">
                <dt className="text-[15px] text-text-muted">Cuenta</dt>
                <dd className="text-right text-[16px] text-text">{etiquetaMedioPago(gasto.medio_pago)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 border-t border-border py-3">
                <dt className="text-[15px] text-text-muted">Lo cargó</dt>
                <dd className="text-right text-[16px] text-text">{gasto.vendedores?.nombre ?? "—"}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 border-t border-border py-3">
                <dt className="text-[15px] text-text-muted">Fecha</dt>
                <dd className="text-right text-[16px] text-text">{formatFecha(gasto.fecha)}</dd>
              </div>
              {gasto.nota && (
                <div className="flex items-baseline justify-between gap-3 border-t border-border py-3">
                  <dt className="text-[15px] text-text-muted">Nota</dt>
                  <dd className="min-w-0 break-words text-right text-[16px] text-text">{gasto.nota}</dd>
                </div>
              )}
            </dl>
          </Tarjeta>

          <FacturaGastoSeccion
            gastoId={gasto.id}
            onReleer={releer}
            imagenPath={gasto.imagen_path}
            isAdmin={isAdmin}
            onCambiada={(imagenPath) =>
              setCarga((prev) =>
                prev.estado === "listo" ? { estado: "listo", gasto: { ...prev.gasto, imagen_path: imagenPath } } : prev,
              )
            }
          />

          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => editar(gasto)}
              className={`${BOTON_PRIMARIO} flex flex-1 px-4`}
            >
              Editar gasto
            </button>
            <button
              type="button"
              onClick={borrado.abrir}
              className="min-h-12 flex-1 rounded-xl border border-accent px-4 text-[16px] font-semibold text-accent"
            >
              Eliminar gasto
            </button>
          </div>
        </div>
      )}

      <BottomSheet
        open={borrado.abierta}
        onClose={cerrarBorrado}
        bloqueada={borrado.ocupada}
        ariaLabel="Eliminar gasto"
        variant="accent"
      >
        <span className="text-[15px] font-semibold text-accent">
          Eliminar gasto
        </span>
        <p className="font-display mt-2 text-[24px] leading-[1.3] text-text">
          Se va a eliminar el gasto de {titulo} por{" "}
          {formatCentavos(gasto.monto_centavos)} y se devuelve ese monto a{" "}
          {etiquetaMedioPago(gasto.medio_pago)}.
        </p>
        <p className="mt-2 text-[14px] text-text-muted">
          No se puede deshacer.
        </p>

        {borrado.error && <div className="mt-3"><MensajeError>{borrado.error}</MensajeError></div>}

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={cerrarBorrado}
            disabled={borrado.ocupada}
            className={`${BOTON_SECUNDARIO} flex-1 px-4`}
          >
            Cancelar
          </button>
          <BotonAccion
            cargando={borrado.ocupada}
            textoCargando="Eliminando…"
            type="button"
            onClick={() =>
              void borrado.confirmar(eliminar, { seguirOcupada: true, alExito: () => router.push(volver.href) })
            }
            className="min-h-12 flex-1 rounded-xl bg-accent px-4 text-[16px] font-semibold text-primary-foreground disabled:opacity-45"
          >
            Eliminar
          </BotonAccion>
        </div>
      </BottomSheet>
    </FormPage>
  );
}
