"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { BotonAccion } from "@/components/boton-accion";
import { BottomSheet } from "@/components/bottom-sheet";
import { enviarCarga } from "@/components/revendedores/carga/use-guardado";
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { conLimite } from "@/lib/con-limite";
import { resuelveCorte, resultadoDeGuardar } from "@/lib/dominio/corte";
import type { PedidoCarga } from "@/lib/dominio/carga-revendedor";
import { fechaArgentinaDeTimestamp, formatFechaSinAnio, formatHora, hoyISO } from "@/lib/fechas";
import { guardarUnaVez, type ArgsUnaVez, type OperacionUnaVez } from "@/lib/guardar-una-vez";
import {
  borrarPendiente,
  estaALaVista,
  leerPendientes,
  parsearPendientes,
  suscribirLibreta,
  suscribirVista,
  textoPendientes,
  versionVista,
  type GuardadoPendiente,
  type OperacionLibreta,
} from "@/lib/guardados-pendientes";
import { personaActual, suscribirPersona } from "@/lib/sesion-vencida";
import { createClient } from "@/lib/supabase/client";
import { traerALaVista } from "@/lib/traer-a-la-vista";

/**
 * Aviso de guardados sin confirmar, arriba del contenido en los dos marcos.
 * Muestra las entradas de la libreta (`lib/guardados-pendientes.ts`) de esta
 * persona que no maneja nada a la vista y que están en `corte`, o en `enviado`
 * hace más de 30 s. No reintenta solo: pudo haberlo cargado de otra forma.
 *
 * ESTADOS de una línea (propios del aviso, no de la libreta):
 *   pendiente → Reintentar → ocupada → resultado (hasta "Cerrar")
 *                                    → sigue pendiente (corte, sin comprobar
 *                                      o sesión de otra persona: no se manda)
 *   resultado → se vuelve a anotar esa clave → pendiente
 *   pendiente → Descartar → confirma → se borra
 * `actualizar_costo_lote_vigente` no se reintenta desde acá: vale el último
 * que se carga, y uno viejo lo pisaría.
 */
const ESPERA_ENVIADO_MS = 30_000;

/** Cómo se nombra cada operación. Si se suma una, falta de compilar. */
const NOMBRES: Record<OperacionUnaVez | "registrar_carga_revendedor", string> = {
  crear_comprobante: "una venta",
  registrar_entrega_revendedor: "una entrega",
  registrar_egreso_manual: "una salida de stock",
  crear_lote: "un pedido",
  registrar_venta_revendedor: "una venta",
  registrar_venta_coordinador: "una venta",
  feria_cargar_degustacion: "una degustación",
  feria_crear: "una feria",
  ajustar_insumo: "un ajuste de insumo",
  registrar_compra_insumos_factura: "una compra de insumos",
  registrar_deposito_cuenta: "un depósito",
  informar_deposito_cuenta: "un aviso de depósito",
  informar_pago_revendedor: "un pago",
  crear_gasto: "un gasto",
  registrar_pago_lote: "un pago de pedido",
  registrar_cobro: "un cobro",
  crear_ajuste_caja: "un ajuste de saldo",
  crear_deuda: "una deuda",
  registrar_pago_deuda: "un pago de deuda",
  crear_cliente: "un cliente",
  crear_material: "un material",
  crear_insumo: "un insumo",
  crear_categoria_gasto: "una categoría de gasto",
  actualizar_costo_lote_vigente: "un cambio de costo",
  registrar_carga_revendedor: "un movimiento",
};

function nombreDe(operacion: OperacionLibreta): string {
  return NOMBRES[operacion] ?? "un guardado";
}

function nombreDeEntrada({ operacion, args }: GuardadoPendiente): string {
  return args.p_tipo === "devolucion" && operacion === "registrar_entrega_revendedor"
    ? "una devolución"
    : nombreDe(operacion);
}

const esMasculino = (entrada: GuardadoPendiente) => nombreDeEntrada(entrada).startsWith("un ");

function textoHuboOtro(entrada: GuardadoPendiente): string {
  const nombre = nombreDeEntrada(entrada);
  const sustantivo = nombre.slice(nombre.indexOf(" ") + 1);
  return esMasculino(entrada)
    ? `Después guardaste otro ${sustantivo}. Si era el mismo, descartá este.`
    : `Después guardaste otra ${sustantivo}. Si era la misma, descartá esta.`;
}

function cuando(desde: number): string {
  const iso = new Date(desde).toISOString();
  const dia = fechaArgentinaDeTimestamp(iso);
  return `${dia === hoyISO() ? "hoy" : formatFechaSinAnio(dia)} ${formatHora(iso)}`;
}

type Linea = { entrada: GuardadoPendiente; ocupada: boolean; mensaje?: string; terminada: boolean };

/** El mismo pedido con la misma clave, por el camino que lo mandó. */
async function reenviar(e: GuardadoPendiente) {
  const supabase = createClient();
  if (e.operacion === "registrar_carga_revendedor") {
    const { p_vendedor_id, ...pedido } = e.args as unknown as { p_vendedor_id: string } & PedidoCarga;
    return (await enviarCarga(supabase, { vendedorId: p_vendedor_id, clave: e.clave, pedido })).error;
  }
  const args = e.args as ArgsUnaVez<typeof e.operacion>;
  return (await guardarUnaVez(supabase, e.clave, e.operacion, args, e.falta)).error;
}

export function GuardadosPendientes() {
  const router = useRouter();
  const userId = useSyncExternalStore(
    suscribirPersona,
    () => personaActual()?.userId ?? null,
    () => null,
  );
  const texto = useSyncExternalStore(suscribirLibreta, () => textoPendientes(userId), () => "");
  useSyncExternalStore(suscribirVista, versionVista, () => 0);
  // Con el reloj corrido un envío puede figurar en el futuro. Se mira contra la
  // hora real (no `ahora`, que puede ser vieja) y se lo trata como maduro.
  const adelantadas = useSyncExternalStore(
    suscribirLibreta,
    () =>
      parsearPendientes(textoPendientes(userId), userId ?? "")
        .filter((e) => e.ultimoEnvio > Date.now())
        .map((e) => e.clave)
        .join(" "),
    () => "",
  );
  const [ahora, setAhora] = useState(() => Date.now());
  const [lineas, setLineas] = useState<Record<string, Linea>>({});
  const [descartando, setDescartando] = useState<GuardadoPendiente | null>(null);
  const enVuelo = useRef(new Set<string>());
  const seccion = useRef<HTMLElement>(null);
  /** Las claves sin confirmar que ya se mostraron. */
  const mostradas = useRef(new Set<string>());
  const cancelarTraida = useRef<() => void>(undefined);

  const entradas = userId ? parsearPendientes(texto, userId) : [];
  const maduraEn = (e: GuardadoPendiente) => e.ultimoEnvio + ESPERA_ENVIADO_MS;

  const madura = (e: GuardadoPendiente) => maduraEn(e) <= ahora || adelantadas.split(" ").includes(e.clave);
  // Las que salieron hace poco aparecen solas al cumplir los 30 s.
  const proxima = Math.min(...entradas.filter((e) => e.estado === "enviado" && !madura(e)).map(maduraEn));
  useEffect(() => {
    if (!Number.isFinite(proxima)) return;
    // Con margen: un temporizador puede adelantarse un milisegundo.
    const espera = Math.min(Math.max(proxima - Date.now(), 0) + 50, ESPERA_ENVIADO_MS);
    const reloj = setTimeout(() => setAhora(Date.now()), espera);
    return () => clearTimeout(reloj);
  }, [proxima, ahora]);

  // Un celular dormido no corre los temporizadores: se mira al volver.
  useEffect(() => {
    const mirar = () => {
      if (document.visibilityState === "visible") setAhora(Date.now());
    };
    document.addEventListener("visibilitychange", mirar);
    return () => document.removeEventListener("visibilitychange", mirar);
  }, []);

  // El resultado de una línea vale hasta que su clave se vuelve a anotar.
  const reanotadas = entradas.filter((e) => lineas[e.clave]?.terminada).map((e) => e.clave);
  if (reanotadas.length > 0) {
    setLineas((antes) => Object.fromEntries(Object.entries(antes).filter(([clave]) => !reanotadas.includes(clave))));
  }
  // Sin su entrada no queda nada que descartar (ni se reabre con otra).
  if (descartando && !entradas.some((e) => e.clave === descartando.clave)) setDescartando(null);

  const visible = (e: GuardadoPendiente) => !estaALaVista(e.clave) && (e.estado === "corte" || madura(e));
  const porClave = new Map<string, Linea>();
  for (const e of entradas) {
    if (visible(e)) porClave.set(e.clave, { ...(lineas[e.clave] ?? { ocupada: false, terminada: false }), entrada: e });
  }
  // Una línea ocupada o con su resultado queda aunque la libreta ya la borró.
  for (const [clave, linea] of Object.entries(lineas)) {
    if (linea.entrada.userId === userId && (linea.ocupada || linea.terminada)) porClave.set(clave, linea);
  }
  const lista = [...porClave.values()].sort((a, b) => a.entrada.desde - b.entrada.desde);

  // Una entrada que recién aparece puede quedar fuera de la pantalla: se trae
  // a la vista una sola vez, no con cada cambio de su línea.
  const sinConfirmar = lista.filter((l) => !l.terminada).map((l) => l.entrada.clave).join(" ");
  useEffect(() => {
    const claves = sinConfirmar ? sinConfirmar.split(" ") : [];
    const hayNueva = claves.some((clave) => !mostradas.current.has(clave));
    mostradas.current = new Set(claves);
    if (!hayNueva) return;
    cancelarTraida.current?.();
    cancelarTraida.current = traerALaVista(() => seccion.current);
  }, [sinConfirmar]);
  useEffect(() => () => cancelarTraida.current?.(), []);

  function poner(clave: string, linea: Linea | null) {
    setLineas((antes) => {
      const nuevas = { ...antes };
      if (linea) nuevas[clave] = linea;
      else delete nuevas[clave];
      return nuevas;
    });
  }

  async function reintentar(clave: string) {
    if (!userId || enVuelo.current.has(clave)) return;
    const entrada = leerPendientes(userId).find((e) => e.clave === clave);
    if (!entrada || entrada.operacion === "actualizar_costo_lote_vigente") return;
    enVuelo.current.add(clave);
    poner(clave, { entrada, ocupada: true, terminada: false });
    try {
      await mandarDeNuevo(entrada);
    } finally {
      enVuelo.current.delete(clave);
    }
  }

  async function mandarDeNuevo(entrada: GuardadoPendiente) {
    const { clave } = entrada;
    const masculino = esMasculino(entrada);
    const lo = masculino ? "lo" : "la";
    const guardado = masculino ? "guardado" : "guardada";
    const sinComprobar = `No se pudo comprobar. Probá de nuevo o fijate antes de cargar${lo} otra vez.`;
    const queda = (mensaje: string) => poner(clave, { entrada, ocupada: false, terminada: false, mensaje });

    // Las cookies son de todas las pestañas: puede haber entrado otra persona.
    // Si no se puede saber quién es, no se manda.
    const sesion = await conLimite(createClient().auth.getSession());
    if (sesion.error) return queda(sinComprobar);
    const quien = sesion.data?.session?.user.id;
    if (quien && quien !== entrada.userId) {
      return queda(`Entraste con otra cuenta. Para reintentar, entrá con la que ${lo} cargó.`);
    }

    let error: { code?: string | null; message?: string } | null;
    try {
      error = await reenviar(entrada);
    } catch {
      error = { code: "" };
    }

    const falta = entrada.falta ? ` ${entrada.falta}` : "";
    const resultado = error?.message === "CARGA_YA_GUARDADA" ? "ya_guardada" : resultadoDeGuardar(error);
    let mensaje: string | undefined;
    let terminada = true;
    if (resultado === "exito") {
      mensaje = `Listo, quedó ${guardado}.${falta}`;
    } else if (resultado === "ya_guardada") {
      mensaje = `Ya estaba ${guardado}, con lo que habías puesto antes.${falta}`;
    } else if (resultado === "error" && resuelveCorte(error!)) {
      mensaje = `No se había guardado. Carga${lo} de nuevo.`;
    } else {
      terminada = false;
      if (resultado === "error") mensaje = sinComprobar;
    }
    poner(clave, { entrada, ocupada: false, terminada, mensaje });
    // Hubo respuesta: hay red.
    if (resultado === "exito") router.refresh();
  }

  function descartar() {
    if (!descartando) return;
    borrarPendiente(descartando.clave, descartando.userId);
    poner(descartando.clave, null);
    setDescartando(null);
  }

  if (lista.length === 0) return null;

  return (
    <section
      ref={seccion}
      aria-label="Guardados sin confirmar"
      className="mb-4 flex shrink-0 scroll-mt-24 scroll-mb-28 flex-col gap-2"
    >
      {lista.map(({ entrada, ocupada, mensaje, terminada }) => {
        const lo = esMasculino(entrada) ? "lo" : "la";
        const costo = entrada.operacion === "actualizar_costo_lote_vigente";
        const lote = costo ? String(entrada.args.p_lote_id) : null;
        return (
          <div
            key={entrada.clave}
            role="status"
            className="flex flex-col gap-2 rounded-xl bg-warning-tint px-3 py-3 text-[14px] leading-snug break-words text-warning"
          >
            <p>
              <strong>
                Quedó sin confirmar: {nombreDeEntrada(entrada)},{" "}
                {cuando(entrada.desde)}.
              </strong>{" "}
              {!terminada &&
                (costo
                  ? "Abrí el pedido y fijate qué costo quedó."
                  : `No sabemos si se guardó. Reintentar no ${lo} carga dos veces.`)}
            </p>
            {!terminada && entrada.huboOtro && <p>{textoHuboOtro(entrada)}</p>}
            {mensaje && <p className="font-semibold">{mensaje}</p>}
            <div className="flex flex-wrap gap-2">
              {terminada ? (
                <button type="button" onClick={() => poner(entrada.clave, null)} className={`${BOTON_SECUNDARIO} flex px-4`}>
                  Cerrar
                </button>
              ) : (
                <>
                  {costo ? (
                    <Link prefetch={false} href={`/stock/lotes/${lote}`} className={`${BOTON_PRIMARIO} flex px-4`}>
                      Abrir el pedido
                    </Link>
                  ) : (
                    <BotonAccion
                      cargando={ocupada}
                      textoCargando="Guardando…"
                      onClick={() => void reintentar(entrada.clave)}
                      className={`${BOTON_PRIMARIO} flex px-4`}
                    >
                      Reintentar
                    </BotonAccion>
                  )}
                  <button
                    type="button"
                    disabled={ocupada}
                    onClick={() => setDescartando(entrada)}
                    className={`${BOTON_SECUNDARIO} flex px-4`}
                  >
                    Descartar
                  </button>
                </>
              )}
            </div>
          </div>
        );
      })}

      <BottomSheet
        open={descartando !== null}
        onClose={() => setDescartando(null)}
        ariaLabel="Descartar el aviso"
        variant="accent"
      >
        <p className="text-[16px] text-text">Si no se había guardado, se pierde.</p>
        <div className="mt-4 flex flex-col gap-2">
          <button type="button" onClick={descartar} className={`${BOTON_PRIMARIO} flex w-full px-4`}>
            Sí, descartar
          </button>
          <button type="button" onClick={() => setDescartando(null)} className={`${BOTON_SECUNDARIO} flex w-full px-4`}>
            Cancelar
          </button>
        </div>
      </BottomSheet>
    </section>
  );
}
