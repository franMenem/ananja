"use client";

import { useRef, useState } from "react";

import { BotonAccion } from "@/components/boton-accion";
import { MontoInput } from "@/components/monto-input";
import { Aviso } from "@/components/ui/aviso";
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { MensajeError } from "@/components/ui/campo";
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { conLimite } from "@/lib/con-limite";
import { campoNumericoInvalido } from "@/lib/dominio/campo-numerico";
import { CANCELADA_POR_TIEMPO, esCorte, MENSAJE_CORTE_REPETIBLE } from "@/lib/dominio/corte";
import { mensajeErrorPrecioFeria } from "@/lib/dominio/feria";
import {
  diferenciaDeuda,
  listar,
  precioUnico,
  preciosPorTamano,
  preciosQueCambian,
  textoDeuda,
  vendidasDeTamanos,
  type CuentasFeria,
  type ItemFeria,
} from "@/lib/dominio/feria-precio-eliminar";
import { feriaCambiarPrecio } from "@/lib/ferias";
import { formatCentavos, formatMontoDisplay, parseMontoInput } from "@/lib/money";
import { createClient } from "@/lib/supabase/client";

type Props = {
  feriaId: string;
  vendedorId: string;
  cuenta: CuentasFeria["personas"][string];
  /** Todo lo que esta persona llevó a la feria. */
  items: ItemFeria[];
  nombrePorProducto: ReadonlyMap<string, string>;
  /** Mientras guarda, la hoja no se puede cerrar. */
  alTrabajar: (trabajando: boolean) => void;
  alCancelar: () => void;
  /** La base dijo que los datos a la vista son viejos: hay que releerlos. */
  alCambiarLaFeria: () => void;
  alGuardar: () => void;
};

/** Contenido de la hoja "Cambiar lo que le cobrás": un precio por tamaño y qué
 * cambia en la deuda. Vive lo que dura la hoja abierta. */
export function CambiarPrecioFeria({
  feriaId,
  vendedorId,
  cuenta,
  items,
  nombrePorProducto,
  alTrabajar,
  alCancelar,
  alCambiarLaFeria,
  alGuardar,
}: Props) {
  const tamanos = [...preciosPorTamano(items).values()];
  const [textos, setTextos] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      tamanos.map((t) => {
        const hoy = precioUnico(t);
        return [t.productoId, hoy === null ? "" : formatMontoDisplay(hoy)];
      }),
    ),
  );
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Candado contra el doble toque (el estado no alcanza: es del próximo render).
  const candado = useRef(false);
  // Tras un corte no se sabe qué precio quedó: "sin cambios" lo decide la base.
  const huboCorte = useRef(false);
  const recordarFoco = useDevolverFoco(guardando);

  const nombre = (productoId: string) => nombrePorProducto.get(productoId) ?? "Producto";
  /** `null` = vacío o no se entiende. */
  const leer = (productoId: string) => {
    const texto = textos[productoId] ?? "";
    if (texto.trim() === "" || campoNumericoInvalido(texto)) return null;
    const centavos = parseMontoInput(texto);
    return centavos !== null && centavos > 0 ? centavos : null;
  };

  const nuevos = new Map(
    tamanos.flatMap((t) => {
      const precio = leer(t.productoId);
      return precio === null ? [] : [[t.productoId, precio] as const];
    }),
  );
  const cambian = preciosQueCambian(items, nuevos);
  const queCambian = new Map(cambian.map((c) => [c.productoId, c.precioCentavos]));
  const vendidas = vendidasDeTamanos(items, new Set(queCambian.keys()));
  const diferencia = diferenciaDeuda(items, queCambian);
  const cambioDeDeuda =
    cuenta.deudaCentavos === null
      ? `su deuda ${diferencia < 0 ? "baja" : "sube"} ${formatCentavos(Math.abs(diferencia))}`
      : `su deuda pasa de ${textoDeuda(cuenta.deudaCentavos)} a ${textoDeuda(cuenta.deudaCentavos + diferencia)}`;

  async function guardar() {
    if (candado.current) return;
    setError(null);
    const mal = tamanos.filter((t) => (textos[t.productoId] ?? "").trim() !== "" && leer(t.productoId) === null);
    if (mal.length > 0) {
      setError(`Revisá el precio de ${listar(mal.map((t) => nombre(t.productoId)))}: tiene que ser mayor a cero.`);
      return;
    }
    const precios = huboCorte.current
      ? [...nuevos].map(([productoId, precioCentavos]) => ({ productoId, precioCentavos }))
      : cambian;
    if (precios.length === 0) {
      setError("No cambiaste ningún precio.");
      return;
    }

    recordarFoco();
    candado.current = true;
    setGuardando(true);
    alTrabajar(true);
    // Nunca lanza ni queda esperando: a los 20 s es un corte.
    const { error: rpcError } = await conLimite(
      feriaCambiarPrecio(createClient(), { feriaId, vendedorId, precios, items }),
    );
    candado.current = false;
    setGuardando(false);
    alTrabajar(false);
    if (!rpcError) return alGuardar();
    const corte = esCorte(rpcError) || rpcError.code === CANCELADA_POR_TIEMPO;
    if (corte) huboCorte.current = true;
    if (rpcError.message === "FERIA_CAMBIO") alCambiarLaFeria();
    setError(corte ? MENSAJE_CORTE_REPETIBLE : mensajeErrorPrecioFeria(rpcError.message, rpcError.details));
  }

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-[18px] font-semibold break-words text-text">Lo que le cobrás a {cuenta.nombre}</h2>
      <p className="text-[15px] text-text-muted">
        Por botella, de lo que llevó a esta feria. Vale también para lo que ya vendió. El precio al público no cambia.
      </p>
      <CamposBloqueables bloqueado={guardando}>
        <div className="flex flex-col gap-4">
          {tamanos.map((t) => {
            const precio = queCambian.get(t.productoId);
            const bajo = precio !== undefined && t.costoAnanjaCentavos !== null && precio < t.costoAnanjaCentavos;
            return (
              <div key={t.productoId} className="flex flex-col gap-2">
                <MontoInput
                  id={`cobrado-${vendedorId}-${t.productoId}`}
                  label={nombre(t.productoId)}
                  value={textos[t.productoId] ?? ""}
                  onChange={(v) => setTextos((prev) => ({ ...prev, [t.productoId]: v }))}
                  placeholder={precioUnico(t) === null ? "Sin cambios" : undefined}
                  hint={
                    precioUnico(t) === null
                      ? `Hoy: ${listar([...t.precios.map((p) => formatCentavos(p)), ...(t.faltaPrecio ? ["sin precio"] : [])])}`
                      : undefined
                  }
                />
                {bajo && <Aviso>Ojo: es menos que el costo Ananja ({formatCentavos(t.costoAnanjaCentavos!)}).</Aviso>}
              </div>
            );
          })}
        </div>
      </CamposBloqueables>
      {vendidas > 0 && (
        <div className="flex flex-col gap-1 text-[15px] text-text" role="status">
          <p>
            Ya vendió {vendidas}: {cambioDeDeuda}.
          </p>
          {cuenta.pago && cuenta.encargado && (
            <p>También puede cambiar lo que {cuenta.encargado} tiene que pasarle a Ananja por lo que ya cobró.</p>
          )}
        </div>
      )}
      {error && <MensajeError>{error}</MensajeError>}
      <div className="flex flex-col gap-2">
        <BotonAccion
          cargando={guardando}
          textoCargando="Guardando…"
          onClick={() => void guardar()}
          data-guardar
          className={`${BOTON_PRIMARIO} flex w-full px-4`}
        >
          Guardar
        </BotonAccion>
        <button type="button" disabled={guardando} onClick={alCancelar} className={`${BOTON_SECUNDARIO} flex w-full px-4`}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
