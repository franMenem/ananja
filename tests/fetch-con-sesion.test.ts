// Detección de la sesión vencida en el `fetch` del navegador. Datos inventados.
import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { suscribirSesionVencida } from "@/lib/sesion-vencida";
import { fetchConSesion } from "@/lib/supabase/fetch-con-sesion";

const BASE = "https://proyecto.invalid";
const CLAVE = "clave-publica-inventada";

let avisos = 0;
let soltar: () => void;
beforeEach(() => {
  avisos = 0;
  soltar = suscribirSesionVencida(() => (avisos += 1));
});
afterEach(() => {
  soltar();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const sinSesion = vi.fn(async () => ({ data: { session: null }, error: null }));
const conSesion = vi.fn(async () => ({ data: { session: {} }, error: null }));

async function pedir(
  camino: string,
  { estado = 200, token = CLAVE, leerSesion = sinSesion as Parameters<typeof fetchConSesion>[1] } = {},
) {
  const respuesta = new Response("[]", { status: estado });
  vi.stubGlobal("fetch", vi.fn(async () => respuesta));
  const recibida = await fetchConSesion(CLAVE, leerSesion)(`${BASE}${camino}`, {
    headers: new Headers({ Authorization: `Bearer ${token}` }),
  });
  await new Promise((r) => setTimeout(r, 0));
  expect(recibida).toBe(respuesta);
}

describe("fetchConSesion", () => {
  it.each([200, 400, 401])("con la clave pública (estado %i) pregunta por la sesión y avisa", async (estado) => {
    await pedir("/rest/v1/tabla", { estado });
    expect(avisos).toBe(1);
  });

  it("Storage con la clave pública también avisa", async () => {
    await pedir("/storage/v1/object/fotos/a.jpg", { estado: 400 });
    expect(avisos).toBe(1);
  });

  it("con la clave pública y sesión guardada no avisa, aunque conteste 401", async () => {
    await pedir("/rest/v1/tabla", { estado: 401, leerSesion: conSesion });
    expect(avisos).toBe(0);
  });

  it("si la sesión no se pudo leer (error o lanza), no avisa", async () => {
    await pedir("/rest/v1/tabla", {
      leerSesion: async () => ({ data: { session: null }, error: new Error("sin red") }),
    });
    await pedir("/rest/v1/tabla", { leerSesion: () => Promise.reject(new Error("sin red")) });
    expect(avisos).toBe(0);
  });

  it("con otro token avisa solo si es 401", async () => {
    await pedir("/rest/v1/tabla", { token: "otro", estado: 200 });
    await pedir("/rest/v1/tabla", { token: "otro", estado: 403 });
    expect(avisos).toBe(0);
    await pedir("/rest/v1/tabla", { token: "otro", estado: 401 });
    expect(avisos).toBe(1);
  });

  it.each([
    ["la sesión ya tiene otro token", { access_token: "nuevo" }, null, 0],
    ["es el mismo token", { access_token: "viejo" }, null, 1],
    ["no se pudo leer la sesión", { access_token: "nuevo" }, new Error("sin red"), 1],
  ])("401 con token cuando %s", async (_, session, error, esperados) => {
    await pedir("/rest/v1/tabla", { token: "viejo", estado: 401, leerSesion: async () => ({ data: { session }, error }) });
    expect(avisos).toBe(esperados);
  });

  it("401 con token y la lectura lanza: avisa", async () => {
    await pedir("/rest/v1/tabla", { token: "viejo", estado: 401, leerSesion: () => Promise.reject(new Error("sin red")) });
    expect(avisos).toBe(1);
  });

  it("no mira /auth/v1", async () => {
    await pedir("/auth/v1/token", { estado: 401 });
    expect(avisos).toBe(0);
  });

  it("si fetch lanza es un corte: no avisa", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    await expect(fetchConSesion(CLAVE, sinSesion)(`${BASE}/rest/v1/tabla`)).rejects.toThrow("Failed to fetch");
    expect(avisos).toBe(0);
  });
});

/** Con el auth-js de verdad: una sesión guardada ya vencida. */
function clienteConSesionVencida(refresco: () => Promise<Response>) {
  const guardado = new Map([
    [
      "sesion",
      JSON.stringify({
        access_token: "token-viejo",
        refresh_token: "refresco",
        expires_at: Math.floor(Date.now() / 1000) - 3600,
        expires_in: 3600,
        token_type: "bearer",
        user: { id: "u1" },
      }),
    ],
  ]);
  const autorizaciones: (string | null)[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("/auth/v1/token")) return refresco();
      autorizaciones.push(new Headers(init?.headers).get("Authorization"));
      return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
    }),
  );
  const cliente: ReturnType<typeof createClient> = createClient(BASE, CLAVE, {
    auth: {
      storageKey: "sesion",
      autoRefreshToken: false,
      storage: {
        getItem: (k) => guardado.get(k) ?? null,
        setItem: (k, v) => void guardado.set(k, v),
        removeItem: (k) => void guardado.delete(k),
      },
    },
    global: { fetch: fetchConSesion(CLAVE, () => cliente.auth.getSession()) },
  });
  return { cliente, guardado, autorizaciones };
}

describe("fetchConSesion con auth-js", () => {
  async function leer(cliente: ReturnType<typeof createClient>) {
    const pedido = Promise.resolve(cliente.from("tabla").select());
    await vi.advanceTimersByTimeAsync(120_000);
    await pedido;
    await vi.advanceTimersByTimeAsync(10);
  }

  it("refresco cortado por la red: la sesión sigue y no avisa", async () => {
    vi.useFakeTimers();
    const { cliente, guardado, autorizaciones } = clienteConSesionVencida(() =>
      Promise.reject(new TypeError("Failed to fetch")),
    );
    await leer(cliente);
    expect(autorizaciones).toEqual([`Bearer ${CLAVE}`]);
    expect(guardado.has("sesion")).toBe(true);
    expect(avisos).toBe(0);
  });

  it("refresco rechazado por el servidor: avisa", async () => {
    vi.useFakeTimers();
    const { cliente, guardado } = clienteConSesionVencida(
      async () =>
        new Response(JSON.stringify({ code: "refresh_token_not_found", message: "Invalid Refresh Token" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }),
    );
    await leer(cliente);
    expect(guardado.has("sesion")).toBe(false);
    expect(avisos).toBe(1);
  });
});
