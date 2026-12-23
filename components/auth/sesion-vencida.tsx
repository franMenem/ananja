"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

import { CampoEmail, CampoPassword, mensajeErrorIngreso } from "@/components/auth/campos-ingreso";
import { BotonAccion } from "@/components/boton-accion";
import { BottomSheet } from "@/components/bottom-sheet";
import { MensajeError } from "@/components/ui/campo";
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { useEnvio } from "@/components/ui/use-envio";
import { conLimite, esRespuestaCorte } from "@/lib/con-limite";
import {
  avisarSesionRecuperada,
  prenderAvisoSesion,
  recordarPersona,
  suscribirSesionVencida,
  type Persona,
} from "@/lib/sesion-vencida";
import { createClient } from "@/lib/supabase/client";
import { resetVendedorActualCache } from "@/lib/vendedor-actual";

/**
 * Hoja "Entrá de nuevo": se abre cuando un pedido sale sin sesión
 * (`lib/supabase/fetch-con-sesion.ts`) y deja entrar ahí mismo, sin perder lo
 * escrito. Va en los dos marcos (`app/(app)/layout.tsx` y `MiShell`), fuera de
 * cualquier formulario de la pantalla.
 *
 * ESTADOS: cerrada → abierta → (entrando) → cerrada.
 *   "Ahora no" la cierra; vuelve con el próximo pedido sin sesión.
 *   Entra la misma persona → se cierra, sin recargar ni navegar, y avisa
 *   "sesión recuperada" (lo leído sin sesión se vuelve a pedir).
 *   Entra otra, o no se sabe quién era → a `/` con recarga completa.
 *   Lo mismo si el ingreso contesta bien después de los 20 s y no hubo otro
 *   intento, aunque ya se haya tocado "Ahora no".
 *
 * DOS PERSONAS en memoria, con reglas distintas (las cookies son comunes a
 * las pestañas):
 *   `duenio` (acá): de quién es lo que está en pantalla. La que había al
 *   montar, o la primera conocida después; no cambia más. Con ella compara la
 *   hoja. Vencida la sesión sin haberla conocido, ya no se adopta ninguna.
 *   `personaActual()` (libreta): con qué cuenta salen los pedidos ahora. Sigue
 *   a `onAuthStateChange`, también desde otra pestaña. Un `SIGNED_OUT` no la
 *   borra; solo cerrar la sesión a propósito.
 */
export function SesionVencida() {
  const [abierta, setAbierta] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const envio = useEnvio();
  const duenio = useRef<Persona | null>(null);
  const vencio = useRef(false);
  /** Último ingreso pedido; al desmontar avanza, y lo tardío no hace nada. */
  const intento = useRef(0);

  useEffect(() => {
    // Salir y entrar no recarga la página: el aviso puede haber quedado apagado.
    prenderAvisoSesion();
    const { auth } = createClient();
    function conocer(user: { id: string; email?: string }) {
      const persona = { userId: user.id, email: user.email ?? null };
      recordarPersona(persona);
      if (!vencio.current) duenio.current ??= persona;
    }
    async function recordar() {
      const { data } = await auth.getSession();
      if (data.session?.user) conocer(data.session.user);
    }
    // Si la primera lectura falló se vuelve a leer al volver la red o la app.
    function releer() {
      if (!duenio.current && document.visibilityState === "visible") void recordar().catch(() => {});
    }
    void recordar().catch(() => {});
    // Acá adentro no se llama a auth ni se espera nada: se traba su candado.
    const escucha = auth.onAuthStateChange((_evento, session) => {
      if (session?.user) conocer(session.user);
    });
    window.addEventListener("online", releer);
    document.addEventListener("visibilitychange", releer);
    const dejarDeOir = suscribirSesionVencida(() => {
      vencio.current = true;
      setEmail((escrito) => escrito || (duenio.current?.email ?? ""));
      setAbierta(true);
    });
    return () => {
      intento.current += 1;
      escucha.data.subscription.unsubscribe();
      window.removeEventListener("online", releer);
      document.removeEventListener("visibilitychange", releer);
      dejarDeOir();
    };
  }, []);

  function cerrar() {
    if (envio.ocupado) return;
    setAbierta(false);
    setPassword("");
    setError(null);
  }

  function alEntrar(user: { id: string; email?: string } | null | undefined) {
    if (!user || user.id !== duenio.current?.userId) {
      // Lo que hay en pantalla puede ser de otra persona.
      // Con recarga completa a propósito: no queda nada en memoria.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/");
      return;
    }
    recordarPersona({ userId: user.id, email: user.email ?? null });
    resetVendedorActualCache();
    envio.liberar();
    setAbierta(false);
    setPassword("");
    setError(null);
    avisarSesionRecuperada();
  }

  async function entrar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!envio.empezar()) return;
    setError(null);
    const numero = ++intento.current;
    const pedido = createClient().auth.signInWithPassword({ email, password });
    const respuesta = await conLimite(pedido);
    if (esRespuestaCorte(respuesta)) {
      // Puede terminar bien más tarde; un error tardío no cambia nada.
      void pedido
        .then((tarde) => {
          if (numero === intento.current && !tarde.error) alEntrar(tarde.data?.user);
        })
        .catch(() => {});
    }
    if (respuesta.error) {
      envio.liberar();
      setError(mensajeErrorIngreso(respuesta));
      return;
    }
    alEntrar(respuesta.data?.user);
  }

  return (
    <BottomSheet open={abierta} onClose={cerrar} bloqueada={envio.ocupado} ariaLabel="Entrá de nuevo">
      <h2 className="font-display text-[24px] text-text">Entrá de nuevo</h2>
      <p className="mt-1 text-[16px] text-text-muted">Se cerró tu sesión. Entrá de nuevo: lo que cargaste sigue acá.</p>
      <form onSubmit={entrar} className="mt-4 flex flex-col gap-4">
        <CampoEmail id="sesion-email" value={email} onChange={setEmail} />
        <CampoPassword id="sesion-password" value={password} onChange={setPassword} />
        {error && <MensajeError>{error}</MensajeError>}
        <div className="flex gap-2">
          <BotonAccion
            type="submit"
            cargando={envio.ocupado}
            textoCargando="Ingresando…"
            className={`${BOTON_PRIMARIO} flex-[1.6] px-4`}
          >
            Entrar
          </BotonAccion>
          <button type="button" onClick={cerrar} disabled={envio.ocupado} className={`${BOTON_SECUNDARIO} flex-1 px-4`}>
            Ahora no
          </button>
        </div>
      </form>
    </BottomSheet>
  );
}
