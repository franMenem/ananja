"use client";

import Link from "next/link";
import { Fragment, useState } from "react";

import { EliminarEntregaAccion } from "@/components/revendedores/eliminar-entrega-accion";
import { LoteLink } from "@/components/revendedores/ficha/lote-link";
import { LinkBoton } from "@/components/ui/link-boton";
import {
  BLOQUE_FIJO_VISIBLE,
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
import { NOTA_AUTOMATICA, NOTA_SIN_COMPROBAR, textoBotellas } from "@/lib/dominio/corregir-entrega";
import {
  ENTREGAS_COORDINADORA_VISIBLES,
  type EntregasCoordinadora as Entregas,
  type FilaEntregaCoordinadora,
} from "@/lib/dominio/entregas-coordinador";
import { etiquetaEntregaAutomatica } from "@/lib/dominio/venta-directa";
import { fechaDeTabla } from "@/lib/fechas";
import { envase } from "@/lib/negocio";

export type EntregasCoordinadoraProps = {
  /** `null` si la lectura falló (se avisa, no se dice "no hay entregas"). */
  entregas: Entregas | null;
  anioActual: string;
};

/** Menos margen lateral con la tarjeta angosta, para que entre a 320. */
const FINA = "@max-xl:px-2";

const LINK = "inline-flex min-h-11 items-center text-[15px] font-semibold text-primary hover:underline";

/**
 * "Lo que pasó" en la ficha admin de una coordinadora: qué le entregó a cada
 * revendedora, como tabla cuya fila se abre (productos, pedidos, quién la
 * cargó y link a la ficha). El armado y el orden están en
 * `lib/dominio/entregas-coordinador.ts`. Las `ENTREGAS_COORDINADORA_VISIBLES`
 * más recientes se ven de entrada; el resto está en el DOM con `hidden`.
 * El total es el de todas las entregas, no la suma de las filas visibles.
 */
export function EntregasCoordinadora({ entregas, anioActual }: EntregasCoordinadoraProps) {
  const [expandido, setExpandido] = useState(false);
  const [abiertas, setAbiertas] = useState<ReadonlySet<string>>(new Set());

  const alternar = (id: string) =>
    setAbiertas((previas) => {
      const nuevas = new Set(previas);
      if (!nuevas.delete(id)) nuevas.add(id);
      return nuevas;
    });

  const filas = entregas?.filas ?? [];
  const anteriores = Math.max(filas.length - ENTREGAS_COORDINADORA_VISIBLES, 0);

  return (
    <section aria-labelledby="coord-paso" className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-col gap-1">
        <h2 id="coord-paso" className="text-[20px] leading-tight font-semibold text-text">
          Lo que pasó
        </h2>
        <p className="text-[14px] text-text-muted">Entregas y devoluciones a sus revendedoras.</p>
      </div>
      {entregas === null ? (
        <p role="alert" className="py-2 text-[16px] text-text-muted">
          No se pudieron cargar las entregas.
        </p>
      ) : filas.length === 0 ? (
        <p className="py-2 text-[16px] text-text-muted">Todavía no hay entregas a sus revendedoras.</p>
      ) : (
        <>
          <ContenedorTabla aria-labelledby="coord-paso" abajo={<Notas entregas={entregas} />}>
            <table className={TABLA_AJUSTADA}>
              <thead>
                <tr className={FILA_ENCABEZADO}>
                  <th scope="col" className={`${TH_PRIMERA} ${FINA} w-px`}>
                    Fecha
                  </th>
                  <th scope="col" className={`${TH_TEXTO} ${FINA}`}>
                    Qué pasó
                  </th>
                  <th scope="col" className={`${TH_NUMERO} ${FINA} w-px`}>
                    Botellas
                  </th>
                </tr>
              </thead>
              <tbody>
                {filas.map((f, i) => (
                  <Entrega
                    key={f.id}
                    fila={f}
                    anioActual={anioActual}
                    oculta={!expandido && i >= ENTREGAS_COORDINADORA_VISIBLES}
                    abierta={abiertas.has(f.id)}
                    alternar={() => alternar(f.id)}
                  />
                ))}
              </tbody>
              <tfoot>
                <tr className={FILA_TOTAL}>
                  <th scope="row" colSpan={2} className={`${TH_TOTAL} ${FINA}`}>
                    Entregadas en total
                  </th>
                  <td className={`${CELDA_TOTAL} ${FINA} @xl:whitespace-nowrap`}>
                    {entregas.totalBotellas} {envase(entregas.totalBotellas)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </ContenedorTabla>
          {!expandido && anteriores > 0 && (
            <button type="button" onClick={() => setExpandido(true)} className={`${LINK} self-start`}>
              Ver las anteriores ({anteriores})
            </button>
          )}
        </>
      )}
    </section>
  );
}

/** Lo que aclara o desglosa el total; `null` si no hay nada que decir. */
function Notas({ entregas }: { entregas: Entregas }) {
  if (!entregas.hayAutomaticas && entregas.totalPorProducto.length <= 1) return null;
  return (
    <div className="flex flex-col gap-0.5 text-[14px] text-text-muted">
      {entregas.totalPorProducto.length > 1 && (
        <p>{entregas.totalPorProducto.map((t) => `${t.cantidad} × ${t.productoNombre}`).join(" · ")}</p>
      )}
      {entregas.hayAutomaticas && (
        <p>No cuenta lo que las revendedoras agarraron solas del depósito (entregas automáticas).</p>
      )}
    </div>
  );
}

function Entrega({
  fila,
  anioActual,
  oculta,
  abierta,
  alternar,
}: {
  fila: FilaEntregaCoordinadora;
  anioActual: string;
  oculta: boolean;
  abierta: boolean;
  alternar: () => void;
}) {
  const esDevolucion = fila.tipo === "devolucion";
  const botellas = fila.items.reduce((acc, it) => acc + it.cantidad, 0);
  const idDetalle = `entrega-coord-${fila.id}`;

  return (
    <Fragment>
      <tr hidden={oculta}>
        <th scope="row" className={`${CELDA_PRIMERA} ${FINA}`}>
          <span className="block @xl:whitespace-nowrap">{fechaDeTabla(fila.fecha, anioActual)}</span>
          <button
            type="button"
            aria-expanded={abierta}
            aria-controls={idDetalle}
            onClick={alternar}
            className={`${LINK} min-w-11 font-normal`}
          >
            Detalle
          </button>
        </th>
        <td className={`${CELDA_TEXTO} ${FINA} [overflow-wrap:anywhere] text-text`}>
          {esDevolucion ? `Devolvió ${fila.revendedoraNombre}` : `A ${fila.revendedoraNombre}`}
        </td>
        <td className={`${CELDA_NUMERO} ${FINA} font-bold`}>
          {esDevolucion ? "−" : "+"}
          {botellas}
        </td>
      </tr>
      <tr id={idDetalle} hidden={oculta || !abierta}>
        <td colSpan={3} className="border-b border-line p-0">
          <div className={BLOQUE_FIJO_VISIBLE}>
            <div className="flex flex-col gap-2 px-4 py-3 text-[14px] break-words text-text-muted lg:px-5">
              {fila.items.map((it, i) => (
                <p key={i}>
                  <span className="text-text">
                    <span className="tabular-nums">{it.cantidad}</span> × {it.productoNombre}
                  </span>
                  {" · "}
                  <LoteLink loteId={it.loteId} fecha={it.loteFecha} />
                </p>
              ))}
              {fila.automatica && <p>{etiquetaEntregaAutomatica(fila.tipo, true)}</p>}
              {fila.automatica && <p>{NOTA_AUTOMATICA}</p>}
              {!fila.automatica && fila.items.length === 0 && <p>{NOTA_SIN_COMPROBAR}</p>}
              {fila.cargadaPor !== null && <p>la cargó {fila.cargadaPor}</p>}
              {/* Sin las ventas de todo el equipo: si tiene, el rechazo lo da la base. */}
              {!fila.automatica && fila.items.length > 0 && (
                <div className="flex flex-wrap items-center gap-4">
                  {!esDevolucion && (
                    <LinkBoton
                      href={`/revendedores/${fila.revendedoraId}/entregas/${fila.id}/corregir`}
                      prefetch={false}
                      className={`${LINK} min-w-11`}
                    >
                      Corregir
                    </LinkBoton>
                  )}
                  <EliminarEntregaAccion
                    entregaId={fila.id}
                    tipo={fila.tipo}
                    botellas={textoBotellas(
                      fila.items.map((it) => ({
                        cantidad: it.cantidad,
                        nombre: it.productoNombre === "?" ? null : it.productoNombre,
                      })),
                    )}
                    fecha={fila.fecha}
                    nombre={fila.revendedoraNombre}
                  />
                </div>
              )}
              <Link prefetch={false} href={`/revendedores/${fila.revendedoraId}`} className={`${LINK} self-start`}>
                Ver ficha de {fila.revendedoraNombre}
              </Link>
            </div>
          </div>
        </td>
      </tr>
    </Fragment>
  );
}
