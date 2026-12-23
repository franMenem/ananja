/**
 * Tiempo máximo para una promesa que habla con el servidor. Vencida o
 * rechazada se devuelve como un CORTE (un `error` sin `code`, ver
 * `lib/dominio/corte.ts`): nunca lanza. No aborta el pedido; lo que llegue
 * después se ignora.
 */

export const LIMITE_GUARDADO_MS = 20_000;

export type RespuestaCorte = {
  data: null;
  error: { message: string; code: string; details: string; hint: string };
  /** Marca de que el corte lo armó `conLimite` (venció o lanzó). */
  corte: true;
};

export function respuestaCorte(message: string): RespuestaCorte {
  return { data: null, error: { message, code: "", details: "", hint: "" }, corte: true };
}

/** `true` si la respuesta es el corte de `conLimite` (útil cuando la promesa no
 * es de supabase-js, p. ej. una Server Action). */
export function esRespuestaCorte(respuesta: unknown): respuesta is RespuestaCorte {
  return typeof respuesta === "object" && respuesta !== null && (respuesta as { corte?: unknown }).corte === true;
}

/**
 * OJO: el constructor de supabase-js manda un pedido por cada `.then`. Acá se
 * lo convierte UNA sola vez (`Promise.resolve`) y se usa solo esa promesa;
 * quien llama no tiene que hacerle `then` ni `await` por su lado.
 */
export function conLimite<T>(promesa: PromiseLike<T>, ms: number = LIMITE_GUARDADO_MS): Promise<T | RespuestaCorte> {
  const unica = Promise.resolve(promesa);
  return new Promise((resolver) => {
    const reloj = setTimeout(() => resolver(respuestaCorte("SIN_RESPUESTA")), ms);
    unica.then(
      (valor) => {
        clearTimeout(reloj);
        resolver(valor);
      },
      (error: unknown) => {
        clearTimeout(reloj);
        resolver(respuestaCorte(error instanceof Error ? error.message : String(error)));
      },
    );
  });
}
