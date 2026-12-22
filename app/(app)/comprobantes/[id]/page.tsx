import { BOTON_PRIMARIO } from "@/components/ui/boton";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CobrosList } from "@/components/cobros/cobros-list";
import { ComprobanteDeleteButton } from "@/components/comprobante-delete-button";
import { IconReceipt } from "@/components/icons";
import { Pastilla } from "@/components/ui/pastilla";
import { VolverLink } from "@/components/volver-link";
import {
  CELDA_NUMERO,
  CELDA_PRIMERA,
  CELDA_TEXTO,
  CELDA_TOTAL,
  ContenedorTabla,
  FILA_ENCABEZADO,
  FILA_TOTAL,
  TABLA_AJUSTADA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TEXTO,
  TH_TOTAL,
} from "@/components/ui/tabla";
import {
  leerComprobante,
  leerSaldoComprobante,
  listarCobrosDeComprobante,
} from "@/lib/data/comprobantes";
import { filasDeCobros, totalMontos } from "@/lib/dominio/ventas-tabla";
import { etiquetaMedioPago } from "@/lib/etiquetas/medio-pago";
import { fechaDeTabla, formatFecha, hoyISO } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import { NEGOCIO, capitalizar, formatPresentacion } from "@/lib/negocio";
import { getSignedUrl } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";
import { LinkBoton } from "@/components/ui/link-boton";

export const dynamic = "force-dynamic";

function isPdfPath(path: string): boolean {
  return path.toLowerCase().endsWith(".pdf");
}

export default async function ComprobanteDetailPage({
  params,
}: PageProps<"/comprobantes/[id]">) {
  const { id } = await params;
  const supabase = await createClient();

  const [
    { data: comprobante, error: errorVenta },
    { data: saldo, error: errorSaldo },
    { data: cobros, error: errorCobros },
  ] = await Promise.all([
    leerComprobante(supabase, id),
    leerSaldoComprobante(supabase, id),
    listarCobrosDeComprobante(supabase, id),
  ]);

  if (errorVenta) {
    return (
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6 pb-8">
        <VolverLink href="/comprobantes" label="ventas" />
        <p role="alert" className="text-[16px] text-accent">
          {errorVenta}
        </p>
      </div>
    );
  }
  if (!comprobante) notFound();

  // Sin fila de saldo (y sin error) la venta está cobrada entera; si la
  // lectura falló no se sabe: ni cifras ni acciones que dependan de ellas.
  const cobradoTotalCentavos = errorSaldo ? null : (saldo?.cobrado_total_centavos ?? comprobante.monto_centavos);
  const deudaCentavos = errorSaldo ? null : (saldo?.deuda_centavos ?? 0);
  const debe = deudaCentavos !== null && deudaCentavos > 0;
  const saldoCompleto = !errorSaldo && !errorCobros;

  const hoy = hoyISO();
  const filasCobro = filasDeCobros([comprobante], cobros);

  // La foto es opcional (ej. ventas a crédito), así que `imagen_path`
  // puede venir null. Sin foto no hay nada que firmar ni PDF que detectar.
  const imagenPath = comprobante.imagen_path;
  const hasImagen = imagenPath !== null;
  const isPdf = imagenPath !== null && isPdfPath(imagenPath);
  const signedUrl =
    imagenPath !== null
      ? await getSignedUrl(imagenPath, 3600, supabase)
      : null;

  const items = [...comprobante.comprobante_items].sort(
    (a, b) =>
      (b.productos?.presentacion_ml ?? 0) - (a.productos?.presentacion_ml ?? 0),
  );

  return (
    <div className="mx-auto w-full max-w-[760px]">
      <div className="flex flex-col gap-6 pb-8">
        <VolverLink href="/comprobantes" label="ventas" />

        <div className="flex flex-col gap-1">
          <span className="text-[14px] text-text-muted">
            {formatFecha(comprobante.fecha)} ·{" "}
            {etiquetaMedioPago(comprobante.medio_pago)} ·{" "}
            {comprobante.vendedores?.nombre ?? "—"}
          </span>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-display text-[clamp(28px,9vw,40px)] leading-none text-text tabular-nums">
              {formatCentavos(comprobante.monto_centavos)}
            </span>
            {debe && <Pastilla variante="debe">Debe {formatCentavos(deudaCentavos)}</Pastilla>}
          </div>
        </div>

        {!hasImagen ? (
          <div className="flex min-h-32 items-center justify-center border border-border bg-surface-raised p-6 text-[16px] text-accent rounded-2xl">
            Sin comprobante
          </div>
        ) : isPdf ? (
          <a
            href={signedUrl ?? "#"}
            target="_blank"
            rel="noreferrer"
            className="flex min-h-32 flex-col items-center justify-center gap-2.5 border border-border bg-surface-raised p-6 text-center rounded-2xl"
          >
            <IconReceipt className="h-9 w-9 text-text-muted" />
            <span className="text-[14px] font-medium text-primary">
              Ver PDF del comprobante
            </span>
          </a>
        ) : signedUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={signedUrl}
            alt="Comprobante"
            className="max-h-[70vh] w-full border border-border object-contain"
          />
        ) : (
          <div className="flex min-h-32 items-center justify-center border border-border bg-surface-raised p-6 text-[16px] text-text-muted rounded-2xl">
            No se pudo cargar la imagen.
          </div>
        )}

        <ContenedorTabla aria-label="Qué se vendió">
          <table className={TABLA_AJUSTADA}>
            <thead>
              <tr className={FILA_ENCABEZADO}>
                <th scope="col" className={TH_PRIMERA}>
                  Tamaño
                </th>
                <th scope="col" className={TH_TEXTO}>
                  Pedido
                </th>
                <th scope="col" className={TH_NUMERO}>
                  {capitalizar(NEGOCIO.envase.plural)}
                </th>
              </tr>
            </thead>
            <tbody>
              {/* Un mismo producto puede aparecer en más de una fila cuando
                  cada una sale de un pedido distinto
                  (comprobante_items.lote_id, 0028_costos_por_lote.sql): se
                  itemiza cada una con su pedido. */}
              {items.map((item, i) => (
                <tr key={i}>
                  <th scope="row" className={CELDA_PRIMERA}>
                    {formatPresentacion(item.productos?.presentacion_ml)}
                  </th>
                  <td className={CELDA_TEXTO}>
                    {item.lotes_produccion?.fecha ? fechaDeTabla(item.lotes_produccion.fecha, hoy) : "—"}
                  </td>
                  <td className={CELDA_NUMERO}>{item.cantidad}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className={FILA_TOTAL}>
                <th scope="row" className={TH_TOTAL}>
                  Total
                </th>
                <td />
                <td className={CELDA_TOTAL}>{items.reduce((suma, item) => suma + item.cantidad, 0)}</td>
              </tr>
            </tfoot>
          </table>
        </ContenedorTabla>

        <div className="flex flex-col gap-1.5 text-[16px] text-text">
          {comprobante.clientes && (
            <p className="text-text-muted">
              Cliente:{" "}
              <Link
                prefetch={false}
                href={`/clientes/${comprobante.clientes.id}`}
                className="py-3 font-medium text-primary"
              >
                {comprobante.clientes.nombre}
              </Link>
            </p>
          )}

          {comprobante.nota && (
            <p className="text-text-muted">Nota: {comprobante.nota}</p>
          )}
        </div>

        <div className="flex flex-col gap-3 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <span className="text-[13px] text-text-muted">
              Cobrado / Debe
            </span>
            <span className="text-[16px] font-medium tabular-nums text-text">
              {cobradoTotalCentavos === null ? "—" : formatCentavos(cobradoTotalCentavos)}
              {debe && <span className="ml-2 text-accent">Debe {formatCentavos(deudaCentavos)}</span>}
            </span>
          </div>

          {(errorSaldo ?? errorCobros) && (
            <p role="alert" className="text-[16px] text-accent">
              {errorSaldo ?? errorCobros}
            </p>
          )}

          <CobrosList
            cobros={filasCobro}
            totalCentavos={errorCobros ? null : totalMontos(filasCobro)}
            hoy={hoy}
          />

          {saldoCompleto && debe && (
            <Link
              prefetch={false}
              href={`/comprobantes/${id}/cobro`}
              className="flex min-h-11 items-center justify-center border border-primary px-4 text-[14px] font-medium text-primary rounded-xl"
            >
              Registrar cobro
            </Link>
          )}
        </div>

        <div className="flex gap-2.5">
          <LinkBoton
            prefetch={false}
            href={`/comprobantes/${id}/editar`}
            className={`${BOTON_PRIMARIO} flex flex-1 px-4`}
          >
            Editar
          </LinkBoton>
          {saldoCompleto && (
            <ComprobanteDeleteButton
              comprobanteId={id}
              cobradoAlMomentoCentavos={comprobante.cobrado_centavos}
              medioPago={comprobante.medio_pago}
              cobros={cobros.map((cobro) => ({
                montoCentavos: cobro.monto_centavos,
                medioPago: cobro.medio_pago,
              }))}
              items={items.map((item) => ({
                cantidad: item.cantidad,
                presentacionMl: item.productos?.presentacion_ml ?? null,
              }))}
            />
          )}
        </div>
      </div>
    </div>
  );
}
