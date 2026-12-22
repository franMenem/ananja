"use client";

import { useState } from "react";

import { claseChip } from "@/components/ui/chip";
import { Tarjeta } from "@/components/ui/tarjeta";
import type { Celda, TablaPorLote } from "@/lib/dominio/botellas-por-lote";
import { formatFechaSinAnio } from "@/lib/fechas";
import { capitalizar, concordar, envase } from "@/lib/negocio";

type Periodo = "mes" | "todo";

const PERIODOS: { valor: Periodo; texto: string }[] = [
  { valor: "mes", texto: "Este mes" },
  { valor: "todo", texto: "Todo" },
];

/** Número grande (vendidas) y, en gris, cuántas de ese lote todavía tiene. */
function CeldaNumero({ celda, periodo }: { celda: Celda; periodo: Periodo }) {
  const vendidas = periodo === "mes" ? celda.vendidasMes : celda.vendidasTodo;
  return (
    <div className="flex flex-col items-end leading-tight">
      <span className={`text-[18px] font-semibold tabular-nums ${vendidas === 0 ? "text-text-muted" : "text-text"}`}>
        {vendidas}
      </span>
      <span className="min-h-[1.1em] text-[13px] whitespace-nowrap text-text-muted tabular-nums">
        {celda.quedan > 0 ? `quedan ${celda.quedan}` : ""}
      </span>
    </div>
  );
}

const CELDA = "px-3 py-2 text-right align-top";

/**
 * Tarjeta "Botellas vendidas por lote" de `/revendedores`: una fila por
 * persona, hasta 3 pedidos (lotes) activos + "Anteriores" + "Total". Los
 * chips cambian solo el número de vendidas ("Este mes" / "Todo"); "quedan N"
 * (lo que todavía tiene de ese pedido) no cambia. En celular la tabla se
 * desliza hacia el costado con el nombre fijo. `tabla` es `null` si el
 * cálculo falló.
 */
export function TablaBotellasPorLote({ tabla }: { tabla: TablaPorLote | null }) {
  const [periodo, setPeriodo] = useState<Periodo>("mes");
  const titulo = `${capitalizar(envase(2))} ${concordar("vendidos", "vendidas")} por lote`;

  return (
    <Tarjeta como="section" className="flex flex-col gap-3">
      {/* `@container` (contención de ancho) evita que `min-w-max` de la tabla ensanche la página: el scroll queda dentro de la tarjeta. */}
      <div className="flex flex-col gap-3 @container">
        <h2 className="text-[20px] leading-tight font-semibold text-text">{titulo}</h2>

        {tabla === null ? (
          <p className="text-[16px] text-text-muted">No se pudo calcular.</p>
        ) : tabla.filas.length === 0 ? (
          <p className="text-[16px] text-text-muted">Todavía no hay ventas ni botellas en manos.</p>
        ) : (
          <>
            <div role="group" aria-label="Período" className="flex flex-wrap gap-2">
              {PERIODOS.map((p) => (
                <button
                  key={p.valor}
                  type="button"
                  aria-pressed={periodo === p.valor}
                  onClick={() => setPeriodo(p.valor)}
                  className={claseChip(periodo === p.valor)}
                >
                  {p.texto}
                </button>
              ))}
            </div>

            <div className="isolate -mx-4 overflow-x-auto lg:-mx-5">
              <table className="w-full min-w-max border-separate border-spacing-0 text-[16px]">
                <thead>
                  <tr className="text-[14px] text-text-muted">
                    <th
                      scope="col"
                      className="sticky left-0 z-10 border-b border-line bg-surface px-4 py-2 text-left font-normal lg:px-5"
                    >
                      Nombre
                    </th>
                    {tabla.lotes.map((l) => (
                      <th key={l.id} scope="col" className={`${CELDA} border-b border-line font-normal whitespace-nowrap`}>
                        {l.fecha ? `Pedido del ${formatFechaSinAnio(l.fecha)}` : "Pedido sin fecha"}
                      </th>
                    ))}
                    <th scope="col" className={`${CELDA} border-b border-line font-normal`}>
                      Anteriores
                    </th>
                    <th scope="col" className={`${CELDA} border-b border-line pr-4 font-normal lg:pr-5`}>
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {tabla.filas.map((f) => (
                    <tr key={f.personaId}>
                      <th
                        scope="row"
                        className="sticky left-0 z-10 border-b border-line bg-surface px-4 py-2 text-left align-top font-semibold text-text lg:px-5"
                      >
                        {/* Corta entre palabras; parte una palabra solo si sola no entra. */}
                        <span className="block w-max max-w-[14rem] break-words @max-md:max-w-[7rem]">{f.nombre}</span>
                      </th>
                      {f.celdas.map((c, i) => (
                        <td key={tabla.lotes[i].id} className={`${CELDA} border-b border-line`}>
                          <CeldaNumero celda={c} periodo={periodo} />
                        </td>
                      ))}
                      <td className={`${CELDA} border-b border-line`}>
                        <CeldaNumero celda={f.anteriores} periodo={periodo} />
                      </td>
                      <td className={`${CELDA} border-b border-line pr-4 lg:pr-5`}>
                        <CeldaNumero celda={f.total} periodo={periodo} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-background">
                    <th
                      scope="row"
                      className="sticky left-0 z-10 bg-background px-4 py-2 text-left align-top font-semibold text-text lg:px-5"
                    >
                      Total
                    </th>
                    {tabla.totales.celdas.map((c, i) => (
                      <td key={tabla.lotes[i].id} className={CELDA}>
                        <CeldaNumero celda={c} periodo={periodo} />
                      </td>
                    ))}
                    <td className={CELDA}>
                      <CeldaNumero celda={tabla.totales.anteriores} periodo={periodo} />
                    </td>
                    <td className={`${CELDA} pr-4 lg:pr-5`}>
                      <CeldaNumero celda={tabla.totales.total} periodo={periodo} />
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <p className="text-[14px] text-text-muted">
              Anteriores: los demás pedidos y las entregas viejas sin pedido. Incluye lo que todavía tienen en manos.
            </p>
          </>
        )}
      </div>
    </Tarjeta>
  );
}
