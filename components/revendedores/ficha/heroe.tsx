import { Pastilla } from "@/components/ui/pastilla";
import { Tarjeta } from "@/components/ui/tarjeta";
import { estadoDeudaHero } from "@/lib/dominio/deuda-hero";
import { textoBotellas } from "@/lib/dominio/personas";
import { formatCentavos } from "@/lib/money";
import { NEGOCIO } from "@/lib/negocio";

const PASTILLA_LARGA = "max-w-full whitespace-normal! leading-snug!";

/**
 * Recuadro de plata de la ficha de una revendedora: "Le debe a Ananja", lo que
 * ya pagó y lo que vendió este mes. Rojo solo si debe algo; con 0 el número es
 * normal y va con "Al día". Si hay un pago informado sin confirmar, se avisa
 * en azul. Un dato que no se pudo leer (`null`) se ve como "—".
 */
export function HeroeRevendedora({
  debeCentavos,
  pendienteCentavos,
  rendidoCentavos,
  encargadoNombre = null,
  encargadoIlegible = false,
  vendidasEnElMes,
  espacioApagado = false,
}: {
  debeCentavos: number | null;
  /** `null`: no se pudieron leer los pagos. */
  pendienteCentavos: number | null;
  rendidoCentavos: number | null;
  /** Quien confirma los pagos: su encargado, o `null` si es Ananja. */
  encargadoNombre?: string | null;
  /** No se pudo leer quién es: no se nombra a nadie (ni a Ananja). */
  encargadoIlegible?: boolean;
  /** `undefined` = no se muestra; `null` = no se pudo leer. */
  vendidasEnElMes?: number | null;
  /** Admin con el espacio de revendedor apagado: no tiene deuda en la base. */
  espacioApagado?: boolean;
}) {
  const debe = espacioApagado ? null : debeCentavos;
  const deuda = debe === null || pendienteCentavos === null ? null : estadoDeudaHero(debe, pendienteCentavos);
  const rojo = deuda !== null && (deuda.tipo === "debe" || deuda.tipo === "parcial");
  const confirma = encargadoIlegible ? "el encargado" : (encargadoNombre ?? NEGOCIO.nombre);
  const aQuien = encargadoIlegible ? "Le debe" : `Le debe a ${NEGOCIO.nombre}`;
  return (
    <Tarjeta
      como="section"
      aria-label={encargadoIlegible ? "Cuánto debe" : `Cuánto debe a ${NEGOCIO.nombre}`}
      className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[16px]"
    >
      <p className="text-text">
        {aQuien}{" "}
        <span className={`font-display text-[24px] leading-tight font-bold whitespace-nowrap tabular-nums ${rojo ? "text-accent" : "text-text"}`}>
          {debe === null ? "—" : formatCentavos(Math.max(debe, 0))}
        </span>
      </p>
      {espacioApagado && <span className="text-text-muted">Espacio apagado</span>}
      {!espacioApagado && debe !== null && pendienteCentavos === null && (
        <span className="text-[14px] text-text-muted">por confirmar: no se pudo leer</span>
      )}
      {deuda?.tipo === "al-dia" && <Pastilla variante="ok">Al día</Pastilla>}
      {deuda?.tipo === "al-dia" && (pendienteCentavos ?? 0) > 0 && (
        <Pastilla variante="confirmar">{formatCentavos(pendienteCentavos!)} por confirmar</Pastilla>
      )}
      {deuda?.tipo === "todo-pagado" && (
        <Pastilla variante="confirmar" className={PASTILLA_LARGA}>
          Ya lo pagó todo, falta que {encargadoIlegible ? "confirme el encargado" : `${confirma} lo confirme`}
        </Pastilla>
      )}
      {deuda?.tipo === "parcial" && (
        <>
          <Pastilla variante="confirmar" className={PASTILLA_LARGA}>
            {formatCentavos(deuda.pendienteCentavos)} esperando que{" "}
            {encargadoIlegible ? "confirme el encargado" : `${confirma} lo confirme`}
          </Pastilla>
          <span className="text-[14px] text-text-muted">Le queda pagar {formatCentavos(deuda.quedaCentavos)}</span>
        </>
      )}
      {debe !== null && debe < 0 && (
        <span className="text-[14px] text-text-muted">Tiene {formatCentavos(-debe)} a favor.</span>
      )}
      {!espacioApagado && (rendidoCentavos === null || rendidoCentavos > 0) && (
        <span className="text-text-muted">
          Ya pagó {rendidoCentavos === null ? "—" : formatCentavos(rendidoCentavos)}
        </span>
      )}
      {vendidasEnElMes !== undefined && (
        <span className="text-text-muted">
          Vendió este mes: {vendidasEnElMes === null ? "—" : textoBotellas(vendidasEnElMes)}
        </span>
      )}
    </Tarjeta>
  );
}
