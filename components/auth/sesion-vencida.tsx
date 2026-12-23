"use client";

import { useEffect, useState, type FormEvent } from "react";

import { CampoEmail, CampoPassword, mensajeErrorIngreso } from "@/components/auth/campos-ingreso";
import { BotonAccion } from "@/components/boton-accion";
import { BottomSheet } from "@/components/bottom-sheet";
import { MensajeError } from "@/components/ui/campo";
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { useEnvio } from "@/components/ui/use-envio";
import { conLimite } from "@/lib/con-limite";
import {
  avisarSesionRecuperada,
  personaActual,
  prenderAvisoSesion,
  recordarPersona,
  suscribirSesionVencida,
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
 */
export function SesionVencida() {
  const [abierta, setAbierta] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const envio = useEnvio();

  useEffect(() => {
    // Salir y entrar no recarga la página: el aviso puede haber quedado apagado.
    prenderAvisoSesion();
    async function recordar() {
      const { data } = await createClient().auth.getSession();
      const user = data.session?.user;
      if (user) recordarPersona({ userId: user.id, email: user.email ?? null });
    }
    void recordar().catch(() => {});
    return suscribirSesionVencida(() => {
      setEmail((escrito) => escrito || (personaActual()?.email ?? ""));
      setAbierta(true);
    });
  }, []);

  function cerrar() {
    if (envio.ocupado) return;
    setAbierta(false);
    setPassword("");
    setError(null);
  }

  async function entrar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!envio.empezar()) return;
    setError(null);
    const respuesta = await conLimite(createClient().auth.signInWithPassword({ email, password }));
    if (respuesta.error) {
      envio.liberar();
      setError(mensajeErrorIngreso(respuesta));
      return;
    }
    const user = respuesta.data?.user;
    if (!user || user.id !== personaActual()?.userId) {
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
    avisarSesionRecuperada();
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
