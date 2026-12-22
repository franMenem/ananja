"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { Pastilla } from "@/components/ui/pastilla";
import {
  CELDA_NUMERO,
  CELDA_PRIMERA_CON_LINK,
  CELDA_TEXTO,
  CELDA_TOTAL,
  ContenedorTabla,
  FILA_ENCABEZADO,
  FILA_TOTAL,
  LINK_PRIMERA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TEXTO,
  TH_TOTAL,
} from "@/components/ui/tabla";
import { fechaDeTabla, totalesClientes, type ClienteConStats } from "@/lib/dominio/clientes";
import { sinAcentos } from "@/lib/dominio/personas";
import { hoyISO } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";

export type { ClienteConStats };

/** Sin `min-w-max` (a diferencia de `TABLA`): los textos largos bajan de línea antes que deslizar. */
const TABLA_AJUSTADA = "w-full border-separate border-spacing-0 text-[16px]";
/** Columnas que en angosto se ocultan (teléfono y última compra van en la sublínea). */
const SOLO_ANCHO = "hidden @3xl:table-cell";
/** Menos relleno en angosto, para que Total y Debe entren sin deslizar. */
const COMPACTA = "@max-3xl:px-1.5";
const LETRA_ANGOSTA = "@max-3xl:text-[14px]";
const NUMERO = `${CELDA_NUMERO} ${COMPACTA} ${LETRA_ANGOSTA} whitespace-nowrap`;
const TH_PLATA = `${TH_NUMERO} ${COMPACTA}`;
const PIE = `${CELDA_TOTAL} ${COMPACTA} ${LETRA_ANGOSTA} whitespace-nowrap`;

const pesos = (centavos: number) => formatCentavos(centavos, { sinCentavosCeros: true });
const plata = (centavos: number | null) => (centavos === null ? "—" : pesos(centavos));

function Deuda({ centavos }: { centavos: number | null }) {
  if (centavos === null) return "—";
  if (centavos <= 0) return <Pastilla variante="ok">Al día</Pastilla>;
  return <span className="font-bold text-accent">{pesos(centavos)}</span>;
}

/**
 * Listado de clientes activos en tabla, con buscador (sin acentos) y fila
 * "Total" (oculta mientras se busca). Las filas llegan ya ordenadas:
 * deudores primero, después por nombre (`armarFilasClientes`). Un dato en
 * `null` no se pudo leer y se dibuja "—".
 */
export function ClientesList({ clientes, hoy = hoyISO() }: { clientes: ClienteConStats[]; hoy?: string }) {
  const [query, setQuery] = useState("");

  const buscando = query.trim() !== "";
  const filtered = useMemo(() => {
    const q = sinAcentos(query.trim());
    if (!q) return clientes;
    return clientes.filter((c) => sinAcentos(c.nombre).includes(q));
  }, [clientes, query]);

  const totales = totalesClientes(clientes);

  return (
    <div className="flex flex-col gap-4">
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Buscar por nombre"
        aria-label="Buscar cliente por nombre"
        className="min-h-12 w-full rounded-xl border border-[#d0cec8] bg-surface px-4 text-[16px] text-text placeholder:text-text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
      />

      {filtered.length === 0 ? (
        clientes.length === 0 ? (
          <div className="flex flex-col gap-2 py-8">
            <p className="font-display text-[22px] leading-[1.2] font-bold text-text">
              Todavía no cargaste ningún cliente.
            </p>
            <p className="text-[16px] text-text-muted">
              Dale de alta a un cliente para llevar su historial de compras automáticamente.
            </p>
          </div>
        ) : (
          <p className="py-6 text-[16px] text-text-muted">No hay clientes que coincidan.</p>
        )
      ) : (
        <ContenedorTabla aria-label="Clientes">
          <table className={TABLA_AJUSTADA}>
            <thead>
              <tr className={FILA_ENCABEZADO}>
                <th scope="col" className={TH_PRIMERA}>
                  Cliente
                </th>
                <th scope="col" className={`${TH_TEXTO} ${SOLO_ANCHO}`}>
                  Teléfono
                </th>
                <th scope="col" className={`${TH_NUMERO} ${SOLO_ANCHO}`}>
                  Compras
                </th>
                <th scope="col" className={`${TH_NUMERO} ${SOLO_ANCHO}`}>
                  Última compra
                </th>
                <th scope="col" className={TH_PLATA}>
                  <span className="@3xl:hidden">Total</span>
                  <span className="hidden @3xl:inline">Total comprado</span>
                </th>
                <th scope="col" className={TH_PLATA}>
                  Debe
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((cliente) => {
                const ultima = cliente.ultimaCompra ? fechaDeTabla(cliente.ultimaCompra, hoy) : "—";
                return (
                  <tr key={cliente.id}>
                    <th scope="row" className={`${CELDA_PRIMERA_CON_LINK} @3xl:max-w-[18rem]`}>
                      <Link
                        prefetch={false}
                        href={`/clientes/${cliente.id}`}
                        className={`${LINK_PRIMERA} @max-3xl:pr-1.5 @max-xs:pl-3`}
                      >
                        <span className="flex min-w-[4.5rem] @3xl:min-w-[11rem] flex-col gap-0.5">
                          <span className="text-primary [overflow-wrap:anywhere]">{cliente.nombre}</span>
                          <span className="text-[13px] font-normal text-text-muted @3xl:hidden">
                            {cliente.telefono ? `${cliente.telefono} · ` : ""}última: {ultima}
                          </span>
                        </span>
                      </Link>
                    </th>
                    <td className={`${CELDA_TEXTO} ${SOLO_ANCHO} whitespace-nowrap`}>{cliente.telefono || "—"}</td>
                    <td className={`${CELDA_NUMERO} ${SOLO_ANCHO}`}>{cliente.cantidadCompras ?? "—"}</td>
                    <td className={`${CELDA_NUMERO} ${SOLO_ANCHO} whitespace-nowrap`}>{ultima}</td>
                    <td className={NUMERO}>{plata(cliente.totalCentavos)}</td>
                    <td className={NUMERO}>
                      <Deuda centavos={cliente.deudaCentavos} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {!buscando && (
              <tfoot>
                <tr className={FILA_TOTAL}>
                  <th scope="row" className={TH_TOTAL}>
                    Total
                  </th>
                  <td className={SOLO_ANCHO} />
                  <td className={`${CELDA_TOTAL} ${SOLO_ANCHO}`}>{totales.compras ?? "—"}</td>
                  <td className={SOLO_ANCHO} />
                  <td className={PIE}>{plata(totales.totalCentavos)}</td>
                  <td className={PIE}>{plata(totales.deudaCentavos)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </ContenedorTabla>
      )}
    </div>
  );
}
