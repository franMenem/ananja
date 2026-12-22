/** Fila que encabeza un grupo ("Hoy", un mes); el rótulo queda fijo al deslizar. */
export function FilaGrupo({ rotulo, columnas }: { rotulo: string; columnas: number }) {
  return (
    <tr>
      <th scope="colgroup" colSpan={columnas} className="border-b border-line bg-background p-0 text-left">
        <span className="sticky left-0 inline-block px-4 py-2 text-[14px] font-semibold text-text-muted lg:px-5">
          {rotulo}
        </span>
      </th>
    </tr>
  );
}
