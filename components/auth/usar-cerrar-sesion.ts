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

/** Cuenta cada vez que alguien vuelve a tocar "Cerrar sesión". */
let intentoDeSalida = 0;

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
 * prende; si después termina bien y nadie volvió a tocar la salida, se
 * completa (a `/login`) en vez de decir "Se cerró tu sesión".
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

  /** `false` si la sesión sigue (o no se sabe): no se borra nada. */
  async function completar(userId: string | null): Promise<boolean> {
    const despues = await conLimite(createClient().auth.getSession());
    if (despues.error || despues.data?.session) return false;
    if (userId) borrarPendientesDe(userId);
    recordarPersona(null);
    resetVendedorActualCache();
    router.replace("/login");
    router.refresh();
    return true;
  }

  async function salir(userId: string | null) {
    const numero = ++intentoDeSalida;
    setSaliendo(true);
    // Mientras sale, los pedidos sin sesión son esperables.
    apagarAvisoSesion();
    function quedarse() {
      prenderAvisoSesion();
      setSaliendo(false);
    }
    try {
      olvidarReenlacePush();
      const salida = Promise.resolve(createClient().auth.signOut());
      // Sin respuesta, el botón vuelve a estar disponible.
      if (esRespuestaCorte(await conLimite(salida))) {
        void salida
          .then(async () => {
            if (numero !== intentoDeSalida) return;
            apagarAvisoSesion();
            if (!(await completar(userId))) prenderAvisoSesion();
          })
          .catch(() => {});
        return quedarse();
      }
      if (!(await completar(userId))) quedarse();
    } catch {
      quedarse();
    }
  }

  async function cerrarSesion() {
    if (saliendo) return;
    intentoDeSalida += 1;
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
