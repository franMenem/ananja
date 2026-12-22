"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { Pastilla } from "@/components/ui/pastilla";
import {
  CELDA_NUMERO,
  CELDA_PRIMERA_CON_LINK,
  CELDA_TOTAL,
  ContenedorTabla,
  FILA_ENCABEZADO,
  FILA_TOTAL,
  LINK_PRIMERA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TOTAL,
} from "@/components/ui/tabla";
import {
  estadoDeudaDeFila,
  sinAcentos,
  textoDeudaDeFila,
  totalesDeLista,
  type EstadoDeudaDeFila,
  type FilaRevendedora,
} from "@/lib/dominio/personas";
import { fechaDeTabla } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";

/** Columnas que solo se ven con 48rem de contenedor o más. */
const SOLO_ANCHO = "hidden @3xl:table-cell";

function hrefFicha(f: FilaRevendedora): string {
  // `?rol=coordinador`: pista para que la ficha pida solo su tanda.
  return f.esCoordinadora ? `/revendedores/${f.id}?rol=coordinador` : `/revendedores/${f.id}`;
}

function textoRolDeFila(f: FilaRevendedora): string | null {
  if (f.esCoordinadora) return f.aCargo === null ? "Coordinadora" : `Coordinadora · ${f.aCargo} a cargo`;
  return f.esAdmin ? "Admin" : null;
}

const Raya = () => <span className="text-text-muted">—</span>;

/** Cantidad de una celda: el 0 y lo desconocido se ven como "—". */
function Cantidad({ n }: { n: number | null }) {
  return n === null || n === 0 ? <Raya /> : <>{n}</>;
}

function CeldaDebe({ estado }: { estado: EstadoDeudaDeFila }) {
  switch (estado.tipo) {
    case "debe":
      return (
        <>
          <span className="whitespace-nowrap">{formatCentavos(estado.debeCentavos)}</span>
          {estado.porConfirmarCentavos !== null && (
            <span className="block text-[13px] text-text-muted">
              {formatCentavos(estado.porConfirmarCentavos)} por confirmar
            </span>
          )}
        </>
      );
    case "confirmar":
      return <span className="text-text-muted">{formatCentavos(estado.porConfirmarCentavos)} por confirmar</span>;
    case "al-dia":
      return <Pastilla variante="ok">Al día</Pastilla>;
    case "sin-confirmar":
      return (
        <>
          <span className="whitespace-nowrap">{formatCentavos(estado.debeCentavos)}</span>
          <span className="block text-[13px] text-text-muted">por confirmar: no se pudo leer</span>
        </>
      );
    case "desconocida":
      return <Raya />;
  }
}

/**
 * Tabla de `/revendedores` con buscador por nombre (sin acentos). Con 48rem de
 * contenedor: nombre, una columna por tamaño, total, debe y última entrega.
 * Más angosto, la deuda y la última entrega pasan debajo del nombre.
 */
export function ListaRevendedores({
  filas,
  tamanos,
  anioActual,
  incompleta,
  stockLeido,
  resumenLeido,
}: {
  /** Ya ordenadas. */
  filas: FilaRevendedora[];
  /** Columnas por tamaño (vacío si no se pudieron leer los productos). */
  tamanos: { id: string; etiqueta: string }[];
  anioActual: string;
  /** Falló la lectura de alguna de las personas: sin fila Total. */
  incompleta: boolean;
  stockLeido: boolean;
  resumenLeido: boolean;
}) {
  const [busqueda, setBusqueda] = useState("");

  const q = sinAcentos(busqueda.trim());
  const visibles = useMemo(() => (q ? filas.filter((f) => sinAcentos(f.nombre).includes(q)) : filas), [filas, q]);
  const totales = totalesDeLista(filas, resumenLeido, stockLeido);

  return (
    <div className="flex flex-col gap-4">
      <input
        type="search"
        value={busqueda}
        onChange={(e) => setBusqueda(e.target.value)}
        placeholder="Buscar por nombre"
        aria-label="Buscar revendedora por nombre"
        className="min-h-12 w-full rounded-xl border border-[#d0cec8] bg-surface px-4 text-[16px] text-text placeholder:text-text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
      />

      {filas.length === 0 ? (
        !incompleta && <p className="py-6 text-[16px] text-text-muted">Todavía no hay ninguna revendedora.</p>
      ) : visibles.length === 0 ? (
        <p className="py-6 text-[16px] text-text-muted">No hay nadie con ese nombre.</p>
      ) : (
        <>
          <ContenedorTabla aria-label="Revendedoras">
            <table className="w-full border-separate border-spacing-0 text-[16px] @3xl:min-w-max">
              <thead>
                <tr className={FILA_ENCABEZADO}>
                  <th scope="col" className={TH_PRIMERA}>
                    Nombre
                  </th>
                  {tamanos.map((t) => (
                    <th key={t.id} scope="col" className={TH_NUMERO}>
                      {t.etiqueta}
                    </th>
                  ))}
                  <th scope="col" className={TH_NUMERO}>
                    Total
                  </th>
                  <th scope="col" className={`${TH_NUMERO} ${SOLO_ANCHO}`}>
                    Debe
                  </th>
                  <th scope="col" className={`${TH_NUMERO} ${SOLO_ANCHO}`}>
                    Última entrega
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((f) => {
                  const deuda = estadoDeudaDeFila(f.debeCentavos, f.porConfirmarCentavos);
                  const rol = textoRolDeFila(f);
                  const ultima = f.ultimaEntrega === null ? null : fechaDeTabla(f.ultimaEntrega, anioActual);
                  const sublineaCelular = [
                    // Una coordinadora no tiene deuda propia: no se escribe "—".
                    f.esCoordinadora ? null : textoDeudaDeFila(deuda),
                    rol,
                    f.dadaDeBaja ? "Dada de baja" : null,
                    `última: ${ultima ?? "—"}`,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <tr key={f.id} data-persona={f.id}>
                      <th scope="row" className={CELDA_PRIMERA_CON_LINK}>
                        <Link prefetch={false} href={hrefFicha(f)} className={`${LINK_PRIMERA} hover:bg-background`}>
                          <span className="flex min-w-[6rem] flex-col">
                            <span className="text-primary">
                              {f.nombre}
                              {f.dadaDeBaja && (
                                <span className="hidden @3xl:block">
                                  <Pastilla variante="neutra">Dada de baja</Pastilla>
                                </span>
                              )}
                            </span>
                            {rol && <span className="hidden text-[13px] font-normal text-text-muted @3xl:block">{rol}</span>}
                            <span className="text-[13px] leading-snug font-normal text-text-muted @3xl:hidden">
                              {sublineaCelular}
                            </span>
                          </span>
                        </Link>
                      </th>
                      {tamanos.map((t) => (
                        <td key={t.id} className={CELDA_NUMERO}>
                          <Cantidad n={f.botellas === null ? null : (f.botellas[t.id] ?? 0)} />
                        </td>
                      ))}
                      <td className={`${CELDA_NUMERO} font-bold`}>
                        {f.total === null || (f.esCoordinadora && f.total === 0) ? <Raya /> : f.total}
                      </td>
                      <td className={`${CELDA_NUMERO} ${SOLO_ANCHO}`}>
                        <CeldaDebe estado={deuda} />
                      </td>
                      <td className={`${CELDA_NUMERO} ${SOLO_ANCHO} whitespace-nowrap text-text-muted`}>{ultima ?? "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
              {!q && !incompleta && (
                <tfoot>
                  <tr className={FILA_TOTAL}>
                    <th scope="row" className={TH_TOTAL}>
                      Total
                    </th>
                    {tamanos.map((t) => (
                      <td key={t.id} className={CELDA_TOTAL}>
                        {totales.porProducto === null ? "—" : (totales.porProducto[t.id] ?? 0)}
                      </td>
                    ))}
                    <td className={CELDA_TOTAL}>{totales.total ?? "—"}</td>
                    <td className={`${CELDA_TOTAL} ${SOLO_ANCHO} whitespace-nowrap`}>
                      {totales.debeCentavos === null ? "—" : formatCentavos(totales.debeCentavos)}
                    </td>
                    <td className={`${CELDA_TOTAL} ${SOLO_ANCHO}`} />
                  </tr>
                </tfoot>
              )}
            </table>
          </ContenedorTabla>
          <p className="text-[14px] text-text-muted">
            Cuántas botellas tiene cada una en la mano. Tocá el nombre para ver de qué pedido son y sus movimientos.
          </p>
        </>
      )}
    </div>
  );
}
