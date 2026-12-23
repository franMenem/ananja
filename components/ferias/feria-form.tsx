"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { MontoInput } from "@/components/monto-input";
import { useEnvio } from "@/components/ui/use-envio";
import { AccionesForm } from "@/components/ui/acciones-form";
import { AreaTexto, Campo, Entrada } from "@/components/ui/campo";
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { useClaveGuardado } from "@/components/ui/use-clave-guardado";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { MasDatos, SeccionForm } from "@/components/ui/seccion-form";
import { mensajeErrorFeria } from "@/lib/dominio/feria";
import { campoNumericoInvalido } from "@/lib/dominio/campo-numerico";
import { argsFeriaCrear, feriaCrear, feriaEditar, type DatosFeria } from "@/lib/ferias";
import { conLimite } from "@/lib/con-limite";
import { esCorte, type LugarCorte } from "@/lib/dominio/corte";
import type { ArgsUnaVez } from "@/lib/guardar-una-vez";
import { hoyISO } from "@/lib/fechas";
import { formatMontoDisplay, parseMontoInput } from "@/lib/money";
import { createClient } from "@/lib/supabase/client";

const EN_FERIAS: LugarCorte = { nombre: "Ferias", href: "/ferias" };

export type FeriaFormInicial = {
  nombre: string;
  fecha: string;
  lugar: string | null;
  nota: string | null;
  /** `productoId -> centavos` de los precios ya cargados. */
  precios: Record<string, number>;
};

type Props = {
  productos: { id: string; nombre: string }[];
  /** Con `feriaId` edita esa feria; sin él, crea una. */
  feriaId?: string;
  inicial?: FeriaFormInicial;
};

/** Editar es repetible: guardar de nuevo deja la misma feria. */
const CORTE_AL_EDITAR =
  "Se cortó la conexión y no sabemos si quedó guardado. Guardá de nuevo: es la misma feria, no se duplica.";

/**
 * Alta y edición de una feria: nombre, fecha, lugar, nota y el precio de feria
 * de cada producto (vacío = sin precio de feria para ese producto).
 */
export function FeriaForm({ productos, feriaId, inicial }: Props) {
  const router = useRouter();
  const [nombre, setNombre] = useState(inicial?.nombre ?? "");
  const [fecha, setFecha] = useState(inicial?.fecha ?? hoyISO());
  const [lugar, setLugar] = useState(inicial?.lugar ?? "");
  const [nota, setNota] = useState(inicial?.nota ?? "");
  const [precios, setPrecios] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      productos.map((p) => [p.id, inicial?.precios[p.id] != null ? formatMontoDisplay(inicial.precios[p.id]) : ""]),
    ),
  );
  const envio = useEnvio();
  const [error, setError] = useState<string | null>(null);

  const clave = useClaveGuardado<ArgsUnaVez<"feria_crear">>();
  const recordarFoco = useDevolverFoco(envio.ocupado);

  /** Los datos según los campos; `null` (con el error puesto) si algo está mal. */
  function armar(): DatosFeria | null {
    if (!nombre.trim()) {
      setError("Poné un nombre para la feria.");
      return null;
    }
    const lista: DatosFeria["precios"] = [];
    for (const p of productos) {
      const texto = precios[p.id] ?? "";
      if (texto.trim() === "") continue;
      const centavos = campoNumericoInvalido(texto) ? null : parseMontoInput(texto);
      if (centavos === null || centavos <= 0) {
        setError(`Revisá el precio de ${p.nombre}: tiene que ser mayor a cero.`);
        return null;
      }
      lista.push({ productoId: p.id, precioCentavos: centavos });
    }

    return {
      nombre: nombre.trim(),
      fecha,
      lugar: lugar.trim() || null,
      nota: nota.trim() || null,
      precios: lista,
    };
  }

  function vaciarCampos() {
    setNombre("");
    setFecha(hoyISO());
    setLugar("");
    setNota("");
    setPrecios(Object.fromEntries(productos.map((p) => [p.id, ""])));
  }

  function irA(data: unknown) {
    envio.completar();
    const id = (data as { feria_id?: string } | null)?.feria_id ?? feriaId;
    router.push(id ? `/ferias/${id}` : "/ferias");
    router.refresh();
  }

  async function crear() {
    let args = clave.envioAReintentar();
    if (!args) {
      const datos = armar();
      if (!datos) return;
      args = argsFeriaCrear(datos);
    }
    recordarFoco();
    if (!envio.empezar()) return;

    const { data, error: rpcError } = await feriaCrear(createClient(), clave.clave(), args);
    const resultado = clave.recibir(rpcError, args, EN_FERIAS);
    if (resultado === "exito") return irA(data);
    if (resultado === "error") setError(mensajeErrorFeria(rpcError!.message));
    envio.liberar();
  }

  async function editar(id: string) {
    const datos = armar();
    if (!datos) return;
    recordarFoco();
    if (!envio.empezar()) return;

    const { data, error: rpcError } = await conLimite(feriaEditar(createClient(), id, datos));
    if (rpcError) {
      envio.liberar();
      const corte = esCorte(rpcError) || rpcError.code === "57014";
      setError(corte ? CORTE_AL_EDITAR : mensajeErrorFeria(rpcError.message));
      return;
    }
    irA(data);
  }

  async function guardar(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    await (feriaId ? editar(feriaId) : crear());
  }

  return (
    <form onSubmit={guardar} className="flex flex-col gap-5 pb-8">
      <CamposBloqueables bloqueado={envio.ocupado}>
      <SeccionForm titulo="¿Qué feria es?">
        <Campo id="feria-nombre" etiqueta="Nombre">
          <Entrada
            type="text"
            required
            value={nombre}
            onChange={(e) => {
              setNombre(e.target.value);
              clave.editar();
            }}
            placeholder="Ej: Feria de diciembre"
          />
        </Campo>
        <Campo id="feria-fecha" etiqueta="Fecha">
          <Entrada
            type="date"
            required
            value={fecha}
            onChange={(e) => {
              setFecha(e.target.value);
              clave.editar();
            }}
            className="tabular-nums"
          />
        </Campo>
        <Campo id="feria-lugar" etiqueta="Lugar" opcional>
          <Entrada type="text" value={lugar} onChange={(e) => {
              setLugar(e.target.value);
              clave.editar();
            }} />
        </Campo>
      </SeccionForm>

      <SeccionForm
        titulo="Precio de feria por producto"
        descripcion="Es el precio al público. Si dejás uno vacío, ese producto no tiene precio de feria. Lo que le cobrás a cada revendedora se cambia desde su detalle en la feria."
      >
        {productos.length === 0 ? (
          <p className="text-[15px] text-text-muted">Todavía no hay productos cargados.</p>
        ) : (
          <div className="flex flex-col gap-4">
            {productos.map((p) => (
              <MontoInput
                key={p.id}
                id={`feria-precio-${p.id}`}
                label={p.nombre}
                value={precios[p.id] ?? ""}
                onChange={(v) => {
                  setPrecios((prev) => ({ ...prev, [p.id]: v }));
                  // Al salir del campo solo se reescribe el formato: eso no es editar.
                  if (parseMontoInput(v) !== parseMontoInput(precios[p.id] ?? "")) clave.editar();
                }}
                placeholder="Sin precio"
              />
            ))}
          </div>
        )}
      </SeccionForm>

      <MasDatos abierto={nota.trim() !== ""}>
        <Campo id="feria-nota" etiqueta="Nota" opcional>
          <AreaTexto value={nota} onChange={(e) => {
              setNota(e.target.value);
              clave.editar();
            }} rows={3} />
        </Campo>
      </MasDatos>

      </CamposBloqueables>

      <ErrorDeGuardado
        error={error ? { mensaje: error } : null}
        guardado={clave}
        ocupado={envio.ocupado}
        onCargarOtro={() => {
          clave.cargarOtro(vaciarCampos);
          setError(null);
        }}
      />

      <AccionesForm
        etiqueta={feriaId ? "Guardar cambios" : clave.reintentar ? "Reintentar" : "Crear feria"}
        cargando={envio.ocupado}
        cancelarHref={feriaId ? `/ferias/${feriaId}` : "/ferias"}
      />
    </form>
  );
}
