"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";

import { BottomSheet } from "@/components/bottom-sheet";
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { Entrada } from "@/components/ui/campo";
import { claseChip } from "@/components/ui/chip";
import { Pastilla } from "@/components/ui/pastilla";
import {
  CELDA_CON_LINK,
  CELDA_PRIMERA_CON_LINK,
  CELDA_TOTAL,
  ContenedorTabla,
  FILA_ENCABEZADO,
  FILA_TOTAL,
  LINK_CELDA,
  LINK_PRIMERA,
  TABLA_AJUSTADA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TEXTO,
  TH_TOTAL,
} from "@/components/ui/tabla";
import { Tarjeta } from "@/components/ui/tarjeta";
import { MEDIO_PAGO_LABELS } from "@/lib/dominio/caja";
import {
  filtrarVentasMi,
  hayVentasSinMedio,
  parsearFiltroMi,
  serializarFiltroMi,
  mensajeSinVentas,
  resumenFiltroMi,
  resumenVentasMi,
  type FiltroAplicadoMi,
  type MedioFiltroMi,
  type MesVentasMi,
  type PeriodoVentasMi,
  type ResumenVentasMi,
} from "@/lib/dominio/filtro-ventas-mi";
import { textoSinPrecio } from "@/lib/dominio/mi-tablas";
import { fechaDeTabla, labelDeMes } from "@/lib/fechas";
import { envase } from "@/lib/negocio";
import { formatCentavos } from "@/lib/money";

const PERIODOS: { value: PeriodoVentasMi; label: string }[] = [
  { value: "hoy", label: "Hoy" },
  { value: "mes", label: "Este mes" },
  { value: "todo", label: "Todo" },
  { value: "dia", label: "Un día" },
];

const MEDIOS: { value: MedioFiltroMi; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "efectivo", label: MEDIO_PAGO_LABELS.efectivo },
  { value: "mercado_pago", label: MEDIO_PAGO_LABELS.mercado_pago },
  { value: "banco", label: MEDIO_PAGO_LABELS.banco },
];

// En una tarjeta angosta (celular) quedan Fecha, Botellas y Total, sin deslizar:
// el medio pasa debajo de las botellas.
const SOLO_ANCHO = "hidden @lg:table-cell";
const SOLO_ANGOSTO = "block text-[13px] font-normal text-text-muted @lg:hidden";
const COMPACTA = "@max-lg:px-1.5 @max-lg:text-[14px] @max-lg:last:pr-2.5";
const COMPACTA_PRIMERA = "@max-lg:pr-1 @max-lg:pl-3 @max-lg:text-[14px]";
const COMPACTA_LINK = "@max-lg:px-1.5";
/** Fila de grupo (cada mes) y pie: mismo fondo que la fila "Total". Su rótulo
 * ocupa Fecha + Botellas para no ensanchar la columna de la fecha. */
const GRUPO_ROTULO = `${TH_TOTAL} ${COMPACTA_PRIMERA} border-b border-line`;
const GRUPO_TOTAL = `${CELDA_TOTAL} ${COMPACTA} border-b border-line whitespace-nowrap`;
const NOTA = "block text-[13px] font-normal text-text-muted";

/** "30 dic 2025" corta solo antes del año cuando no entra. */
function FechaVenta({ fecha, hoy }: { fecha: string; hoy: string }) {
  const [dia, mes, anio] = fechaDeTabla(fecha, hoy).split(" ");
  return (
    <span className="flex flex-wrap gap-x-1">
      <span className="whitespace-nowrap">
        {dia} {mes}
      </span>
      {anio && <span>{anio}</span>}
    </span>
  );
}

/**
 * Las ventas filtradas en una tabla: una fila de grupo por mes (con su total) y
 * el total de lo que se ve. Toda la fila de una venta abre su detalle; el único
 * link que toma el foco es el de la fecha.
 */
function TablaVentas({ meses, hoy, resumen }: { meses: MesVentasMi[]; hoy: string; resumen: ResumenVentasMi }) {
  return (
    <ContenedorTabla aria-label="Tus ventas">
      <table className={TABLA_AJUSTADA}>
        <thead>
          <tr className={FILA_ENCABEZADO}>
            <th scope="col" className={`${TH_PRIMERA} ${COMPACTA_PRIMERA}`}>
              Fecha
            </th>
            <th scope="col" className={`${TH_TEXTO} ${COMPACTA}`}>
              Botellas
            </th>
            <th scope="col" className={`${TH_TEXTO} ${SOLO_ANCHO}`}>
              Medio
            </th>
            <th scope="col" className={`${TH_NUMERO} ${COMPACTA}`}>
              Total
            </th>
          </tr>
        </thead>
        {meses.map((mes) => {
          const delMes = resumenVentasMi([mes]);
          return (
            <tbody key={mes.periodo}>
              <tr className={FILA_TOTAL}>
                <th scope="rowgroup" colSpan={2} className={GRUPO_ROTULO}>
                  {labelDeMes(mes.periodo)}
                  {delMes.sinPrecio > 0 && <span className={NOTA}>{textoSinPrecio(delMes.sinPrecio)}</span>}
                </th>
                <td className={`border-b border-line ${SOLO_ANCHO}`} />
                <td className={GRUPO_TOTAL}>{formatCentavos(delMes.totalCentavos)}</td>
              </tr>
              {mes.ventas.map((v) => {
                const href = `/mi/ventas/${v.id}`;
                return (
                  <tr key={v.id}>
                    <th scope="row" className={CELDA_PRIMERA_CON_LINK}>
                      <Link
                        prefetch={false}
                        href={href}
                        className={`${LINK_PRIMERA} ${COMPACTA_PRIMERA} text-primary @lg:whitespace-nowrap`}
                      >
                        <FechaVenta fecha={v.fecha} hoy={hoy} />
                      </Link>
                    </th>
                    <td className={CELDA_CON_LINK}>
                      <Link prefetch={false} href={href} tabIndex={-1} className={`${LINK_CELDA} ${COMPACTA_LINK} @max-lg:text-[14px]`}>
                        <span className="min-w-[4.5rem] [overflow-wrap:anywhere]">
                          {v.cantidad} × {v.productoNombre}
                          <span className={SOLO_ANGOSTO}>
                            {v.medioPago ? MEDIO_PAGO_LABELS[v.medioPago] : "Medio sin cargar"}
                          </span>
                        </span>
                      </Link>
                    </td>
                    <td className={`${CELDA_CON_LINK} ${SOLO_ANCHO}`}>
                      <Link prefetch={false} href={href} tabIndex={-1} className={LINK_CELDA}>
                        {v.medioPago ? MEDIO_PAGO_LABELS[v.medioPago] : "—"}
                      </Link>
                    </td>
                    <td className={CELDA_CON_LINK}>
                      <Link
                        prefetch={false}
                        href={href}
                        tabIndex={-1}
                        className={`${LINK_CELDA} justify-end pr-4 text-right whitespace-nowrap tabular-nums @max-lg:pr-2.5 @max-lg:pl-1.5 @max-lg:text-[14px] lg:pr-5`}
                      >
                        {v.totalCentavos !== null ? (
                          formatCentavos(v.totalCentavos)
                        ) : (
                          <Pastilla variante="aviso">Cargar precio</Pastilla>
                        )}
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          );
        })}
        <tfoot>
          <tr className={FILA_TOTAL}>
            <th scope="row" colSpan={2} className={`${TH_TOTAL} ${COMPACTA_PRIMERA}`}>
              Total
              <span className="block tabular-nums">
                {resumen.botellas} {envase(resumen.botellas)}
              </span>
              {resumen.sinPrecio > 0 && <span className={NOTA}>{textoSinPrecio(resumen.sinPrecio)}</span>}
            </th>
            <td className={SOLO_ANCHO} />
            <td className={`${CELDA_TOTAL} ${COMPACTA} whitespace-nowrap`}>{formatCentavos(resumen.totalCentavos)}</td>
          </tr>
        </tfoot>
      </table>
    </ContenedorTabla>
  );
}

/**
 * Ventas por mes: el filtro se arma en una hoja (borrador en memoria) y se
 * aplica con "Aplicar". El filtro APLICADO vive en la URL (`?p=&m=&d=`): así
 * sobrevive a abrir una venta y volver con "atrás". Se escribe con
 * `window.history.replaceState`, que Next integra con `useSearchParams` sin
 * pedirle la página al servidor: el filtrado es en el cliente sobre datos que
 * ya están cargados (con `router.replace` cada "Aplicar" re-pediría una
 * página `force-dynamic`).
 */
export function VentasFiltradas({
  meses,
  hoy,
  sinProductos = false,
}: {
  meses: MesVentasMi[];
  hoy: string;
  /** Sin los nombres no se puede separar por tamaño. */
  sinProductos?: boolean;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [abierta, setAbierta] = useState(false);
  // Filtro aplicado (el que mira la lista): sale de la URL.
  const query = searchParams?.toString() ?? "";
  const aplicado = useMemo(() => parsearFiltroMi(new URLSearchParams(query)), [query]);
  const { periodo, medio } = aplicado;
  const dia = aplicado.periodo === "dia" ? aplicado.dia : null;
  // Borrador dentro de la hoja: no toca la lista hasta "Aplicar".
  const [bPeriodo, setBPeriodo] = useState<PeriodoVentasMi>("todo");
  const [bMedio, setBMedio] = useState<MedioFiltroMi>("todos");
  const [bDia, setBDia] = useState<string>(hoy);

  const opcionesMedio = useMemo(
    () => (hayVentasSinMedio(meses) ? [...MEDIOS, { value: "sin_cargar" as const, label: "Sin cargar" }] : MEDIOS),
    [meses],
  );
  const visibles = useMemo(() => filtrarVentasMi(meses, { ...aplicado, hoy }), [meses, aplicado, hoy]);
  const resumen = useMemo(() => resumenVentasMi(visibles), [visibles]);

  if (meses.length === 0) {
    return <p className="py-6 text-center text-[16px] text-text-muted">{mensajeSinVentas("todo", "todos")}</p>;
  }

  function abrirHoja() {
    setBPeriodo(periodo);
    setBMedio(medio);
    setBDia(dia ?? hoy);
    setAbierta(true);
  }

  function aplicar() {
    const nuevo: FiltroAplicadoMi =
      bPeriodo === "dia"
        ? { periodo: "dia", medio: bMedio, dia: bDia || hoy }
        : { periodo: bPeriodo, medio: bMedio };
    const qs = serializarFiltroMi(nuevo);
    window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
    setAbierta(false);
  }

  function limpiar() {
    setBPeriodo("todo");
    setBMedio("todos");
    setBDia(hoy);
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-[16px] text-text-muted">{resumenFiltroMi(periodo, medio, dia)}</p>
        <button type="button" onClick={abrirHoja} className={`${BOTON_SECUNDARIO} shrink-0 px-4`}>
          Filtrar
        </button>
      </div>

      <BottomSheet open={abierta} ariaLabel="Filtrar mis ventas" onClose={() => setAbierta(false)}>
        <h2 className="font-display text-[24px] text-text">Filtrar ventas</h2>
        <div className="mt-4 flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <span className="text-[15px] font-semibold text-text">Período</span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Período">
              {PERIODOS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  onClick={() => setBPeriodo(f.value)}
                  aria-pressed={bPeriodo === f.value}
                  className={claseChip(bPeriodo === f.value)}
                >
                  {f.label}
                </button>
              ))}
            </div>
            {bPeriodo === "dia" && (
              <Entrada
                type="date"
                aria-label="Día"
                value={bDia}
                max={hoy}
                onChange={(e) => setBDia(e.target.value)}
              />
            )}
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-[15px] font-semibold text-text">Medio de pago</span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Medio de pago">
              {opcionesMedio.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  onClick={() => setBMedio(f.value)}
                  aria-pressed={bMedio === f.value}
                  className={claseChip(bMedio === f.value)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="mt-5 flex gap-2">
          <button type="button" onClick={aplicar} className={`${BOTON_PRIMARIO} flex-[1.6] px-4`}>
            Aplicar
          </button>
          <button type="button" onClick={limpiar} className={`${BOTON_SECUNDARIO} flex-1 px-4`}>
            Limpiar
          </button>
        </div>
        <button
          type="button"
          onClick={() => setAbierta(false)}
          className="mt-2 inline-flex min-h-11 w-full items-center justify-center text-[15px] text-text-muted"
        >
          Cerrar sin aplicar
        </button>
      </BottomSheet>

      {resumen.botellas > 0 && (
        <Tarjeta className="flex flex-col gap-1">
          <p className="text-[18px] font-semibold text-text">
            {resumen.botellas} {envase(resumen.botellas)}
            {" · "}
            <span className="tabular-nums">{formatCentavos(resumen.totalCentavos)}</span>
          </p>
          {!sinProductos && (
            <ul className="flex flex-col gap-0.5 text-[16px] text-text">
              {resumen.porProducto.map((p) => (
                <li key={p.productoNombre} className="break-words">
                  {p.cantidad} × {p.productoNombre}
                </li>
              ))}
            </ul>
          )}
          {resumen.sinPrecio > 0 && (
            <p className="text-[14px] text-text-muted">{textoSinPrecio(resumen.sinPrecio)}</p>
          )}
        </Tarjeta>
      )}

      {visibles.length === 0 ? (
        <p className="py-6 text-center text-[16px] text-text-muted">{mensajeSinVentas(periodo, medio, dia)}</p>
      ) : (
        <TablaVentas meses={visibles} hoy={hoy} resumen={resumen} />
      )}
    </>
  );
}
