/**
 * La libreta de guardados sin confirmar: cada envío con clave queda anotado en
 * el aparato (`localStorage`, por persona) hasta saber cómo terminó. Si la
 * persona sale o se cierra la app, el aviso
 * (`components/guardados-pendientes.tsx`) lo muestra y deja reintentar con la
 * misma clave. La lleva `conLibreta`, que envuelve el envío; las pantallas no
 * la tocan.
 *
 * ESTADOS de una entrada:
 *   enviado  salió y no hay respuesta (o la app se cerró a mitad).
 *   corte    no se sabe si quedó.
 * TRANSICIONES:
 *   antes de mandar ------------------> enviado (si ya existía: `dudoso`)
 *   éxito / ya guardada / error que
 *   `resuelveCorte` acepta -----------> se borra
 *   corte ----------------------------> corte
 *   otro error (401, 42501, PGRST) ---> `dudoso` ? corte : se borra
 *   éxito de otra clave de la misma
 *   clase ----------------------------> `huboOtro` en las más viejas
 *
 * Todo lo de acá va con try/catch: sin `localStorage`, o con el contenido roto,
 * el guardado sigue igual que sin libreta.
 *
 * Además lleva, en memoria, las claves que maneja algo que está a la vista (un
 * formulario montado, una hoja abierta): esas no se avisan.
 */
import { resuelveCorte, resultadoDeGuardar } from "@/lib/dominio/corte";
import type { OperacionUnaVez } from "@/lib/guardar-una-vez";
import { personaActual } from "@/lib/sesion-vencida";

export type OperacionLibreta = OperacionUnaVez | "registrar_carga_revendedor";

export type GuardadoPendiente = {
  clave: string;
  operacion: OperacionLibreta;
  args: Record<string, unknown>;
  userId: string;
  /** Primer envío (la hora que se muestra) y último. En milisegundos. */
  desde: number;
  ultimoEnvio: number;
  estado: "enviado" | "corte";
  /** Hubo un intento anterior cuyo final no se sabe. */
  dudoso: boolean;
  /** Después se guardó otra cosa de la misma clase. */
  huboOtro: boolean;
  /** Lo que la pantalla iba a mandar después. */
  falta?: string;
};

export type Envio = {
  clave: string;
  operacion: OperacionLibreta;
  args: object;
  falta?: string;
};

type ErrorDeEnvio = { code?: string | null; message?: string };

const PREFIJO = "ananja.guardados-pendientes.";

const oyentes = new Set<() => void>();

function avisar() {
  [...oyentes].forEach((oyente) => oyente());
}

/** Cambios de esta pestaña y de las otras (evento `storage`). */
export function suscribirLibreta(oyente: () => void): () => void {
  oyentes.add(oyente);
  const deOtraPestania = (e: StorageEvent) => {
    if (e.key === null || e.key.startsWith(PREFIJO)) oyente();
  };
  if (typeof window !== "undefined") window.addEventListener("storage", deOtraPestania);
  return () => {
    oyentes.delete(oyente);
    if (typeof window !== "undefined") window.removeEventListener("storage", deOtraPestania);
  };
}

/** El contenido tal cual: una foto estable para `useSyncExternalStore`. */
export function textoPendientes(userId: string | null | undefined): string {
  if (!userId) return "";
  try {
    return window.localStorage.getItem(PREFIJO + userId) ?? "";
  } catch {
    return "";
  }
}

function esEntrada(x: unknown, userId: string): x is GuardadoPendiente {
  const e = x as GuardadoPendiente | null;
  return (
    typeof e === "object" &&
    e !== null &&
    typeof e.clave === "string" &&
    typeof e.operacion === "string" &&
    typeof e.args === "object" &&
    e.args !== null &&
    e.userId === userId &&
    typeof e.desde === "number" &&
    typeof e.ultimoEnvio === "number" &&
    (e.estado === "enviado" || e.estado === "corte")
  );
}

export function parsearPendientes(texto: string, userId: string): GuardadoPendiente[] {
  if (!texto) return [];
  try {
    const lista: unknown = JSON.parse(texto);
    return Array.isArray(lista) ? lista.filter((x) => esEntrada(x, userId)) : [];
  } catch {
    return [];
  }
}

export function leerPendientes(userId: string): GuardadoPendiente[] {
  return parsearPendientes(textoPendientes(userId), userId);
}

/** Puede lanzar (sin lugar, sin `localStorage`): quien llama lo ataja. */
function escribir(userId: string, lista: GuardadoPendiente[]) {
  if (lista.length === 0) window.localStorage.removeItem(PREFIJO + userId);
  else window.localStorage.setItem(PREFIJO + userId, JSON.stringify(lista));
  avisar();
}

/** ¿Hay anotada una entrada de esta clave para la persona actual? */
export function pendienteDe(clave: string | null): GuardadoPendiente | null {
  const userId = personaActual()?.userId;
  if (!userId || !clave) return null;
  return leerPendientes(userId).find((e) => e.clave === clave) ?? null;
}

export function borrarPendiente(clave: string | null, userId = personaActual()?.userId) {
  if (!userId || !clave) return;
  try {
    const lista = leerPendientes(userId);
    if (lista.some((e) => e.clave === clave)) escribir(userId, lista.filter((e) => e.clave !== clave));
  } catch {
    // Sin libreta no hay nada que borrar.
  }
}

export function borrarPendientesDe(userId: string) {
  try {
    escribir(userId, []);
  } catch {
    // Ídem.
  }
}

/** Para comparar "otra venta", "otra entrega", "otro pago": las de revendedora
 * llevan además de quién es; "Cargar movimiento" cuenta por cada parte. */
function clases({ operacion, args }: Pick<GuardadoPendiente, "operacion" | "args">): string[] {
  const de = `:${typeof args.p_vendedor_id === "string" ? args.p_vendedor_id : "propia"}`;
  switch (operacion) {
    case "registrar_venta_revendedor":
      return ["venta" + de];
    case "registrar_entrega_revendedor":
      return ["entrega" + de];
    case "informar_pago_revendedor":
      return ["pago" + de];
    case "registrar_carga_revendedor":
      return [
        ...(args.p_ventas ? ["venta" + de] : []),
        ...(args.p_entrega ? ["entrega" + de] : []),
        ...(args.p_pago ? ["pago" + de] : []),
      ];
    default:
      return [operacion];
  }
}

/** Antes de mandar. Devuelve de quién quedó anotada, o `null`. */
function anotar(envio: Envio): string | null {
  try {
    const userId = personaActual()?.userId;
    if (!userId) return null;
    const lista = leerPendientes(userId);
    const previa = lista.find((e) => e.clave === envio.clave);
    const ahora = Date.now();
    const entrada: GuardadoPendiente = {
      clave: envio.clave,
      operacion: envio.operacion,
      args: envio.args as Record<string, unknown>,
      userId,
      desde: previa?.desde ?? ahora,
      ultimoEnvio: ahora,
      estado: "enviado",
      dudoso: previa !== undefined,
      huboOtro: previa?.huboOtro ?? false,
      ...(envio.falta && { falta: envio.falta }),
    };
    escribir(userId, [...lista.filter((e) => e.clave !== envio.clave), entrada]);
    return userId;
  } catch {
    return null;
  }
}

/** Con la respuesta en la mano (o sin ella: un corte). */
function cerrarEnvio(userId: string | null, clave: string, error: ErrorDeEnvio | null) {
  if (!userId) return;
  try {
    const lista = leerPendientes(userId);
    const entrada = lista.find((e) => e.clave === clave);
    // La descartaron o se cerró la sesión mientras viajaba: no se revive.
    if (!entrada) return;
    const resto = lista.filter((e) => e.clave !== clave);
    // "Cargar movimiento" avisa "ya guardada" con su propio código.
    const resultado = error?.message === "CARGA_YA_GUARDADA" ? "ya_guardada" : resultadoDeGuardar(error);

    if (resultado === "exito" || resultado === "ya_guardada") {
      const propias = clases(entrada);
      escribir(
        userId,
        resto.map((e) =>
          e.desde < entrada.desde && clases(e).some((c) => propias.includes(c)) ? { ...e, huboOtro: true } : e,
        ),
      );
    } else if (resultado === "error" && resuelveCorte(error!)) {
      escribir(userId, resto);
    } else if (resultado === "corte" || entrada.dudoso) {
      escribir(userId, [...resto, { ...entrada, estado: "corte" }]);
    } else {
      // Primer envío rechazado sin llegar a ejecutarse.
      escribir(userId, resto);
    }
  } catch {
    // La libreta nunca rompe un guardado.
  }
}

/** Envuelve un envío con clave: lo anota antes y lo resuelve después. */
export async function conLibreta<R extends { error: ErrorDeEnvio | null }>(
  envio: Envio,
  enviar: () => PromiseLike<R>,
): Promise<R> {
  const userId = anotar(envio);
  let respuesta: R;
  try {
    respuesta = await enviar();
  } catch (e) {
    cerrarEnvio(userId, envio.clave, { code: "" });
    throw e;
  }
  cerrarEnvio(userId, envio.clave, respuesta.error);
  return respuesta;
}

// --- Claves a la vista -----------------------------------------------------

const aLaVista = new Map<string, number>();
const miradas = new Set<() => void>();
let version = 0;

function cambioLaVista() {
  version += 1;
  [...miradas].forEach((mirada) => mirada());
}

export function suscribirVista(mirada: () => void): () => void {
  miradas.add(mirada);
  return () => {
    miradas.delete(mirada);
  };
}

export function versionVista(): number {
  return version;
}

export function estaALaVista(clave: string): boolean {
  return aLaVista.has(clave);
}

/** Registra la clave mientras algo la maneja en pantalla. Devuelve cómo soltarla. */
export function marcarALaVista(clave: string): () => void {
  aLaVista.set(clave, (aLaVista.get(clave) ?? 0) + 1);
  cambioLaVista();
  return () => {
    const quedan = (aLaVista.get(clave) ?? 1) - 1;
    if (quedan > 0) aLaVista.set(clave, quedan);
    else aLaVista.delete(clave);
    cambioLaVista();
  };
}
