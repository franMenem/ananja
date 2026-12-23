"use client";

import { BOTON_PRIMARIO } from "@/components/ui/boton";
import { AccionesForm } from "@/components/ui/acciones-form";
import {
  AreaTexto,
  CLASE_CAJA_MONTO,
  CLASE_ETIQUETA,
  CLASE_INPUT_MONTO_GRANDE,
  Campo,
  Entrada,
} from "@/components/ui/campo";
import { MasDatos, SeccionForm } from "@/components/ui/seccion-form";
import { useState } from "react";
import { useRouter } from "next/navigation";

import { BottomSheet } from "@/components/bottom-sheet";
import { CantidadStepper } from "@/components/cantidad-stepper";
import { MedioPagoChips } from "@/components/medio-pago-chips";
import { MontoInput } from "@/components/monto-input";
import { SetFormHeader } from "@/components/page-header-context";
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { useClaveGuardado } from "@/components/ui/use-clave-guardado";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { formatFecha, hoyISO } from "@/lib/fechas";
import { formatCentavos, formatMontoDisplay, parseMontoInput } from "@/lib/money";
import { NEGOCIO, concordar, envase } from "@/lib/negocio";
import { atribuirVenta, type TramoStock } from "@/lib/dominio/revendedor-stock";
import {
  cantidadDeVentaValida,
  leerDetalleError,
  mensajeErrorVentaPropia,
  resumirVentaPropia,
  topeCantidadVenta,
} from "@/lib/dominio/venta-directa";
import { guardarUnaVez, type ArgsUnaVez } from "@/lib/guardar-una-vez";
import { argsVentaRevendedor } from "@/lib/revendedores";
import { createClient } from "@/lib/supabase/client";
import type { Enums, Tables } from "@/lib/types";
import { useEnvio } from "@/components/ui/use-envio";

type MedioPago = Enums<"medio_pago">;

/** Adónde mirar si no se sabe si la venta quedó guardada. */
const EN_MIS_VENTAS = { nombre: "tus ventas", href: "/mi/ventas" };

// `v_productos_publicos` reporta `id` como nullable en los tipos generados
// (toda vista lo hace), pero es la PK de `productos` — nunca es null en la
// práctica. Se fuerza acá a `string` para no ensuciar el resto del
// componente con `?`/`!`; `nombre`/`presentacion_ml` quedan nullable.
type ProductoBasico = Omit<
  Pick<Tables<"v_productos_publicos">, "id" | "nombre" | "presentacion_ml">,
  "id"
> & { id: string };

type ProductoDisponible = {
  producto: ProductoBasico;
  enPoder: number;
  /** Entregas con stock de este producto, de la más vieja a la más nueva. */
  tramos: TramoStock[];
  /** Precio revendedor manual — respaldo para entregas sin costo aprobado. */
  precioManualCentavos: number | null;
  ultimoPrecioVentaCentavos: number | null;
};

type StockAlert = {
  producto: string;
  disponible: number | null;
};

function sugeridoDe(p: ProductoDisponible | undefined): number | null {
  if (!p) return null;
  return p.tramos[0]?.precioSugeridoCentavos ?? p.ultimoPrecioVentaCentavos;
}

function precioInputInicial(centavos: number | null): string {
  return centavos !== null && centavos > 0 ? formatMontoDisplay(centavos) : "";
}

/**
 * "Nueva venta" (`/mi/ventas/nueva`) — producto en chips (solo los que
 * tiene en poder), cantidad con `CantidadStepper` (tope = stock en poder) y
 * "¿A cuánto la vendiste?" precargado con el precio sugerido de la entrega
 * de donde sale la botella. La revendedora no elige lote: se muestra de qué
 * entrega(s) sale (FIFO, mismo reparto que hace `registrar_venta_revendedor`
 * al guardar), cuánto le va a deber a Ananja y cuánto gana; si vende por
 * debajo de lo que le debe, avisa pero deja guardar.
 * `STOCK_REVENDEDOR_INSUFICIENTE` abre un `BottomSheet` SIN "Guardar
 * igual" — acá no hay bypass.
 *
 * `tomaDirecto` ("agarra directo del depósito", 0073): salen todos los
 * productos aunque tenga 0 en poder, la cantidad no tiene tope y no hay
 * error de "Revisá la cantidad" por stock — lo que no tenga entregado lo
 * saca el servidor del depósito y queda anotado como entrega automática.
 * Ella no puede ver el stock ni los costos del depósito, así que para esa
 * parte no se muestra costo ni ganancia (`resumirVentaPropia`); si el
 * depósito tampoco alcanza, el servidor responde `DEPOSITO_INSUFICIENTE`.
 * Sin el flag, todo queda como siempre.
 */
export function VentaForm({
  productos,
  tomaDirecto = false,
}: {
  productos: ProductoDisponible[];
  tomaDirecto?: boolean;
}) {
  const router = useRouter();
  const c = useClaveGuardado<ArgsUnaVez<"registrar_venta_revendedor">>();
  const primero = productos.find((p) => tomaDirecto || p.enPoder > 0);

  const [productoId, setProductoId] = useState<string | null>(primero?.producto.id ?? null);
  // Con un corte sin resolver, el producto que se mandó sigue a la vista aunque
  // ya no le queden.
  const disponibles = tomaDirecto
    ? productos
    : productos.filter((p) => p.enPoder > 0 || (c.cortePendiente && p.producto.id === productoId));
  const [cantidad, setCantidad] = useState(1);
  const [precioVenta, setPrecioVenta] = useState(precioInputInicial(sugeridoDe(primero)));
  const [medioPago, setMedioPago] = useState<MedioPago | null>(null);
  const [fecha, setFecha] = useState(hoyISO());
  const [nota, setNota] = useState("");
  const envio = useEnvio();
  const saving = envio.ocupado;
  const [error, setError] = useState<string | null>(null);
  const [alerta, setAlerta] = useState<StockAlert | null>(null);
  const recordarFoco = useDevolverFoco(saving);

  const seleccionado = disponibles.find((p) => p.producto.id === productoId) ?? null;

  function handleElegirProducto(id: string) {
    // Tocar el ya elegido no cambia nada (ni vuelve la cantidad a 1).
    if (id === productoId) return;
    c.editar();
    setProductoId(id);
    setCantidad(1);
    setPrecioVenta(precioInputInicial(sugeridoDe(disponibles.find((d) => d.producto.id === id))));
  }

  const precioVentaCentavos = parseMontoInput(precioVenta);
  const sugerido = sugeridoDe(seleccionado ?? undefined);
  // Cálculo en vivo, sin memoizar — aritmética trivial sobre pocas filas.
  const atribucion = seleccionado
    ? atribuirVenta(
        seleccionado.tramos,
        seleccionado.producto.id,
        cantidad,
        seleccionado.precioManualCentavos,
        fecha,
      )
    : null;
  const resumen = atribucion ? resumirVentaPropia(atribucion, precioVentaCentavos, tomaDirecto) : null;

  /** Valida el formulario y arma lo que se manda. `null` deja el error. */
  function armar() {
    if (!seleccionado) {
      setError("Elegí un producto.");
      return null;
    }
    if (!cantidadDeVentaValida(cantidad, seleccionado.enPoder, tomaDirecto)) {
      setError("Revisá la cantidad.");
      return null;
    }
    if (precioVentaCentavos === null || precioVentaCentavos <= 0) {
      setError("Ingresá a cuánto la vendiste.");
      return null;
    }
    if (!medioPago) {
      setError("Elegí un medio de pago.");
      return null;
    }
    if (atribucion?.entregaPosterior) {
      setError(
        `La venta es del ${formatFecha(fecha)} pero esas ${envase(2)} te las entregaron el ${formatFecha(atribucion.entregaPosterior)}. Revisá la fecha.`,
      );
      return null;
    }
    return argsVentaRevendedor({
      productoId: seleccionado.producto.id,
      cantidad,
      precioVentaCentavos,
      medioPago,
      fecha,
      nota: nota.trim() || null,
    });
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    recordarFoco();
    if (!envio.empezar()) return;
    setError(null);

    const args = c.envioAReintentar() ?? armar();
    if (!args) {
      envio.liberar();
      return;
    }

    const { error: rpcError } = await guardarUnaVez(createClient(), c.clave(), "registrar_venta_revendedor", args);
    const resultado = c.recibir(rpcError, args, EN_MIS_VENTAS);

    if (resultado === "exito") {
      envio.completar();
      router.push("/mi/ventas");
      router.refresh();
      return;
    }
    envio.liberar();
    if (resultado !== "error") return;

    if (rpcError!.message === "STOCK_REVENDEDOR_INSUFICIENTE") {
      // sin detalle parseable, se muestra el mensaje genérico igual
      const detalle = leerDetalleError(rpcError!.details);
      setAlerta({
        producto: typeof detalle.producto === "string" ? detalle.producto : "un producto",
        disponible: typeof detalle.disponible === "number" ? Math.max(detalle.disponible, 0) : null,
      });
      return;
    }
    setError(mensajeErrorVentaPropia(rpcError!.message, rpcError!.details));
  }

  /** "Cargar otro": el formulario como recién abierto. */
  function vaciar() {
    setProductoId(primero?.producto.id ?? null);
    setCantidad(1);
    setPrecioVenta(precioInputInicial(sugeridoDe(primero)));
    setMedioPago(null);
    setFecha(hoyISO());
    setNota("");
  }

  if (disponibles.length === 0 && !c.ofrecerCargarOtro) {
    return (
      <>
        <SetFormHeader title="Registrar una venta" backHref="/mi/ventas" backLabel="Volver a ventas" />
        <p className="text-[16px] text-text-muted">
          Todavía no tenés {NEGOCIO.envase.plural} para vender.
        </p>
      </>
    );
  }

  return (
    <>
      <SetFormHeader title="Registrar una venta" backHref="/mi/ventas" backLabel="Volver a ventas" />

      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <CamposBloqueables bloqueado={saving}>
        <SeccionForm titulo="¿Qué vendiste?">
        <div>
          <span className={CLASE_ETIQUETA}>Producto</span>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {disponibles.map((p) => (
              <button
                key={p.producto.id}
                type="button"
                onClick={() => handleElegirProducto(p.producto.id)}
                aria-pressed={productoId === p.producto.id}
                className={`min-h-12 rounded-xl px-4 text-[16px] font-semibold ${
                  productoId === p.producto.id
                    ? "bg-primary text-primary-foreground"
                    : "border border-[#d0cec8] bg-surface text-text"
                }`}
              >
                {p.producto.nombre}
              </button>
            ))}
          </div>
        </div>

        {seleccionado && (
          <>
            <div>
              <span className={CLASE_ETIQUETA}>
                Cantidad <span className="font-normal text-text-muted">(tenés {seleccionado.enPoder})</span>
              </span>
              <div className="mt-1.5">
                <CantidadStepper
                  value={cantidad}
                  onChange={(valor) => {
                    setCantidad(valor);
                    c.editar();
                  }}
                  min={1}
                  max={topeCantidadVenta(seleccionado.enPoder, tomaDirecto)}
                />
              </div>
              {tomaDirecto && (
                <p className="mt-1.5 text-[14px] text-text-muted">
                  Lo que no tengas entregado se anota como agarrado del depósito.
                </p>
              )}
            </div>

            <div>
              <MontoInput
                id="precio-venta"
                label={`¿A cuánto la vendiste? (por ${envase(1)})`}
                value={precioVenta}
                onChange={(valor) => {
                  // Al salir del campo solo se da formato: eso no es editar.
                  if (parseMontoInput(valor) !== precioVentaCentavos || precioVentaCentavos === null) c.editar();
                  setPrecioVenta(valor);
                }}
                required
                placeholder="$ 0,00"
                simbolo={null}
                cajaClassName={CLASE_CAJA_MONTO}
                inputClassName={CLASE_INPUT_MONTO_GRANDE}
              />
              {sugerido !== null && (
                <span className="mt-1 block text-[14px] text-text-muted">
                  Precio sugerido: {formatCentavos(sugerido)}
                </span>
              )}
            </div>

            {atribucion && resumen && (
              <div className="flex flex-col gap-1 border-y border-border py-3 text-[16px]">
                {resumen.delDeposito > 0 && (
                  <p className="text-text">
                    {resumen.delDeposito} {envase(resumen.delDeposito)} se anotan como agarradas del
                    depósito.
                  </p>
                )}
                {resumen.sinPrecioAsignado ? (
                  <p className="text-accent">
                    {NEGOCIO.nombre} todavía no te asignó precio para este producto.
                  </p>
                ) : resumen.delDeposito > 0 ? (
                  <>
                    {resumen.costoPropioCentavos !== null && (
                      <p className="text-text">
                        Por las {resumen.propias} que ya tenías entregadas le vas a deber a{" "}
                        {NEGOCIO.nombre}{" "}
                        <span className="font-medium tabular-nums">
                          {formatCentavos(resumen.costoPropioCentavos)}
                        </span>
                        .
                      </p>
                    )}
                    <p className="text-[14px] text-text-muted">
                      Lo de las {resumen.delDeposito} del depósito lo calcula {NEGOCIO.nombre} al
                      guardar: todavía no podemos mostrarte ese costo ni cuánto ganás en total.
                    </p>
                  </>
                ) : resumen.costoTotalCentavos !== null ? (
                  <p className="text-text">
                    Le vas a deber a {NEGOCIO.nombre}{" "}
                    <span className="font-medium tabular-nums">
                      {formatCentavos(resumen.costoTotalCentavos)}
                    </span>{" "}
                    por esta venta.
                  </p>
                ) : null}
                {atribucion.tramos.length > 0 && (
                  <p className="text-[14px] text-text-muted">
                    {atribucion.tramos
                      .map(
                        (t) =>
                          `${t.cantidad} de la entrega del ${formatFecha(t.fecha)}${
                            t.costoUnitarioCentavos !== null
                              ? ` (${formatCentavos(t.costoUnitarioCentavos)} c/u)`
                              : ""
                          }`,
                      )
                      .join(" · ")}
                  </p>
                )}
                {atribucion.entregaPosterior && (
                  <p className="text-accent">
                    La venta es del {formatFecha(fecha)} pero esas {envase(2)} te las entregaron el{" "}
                    {formatFecha(atribucion.entregaPosterior)}. Cambiá la fecha.
                  </p>
                )}
                {resumen.gananciaCentavos !== null && (
                  <p className="text-text">
                    Ganás{" "}
                    <span className="font-medium tabular-nums">
                      {formatCentavos(resumen.gananciaCentavos)}
                    </span>{" "}
                    en esta venta.
                  </p>
                )}
                {resumen.bajoCosto && (
                  <p className="text-accent">
                    Ojo: a ese precio vendés por debajo de lo que le debés a {NEGOCIO.nombre} por{" "}
                    {envase(1)}. Si es así, podés guardarla igual.
                  </p>
                )}
              </div>
            )}
          </>
        )}
        </SeccionForm>

        <SeccionForm titulo="¿Cómo te pagaron?">
          <MedioPagoChips
            value={medioPago}
            onChange={(medio) => {
              if (medio !== medioPago) c.editar();
              setMedioPago(medio);
            }}
            ocultarRotulo
          />
        </SeccionForm>

        <MasDatos abierto={nota.trim() !== "" || (fecha !== "" && fecha !== hoyISO())}>
          <Campo id="fecha" etiqueta="Fecha de la venta">
            <Entrada
              type="date"
              required
              max={hoyISO()}
              value={fecha}
              onChange={(event) => {
                setFecha(event.target.value);
                c.editar();
              }}
              className="tabular-nums"
            />
          </Campo>
          <Campo id="nota" etiqueta="Nota" opcional>
            <AreaTexto
              value={nota}
              onChange={(event) => {
                setNota(event.target.value);
                c.editar();
              }}
              rows={2}
            />
          </Campo>
        </MasDatos>
        </CamposBloqueables>

        <ErrorDeGuardado
          error={error ? { mensaje: error } : null}
          guardado={c}
          ocupado={saving}
          onCargarOtro={() => {
            c.cargarOtro(vaciar);
            setError(null);
            // Lo que se intentó quizá ya salió: que se vea el stock de ahora. Sin
            // red no: Next recarga la página entera si la lectura falla.
            if (navigator.onLine) router.refresh();
          }}
        />

        <AccionesForm
          etiqueta={c.reintentar ? "Reintentar" : "Guardar venta"}
          cargando={saving}
          cancelarHref="/mi/ventas"
          fija
        />
      </form>

      <BottomSheet
        open={alerta !== null}
        onClose={() => setAlerta(null)}
        ariaLabel={`No tenés ${concordar("tantos", "tantas")} ${NEGOCIO.envase.plural}`}
        variant="accent"
      >
        <h2 className="font-display text-[24px] text-text">
          No tenés {concordar("tantos", "tantas")} {NEGOCIO.envase.plural}
        </h2>
        <p className="mt-2 text-[16px] text-text-muted">
          No tenés {concordar("tantos", "tantas")} {NEGOCIO.envase.plural} de{" "}
          {alerta?.producto}.{typeof alerta?.disponible === "number" && ` Tenés ${alerta.disponible}.`}
        </p>
        <button
          type="button"
          onClick={() => setAlerta(null)}
          className={`${BOTON_PRIMARIO} mt-5 w-full px-4`}
        >
          Entendido
        </button>
      </BottomSheet>
    </>
  );
}
