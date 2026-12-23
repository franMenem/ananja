/**
 * La sesión en el navegador, sin React: avisos de "se venció" y "se
 * recuperó", y quién es la persona.
 *
 * - `avisarSesionVencida` lo llama `lib/supabase/fetch-con-sesion.ts`; lo
 *   escucha la hoja "Entrá de nuevo" (`components/auth/sesion-vencida.tsx`).
 * - `avisarSesionRecuperada` lo llama esa hoja al entrar la misma persona; lo
 *   escuchan `useVendedorActual` y `useCarga` para volver a leer.
 * - La persona vive en memoria (la hoja la carga y la sigue con
 *   `onAuthStateChange`) y la usa la libreta de guardados sin confirmar
 *   (`lib/guardados-pendientes.ts`): es la cuenta con la que salen los pedidos.
 *   La que compara la hoja al entrar es otra, propia de la hoja.
 *
 * El aviso se apaga mientras se cierra la sesión a propósito. El módulo
 * conserva su estado entre pantallas: quien entra de nuevo lo vuelve a prender.
 */
export type Persona = { userId: string; email: string | null };

type Oyente = () => void;

function canal() {
  const oyentes = new Set<Oyente>();
  return {
    suscribir(oyente: Oyente) {
      oyentes.add(oyente);
      return () => {
        oyentes.delete(oyente);
      };
    },
    emitir() {
      [...oyentes].forEach((oyente) => oyente());
    },
  };
}

const vencida = canal();
const recuperada = canal();
const persona = canal();

let apagado = false;
let actual: Persona | null = null;

export const suscribirSesionVencida = vencida.suscribir;
export const suscribirSesionRecuperada = recuperada.suscribir;
export const suscribirPersona = persona.suscribir;
export const avisarSesionRecuperada = recuperada.emitir;

export function avisarSesionVencida() {
  if (!apagado) vencida.emitir();
}

export function apagarAvisoSesion() {
  apagado = true;
}

export function prenderAvisoSesion() {
  apagado = false;
}

export function personaActual(): Persona | null {
  return actual;
}

export function recordarPersona(nueva: Persona | null) {
  if (nueva?.userId === actual?.userId && nueva?.email === actual?.email) return;
  actual = nueva;
  persona.emitir();
}
