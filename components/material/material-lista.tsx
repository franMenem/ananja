"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { BotonAccion } from "@/components/boton-accion";
import { Pastilla } from "@/components/ui/pastilla";
import { useEnvio } from "@/components/ui/use-envio";
import {
  CELDA_CON_LINK,
  CELDA_PRIMERA,
  CELDA_TEXTO,
  ContenedorTabla,
  FILA_ENCABEZADO,
  LINK_CELDA,
  TH_PRIMERA,
  TH_TEXTO,
  TABLA_AJUSTADA,
} from "@/components/ui/tabla";
import type { Material } from "@/lib/data/material";
import { moverMaterial } from "@/lib/material";
import { createClient } from "@/lib/supabase/client";

/** Menos relleno en angosto, para que las 4 columnas entren sin deslizar. */
const COMPACTA = "@max-md:px-1.5";
const BOTON_MOVER =
  "flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[#d0cec8] bg-surface text-[18px] text-text disabled:opacity-30";

type MaterialListaProps = {
  materiales: Material[];
};

/**
 * Subcomponente client de `/material` (server component) — la lista en sí
 * se renderiza server-side; esto solo maneja "subir"/"bajar" (`moverMaterial`,
 * sin RPC) y el `router.refresh()` posterior para releer desde el server la
 * lista ya reordenada (mismo patrón que `AsignarRolButton` en
 * `/revendedores`).
 */
export function MaterialLista({ materiales }: MaterialListaProps) {
  const router = useRouter();
  const [moviendo, setMoviendo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Candado síncrono: `moviendo` recién se ve en el render siguiente.
  const envio = useEnvio();

  async function handleMover(id: string, direccion: "subir" | "bajar") {
    if (!envio.empezar()) return;
    setMoviendo(`${id}:${direccion}`);
    setError(null);

    const supabase = createClient();
    const resultado = await moverMaterial(supabase, materiales, id, direccion);
    if (resultado?.error) {
      setError(resultado.error);
    } else {
      router.refresh();
    }
    setMoviendo(null);
    envio.liberar();
  }

  return (
    <>
      {error && (
        <p role="alert" className="mb-4 text-[16px] text-accent">
          {error}
        </p>
      )}

      <ContenedorTabla aria-label="Material">
        <table className={TABLA_AJUSTADA}>
          <thead>
            <tr className={FILA_ENCABEZADO}>
              <th scope="col" className={`${TH_PRIMERA} w-px @max-md:pr-1.5 @max-xs:pl-2 @max-xs:pr-1 @max-xs:text-[12px]`}>
                Orden
              </th>
              <th scope="col" className={`${TH_TEXTO} ${COMPACTA}`}>
                Título
              </th>
              <th scope="col" className={`${TH_TEXTO} ${COMPACTA}`}>
                Estado
              </th>
              <th scope="col" className={`${TH_TEXTO} w-px @max-md:pl-1.5 @max-xs:pl-1 @max-xs:pr-2 @max-xs:text-[12px]`}>
                Mover
              </th>
            </tr>
          </thead>
          <tbody>
            {materiales.map((material, index) => (
              <tr key={material.id}>
                <th scope="row" className={`${CELDA_PRIMERA} tabular-nums @max-md:pr-1.5 @max-xs:pl-2 @max-xs:pr-1`}>
                  {index + 1}
                </th>
                <td className={CELDA_CON_LINK}>
                  <Link
                    prefetch={false}
                    href={`/material/${material.id}`}
                    className={`${LINK_CELDA} ${COMPACTA}`}
                  >
                    <span className="min-w-[4rem] font-semibold text-primary [overflow-wrap:anywhere]">
                      {material.titulo}
                    </span>
                  </Link>
                </td>
                <td className={`${CELDA_TEXTO} ${COMPACTA}`}>
                  <Pastilla
                    variante={material.publicado ? "ok" : "neutra"}
                    className="@max-xs:px-2 @max-xs:text-[12px]"
                  >
                    {material.publicado ? "Publicado" : "Borrador"}
                  </Pastilla>
                </td>
                <td className={`${CELDA_TEXTO} @max-md:pl-1.5 @max-xs:pl-1 @max-xs:pr-2`}>
                  <div className="flex gap-1 @max-xs:flex-col">
                    <BotonAccion
                      onClick={() => handleMover(material.id, "subir")}
                      cargando={moviendo === `${material.id}:subir`}
                      disabled={index === 0 || moviendo !== null}
                      aria-label={`Subir "${material.titulo}"`}
                      className={BOTON_MOVER}
                    >
                      ↑
                    </BotonAccion>
                    <BotonAccion
                      onClick={() => handleMover(material.id, "bajar")}
                      cargando={moviendo === `${material.id}:bajar`}
                      disabled={index === materiales.length - 1 || moviendo !== null}
                      aria-label={`Bajar "${material.titulo}"`}
                      className={BOTON_MOVER}
                    >
                      ↓
                    </BotonAccion>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ContenedorTabla>
    </>
  );
}
