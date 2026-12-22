"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { BotonAccion } from "@/components/boton-accion";
import { BOTON_PRIMARIO } from "@/components/ui/boton";

/** Vuelve a pedir la página al servidor (cuando una lectura falló). */
export function ReintentarBoton() {
  const router = useRouter();
  const [cargando, iniciar] = useTransition();
  return (
    <BotonAccion
      cargando={cargando}
      onClick={() => iniciar(() => router.refresh())}
      className={`${BOTON_PRIMARIO} w-full px-4`}
    >
      Reintentar
    </BotonAccion>
  );
}
