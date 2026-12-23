/**
 * `fetch` del cliente del navegador: detecta en un solo lugar que un pedido a
 * la base o a Storage salió sin sesión. Devuelve la respuesta intacta.
 *
 * - `Authorization: Bearer <clave pública>` → supabase-js no tenía sesión
 *   (vale cualquier estado: Storage no contesta 401 y una lectura con RLS
 *   contesta 200 vacío). Antes de avisar se vuelve a preguntar por la sesión:
 *   solo se avisa si responde sin sesión y sin error. Con error (el refresco
 *   falló por la red) la sesión sigue guardada.
 * - Otro token y 401 → el token no sirvió.
 *
 * Si `fetch` lanza es un corte: no se toca. La pregunta por la sesión va por
 * fuera del pedido (no se espera) para no trabarse con el candado de auth.
 */
import { conLimite } from "@/lib/con-limite";
import { avisarSesionVencida } from "@/lib/sesion-vencida";

type LeerSesion = () => PromiseLike<{ data: { session: unknown } | null; error: unknown }>;

const CAMINOS = ["/rest/v1/", "/storage/v1/"];

export function fetchConSesion(clavePublica: string, leerSesion: LeerSesion): typeof fetch {
  async function confirmarSinSesion() {
    const { data, error } = await conLimite(leerSesion());
    if (!error && data && !data.session) avisarSesionVencida();
  }

  return async (input, init) => {
    const respuesta = await fetch(input, init);
    try {
      const pedido = typeof input === "object" && "url" in input ? input : null;
      const url = pedido ? pedido.url : String(input);
      const { pathname } = new URL(url);
      if (CAMINOS.some((camino) => pathname.startsWith(camino))) {
        const autorizacion = new Headers(init?.headers ?? pedido?.headers).get("Authorization");
        if (autorizacion === `Bearer ${clavePublica}`) void confirmarSinSesion().catch(() => {});
        else if (respuesta.status === 401) avisarSesionVencida();
      }
    } catch {
      // Detectar nunca puede romper el pedido.
    }
    return respuesta;
  };
}
