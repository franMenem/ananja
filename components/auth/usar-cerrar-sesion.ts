"use client";

import { useRouter } from "next/navigation";
import { createElement, useState } from "react";

import { ConfirmarSalida } from "@/components/auth/confirmar-salida";
import { conLimite, esRespuestaCorte } from "@/lib/con-limite";
import { borrarPendientesDe, leerPendientes } from "@/lib/guardados-pendientes";
import { createClient } from "@/lib/supabase/client";
import { olvidarReenlacePush } from "@/lib/push-client";
import { apagarAvisoSesion, personaActual, prenderAvisoSesion, recordarPersona } from "@/lib/sesion-vencida";
import { resetVendedorActualCache } from "@/lib/vendedor-actual";

/**
 * Cierra la sesión y lleva a `/login`. Lo usan todos los botones "Cerrar
 * sesión" (rails, cabecera de `/mi` y la salida de `/bienvenida`);
 * `saliendo` es `true` desde el clic hasta que la navegación toma el
 * relevo, para que el botón muestre el loader y no se pueda tocar dos veces.
 *
 * Con guardados sin confirmar primero pregunta (`confirmacion`, que cada uso
 * dibuja): al salir se borran de este aparato, porque son montos y nombres.
 * Solo se borran cuando la salida se hizo de verdad.
 *
 * Si `signOut` no contesta a tiempo el botón vuelve y el aviso de sesión se
 * prende. Lo que termine después no borra ni navega: la persona puede estar
 * trabajando. Si la sesión se fue, el próximo pedido abre "Entrá de nuevo".
 */
export function useCerrarSesion() {
  const router = useRouter();
  const [saliendo, setSaliendo] = useState(false);
  const [preguntando, setPreguntando] = useState(false);

  async function quienEs(): Promise<string | null> {
    const conocida = personaActual()?.userId;
    if (conocida) return conocida;
    try {
      const respuesta = await conLimite(createClient().auth.getSession());
      return respuesta.data?.session?.user.id ?? null;
    } catch {
      return null;
    }
  }

  async function salir(userId: string | null) {
    setSaliendo(true);
    // Mientras sale, los pedidos sin sesión son esperables.
    apagarAvisoSesion();
    function quedarse() {
      prenderAvisoSesion();
      setSaliendo(false);
    }
    try {
      olvidarReenlacePush();
      const { auth } = createClient();
      // Sin respuesta, el botón vuelve a estar disponible.
      if (esRespuestaCorte(await conLimite(auth.signOut()))) return quedarse();
      const despues = await conLimite(auth.getSession());
      // La sesión sigue (o no se sabe): no se borra nada.
      if (despues.error || despues.data?.session) return quedarse();
      if (userId) borrarPendientesDe(userId);
      recordarPersona(null);
      resetVendedorActualCache();
      router.replace("/login");
      router.refresh();
    } catch {
      quedarse();
    }
  }

  async function cerrarSesion() {
    if (saliendo) return;
    setSaliendo(true);
    const userId = await quienEs();
    if (userId && leerPendientes(userId).length > 0) {
      setSaliendo(false);
      setPreguntando(true);
      return;
    }
    await salir(userId);
  }

  const confirmacion = createElement(ConfirmarSalida, {
    abierta: preguntando,
    onCancelar: () => setPreguntando(false),
    onSalir: () => {
      setPreguntando(false);
      void quienEs().then(salir);
    },
  });

  return { cerrarSesion, saliendo, confirmacion };
}
