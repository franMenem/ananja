"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { CategoriaSelect, MENSAJE_ALTA_ABIERTA } from "@/app/(app)/gastos/categoria-select";
import { IconExpense } from "@/components/icons";
import { MedioPagoChips } from "@/components/medio-pago-chips";
import { MontoInput } from "@/components/monto-input";
import { AccionesForm } from "@/components/ui/acciones-form";
import {
  AreaTexto,
  CLASE_CAJA_MONTO,
  CLASE_ETIQUETA,
  CLASE_INPUT_MONTO_GRANDE,
  CLASE_SIMBOLO_MONTO_GRANDE,
  Campo,
  Entrada,
  MensajeError,
} from "@/components/ui/campo";
import { MasDatos, SeccionForm } from "@/components/ui/seccion-form";
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { useClaveGuardado } from "@/components/ui/use-clave-guardado";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { useEnvio } from "@/components/ui/use-envio";
import { useFotoSubida } from "@/components/ui/use-foto-subida";
import { MENSAJE_SUBIDA_FALLIDA, MENSAJE_SUBIDA_FALLIDA_CON_CORTE } from "@/lib/dominio/corte";
import { traducirErrorRpc } from "@/lib/dominio/errores-rpc";
import { formatFecha, hoyISO } from "@/lib/fechas";
import { subirFotoCompra, validarFotoCompra } from "@/lib/foto-compra";
import { guardarUnaVez, type ArgsUnaVez } from "@/lib/guardar-una-vez";
import { createClient } from "@/lib/supabase/client";
import { parseMontoInput, mismoMonto } from "@/lib/money";
import { notificarPush } from "@/lib/push-client";
import { useVendedorActual } from "@/lib/vendedor-actual";
import type { Enums } from "@/lib/types";

type MedioPago = Enums<"medio_pago">;

type GastoFormProps = {
  /** A dónde volver tras guardar. Default `/gastos`. */
  volverA?: string;
};

/**
 * Formulario de alta de un gasto — extraído de
 * `app/(app)/gastos/nuevo/page.tsx`, que solo dibuja el header y renderiza
 * este componente.
 *
 * Ya no se asigna a un lote de producción (0038): un gasto con `lote_id` y
 * sin `concepto_lote` suma al costo del lote además de su propia línea en
 * `lote_costos` — contaba dos veces. Los costos del pedido se cargan en
 * "Costos del pedido" y los pagos al proveedor desde "Registrar pago" del lote.
 */
export function GastoForm({ volverA }: GastoFormProps) {
  const router = useRouter();
  const { vendedor, loading: vendedorLoading } = useVendedorActual();

  // Dos inputs separados (cámara / archivo) por el mismo motivo que en
  // components/comprobante-form.tsx: `capture="environment"` en un único
  // input fuerza la cámara en iOS Safari y no deja elegir de la fototeca
  // ni de Archivos.
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [monto, setMonto] = useState("");
  const [categoriaId, setCategoriaId] = useState<string | null>(null);
  const [medioPago, setMedioPago] = useState<MedioPago | null>(null);
  const [fecha, setFecha] = useState(hoyISO());
  const [nota, setNota] = useState("");
  const [foto, setFoto] = useState<File | null>(null);
  const [fotoError, setFotoError] = useState<string | null>(null);

  const envio = useEnvio();
  const c = useClaveGuardado<ArgsUnaVez<"crear_gasto">>();
  const subirFoto = useFotoSubida();
  const saving = envio.ocupado;
  const recordarFoco = useDevolverFoco(saving);
  const [altaCategoria, setAltaCategoria] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cambioAlta = useCallback((abierta: boolean) => {
    setAltaCategoria(abierta);
    if (!abierta) setError((e) => (e === MENSAJE_ALTA_ABIERTA ? null : e));
  }, []);
  const lugar = { nombre: "Gastos", href: "/gastos" };

  function handleFotoChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    // Volver a elegir el mismo archivo tiene que avisar de nuevo.
    event.target.value = "";
    setFotoError(null);
    if (!file) {
      setFoto(null);
      c.editar();
      return;
    }
    const validationError = validarFotoCompra(file);
    if (validationError) {
      setFotoError(validationError);
      setFoto(null);
      c.editar();
      return;
    }
    setFoto(file);
    c.editar();
  }

  /** Valida, sube la foto y arma lo que se manda; `null` si no se puede
   * seguir (el error ya está a la vista). */
  async function armar(): Promise<ArgsUnaVez<"crear_gasto"> | null> {
    const montoCentavos = parseMontoInput(monto);
    const invalido =
      montoCentavos === null || montoCentavos <= 0
        ? "Ingresá un monto válido."
        : !categoriaId
          ? "Elegí una categoría."
          : !medioPago
            ? "Elegí un medio de pago."
            : !fecha
              ? "Ingresá una fecha."
              : null;
    if (invalido) {
      setError(invalido);
      return null;
    }

    let imagenPath: string | undefined;
    if (foto) {
      try {
        imagenPath = await subirFoto(foto, subirFotoCompra);
      } catch {
        setError(c.cortePendiente ? MENSAJE_SUBIDA_FALLIDA_CON_CORTE : MENSAJE_SUBIDA_FALLIDA);
        return null;
      }
    }

    return {
      p_monto_centavos: montoCentavos!,
      p_categoria_id: categoriaId!,
      p_medio_pago: medioPago!,
      p_fecha: fecha,
      p_nota: nota.trim() || undefined,
      p_imagen_path: imagenPath,
    };
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!envio.empezar()) return;
    recordarFoco();
    setError(null);

    if (altaCategoria) {
      setError(MENSAJE_ALTA_ABIERTA);
      envio.liberar();
      return;
    }

    // Reintentar no vuelve a validar ni a subir: manda lo mismo que se cortó.
    const args = c.envioAReintentar() ?? (await armar());
    if (!args) {
      envio.liberar();
      return;
    }

    const { data, error: rpcError } = await guardarUnaVez(createClient(), c.clave(), "crear_gasto", args);
    const que = c.recibir(rpcError, args, lugar);
    if (que === "exito") {
      envio.completar();
      // Web Push (US5) tras el alta exitosa — best-effort, nunca bloquea.
      // El servidor arma el título/detalle reales a partir del `gasto_id`
      // (hardening del hallazgo #3 de la auditoría de seguridad).
      const gastoId = (data as { gasto_id?: string } | null)?.gasto_id;
      if (gastoId) {
        void notificarPush("gasto_nuevo", gastoId);
      }
      router.push(volverA ?? "/gastos");
      return;
    }
    if (que === "error") setError(mensajeErrorGasto(rpcError!.message));
    envio.liberar();
  }

  /** Cambia un campo: tras un corte, el botón vuelve a decir "Guardar". */
  function tocar<T>(poner: (valor: T) => void) {
    return (valor: T) => {
      poner(valor);
      c.editar();
    };
  }

  function vaciarCampos() {
    setMonto("");
    setCategoriaId(null);
    setMedioPago(null);
    setFecha(hoyISO());
    setNota("");
    setFoto(null);
    setFotoError(null);
    if (cameraInputRef.current) cameraInputRef.current.value = "";
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <CamposBloqueables bloqueado={saving}>
      <SeccionForm titulo="¿Cuánto fue?">
        <MontoInput
          id="monto"
          label="Monto"
          value={monto}
          onChange={(texto) => {
            setMonto(texto);
            if (!mismoMonto(monto, texto)) c.editar();
          }}
          required
          placeholder="0,00"
          cajaClassName={CLASE_CAJA_MONTO}
          simboloClassName={CLASE_SIMBOLO_MONTO_GRANDE}
          inputClassName={CLASE_INPUT_MONTO_GRANDE}
        />

        <CategoriaSelect value={categoriaId} onChange={tocar(setCategoriaId)} onAltaAbierta={cambioAlta} />
      </SeccionForm>

      <SeccionForm titulo="¿De qué cuenta sale la plata?">
        <MedioPagoChips value={medioPago} onChange={tocar(setMedioPago)} ocultarRotulo />
      </SeccionForm>

      {!vendedorLoading && vendedor && (
        <p className="text-[14px] text-text-muted">
          Registrando como <span className="font-semibold text-text">{vendedor.nombre}</span>
          {fecha ? ` · ${formatFecha(fecha)}` : ""}
        </p>
      )}
      {!vendedorLoading && !vendedor && (
        <MensajeError>
          Tu usuario no está vinculado a un vendedor. Pedile al dueño que te dé de alta desde el
          dashboard de Supabase.
        </MensajeError>
      )}

      <MasDatos abierto={nota.trim() !== "" || foto !== null || fotoError !== null || (fecha !== "" && fecha !== hoyISO())}>
        <Campo id="fecha" etiqueta="Fecha del gasto">
          <Entrada
            type="date"
            required
            value={fecha}
            onChange={(event) => tocar(setFecha)(event.target.value)}
            className="tabular-nums"
          />
        </Campo>

        <Campo id="nota" etiqueta="Nota" opcional>
          <AreaTexto value={nota} onChange={(event) => tocar(setNota)(event.target.value)} rows={3} />
        </Campo>

        <div className="flex flex-col gap-1.5">
          <span className={CLASE_ETIQUETA}>
            Foto <span className="font-normal text-text-muted">(opcional)</span>
          </span>
          <div className="flex min-h-[150px] flex-col items-center justify-center gap-2 rounded-xl border border-[#d0cec8] bg-surface-raised px-4 text-center">
            <IconExpense className="h-[30px] w-[30px] text-text-muted" />
            <span className="break-all text-[14px] text-text-muted">
              {foto ? foto.name : "Ningún comprobante elegido"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[#d0cec8] bg-border">
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="flex min-h-12 items-center justify-center bg-surface-raised px-2 text-[15px] font-semibold text-primary"
            >
              Sacar foto
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-12 items-center justify-center bg-surface-raised px-2 text-[15px] font-semibold text-primary"
            >
              Subir archivo
            </button>
          </div>

          {/* `capture="environment"` abre la cámara directo — solo en este
              input. El de "Subir archivo" no lo lleva para no forzar la
              cámara en iOS Safari. */}
          <input
            ref={cameraInputRef}
            id="foto-camara"
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFotoChange}
            className="sr-only"
          />
          <input
            ref={fileInputRef}
            id="foto-archivo"
            type="file"
            accept="image/heic,image/jpeg,image/png,image/webp,application/pdf,.heic,.pdf"
            onChange={handleFotoChange}
            className="sr-only"
          />
          {fotoError && <MensajeError>{fotoError}</MensajeError>}
        </div>
      </MasDatos>

      </CamposBloqueables>

      <ErrorDeGuardado
        error={error ? { mensaje: error } : null}
        guardado={c}
        ocupado={saving}
        onCargarOtro={() => {
          c.cargarOtro(vaciarCampos);
          setError(null);
        }}
      />

      <AccionesForm
        etiqueta={c.reintentar ? "Reintentar" : "Guardar gasto"}
        cargando={saving}
        cancelarHref={volverA ?? "/gastos"}
        fija
      />
    </form>
  );
}

const ERRORES: Record<string, string> = {
  VENDEDOR_NO_REGISTRADO: "Tu usuario no está vinculado a un vendedor. Pedile al dueño que te dé de alta.",
};

function mensajeErrorGasto(codigo: string | undefined): string {
  return traducirErrorRpc(codigo, ERRORES, "No pudimos guardar el gasto. Revisá los datos e intentá de nuevo.");
}
