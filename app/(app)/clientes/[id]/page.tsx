import { notFound } from "next/navigation";

import { ClienteBajaButton } from "@/components/cliente-baja-button";
import { ClienteElegirVenta } from "@/components/cobros/elegir-venta";
import { Dato } from "@/components/ui/dato";
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { NumeroGrande } from "@/components/ui/numero-grande";
import { Pastilla } from "@/components/ui/pastilla";
import { Tarjeta } from "@/components/ui/tarjeta";
import { VolverLink } from "@/components/volver-link";
import { TablaCobrosCliente, TablaVentasCliente } from "@/components/comprobantes/tablas-cliente";
import {
  leerCliente,
  leerResumenDeudaCliente,
  listarCobrosDeComprobantes,
  listarComprobantesDeCliente,
  listarSaldosDeComprobantes,
} from "@/lib/data/clientes";
import { filasDeCobros, totalMontos } from "@/lib/dominio/ventas-tabla";
import { hoyISO } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import { formatCantidadesPorPresentacion } from "@/lib/negocio";
import { createClient } from "@/lib/supabase/server";
import { LinkBoton } from "@/components/ui/link-boton";

export const dynamic = "force-dynamic";

/**
 * Ficha de cliente (US7): todos los campos + historial de compras
 * automático (sus comprobantes, desc por fecha) con el resumen
 * Vendido/Cobrado/Debe arriba (`v_deuda_cliente`, US Ventas a crédito) y,
 * más abajo, el historial de cobros con acceso directo a "Registrar
 * cobro" — a la única venta pendiente si hay una sola, o eligiendo entre
 * varias (`ClienteElegirVenta`) si hay más de una.
 */
export default async function ClienteDetailPage({
  params,
}: PageProps<"/clientes/[id]">) {
  const { id } = await params;
  const supabase = await createClient();

  // Tanda 1: ninguna de las tres depende de las otras (`comprobantes` y
  // `resumen` solo necesitan el `id` del párametro, no el resultado de
  // `cliente`) — antes iban en dos tandas serializadas, ahora en una sola.
  const [
    { data: cliente, error: errorCliente },
    { data: rows, error: errorVentas },
    { data: resumen, error: errorResumen },
  ] = await Promise.all([
    leerCliente(supabase, id),
    listarComprobantesDeCliente(supabase, id),
    leerResumenDeudaCliente(supabase, id),
  ]);

  if (errorCliente) {
    return (
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6 pb-8">
        <VolverLink href="/clientes" label="clientes" corto />
        <p role="alert" className="text-[16px] text-accent">
          {errorCliente}
        </p>
      </div>
    );
  }
  if (!cliente) notFound();

  const comprobanteIds = rows.map((c) => c.id);

  // Tanda 2 (dependiente de `comprobanteIds`): deuda de cada venta y
  // cobros — `v_deuda_cliente`/`v_saldo_comprobante` (Task 3) ya hacen la
  // cuenta en la base, sin N+1 acá.
  const [{ data: saldosPorVenta, error: errorSaldos }, { data: cobros, error: errorCobros }] = await Promise.all([
    listarSaldosDeComprobantes(supabase, comprobanteIds),
    listarCobrosDeComprobantes(supabase, comprobanteIds),
  ]);

  const deudaPorVenta = new Map<string, number>(
    saldosPorVenta.map((s) => [s.comprobante_id ?? "", s.deuda_centavos ?? 0]),
  );
  const debeDe = (ventaId: string) => (errorSaldos ? null : (deudaPorVenta.get(ventaId) ?? 0));
  const ventasPendientes = rows.filter((c) => (debeDe(c.id) ?? 0) > 0);

  // Sin fila y sin error = todavía no compró (0); con error no se sabe.
  const vendidoCentavos = errorResumen ? null : (resumen?.vendido_centavos ?? 0);
  const cobradoCentavos = errorResumen ? null : (resumen?.cobrado_centavos ?? 0);
  const deudaCentavos = errorResumen ? null : (resumen?.deuda_centavos ?? 0);
  const plata = (centavos: number | null) => (centavos === null ? "—" : formatCentavos(centavos));
  // Ante cualquier lectura caída no se ofrece cobrar.
  const puedeCobrar = !errorResumen && !errorVentas && !errorSaldos && !errorCobros;

  const hoy = hoyISO();
  const filasVentas = rows.map((c) => ({
    id: c.id,
    fecha: c.fecha,
    botellas: formatCantidadesPorPresentacion(c.comprobante_items),
    vendio: c.vendedores?.nombre ?? "—",
    medioPago: c.medio_pago,
    montoCentavos: c.monto_centavos,
    debeCentavos: debeDe(c.id),
  }));
  // Si no se leyeron las ventas no hay filas de cobros: se piden con sus ids.
  const filasCobros = errorVentas ? [] : filasDeCobros(rows, cobros);
  const totalCobros = errorVentas || errorCobros ? null : totalMontos(filasCobros);

  const datosContacto = [
    cliente.telefono ? `Teléfono: ${cliente.telefono}` : null,
    cliente.direccion ? `Dirección: ${cliente.direccion}` : null,
    cliente.email ? `Email: ${cliente.email}` : null,
  ].filter((d): d is string => d !== null);
  const debe = deudaCentavos !== null && deudaCentavos > 0;

  return (
    <div className="mx-auto w-full max-w-[760px]">
      <div className="flex flex-col gap-6 pb-8">
        <VolverLink href="/clientes" label="clientes" corto />

        <header className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="font-display text-[28px] leading-[1.1] font-bold min-w-0 [overflow-wrap:anywhere] text-text">
              {cliente.nombre}
            </h1>
            {!cliente.activo && <Pastilla variante="neutra">Dado de baja</Pastilla>}
          </div>
          {datosContacto.map((d) => (
            <p key={d} className="text-[15px] break-words text-text-muted">
              {d}
            </p>
          ))}
          {cliente.nota && <p className="text-[15px] break-words text-text-muted">Nota: {cliente.nota}</p>}
          {datosContacto.length === 0 && !cliente.nota && (
            <p className="text-[15px] text-text-muted">Sin datos adicionales cargados.</p>
          )}
        </header>

        <Tarjeta como="section" aria-label="Cuánto debe" className="flex flex-col gap-3">
          <NumeroGrande etiqueta="Debe" tono={debe ? "debe" : undefined}>
            {plata(deudaCentavos === null ? null : Math.max(deudaCentavos, 0))}
          </NumeroGrande>
          {deudaCentavos !== null && !debe && <Pastilla variante="ok" className="self-start">Al día</Pastilla>}
          {errorResumen && (
            <p role="alert" className="text-[16px] text-accent">
              {errorResumen}
            </p>
          )}
        </Tarjeta>

        <div className="flex flex-col gap-2">
          {!puedeCobrar ? null : ventasPendientes.length === 1 ? (
            <LinkBoton prefetch={false} href={`/comprobantes/${ventasPendientes[0].id}/cobro`} className={`${BOTON_PRIMARIO} flex px-4`}>
              Registrar cobro
            </LinkBoton>
          ) : ventasPendientes.length > 1 ? (
            <ClienteElegirVenta
              ventas={ventasPendientes.map((v) => ({
                id: v.id,
                deudaCentavos: deudaPorVenta.get(v.id) ?? 0,
                fecha: v.fecha,
              }))}
            />
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <LinkBoton prefetch={false} href={`/clientes/${id}/editar`} className={`${BOTON_SECUNDARIO} flex px-4`}>
              Editar
            </LinkBoton>
            <ClienteBajaButton clienteId={id} nombre={cliente.nombre} activo={cliente.activo} />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Dato etiqueta="Vendido">{plata(vendidoCentavos)}</Dato>
          <Dato etiqueta="Cobrado">{plata(cobradoCentavos)}</Dato>
        </div>

        <section aria-labelledby="cliente-compras" className="flex min-w-0 flex-col gap-3">
          <h2 id="cliente-compras" className="text-[20px] leading-tight font-semibold text-text">
            Ventas
          </h2>
          {(errorVentas ?? errorSaldos) && (
            <p role="alert" className="text-[16px] text-accent">
              {errorVentas ?? errorSaldos}
            </p>
          )}
          {errorVentas ? null : rows.length === 0 ? (
            <p className="text-[16px] text-text-muted">Este cliente todavía no tiene ventas registradas.</p>
          ) : (
            <TablaVentasCliente
              filas={filasVentas}
              totalCentavos={totalMontos(filasVentas)}
              debeTotalCentavos={errorSaldos ? null : filasVentas.reduce((suma, f) => suma + (f.debeCentavos ?? 0), 0)}
              hoy={hoy}
            />
          )}
        </section>

        <section aria-labelledby="cliente-cobros" className="flex min-w-0 flex-col gap-3">
          <h2 id="cliente-cobros" className="text-[20px] leading-tight font-semibold text-text">
            Cobros
          </h2>
          {errorCobros && (
            <p role="alert" className="text-[16px] text-accent">
              {errorCobros}
            </p>
          )}
          {errorVentas && (
            <p role="alert" className="text-[16px] text-accent">
              No se pudieron cargar los cobros de este cliente.
            </p>
          )}
          {filasCobros.length === 0 && totalCobros !== null ? (
            <p className="text-[16px] text-text-muted">Todavía no hay cobros registrados.</p>
          ) : (
            <TablaCobrosCliente filas={filasCobros} totalCentavos={totalCobros} hoy={hoy} />
          )}
        </section>
      </div>
    </div>
  );
}
