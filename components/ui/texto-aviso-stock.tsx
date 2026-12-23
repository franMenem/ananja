import { PREGUNTA_GUARDAR_IGUAL, type AvisoStock } from "@/lib/dominio/aviso-stock";

/**
 * Texto de una hoja de aviso de stock. Con varias faltas, una lista con la
 * pregunta al final; si la lista es larga se desliza adentro y los botones de
 * la hoja quedan a la vista. `className` es el del párrafo de cada hoja.
 */
export function TextoAvisoStock({ aviso, className }: { aviso: AvisoStock; className?: string }) {
  if (!aviso.lineas) return <p className={className}>{aviso.mensaje}</p>;
  return (
    <div className={`${className ?? ""} min-w-0 break-words`}>
      <ul className="flex max-h-[45dvh] list-disc flex-col gap-2 overflow-y-auto pl-5 text-[16px] leading-[1.4]">
        {aviso.lineas.map((linea, i) => (
          <li key={i}>{linea}</li>
        ))}
      </ul>
      <p className="mt-3 text-[16px] font-medium">{PREGUNTA_GUARDAR_IGUAL}</p>
    </div>
  );
}
