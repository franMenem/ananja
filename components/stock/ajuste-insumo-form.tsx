"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { envasesConMovimientos, listarInsumosActivos, listarStockInsumos } from "@/lib/data/insumos";
import { esInsumoVisible, UNIDAD_INSUMO_LABELS, type Insumo } from "@/lib/dominio/insumos";
import { traducirErrorRpc } from "@/lib/dominio/errores-rpc";
import { guardarUnaVez, type ArgsUnaVez } from "@/lib/guardar-una-vez";
import { argsAjusteInsumo } from "@/lib/insumos";
import { MontoInput } from "@/components/monto-input";
import { AccionesForm } from "@/components/ui/acciones-form";
import { AreaTexto, Campo, MensajeError, Selector } from "@/components/ui/campo";
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { useClaveGuardado } from "@/components/ui/use-clave-guardado";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { useEnvio } from "@/components/ui/use-envio";
import { SeccionForm } from "@/components/ui/seccion-form";
import { Segmentos } from "@/components/ui/segmentos";
import { useProveedor } from "@/components/stock/proveedor-context";
import { parseCantidadInput } from "@/lib/money";
import { createClient } from "@/lib/supabase/client";
import { useVendedorActual } from "@/lib/vendedor-actual";

type Signo = "suma" | "resta";

/** Adónde mirar si no se sabe si el ajuste quedó guardado. */
const EN_INSUMOS = { nombre: "Insumos", href: "/stock/insumos" };

const ERRORES: Record<string, string> = {
  VENDEDOR_NO_REGISTRADO: "Tu usuario no está vinculado a un vendedor. Pedile al dueño que te dé de alta.",
  INSUMO_INVALIDO: "Ese insumo no existe.",
  NOTA_REQUERIDA: "Explicá el ajuste en la nota.",
  CANTIDAD_INVALIDA: "Revisá la cantidad.",
};

function mensajeErrorAjuste(codigo: string | undefined): string {
  return traducirErrorRpc(codigo, ERRORES, "No se pudo guardar el ajuste. Probá de nuevo.");
}

/**
 * Formulario de "Ajustar stock" (`/stock/insumos/ajuste`, spec §
 * Pantallas): insumo, chips "Sumar"/"Restar" + cantidad, nota
 * obligatoria — mismo patrón de signo que
 * `components/caja/ajustar-saldo-button.tsx`. Llama `ajustar_insumo`, sin
 * costo asociado (a diferencia de "Registrar compra").
 */
export function AjusteInsumoForm() {
  const router = useRouter();
  const proveedor = useProveedor();
  const { vendedor, loading: vendedorLoading } = useVendedorActual();

  const [insumos, setInsumos] = useState<Insumo[]>([]);
  const [insumosLoading, setInsumosLoading] = useState(true);
  const [insumoId, setInsumoId] = useState("");
  const [signo, setSigno] = useState<Signo>("suma");
  const [cantidad, setCantidad] = useState("");
  const [nota, setNota] = useState("");
  const envio = useEnvio();
  const saving = envio.ocupado;
  const c = useClaveGuardado<ArgsUnaVez<"ajustar_insumo">>();
  const [error, setError] = useState<string | null>(null);
  const recordarFoco = useDevolverFoco(saving);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    async function cargar() {
      const [{ data }, { data: stock }] = await Promise.all([
        listarInsumosActivos(supabase),
        listarStockInsumos(supabase),
      ]);
      // Sin stock leído queda en `null` (desconocido) y el insumo se muestra.
      const stockPorId = new Map(stock.map((s) => [s.insumo_id, s.stock]));
      const stockDe = (insumo: Insumo) => stockPorId.get(insumo.id) ?? null;
      const conMovimientos = await envasesConMovimientos(
        supabase,
        data.filter((i) => i.tipo === "envase" && stockDe(i) === 0).map((i) => i.id),
      );
      if (cancelled) return;
      setInsumos(
        data.filter((i) =>
          esInsumoVisible({ tipo: i.tipo, stock: stockDe(i), tieneMovimientos: conMovimientos.has(i.id) }),
        ),
      );
      setInsumosLoading(false);
    }
    cargar();
    return () => {
      cancelled = true;
    };
  }, []);

  const insumoSeleccionado = insumos.find((i) => i.id === insumoId) ?? null;

  /** Valida el formulario y arma lo que se manda. `null` deja el error. */
  function armar() {
    if (!insumoId) {
      setError("Elegí un insumo.");
      return null;
    }
    const cantidadAbs = parseCantidadInput(cantidad);
    if (cantidadAbs === null || cantidadAbs <= 0) {
      setError("Revisá la cantidad.");
      return null;
    }
    if (!nota.trim()) {
      setError("Explicá el ajuste en la nota.");
      return null;
    }

    const cantidadConSigno = signo === "resta" ? -cantidadAbs : cantidadAbs;
    return argsAjusteInsumo({ insumoId, cantidad: cantidadConSigno, nota: nota.trim() });
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    recordarFoco();
    if (!envio.empezar()) return;
    setError(null);

    const args = c.envioAReintentar() ?? armar();
    if (!args) {
      envio.liberar();
      return;
    }

    const { error: rpcError } = await guardarUnaVez(createClient(), c.clave(), "ajustar_insumo", args);
    const resultado = c.recibir(rpcError, args, EN_INSUMOS);

    if (resultado === "exito") {
      envio.completar();
      router.push("/stock/insumos");
      router.refresh();
      return;
    }
    if (resultado === "error") setError(mensajeErrorAjuste(rpcError!.message));
    envio.liberar();
  }

  /** "Cargar otro": el formulario como recién abierto. */
  function vaciar() {
    setInsumoId("");
    setSigno("suma");
    setCantidad("");
    setNota("");
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <CamposBloqueables bloqueado={saving}>
      <SeccionForm titulo="¿Qué insumo y cuánto cambia?">
        <Campo id="insumo" etiqueta="Insumo">
          <Selector
            required
            disabled={insumosLoading}
            value={insumoId}
            onChange={(event) => {
              setInsumoId(event.target.value);
              c.editar();
            }}
            className="disabled:opacity-60"
          >
            <option value="" disabled>
              {insumosLoading ? "Cargando…" : "Seleccioná un insumo"}
            </option>
            {insumos.map((insumo) => (
              <option key={insumo.id} value={insumo.id}>
                {insumo.nombre}
              </option>
            ))}
          </Selector>
        </Campo>

        <Segmentos
          etiqueta="Tipo de ajuste"
          opciones={[
            { value: "suma", label: "Sumar" },
            { value: "resta", label: "Restar" },
          ]}
          valor={signo}
          onChange={(valor) => {
            if (valor !== signo) c.editar();
            setSigno(valor);
          }}
        />

        <MontoInput
          id="cantidad"
          tipo="cantidad"
          label={
            <>
              Cantidad
              {insumoSeleccionado
                ? ` (${UNIDAD_INSUMO_LABELS[insumoSeleccionado.unidad as keyof typeof UNIDAD_INSUMO_LABELS]?.toLowerCase() ?? insumoSeleccionado.unidad})`
                : ""}
            </>
          }
          value={cantidad}
          onChange={(valor) => {
            // Al salir del campo solo se da formato: eso no es editar.
            const antes = parseCantidadInput(cantidad);
            if (antes === null || parseCantidadInput(valor) !== antes) c.editar();
            setCantidad(valor);
          }}
          required
          placeholder="0"
        />
      </SeccionForm>

      <SeccionForm titulo="¿Por qué?">
        <Campo id="nota" etiqueta="Nota (obligatoria)">
          <AreaTexto
            required
            value={nota}
            onChange={(event) => {
              setNota(event.target.value);
              c.editar();
            }}
            rows={2}
            placeholder={`Ej. conteo ${proveedor.loDe}, 3 etiquetas falladas`}
          />
        </Campo>
      </SeccionForm>

      {!vendedorLoading && vendedor && (
        <p className="text-[14px] text-text-muted">
          Registrando como <span className="font-semibold text-text">{vendedor.nombre}</span>
        </p>
      )}
      {!vendedorLoading && !vendedor && (
        <MensajeError>
          Tu usuario no está vinculado a un vendedor. Pedile al dueño que te dé de alta desde el
          dashboard de Supabase.
        </MensajeError>
      )}

      </CamposBloqueables>

      <ErrorDeGuardado
        error={error ? { mensaje: error } : null}
        guardado={c}
        ocupado={saving}
        onCargarOtro={() => {
          c.cargarOtro(vaciar);
          setError(null);
        }}
      />

      <AccionesForm
        etiqueta={c.reintentar ? "Reintentar" : "Guardar ajuste"}
        cargando={saving}
        cancelarHref="/stock/insumos"
      />
    </form>
  );
}
