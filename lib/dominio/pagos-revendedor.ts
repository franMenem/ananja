/**
 * Pagos de una revendedora a su encargado o a Ananja
 * (supabase/migrations/0040_revendedores_pagos_precios.sql § 3): cuánto
 * debe, cuánto informó y todavía no le confirmaron, cuánto le sugerimos
 * pagar, y el historial que ve en `/mi`. Funciones puras, sin Supabase.
 */

import { diasEntre, fechaArgentinaDeTimestamp } from "@/lib/fechas";
import type { ViaRendicion } from "@/lib/dominio/plata";
import { NEGOCIO } from "@/lib/negocio";
import type { Enums } from "@/lib/types";

export type MedioPago = Enums<"medio_pago">;
/**
 * Estado de un pago informado (`pagos_revendedor.estado`, CHECK + CHECK
 * `pagos_revendedor_estado_coherente` en 0040_revendedores_pagos_precios.sql):
 *   pendiente --confirmar_pago_revendedor--> confirmado (crea la rendición, `rendicion_id`)
 *   pendiente --rechazar_pago_revendedor-->  rechazado  (exige motivo)
 * Ambos son terminales, salvo que un admin elimine un pago ya confirmado
 * (`eliminar_rendicion_revendedor`, 0092): vuelve a `rechazado` (motivo
 * "Eliminado por la administración") y su rendición se archiva.
 * `informar_pago_revendedor` crea la fila `pendiente`.
 * Definiciones vigentes: 0055_coordinador.sql (confirmar/rechazar) y
 * 0075_informar_pago_revendedor_path_seguro.sql (informar). Presentación:
 * {@link ESTADO_PAGO_LABELS} / {@link ESTADO_PAGO_VARIANTE} más abajo.
 */
export type EstadoPago = "pendiente" | "confirmado" | "rechazado";

export interface PagoMonto {
  montoCentavos: number;
  estado: EstadoPago;
}

export interface DeudaConPendientes {
  /** `v_deuda_vendedor.saldo_centavos` tal cual (puede ser negativo). */
  debeCentavos: number;
  /** Suma de pagos informados que el encargado (o un admin) todavía no confirmó. */
  pendienteCentavos: number;
  /** Precarga del monto en "Pagar a…": lo que debe menos lo pendiente, nunca negativo. */
  aPagarSugeridoCentavos: number;
}

/**
 * Los pagos pendientes NO bajan la deuda (`v_deuda_vendedor` solo cuenta
 * rendiciones, y un pago recién se vuelve rendición al confirmarse) — se
 * muestran aparte y se descuentan solo de la precarga, para que no pague
 * dos veces lo mismo mientras espera la confirmación.
 */
export function calcularDeudaConPendientes(
  saldoCentavos: number,
  pagos: PagoMonto[],
): DeudaConPendientes {
  const pendienteCentavos = pagos
    .filter((p) => p.estado === "pendiente")
    .reduce((acc, p) => acc + p.montoCentavos, 0);
  return {
    debeCentavos: saldoCentavos,
    pendienteCentavos,
    aPagarSugeridoCentavos: Math.max(saldoCentavos - pendienteCentavos, 0),
  };
}

export interface PagoHistorial {
  id: string;
  montoCentavos: number;
  medioPago: MedioPago;
  fecha: string;
  createdAt: string;
  estado: EstadoPago;
  motivoRechazo: string | null;
  rendicionId: string | null;
  /** A quién se lo informó (`pagos_revendedor.destinatario_id`): `null` = directo a la Cuenta. */
  destinatarioId: string | null;
}

export interface RendicionHistorial {
  id: string;
  montoCentavos: number;
  medioPago: MedioPago;
  fecha: string;
  createdAt: string;
  /** Cómo llegó la plata (`rendiciones.via`). */
  via: ViaRendicion;
  /** Quién la tiene en mano (`rendiciones.tenedor_id`), cuando `via = 'encargado'`. */
  tenedorId: string | null;
}

/**
 * A dónde fue la plata de un pago: la Cuenta de Ananja, una persona (por id;
 * el nombre lo resuelve quien arma la pantalla) o `desconocido` (rendición
 * "vía encargado" sin tenedor: no se sabe a quién, y no se inventa).
 */
export type DestinoPago =
  | { tipo: "cuenta" }
  | { tipo: "persona"; personaId: string }
  | { tipo: "desconocido" };

export interface MovimientoPago {
  id: string;
  /** "pago": lo informó ella desde `/mi`. "rendicion": lo registró un admin directo. */
  origen: "pago" | "rendicion";
  montoCentavos: number;
  medioPago: MedioPago;
  fecha: string;
  estado: EstadoPago;
  motivoRechazo: string | null;
  /** La rendición (la plata ya registrada) detrás de este pago: la propia
   * para una cargada por un admin, la que se creó al confirmar para un pago
   * informado. `null` si está pendiente o rechazado. Es lo que se elimina. */
  rendicionId: string | null;
  /**
   * A dónde fue la plata. Dos fuentes: el pago (`destinatario_id`) y la
   * rendición (`via` + `tenedor_id`). La RENDICIÓN MANDA sobre el pago, porque
   * es donde quedó la plata de verdad; el pago solo decide mientras no hay
   * rendición (pendiente, rechazado, o sin rendición localizable).
   */
  destino: DestinoPago;
  /** Texto ya armado de `destino` ({@link textoDestinoPago}); lo llena la
   * página con {@link ponerTextoDestino}. `null` = no se muestra la línea. */
  destinoTexto: string | null;
}

/** Destino que dice una rendición (la plata ya registrada). */
function destinoDeRendicion(r: RendicionHistorial): DestinoPago {
  if (r.via !== "encargado") return { tipo: "cuenta" };
  return r.tenedorId ? { tipo: "persona", personaId: r.tenedorId } : { tipo: "desconocido" };
}

/** Destino que dice un pago informado (sin rendición que lo corrija). */
function destinoDePago(p: PagoHistorial): DestinoPago {
  return p.destinatarioId === null
    ? { tipo: "cuenta" }
    : { tipo: "persona", personaId: p.destinatarioId };
}

/** Texto de una línea "Se lo diste a: …" / "Se lo pagó a: …"; `null` = no mostrar. */
export function textoDestinoPago(
  destino: DestinoPago,
  {
    nombrePorId,
    contexto,
  }: {
    nombrePorId: ReadonlyMap<string, string>;
    /** "revendedora": `/mi` (solo conoce a su encargado actual); "admin": la ficha. */
    contexto: "revendedora" | "admin";
  },
): string | null {
  if (destino.tipo === "cuenta") return DESTINO_CUENTA;
  if (destino.tipo === "desconocido") return null;
  const nombre = nombrePorId.get(destino.personaId);
  if (nombre) return nombre;
  return contexto === "revendedora" ? `Un encargado de ${NEGOCIO.nombre}` : "Un encargado";
}

/** Completa `destinoTexto` de cada movimiento (lo único que la UI muestra). */
export function ponerTextoDestino(
  movimientos: MovimientoPago[],
  opciones: Parameters<typeof textoDestinoPago>[1],
): MovimientoPago[] {
  return movimientos.map((m) => ({ ...m, destinoTexto: textoDestinoPago(m.destino, opciones) }));
}

/**
 * Historial de pagos para la revendedora: sus pagos informados (con su
 * estado) más las rendiciones que un admin cargó directo (esas ya cuentan
 * como confirmadas). Una rendición creada al confirmar un pago no se repite
 * — ya aparece como ese pago. Más reciente primero.
 */
export function historialPagos(
  pagos: PagoHistorial[],
  rendiciones: RendicionHistorial[],
): MovimientoPago[] {
  const rendicionesDePagos = new Set(
    pagos.map((p) => p.rendicionId).filter((id): id is string => id !== null),
  );
  const rendicionPorId = new Map(rendiciones.map((r) => [r.id, r]));

  const movimientos: (MovimientoPago & { createdAt: string })[] = [
    ...pagos.map((p) => ({
      id: p.id,
      origen: "pago" as const,
      montoCentavos: p.montoCentavos,
      medioPago: p.medioPago,
      fecha: p.fecha,
      createdAt: p.createdAt,
      estado: p.estado,
      motivoRechazo: p.motivoRechazo,
      rendicionId: p.estado === "confirmado" ? p.rendicionId : null,
      destino: destinoPagoInformado(p, rendicionPorId),
      destinoTexto: null,
    })),
    ...rendiciones
      .filter((r) => !rendicionesDePagos.has(r.id))
      .map((r) => ({
        id: r.id,
        origen: "rendicion" as const,
        montoCentavos: r.montoCentavos,
        medioPago: r.medioPago,
        fecha: r.fecha,
        createdAt: r.createdAt,
        estado: "confirmado" as const,
        motivoRechazo: null,
        rendicionId: r.id,
        destino: destinoDeRendicion(r),
        destinoTexto: null,
      })),
  ];

  movimientos.sort((a, b) => {
    if (a.fecha !== b.fecha) return a.fecha < b.fecha ? 1 : -1;
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
    return 0;
  });

  return movimientos.map((m) => ({
    id: m.id,
    origen: m.origen,
    montoCentavos: m.montoCentavos,
    medioPago: m.medioPago,
    fecha: m.fecha,
    estado: m.estado,
    motivoRechazo: m.motivoRechazo,
    rendicionId: m.rendicionId,
    destino: m.destino,
    destinoTexto: m.destinoTexto,
  }));
}

/** Pago confirmado con su rendición a mano: manda la rendición. Si no (pendiente,
 * rechazado, o rendición no localizable): el destinatario que informó. */
function destinoPagoInformado(
  p: PagoHistorial,
  rendicionPorId: ReadonlyMap<string, RendicionHistorial>,
): DestinoPago {
  const rendicion =
    p.estado === "confirmado" && p.rendicionId ? rendicionPorId.get(p.rendicionId) : undefined;
  return rendicion ? destinoDeRendicion(rendicion) : destinoDePago(p);
}

export interface EncargadoPago {
  id: string;
  nombre: string;
}

/** Medios que acepta un pago según a quién va: a un encargado, cualquiera
 * (efectivo en mano, o transferencia a su cuenta personal); directo a la
 * Cuenta Ananja, solo banco o Mercado Pago (no hay caja física donde dejar
 * efectivo) — misma regla que `MEDIO_INVALIDO` del RPC. */
export function mediosPermitidosPago(encargado: EncargadoPago | null): MedioPago[] {
  return encargado ? ["efectivo", "mercado_pago", "banco"] : ["mercado_pago", "banco"];
}

/** El comprobante es obligatorio salvo en efectivo (no hay nada que fotografiar). */
export function comprobanteObligatorio(medio: MedioPago | null): boolean {
  return medio !== null && medio !== "efectivo";
}

/** `pagos_revendedor.estado` llega como `string` en los tipos generados (es
 * un `check`, no un enum de Postgres) — lo acota a los tres valores
 * posibles; cualquier otro valor se trata como pendiente. */
export function pagoEstado(valor: string): EstadoPago {
  return valor === "confirmado" || valor === "rechazado" ? valor : "pendiente";
}

export const ESTADO_PAGO_LABELS: Record<EstadoPago, string> = {
  pendiente: "Por confirmar",
  confirmado: "Confirmado",
  rechazado: "Rechazado",
};

/** Valor de `estado` de un pago recién informado (para `.eq("estado", ...)`). */
export const ESTADO_PAGO_PENDIENTE = "pendiente" satisfies EstadoPago;

/**
 * Color de la pastilla de cada estado (son las variantes de
 * `components/ui/pastilla.tsx`). ÚNICA tabla de presentación: las tres
 * pantallas que muestran el estado de un pago la leen de acá.
 */
export const ESTADO_PAGO_VARIANTE: Record<EstadoPago, "confirmar" | "ok" | "debe"> = {
  pendiente: "confirmar",
  confirmado: "ok",
  rechazado: "debe",
};

/** Mensajes de los códigos `PAGO_YA_RESUELTO` / `DEPOSITO_YA_RESUELTO` de las RPC de confirmación. */
export const MENSAJE_PAGO_YA_RESUELTO = "Este pago ya fue confirmado o rechazado.";
export const MENSAJE_DEPOSITO_YA_RESUELTO = "Este depósito ya fue confirmado o rechazado.";

/** Días que se sigue mostrando en `/mi` el aviso de un pago rechazado. */
export const DIAS_AVISO_PAGO_RECHAZADO = 15;

export interface PagoParaAviso {
  estado: EstadoPago;
  createdAt: string;
  resueltoEn: string | null;
  montoCentavos: number;
  fecha: string;
  motivoRechazo: string | null;
}

/**
 * El pago rechazado sobre el que avisar en `/mi`, o `null`. Se avisa por el
 * rechazado más reciente solo si: todavía debe (`debeCentavos > 0`), se
 * rechazó en los últimos 15 días (Argentina) y después de informarlo no
 * hubo otro pago (pendiente o confirmado) ni una rendición.
 */
export function pagoRechazadoParaAvisar(
  pagos: PagoParaAviso[],
  rendiciones: { createdAt: string }[],
  debeCentavos: number,
  hoy: string,
): PagoParaAviso | null {
  if (debeCentavos <= 0) return null;
  const momento = (p: PagoParaAviso) => Date.parse(p.resueltoEn ?? p.createdAt);
  const rechazado = pagos
    .filter((p) => p.estado === "rechazado")
    .sort((a, b) => momento(b) - momento(a))[0];
  if (!rechazado) return null;

  const diaRechazo = fechaArgentinaDeTimestamp(rechazado.resueltoEn ?? rechazado.createdAt);
  if (diasEntre(diaRechazo, hoy) > DIAS_AVISO_PAGO_RECHAZADO) return null;

  const informado = Date.parse(rechazado.createdAt);
  const huboPagoDespues = pagos.some((p) => p.estado !== "rechazado" && Date.parse(p.createdAt) > informado);
  const huboRendicionDespues = rendiciones.some((r) => Date.parse(r.createdAt) > informado);
  return huboPagoDespues || huboRendicionDespues ? null : rechazado;
}

// --- Quién puede resolver un pago informado --------------------------------

/**
 * Espejo de `confirmar_pago_revendedor` / `rechazar_pago_revendedor`
 * (la última definición es 0093_admin_resuelve_pagos_ajenos.sql): cualquier
 * admin puede resolver cualquier pago pendiente, sea de quien sea y vaya a
 * quien vaya (decisión del dueño, 2026-11-10: un admin puede todo). Antes
 * (0055) un pago dado a OTRO admin activo solo lo resolvía ese admin o quien
 * había pagado. Es el único lugar donde se decide, para la tarea y para la
 * pantalla del pago; no mira que quien pregunta sea admin (el shell admin ya
 * lo exige y la RPC también).
 *
 * Mientras la 0093 no esté aplicada en la base, la RPC sigue rechazando ese
 * caso con `NO_AUTORIZADO`; las pantallas lo muestran como un mensaje
 * genérico (no rompen).
 */
export function puedeResolverPagoRevendedor(): boolean {
  return true;
}

export interface ContextoAvisoPagoAOtro {
  /** `pagos_revendedor.destinatario_id`: `null` = directo a la Cuenta Ananja. */
  destinatarioId: string | null;
  destinatarioNombre: string | null;
  /** El destinatario existe y {@link puedeSerEncargado} (admin o coordinador ACTIVO). */
  destinatarioPuedeSerEncargado: boolean;
  /** `vendedores.id` de quien mira, o `null` si no tiene fila. */
  miVendedorId: string | null;
}

/**
 * Aviso antes de confirmar un pago que le dieron a OTRA persona: la plata no
 * pasa a quien confirma, queda en manos del destinatario (en
 * `confirmar_pago_revendedor`, `tenedor_id` es el destinatario si es admin o
 * coordinador activo). `null` si va a la Cuenta Ananja, es para quien mira o el
 * destinatario ya no está activo (en ese caso la plata queda en manos de quien
 * confirma y la explicación de la pantalla ya lo dice).
 */
export function avisoPagoDadoAOtro(c: ContextoAvisoPagoAOtro): string | null {
  if (c.destinatarioId === null || !c.destinatarioPuedeSerEncargado) return null;
  if (c.miVendedorId !== null && c.destinatarioId === c.miVendedorId) return null;
  const nombre = c.destinatarioNombre ?? "su encargado";
  return `Este pago se lo dieron a ${nombre}: al confirmarlo, la plata queda en manos de ${nombre}, no en las tuyas.`;
}

// --- Lista admin de pagos informados (`/comprobantes?tab=pagos`) ----------

/** Destino que se muestra cuando `destinatario_id` es null: el pago fue
 * directo a la Cuenta Ananja, sin pasar por un encargado. */
export const DESTINO_CUENTA = `Cuenta de ${NEGOCIO.nombre}`;

/**
 * Fila cruda de `pagos_revendedor` con los nombres ya traídos por embed —
 * la forma que arma `lib/data/pagos-revendedor.ts`. Se declara acá (y no se
 * importa de `lib/data`) para que el dominio siga sin depender de I/O.
 */
export interface PagoRevendedorFuente {
  id: string;
  monto_centavos: number;
  medio_pago: MedioPago;
  fecha: string;
  created_at: string;
  nota: string | null;
  estado: string;
  resuelto_en: string | null;
  motivo_rechazo: string | null;
  imagen_path: string | null;
  vendedor: { nombre: string } | null;
  destinatario: { nombre: string } | null;
  resolvio: { nombre: string } | null;
  destinatario_id: string | null;
}

/** Una fila de la lista de pagos, lista para mostrar. */
export interface PagoRevendedorFila {
  id: string;
  quienPago: string;
  /** "Laura", o `DESTINO_CUENTA` si el pago fue directo a la Cuenta Ananja. */
  destino: string;
  montoCentavos: number;
  medioPago: MedioPago;
  /** Cuándo pagó ("yyyy-mm-dd"). */
  fecha: string;
  /** Cuándo lo informó (timestamp). */
  informadoEn: string;
  estado: EstadoPago;
  estadoLabel: string;
  resueltoPor: string | null;
  resueltoEn: string | null;
  motivoRechazo: string | null;
  nota: string | null;
  imagenPath: string | null;
}

/**
 * Fila cruda -> fila de presentación. Si el nombre de quien pagó o del
 * destinatario no se pudo resolver (persona dada de baja, política de
 * acceso), cae a un texto genérico en vez de dejar el hueco vacío.
 */
export function pagoRevendedorFila(p: PagoRevendedorFuente): PagoRevendedorFila {
  const estado = pagoEstado(p.estado);
  return {
    id: p.id,
    quienPago: p.vendedor?.nombre ?? "Una revendedora",
    destino:
      p.destinatario_id === null ? DESTINO_CUENTA : (p.destinatario?.nombre ?? "Su encargado"),
    montoCentavos: p.monto_centavos,
    medioPago: p.medio_pago,
    fecha: p.fecha,
    informadoEn: p.created_at,
    estado,
    estadoLabel: ESTADO_PAGO_LABELS[estado],
    resueltoPor: p.resolvio?.nombre ?? null,
    resueltoEn: p.resuelto_en,
    motivoRechazo: p.motivo_rechazo,
    nota: p.nota,
    imagenPath: p.imagen_path,
  };
}

export type FiltroEstadoPago = "todos" | EstadoPago;

/** Opciones del filtro por estado de la lista de pagos, en orden. */
export const FILTROS_ESTADO_PAGO: { value: FiltroEstadoPago; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "pendiente", label: "Pendientes" },
  { value: "confirmado", label: "Confirmados" },
  { value: "rechazado", label: "Rechazados" },
];

/** Filtra la lista por estado; "todos" la devuelve entera. Conserva el orden. */
export function filtrarPagosPorEstado<T extends Pick<PagoRevendedorFila, "estado">>(
  filas: T[],
  filtro: FiltroEstadoPago,
): T[] {
  return filtro === "todos" ? filas : filas.filter((f) => f.estado === filtro);
}

/**
 * Texto de estado de una fila: "Por confirmar", "Confirmado por
 * Nico" o "Rechazado por Nico" (sin "por …" si no se sabe quién lo
 * resolvió). El motivo del rechazo va aparte (`motivoRechazo`).
 */
export function textoEstadoPago(f: Pick<PagoRevendedorFila, "estado" | "estadoLabel" | "resueltoPor">): string {
  if (f.estado === "pendiente" || !f.resueltoPor) return f.estadoLabel;
  return `${f.estadoLabel} por ${f.resueltoPor}`;
}
