import { BOTON_PRIMARIO } from "@/components/ui/boton";
import { notFound } from "next/navigation";

import { FormPage } from "@/components/app/form-page";
import { ListaMovimientos } from "@/components/caja/lista-movimientos";
import { NumeroGrande } from "@/components/ui/numero-grande";
import {
  CELDA_NUMERO,
  CELDA_PRIMERA,
  CELDA_TOTAL,
  ContenedorTabla,
  FILA_ENCABEZADO,
  FILA_TOTAL,
  TABLA_AJUSTADA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TOTAL,
} from "@/components/ui/tabla";
import { Tarjeta } from "@/components/ui/tarjeta";
import { MONTO } from "@/components/plata/columnas-anchas";
import { DesgloseLotes } from "@/components/plata/desglose-por-lote";
import { leerMovimientosPlata, leerPersonaEnManos } from "@/lib/data/plata";
import { leerLineasPorLote } from "@/lib/data/plata-por-lote";
import { diasEntre, fechaArgentinaDeTimestamp, hoyISO } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import { ingresosEnManos, montoEnManos, ventasPropiasEnManos } from "@/lib/dominio/movimientos-plata";
import { armarDesglose } from "@/lib/dominio/plata-por-lote";
import { NEGOCIO } from "@/lib/negocio";
import { createClient } from "@/lib/supabase/server";
import { fechaPlataEnManoMasVieja } from "@/lib/dominio/tareas";
import { LinkBoton } from "@/components/ui/link-boton";

export const dynamic = "force-dynamic";

function desdeTexto(dias: number): string {
  if (dias <= 0) return "desde hoy";
  if (dias === 1) return "desde hace 1 día";
  return `desde hace ${dias} días`;
}

/**
 * `/plata/en-manos/[id]` — de dónde sale la plata que tiene una persona en
 * mano (`v_plata_en_manos`): lo que le entró (pagos de revendedoras que
 * recibió, ventas y cobros en efectivo, transferencias a efectivo) y lo que
 * le salió (lo que pasó a la cuenta, gastos y pagos de deuda en efectivo),
 * línea por línea. La lista sale de las mismas reglas que la vista
 * (`lib/movimientos-plata.ts`), así que su suma es el total.
 */
export default async function EnManosPage({ params }: PageProps<"/plata/en-manos/[id]">) {
  const { id } = await params;
  const supabase = await createClient();

  const [{ data: persona, error: errorPersona }, { filas, error: errorMovimientos }] = await Promise.all([
    leerPersonaEnManos(supabase, id),
    leerMovimientosPlata(supabase, { tipo: "manos", personaIds: [id] }),
  ]);

  const items = filas.map((fila) => ({ fila, montoCentavos: montoEnManos(fila.mov, id) ?? 0 }));
  const avisoMovimientos = errorMovimientos && (
    <p role="alert" className="text-[14px] text-accent">
      {errorMovimientos}
    </p>
  );

  if (errorPersona) {
    return (
      <FormPage title="Plata en mano" backHref="/plata" backLabel="Volver a Plata" maxWidth={760} pb>
        <p role="alert" className="text-[16px] text-accent">
          {errorPersona}
        </p>
        <Tarjeta como="section" aria-labelledby="manos-movimientos" className="flex flex-col gap-3">
          <h2 id="manos-movimientos" className="text-[20px] leading-tight font-semibold text-text">
            Movimientos
          </h2>
          {avisoMovimientos}
          <ListaMovimientos items={items} vacio="" />
        </Tarjeta>
      </FormPage>
    );
  }

  if (!persona?.tenedor_id || !persona.nombre) notFound();

  const nombre = persona.nombre;
  const total = persona.total_centavos ?? 0;
  // 0058: un coordinador con margen propio (le cobra más a su revendedora
  // de lo que Ananja le exige) tiene en la mano MÁS plata de la que le
  // corresponde pasar — `total` acá ya es solo la parte Ananja. Para no
  // mostrarle a un admin "Laura tiene en mano" un número que no es todo
  // lo que ella realmente tiene físicamente, un coordinador se etiqueta
  // distinto: lo que "tiene que pasar", no lo que "tiene en mano". Su
  // ganancia no se muestra en ningún lado (pedido del dueño).
  const esCoordinador = persona.rol === "coordinador";
  const etiquetaTotal = esCoordinador ? "tiene que pasar a Ananja" : "tiene en mano";
  const etiquetaDesglose = esCoordinador ? "Tiene que pasar a Ananja" : "Tiene en mano";
  // El desglose por lote solo aplica a una coordinadora con plata por pasar.
  // Se pide recién acá (después de saber el rol y que el id existe) para no
  // leer ventas y rendiciones de quien no lo muestra ni ante un id inválido.
  const lineas = esCoordinador && total > 0 ? await leerLineasPorLote(supabase, id) : null;
  const desgloseLotes = lineas?.data ? armarDesglose(lineas.data, total) : null;
  const sumaLista = items.reduce((acc, i) => acc + i.montoCentavos, 0);
  // Con la lista incompleta, la antigüedad saldría mal.
  const desde = errorMovimientos
    ? null
    : fechaPlataEnManoMasVieja(ingresosEnManos(filas, id, fechaArgentinaDeTimestamp), total);

  const transferencias = persona.transferencias_centavos ?? 0;
  const ajustes = persona.ajustes_centavos ?? 0;
  // `rendiciones_centavos` (vista) junta los pagos que recibió de sus
  // revendedoras y, si es coordinadora, las botellas que vendió ella misma
  // (0073); se separan con las filas de la lista, que ya vienen marcadas.
  const ventasPropias = ventasPropiasEnManos(items);
  // Sin los movimientos no se puede separar lo que vendió ella de los pagos
  // que recibió: se muestra junto.
  const sinSeparar = esCoordinador && Boolean(errorMovimientos);
  const desglose: { label: string; centavos: number }[] = [
    {
      label: sinSeparar ? "Pagos que recibió y botellas que vendió ella" : "Pagos de revendedoras que recibió",
      centavos: (persona.rendiciones_centavos ?? 0) - (sinSeparar ? 0 : ventasPropias),
    },
    { label: "Botellas que vendió ella", centavos: sinSeparar ? 0 : ventasPropias },
    { label: "Ventas y cobros en efectivo", centavos: persona.ventas_cobros_centavos ?? 0 },
    { label: "Transferencias (neto)", centavos: transferencias },
    { label: "Correcciones de saldo (neto)", centavos: ajustes },
    { label: `Pasó a la cuenta de ${NEGOCIO.nombre}`, centavos: -(persona.depositos_centavos ?? 0) },
    { label: "Gastos pagados en efectivo", centavos: -(persona.gastos_centavos ?? 0) },
    { label: "Pagos de deuda en efectivo", centavos: -(persona.pagos_deuda_centavos ?? 0) },
  ].filter((d) => d.centavos !== 0);

  return (
    <FormPage title={`En manos de ${nombre}`} backHref="/plata" backLabel="Volver a Plata" maxWidth={760} pb>
      <p className="text-[15px] text-text-muted">¿De dónde sale la plata que tiene {nombre}?</p>

      <Tarjeta className="flex flex-col gap-3">
        <NumeroGrande etiqueta={`${nombre} ${etiquetaTotal}`} tono={total < 0 ? "debe" : undefined}>
          {formatCentavos(total)}
        </NumeroGrande>
        <p className="text-[14px] leading-relaxed text-text-muted">
          {total > 0
            ? `Es plata de ${NEGOCIO.nombre} que todavía no pasó a la cuenta${
                desde ? ` (la más vieja, ${desdeTexto(diasEntre(desde, hoyISO()))})` : ""
              }. No está sumada en Mercado Pago ni en Banco.`
            : total < 0
              ? "Figura en negativo: seguramente se cargó un gasto o un depósito con plata de otra persona. Revisá los movimientos de abajo."
              : esCoordinador
                ? "No tiene nada pendiente de pasar a la cuenta."
                : "No tiene plata en mano."}
        </p>
        {total > 0 && (
          <LinkBoton prefetch={false} href={`/plata/depositar?tenedor=${id}&monto=${total}`} className={`${BOTON_PRIMARIO} flex px-4`}>
            Pasar a la cuenta
          </LinkBoton>
        )}
      </Tarjeta>

      {desglose.length > 0 && (
        <ContenedorTabla className="isolate" aria-label={`De dónde sale la plata de ${nombre}`}>
          <table className={TABLA_AJUSTADA}>
            <thead>
              <tr className={FILA_ENCABEZADO}>
                <th scope="col" className={TH_PRIMERA}>
                  Concepto
                </th>
                <th scope="col" className={TH_NUMERO}>
                  Monto
                </th>
              </tr>
            </thead>
            <tbody>
              {desglose.map((d) => (
                <tr key={d.label}>
                  <th scope="row" className={CELDA_PRIMERA}>
                    <span className="wrap-anywhere">{d.label}</span>
                  </th>
                  <td className={`${CELDA_NUMERO} ${MONTO} whitespace-nowrap text-text`}>
                    {d.centavos < 0 ? "− " : "+ "}
                    {formatCentavos(Math.abs(d.centavos))}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className={FILA_TOTAL}>
                <th scope="row" className={TH_TOTAL}>
                  {etiquetaDesglose}
                </th>
                <td className={`${CELDA_TOTAL} ${MONTO} whitespace-nowrap`}>{formatCentavos(total)}</td>
              </tr>
            </tfoot>
          </table>
        </ContenedorTabla>
      )}

      {(desgloseLotes || lineas?.error) && <DesgloseLotes desglose={desgloseLotes} />}

      <Tarjeta como="section" aria-labelledby="manos-movimientos" className="flex flex-col gap-3">
        <h2 id="manos-movimientos" className="text-[20px] leading-tight font-semibold text-text">
          Movimientos
        </h2>
        {avisoMovimientos}
        {!errorMovimientos && sumaLista !== total && (
          <p className="text-[14px] text-text">
            Ojo: los movimientos de abajo suman {formatCentavos(sumaLista)} y el total dice{" "}
            {formatCentavos(total)}. Puede faltar algún movimiento en la lista.
          </p>
        )}
        <ListaMovimientos
          items={items}
          vacio={errorMovimientos ? "" : `${nombre} no tiene movimientos de plata en mano.`}
        />
      </Tarjeta>
    </FormPage>
  );
}
