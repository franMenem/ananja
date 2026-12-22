"use client";

import Link from "next/link";
import { useState } from "react";

import { UmbralEditable } from "@/components/stock/umbral-editable";
import { Tarjeta } from "@/components/ui/tarjeta";
import {
  personasDeColumna,
  yaSalieron,
  type CeldaPedido,
  type ColumnaPedido,
  type FilaPorPedido,
  type TablaPorPedido,
} from "@/lib/dominio/botellas-por-pedido";
import { formatDiaMesAbrev } from "@/lib/fechas";
import { formatPresentacion } from "@/lib/negocio";

/** Qué está elegido: una celda de pedido (`col` = índice de columna) o la columna "En revendedoras". */
type Seleccion = { productoId: string; col: number | "revendedoras" };

const CELDA = "border-b border-line px-3 py-0 text-right align-middle";
const CELDA_CON_BOTON = "border-b border-line p-0 text-right align-middle";
const BOTON_CELDA =
  "flex min-h-11 w-full items-center justify-end gap-1 px-3 py-1 text-right transition-colors hover:bg-background";
const SELECCIONADA = "bg-primary-2 shadow-[inset_0_0_0_2px_var(--color-primary)] hover:bg-primary-2";

function nombreDe(f: Pick<FilaPorPedido, "nombre" | "presentacionMl">): string {
  return f.nombre || formatPresentacion(f.presentacionMl);
}

function rotuloColumna(c: ColumnaPedido): string {
  if (c.esAnteriores) return "Anteriores";
  return c.fecha ? `Pedido ${formatDiaMesAbrev(c.fecha)}` : "Pedido sin fecha";
}

/** "del pedido 2 dic" / "de pedidos anteriores" */
function deQuePedido(c: ColumnaPedido): string {
  if (c.esAnteriores) return "de pedidos anteriores";
  return c.fecha ? `del pedido ${formatDiaMesAbrev(c.fecha)}` : "de un pedido sin fecha";
}

/** El contenido de una celda de pedido: "X de Y" (X en negrita), solo "X" en Anteriores, "—" si no hay. */
function ContenidoCelda({ celda, esAnteriores }: { celda: CeldaPedido; esAnteriores: boolean }) {
  if (celda.llegaron === null && celda.deposito === 0 && celda.revendedoras === 0) {
    return <span className="text-text-muted">—</span>;
  }
  return (
    <>
      <span className="text-[16px] font-bold tabular-nums text-text">{celda.deposito}</span>
      {!esAnteriores && celda.llegaron !== null && (
        <span className="text-[13px] whitespace-nowrap text-text-muted tabular-nums">de {celda.llegaron}</span>
      )}
    </>
  );
}

function Cifra({ titulo, valor, nota }: { titulo: string; valor: number | null; nota?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-xl border border-line bg-background px-3 py-2">
      <span className="text-[14px] text-text-muted">{titulo}</span>
      <span className="text-[24px] leading-tight font-bold tabular-nums text-text">{valor ?? "—"}</span>
      {nota && <span className="text-[13px] text-text-muted">{nota}</span>}
    </div>
  );
}

function NombrePersona({ id, nombre }: { id: string | null; nombre: string }) {
  if (id === null) return <span className="text-text-muted">{nombre}</span>;
  return (
    <Link
      prefetch={false}
      href={`/revendedores/${id}`}
      className="text-text underline decoration-[#d0cec8] underline-offset-4"
    >
      {nombre}
    </Link>
  );
}

function DetallePedido({ fila, columna, indice }: { fila: FilaPorPedido; columna: ColumnaPedido; indice: number }) {
  const celda = fila.celdas[indice];
  const quienes = personasDeColumna(fila, indice);
  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="detalle-botellas" className="text-[20px] leading-tight font-semibold text-text">
          {nombreDe(fila)} {deQuePedido(columna)}
        </h2>
        {columna.loteId && (
          <Link
            prefetch={false}
            href={`/stock/lotes/${columna.loteId}`}
            className="inline-flex min-h-11 items-center text-[15px] font-medium text-primary underline underline-offset-4"
          >
            Ver pedido
          </Link>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 @2xl:grid-cols-4">
        <Cifra titulo="Llegaron" valor={celda.llegaron} />
        <Cifra titulo="En el depósito" valor={celda.deposito} />
        <Cifra titulo="En revendedoras" valor={celda.revendedoras} />
        <Cifra titulo="Ya salieron" valor={yaSalieron(celda)} nota="vendidas u otras salidas" />
      </div>
      <div className="flex flex-col gap-1">
        <h3 className="text-[16px] font-semibold text-text">Quién las tiene</h3>
        {quienes.length === 0 ? (
          <p className="text-[15px] text-text-muted">Ninguna revendedora tiene botellas de este pedido.</p>
        ) : (
          <table className="w-full border-separate border-spacing-0 text-[16px]">
            <thead>
              <tr className="text-[14px] text-text-muted">
                <th scope="col" className="border-b border-line py-2 text-left font-normal">
                  Revendedora
                </th>
                <th scope="col" className="border-b border-line py-2 text-right font-normal">
                  Botellas
                </th>
              </tr>
            </thead>
            <tbody>
              {quienes.map((q) => (
                <tr key={q.personaId ?? "sin-detalle"}>
                  <th scope="row" className="min-h-11 border-b border-line py-2 pr-3 text-left font-normal break-words">
                    <NombrePersona id={q.personaId} nombre={q.nombre} />
                  </th>
                  <td className="border-b border-line py-2 text-right font-semibold tabular-nums">{q.cantidad}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

function DetalleRevendedoras({ fila, columnas }: { fila: FilaPorPedido; columnas: ColumnaPedido[] }) {
  return (
    <>
      <h2 id="detalle-botellas" className="text-[20px] leading-tight font-semibold text-text">
        {nombreDe(fila)} en revendedoras: {fila.revendedoras}, de qué pedido es cada una
      </h2>
      {fila.personas.length === 0 ? (
        <p className="text-[15px] text-text-muted">Ninguna revendedora tiene botellas de este tamaño.</p>
      ) : (
        <div className="@container">
          <div className="isolate -mx-4 overflow-x-auto lg:-mx-5">
            <table className="w-full min-w-max border-separate border-spacing-0 text-[16px]">
              <thead>
                <tr className="text-[14px] text-text-muted">
                  <th
                    scope="col"
                    className="sticky left-0 z-10 border-b border-line bg-surface px-4 py-2 text-left font-normal lg:px-5"
                  >
                    Revendedora
                  </th>
                  {columnas.map((c) => (
                    <th
                      key={c.loteId ?? "anteriores"}
                      scope="col"
                      className="border-b border-line px-3 py-2 text-right font-normal whitespace-nowrap"
                    >
                      {rotuloColumna(c)}
                    </th>
                  ))}
                  <th scope="col" className="border-b border-line px-3 py-2 pr-4 text-right font-normal lg:pr-5">
                    Tiene
                  </th>
                </tr>
              </thead>
              <tbody>
                {fila.personas.map((x) => (
                  <tr key={x.personaId ?? "sin-detalle"}>
                    <th
                      scope="row"
                      className="sticky left-0 z-10 max-w-[10rem] border-b border-line bg-surface px-4 py-2 text-left font-normal break-words lg:px-5"
                    >
                      <NombrePersona id={x.personaId} nombre={x.nombre} />
                    </th>
                    {x.porColumna.map((n, i) => (
                      <td
                        key={columnas[i].loteId ?? "anteriores"}
                        className={`border-b border-line px-3 py-2 text-right tabular-nums ${n === 0 ? "text-text-muted" : "text-text"}`}
                      >
                        {n === 0 ? "—" : n}
                      </td>
                    ))}
                    <td className="border-b border-line px-3 py-2 pr-4 text-right font-semibold tabular-nums lg:pr-5">
                      {x.total}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * Centro de /stock: una fila por tamaño y una columna por pedido. Tocar un
 * número abre abajo el detalle (de dónde salen y quién las tiene); sin
 * selección no hay panel. Recibe la estructura ya armada
 * (`armarTablaPorPedido`): no lee nada al tocar.
 */
export function TablaBotellasPorPedido({
  tabla,
  hayDetalleRevendedoras,
}: {
  tabla: TablaPorPedido;
  /** `false` si no se pudo leer quién tiene cada una: no se ofrece el detalle de revendedoras. */
  hayDetalleRevendedoras: boolean;
}) {
  const [seleccion, setSeleccion] = useState<Seleccion | null>(null);
  const alternar = (s: Seleccion) =>
    setSeleccion((actual) => (actual && actual.productoId === s.productoId && actual.col === s.col ? null : s));

  const filaElegida = seleccion ? tabla.filas.find((f) => f.productoId === seleccion.productoId) : undefined;

  if (tabla.filas.length === 0) {
    return (
      <Tarjeta>
        <p className="text-[16px] text-text-muted">Todavía no hay presentaciones cargadas.</p>
      </Tarjeta>
    );
  }

  return (
    <>
      <Tarjeta como="section" aria-label="Botellas por tamaño y pedido" className="flex flex-col gap-3">
        <p className="text-[14px] text-text-muted">
          En cada pedido: cuántas quedan en el depósito de las que llegaron. Tocá un número para ver quién tiene el
          resto.
        </p>
        {/* `@container` (contención de ancho) evita que `min-w-max` de la tabla ensanche la página: el scroll queda dentro de la tarjeta. */}
        <div className="@container">
          <div className="isolate -mx-4 overflow-x-auto lg:-mx-5">
            <table className="w-full min-w-[720px] border-separate border-spacing-0 text-[16px]">
              <thead>
                <tr className="text-[14px] text-text-muted">
                  <th
                    scope="col"
                    className="sticky left-0 z-10 border-b border-line bg-surface px-4 py-2 text-left font-normal lg:px-5"
                  >
                    Tamaño
                  </th>
                  {tabla.columnas.map((c) => (
                    <th
                      key={c.loteId ?? "anteriores"}
                      scope="col"
                      className={`${CELDA} py-2 font-normal whitespace-nowrap`}
                    >
                      {rotuloColumna(c)}
                    </th>
                  ))}
                  <th scope="col" className={`${CELDA} py-2 font-normal`}>
                    En depósito
                  </th>
                  <th scope="col" className={`${CELDA} bg-primary-2 py-2 font-normal`}>
                    En revendedoras
                  </th>
                  <th scope="col" className={`${CELDA} py-2 font-normal`}>
                    Total
                  </th>
                  <th scope="col" className={`${CELDA} py-2 pr-4 font-normal lg:pr-5`}>
                    Mínimo
                  </th>
                </tr>
              </thead>
              <tbody>
                {tabla.filas.map((f) => {
                  const fondo = f.quedanPocas ? "bg-warning-tint" : "bg-surface";
                  return (
                    <tr key={f.productoId} className={f.quedanPocas ? "bg-warning-tint" : ""}>
                      <th
                        scope="row"
                        className={`sticky left-0 z-10 max-w-[9rem] border-b border-line px-4 py-2 text-left align-middle font-semibold break-words text-text lg:px-5 ${fondo}`}
                      >
                        {nombreDe(f)}
                        {f.quedanPocas && (
                          <span className="block text-[13px] leading-tight font-semibold text-warning">Quedan pocas</span>
                        )}
                      </th>
                      {f.celdas.map((celda, i) => {
                        const columna = tabla.columnas[i];
                        const tiene = celda.deposito > 0 || celda.revendedoras > 0;
                        const elegida = seleccion?.productoId === f.productoId && seleccion.col === i;
                        return (
                          <td key={columna.loteId ?? "anteriores"} className={CELDA_CON_BOTON}>
                            {tiene ? (
                              <button
                                type="button"
                                aria-pressed={elegida}
                                aria-label={`${nombreDe(f)} ${deQuePedido(columna)}: ${celda.deposito} en el depósito${
                                  celda.llegaron !== null && !columna.esAnteriores ? ` de ${celda.llegaron}` : ""
                                }. Ver detalle`}
                                onClick={() => alternar({ productoId: f.productoId, col: i })}
                                className={`${BOTON_CELDA} ${elegida ? SELECCIONADA : ""}`}
                              >
                                <ContenidoCelda celda={celda} esAnteriores={columna.esAnteriores} />
                              </button>
                            ) : (
                              <div className="flex min-h-11 items-center justify-end px-3 py-1">
                                <ContenidoCelda celda={celda} esAnteriores={columna.esAnteriores} />
                              </div>
                            )}
                          </td>
                        );
                      })}
                      <td
                        className={`${CELDA} font-bold tabular-nums ${f.quedanPocas ? "text-warning" : "text-text"}`}
                      >
                        {f.deposito}
                      </td>
                      <td className={`${CELDA_CON_BOTON} bg-primary-2/40`}>
                        {hayDetalleRevendedoras && f.revendedoras > 0 ? (
                          <button
                            type="button"
                            aria-pressed={seleccion?.productoId === f.productoId && seleccion.col === "revendedoras"}
                            aria-label={`${nombreDe(f)} en revendedoras: ${f.revendedoras}. Ver detalle`}
                            onClick={() => alternar({ productoId: f.productoId, col: "revendedoras" })}
                            className={`${BOTON_CELDA} ${
                              seleccion?.productoId === f.productoId && seleccion.col === "revendedoras"
                                ? SELECCIONADA
                                : ""
                            }`}
                          >
                            <span className="text-[16px] font-semibold tabular-nums text-text">{f.revendedoras}</span>
                            <span className="text-[13px] font-medium text-primary">ver</span>
                          </button>
                        ) : (
                          <div className="flex min-h-11 items-center justify-end px-3 py-1 font-semibold tabular-nums">
                            {f.revendedoras}
                          </div>
                        )}
                      </td>
                      <td className={`${CELDA} tabular-nums text-text`}>{f.total}</td>
                      <td className={`${CELDA} pr-4 tabular-nums text-text-muted lg:pr-5`}>{f.umbralMinimo}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-background">
                  <th
                    scope="row"
                    className="sticky left-0 z-10 bg-background px-4 py-2 text-left font-semibold text-text lg:px-5"
                  >
                    Total
                  </th>
                  {tabla.totales.celdas.map((c, i) => (
                    <td key={tabla.columnas[i].loteId ?? "anteriores"} className="px-3 py-2 text-right">
                      <span className="font-bold tabular-nums text-text">{c.deposito}</span>
                      {!tabla.columnas[i].esAnteriores && c.llegaron !== null && (
                        <span className="ml-1 text-[13px] whitespace-nowrap text-text-muted tabular-nums">
                          de {c.llegaron}
                        </span>
                      )}
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right font-bold tabular-nums text-text">{tabla.totales.deposito}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums text-text">
                    {tabla.totales.revendedoras}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums text-text">{tabla.totales.total}</td>
                  <td className="px-3 py-2 pr-4 lg:pr-5" />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </Tarjeta>

      {seleccion && filaElegida && (
        <Tarjeta
          como="section"
          aria-labelledby="detalle-botellas"
          className="flex flex-col gap-4 @container"
        >
          {seleccion.col === "revendedoras" ? (
            <DetalleRevendedoras fila={filaElegida} columnas={tabla.columnas} />
          ) : (
            <DetallePedido fila={filaElegida} columna={tabla.columnas[seleccion.col]} indice={seleccion.col} />
          )}
          <div className="border-t border-line pt-3">
            <UmbralEditable
              key={filaElegida.productoId}
              productoId={filaElegida.productoId}
              umbralMinimo={filaElegida.umbralMinimo}
            />
          </div>
        </Tarjeta>
      )}
    </>
  );
}
