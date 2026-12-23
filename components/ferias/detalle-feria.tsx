"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { BotonAccion } from "@/components/boton-accion";
import { BottomSheet } from "@/components/bottom-sheet";
import { EliminarFeria } from "@/components/ferias/eliminar-feria";
import { ParticipanteFeria } from "@/components/ferias/participante-feria";
import { Aviso } from "@/components/ui/aviso";
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { MensajeError } from "@/components/ui/campo";
import { EncabezadoPantalla } from "@/components/ui/encabezado-pantalla";
import { LinkBoton } from "@/components/ui/link-boton";
import { Pastilla } from "@/components/ui/pastilla";
import {
  CELDA_TOTAL,
  ContenedorTabla,
  FILA_ENCABEZADO,
  FILA_TOTAL,
  TABLA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TOTAL,
} from "@/components/ui/tabla";
import type { FeriaRow, ParticipanteFeriaRow, ProductoParticipanteRow } from "@/lib/data/ferias";
import { conLimite } from "@/lib/con-limite";
import { esCorte, MENSAJE_NO_SABEMOS } from "@/lib/dominio/corte";
import { mensajeErrorFeria } from "@/lib/dominio/feria";
import { feriaAbierta, revendedorasDisponibles, sePuedeCerrarFeria, totalesFeria } from "@/lib/dominio/feria-admin";
import { textoPartesCerradas, type CuentasFeria } from "@/lib/dominio/feria-precio-eliminar";
import { totalesTablaFeria } from "@/lib/dominio/feria-tabla";
import { feriaAgregarParticipante, feriaCerrar, feriaReabrir } from "@/lib/ferias";
import { formatFecha } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import { createClient } from "@/lib/supabase/client";

type Props = {
  feria: FeriaRow;
  participantes: ParticipanteFeriaRow[];
  /** `vendedorId -> productos` de cada participante; `null` = no se pudieron leer. */
  productosPorPersona: Record<string, ProductoParticipanteRow[] | null>;
  /** Lo que se le cobra a cada una y su deuda; `null` = no se pudo leer. */
  cuentas: CuentasFeria | null;
  /** Revendedoras activas (de ahí salen las que se pueden sumar); `null` = no se pudieron leer. */
  revendedoras: { id: string; nombre: string }[] | null;
  /** Productos activos (para "Cargar degustación"); `null` = no se pudieron leer. */
  productosActivos?: { id: string; nombre: string }[] | null;
  /** Aviso arriba de todo (p. ej. la degustación no se pudo cargar). */
  avisoDegustacion?: string | null;
};

/** Detalle de una feria para el admin: totales, participantes y acciones. */
export function DetalleFeria({
  feria,
  participantes,
  productosPorPersona,
  cuentas,
  revendedoras,
  productosActivos = [],
  avisoDegustacion = null,
}: Props) {
  const router = useRouter();
  const abierta = feriaAbierta(feria.estado);
  const totales = totalesFeria(participantes);
  const puedeCerrar = sePuedeCerrarFeria(feria.estado, totales.pendientes);
  const disponibles = revendedoras === null ? null : revendedorasDisponibles(revendedoras, participantes);
  const suma = totalesTablaFeria(participantes);
  const partesCerradas = textoPartesCerradas(participantes);

  const [sumando, setSumando] = useState(false);
  const [trabajando, setTrabajando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Candado contra el doble toque (el estado no alcanza: es del próximo render).
  const candado = useRef(false);

  async function ejecutar(
    clave: string,
    accion: () => PromiseLike<{ error: { message: string; code?: string } | null }>,
  ) {
    if (candado.current) return false;
    candado.current = true;
    setTrabajando(clave);
    setError(null);
    // Nunca lanza ni queda esperando: a los 20 s es un corte.
    const { error: rpcError } = await conLimite(Promise.resolve().then(accion));
    candado.current = false;
    setTrabajando(null);
    if (rpcError) {
      if (esCorte(rpcError) || rpcError.code === "57014") {
        setError(MENSAJE_NO_SABEMOS);
      } else setError(mensajeErrorFeria(rpcError.message));
      return false;
    }
    router.refresh();
    return true;
  }

  async function sumar(vendedorId: string) {
    const ok = await ejecutar(vendedorId, () => feriaAgregarParticipante(createClient(), feria.id, vendedorId));
    if (ok) setSumando(false);
  }

  return (
    <div className="flex flex-col gap-6 pb-8">
      <EncabezadoPantalla
        titulo={feria.nombre}
        pregunta={[formatFecha(feria.fecha), feria.lugar].filter(Boolean).join(" · ")}
        acciones={<Pastilla variante={abierta ? "ok" : "neutra"}>{abierta ? "Abierta" : "Cerrada"}</Pastilla>}
      />

      {avisoDegustacion && <Aviso role="alert">{avisoDegustacion}</Aviso>}

      {feria.nota && <p className="text-[15px] text-text-muted">{feria.nota}</p>}

      {error && !sumando && <MensajeError>{error}</MensajeError>}

      <div className="flex flex-wrap gap-2">
        {abierta && (
          <>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setSumando(true);
              }}
              className={`${BOTON_PRIMARIO} flex px-4`}
            >
              + Sumar participante
            </button>
            <LinkBoton href={`/ferias/${feria.id}/editar`} className={`${BOTON_SECUNDARIO} flex px-4`}>
              Editar
            </LinkBoton>
            <BotonAccion
              cargando={trabajando === "cerrar"}
              textoCargando="Cerrando…"
              disabled={!puedeCerrar}
              onClick={() => ejecutar("cerrar", () => feriaCerrar(createClient(), feria.id))}
              className={`${BOTON_SECUNDARIO} flex px-4`}
            >
              Cerrar feria
            </BotonAccion>
          </>
        )}
        {!abierta && (
          <BotonAccion
            cargando={trabajando === "reabrir"}
            textoCargando="Reabriendo…"
            onClick={() => ejecutar("reabrir", () => feriaReabrir(createClient(), feria.id))}
            className={`${BOTON_SECUNDARIO} flex px-4`}
          >
            Reabrir feria
          </BotonAccion>
        )}
      </div>
      {abierta && !puedeCerrar && totales.pendientes > 0 && (
        <p className="-mt-3 text-[14px] text-text-muted">
          Para cerrar la feria, todas tienen que cerrar su participación (faltan {totales.pendientes}).
        </p>
      )}
      {abierta && totales.participantes === 0 && (
        <p className="-mt-3 text-[14px] text-text-muted">Todavía no sumaste a nadie.</p>
      )}

      <section className="flex flex-col gap-3" aria-label="Participantes">
        {totales.participantes > 0 && (
          <h2 className="text-[17px] font-semibold text-text">
            Participantes ({totales.cerradas} de {totales.participantes} cerraron)
          </h2>
        )}
        {/* "Vendido $" va pegado al nombre: al final quedaba fuera de la vista en el celular. */}
        <ContenedorTabla
          abajo={
            suma.degustadas === 0 ? undefined : (
              <p className="text-[14px] text-text-muted">{suma.degustadas ?? "—"} para degustación</p>
            )
          }
        >
          <table className={TABLA}>
            <thead>
              <tr className={FILA_ENCABEZADO}>
                <th scope="col" className={TH_PRIMERA}>Participante</th>
                <th scope="col" className={TH_NUMERO}>Vendido $</th>
                <th scope="col" className={TH_NUMERO}>Llevó</th>
                <th scope="col" className={TH_NUMERO}>Vendió</th>
                <th scope="col" className={TH_NUMERO}>Devolvió</th>
                <th scope="col" className={TH_NUMERO}>Falta</th>
              </tr>
            </thead>
            <tbody>
              {participantes.map((p) => {
                const id = p.vendedor_id ?? "";
                return (
                  <ParticipanteFeria
                    key={id}
                    feriaId={feria.id}
                    feriaAbierta={abierta}
                    participante={p}
                    productos={id in productosPorPersona ? productosPorPersona[id] : []}
                    productosActivos={productosActivos}
                    cuentas={cuentas}
                  />
                );
              })}
            </tbody>
            <tfoot>
              <tr className={FILA_TOTAL}>
                <th scope="row" className={TH_TOTAL}>Total</th>
                <td className={`${CELDA_TOTAL} whitespace-nowrap`}>
                  {suma.totalVendidoCentavos === null ? "—" : formatCentavos(suma.totalVendidoCentavos)}
                </td>
                <td className={CELDA_TOTAL}>{suma.entregadas ?? "—"}</td>
                <td className={CELDA_TOTAL}>{suma.vendidas ?? "—"}</td>
                <td className={CELDA_TOTAL}>{suma.devueltas ?? "—"}</td>
                <td className={CELDA_TOTAL}>{suma.faltan ?? "—"}</td>
              </tr>
            </tfoot>
          </table>
        </ContenedorTabla>
      </section>

      {abierta && cuentas === null && (
        <Aviso role="alert">
          No se pudo cargar lo que le cobrás a cada una. Recargá la página para cambiarlo o para eliminar la feria.
        </Aviso>
      )}
      {abierta && partesCerradas && <p className="text-[14px] text-text-muted">{partesCerradas}</p>}
      {abierta && !partesCerradas && cuentas && (
        <EliminarFeria feria={feria} participantes={participantes} cuentas={cuentas} />
      )}

      <BottomSheet open={sumando} onClose={() => setSumando(false)} bloqueada={trabajando !== null} ariaLabel="Sumar participante" anchoMaximo="sm:max-w-lg">
        <div className="flex flex-col gap-4">
          <h2 className="text-[18px] font-semibold text-text">¿A quién sumás?</h2>
          {disponibles === null ? (
            <Aviso role="alert">No se pudo cargar la lista de revendedoras. Recargá la página para sumar a alguien.</Aviso>
          ) : disponibles.length === 0 ? (
            <p className="text-[15px] text-text-muted">No hay más revendedoras para sumar.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {disponibles.map((r) => (
                <li key={r.id}>
                  <BotonAccion
                    cargando={trabajando === r.id}
                    textoCargando="Sumando…"
                    disabled={trabajando !== null}
                    onClick={() => sumar(r.id)}
                    className={`${BOTON_SECUNDARIO} flex w-full px-4`}
                  >
                    {r.nombre}
                  </BotonAccion>
                </li>
              ))}
            </ul>
          )}
          {error && <MensajeError>{error}</MensajeError>}
          <button
            type="button"
            disabled={trabajando !== null}
            onClick={() => setSumando(false)}
            className={`${BOTON_SECUNDARIO} flex w-full px-4`}
          >
            Cerrar
          </button>
        </div>
      </BottomSheet>
    </div>
  );
}
