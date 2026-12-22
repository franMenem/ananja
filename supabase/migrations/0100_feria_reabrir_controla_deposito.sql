-- Reabrir la parte de una persona en una feria borra la devolución del cierre,
-- o sea saca esas botellas del depósito. Si ya salieron (otra entrega, venta o
-- salida), el depósito o un pedido quedaban en negativo sin aviso.
--
-- Se rechaza con DEPOSITO_SIN_BOTELLAS y detalle
-- {producto, producto_id, lote_id, disponible, sale} (lote_id null cuando no
-- alcanza el total del tamaño). La excepción deshace todo.
--
-- Cuerpo tomado de la 0095; lo demás queda igual. Misma firma y permisos.

create or replace function public.feria_reabrir_participacion(p_feria_id uuid, p_vendedor_id uuid)
 returns json
 language plpgsql
 security definer
 set search_path = public
as $function$
declare
  v_yo uuid;
  v_feria_estado text;
  v_part_estado text;
  v_grupos uuid[];
  v_grupo uuid;
  v_dev record;
  v_auto record;
  v_dev_id uuid;
  v_ya int;
  v_en_lote int;
  v_devolver int;
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_prod record;
  v_en_poder int;
  v_mov_ids uuid[];
  v_ventas int := 0;
  v_antes jsonb;
  v_detalle json;
begin
  if not public.es_admin() then
    raise exception 'NO_AUTORIZADO';
  end if;
  v_yo := public.mi_vendedor_id();

  -- Orden de locks: vendedores -> feria -> participante.
  perform 1 from vendedores where id = p_vendedor_id for no key update;

  select estado into v_feria_estado from feria_revendedoras where id = p_feria_id for share;
  if v_feria_estado is null then
    raise exception 'FERIA_NO_ENCONTRADA';
  end if;
  -- Con la feria cerrada primero hay que reabrirla (`feria_reabrir`).
  if v_feria_estado <> 'abierta' then
    raise exception 'FERIA_CERRADA';
  end if;

  select estado into v_part_estado
  from feria_participantes
  where feria_id = p_feria_id and vendedor_id = p_vendedor_id
  for update;
  if v_part_estado is null then
    raise exception 'PARTICIPANTE_NO_ENCONTRADO';
  end if;
  if v_part_estado = 'pendiente' then
    return json_build_object('ok', true, 'ventas_borradas', 0);
  end if;

  -- Lock global del depósito (mismo orden que el resto de los caminos) antes
  -- de escribir movimientos de stock.
  perform pg_advisory_xact_lock(hashtext('ananja:deposito'));

  -- Cómo está el depósito antes de tocar nada, para cada tamaño y pedido que
  -- devolvió esta parte: `pedido` es la suma de movimientos del par (no
  -- `quedan`, que descuenta también las salidas sin pedido) y `total` el stock
  -- del tamaño.
  select coalesce(jsonb_agg(jsonb_build_object(
    'producto_id', q.producto_id,
    'lote_id', q.lote_id,
    'pedido', (
      select coalesce(sum(case when m.tipo = 'ingreso' then m.cantidad else -m.cantidad end), 0)
      from movimientos_stock m
      where m.producto_id = q.producto_id and m.lote_id = q.lote_id
    ),
    'total', s.stock
  )), '[]'::jsonb)
  into v_antes
  from (
    select distinct ei.producto_id, ei.lote_id
    from entregas_revendedor e
    join entrega_items ei on ei.entrega_id = e.id
    where e.feria_id = p_feria_id and e.vendedor_id = p_vendedor_id and e.tipo = 'devolucion'
  ) q
  join v_stock_actual s on s.producto_id = q.producto_id;

  select coalesce(array_agg(distinct grupo_id), '{}') into v_grupos
  from ventas_revendedor
  where feria_id = p_feria_id and vendedor_id = p_vendedor_id;

  if exists (select 1 from rendiciones where venta_grupo_id = any(v_grupos)) then
    raise exception 'VENTA_CON_RENDICION';
  end if;

  -- (a) Ventas de la feria. El trigger de archivo las guarda en
  -- `ventas_revendedor_borradas` (con `feria_id`).
  delete from ventas_revendedor where feria_id = p_feria_id and vendedor_id = p_vendedor_id;
  get diagnostics v_ventas = row_count;

  -- (b) Egresos de degustación (archivados como `eliminar_movimiento_stock`).
  select coalesce(array_agg(m), '{}') into v_mov_ids
  from feria_degustaciones d, unnest(d.movimiento_ids) m
  where d.feria_id = p_feria_id and d.vendedor_id = p_vendedor_id
    and d.origen = 'cierre';

  insert into movimientos_stock_borrados (
    movimiento_id, producto_id, tipo, cantidad, vendedor_id, comprobante_id,
    nota, created_at, lote_id, entrega_id, motivo, borrado_por
  )
  select id, producto_id, tipo, cantidad, vendedor_id, comprobante_id,
         nota, created_at, lote_id, entrega_id, motivo, v_yo
  from movimientos_stock where id = any(v_mov_ids);

  delete from movimientos_stock where id = any(v_mov_ids);

  -- (c) Devolución de la feria: sus ingresos, sus items y la entrega.
  for v_dev in
    select id from entregas_revendedor
    where feria_id = p_feria_id and vendedor_id = p_vendedor_id and tipo = 'devolucion'
  loop
    insert into movimientos_stock_borrados (
      movimiento_id, producto_id, tipo, cantidad, vendedor_id, comprobante_id,
      nota, created_at, lote_id, entrega_id, motivo, borrado_por
    )
    select id, producto_id, tipo, cantidad, vendedor_id, comprobante_id,
           nota, created_at, lote_id, entrega_id, motivo, v_yo
    from movimientos_stock where entrega_id = v_dev.id;

    delete from movimientos_stock where entrega_id = v_dev.id;
    delete from entrega_items where entrega_id = v_dev.id;
    delete from entregas_revendedor where id = v_dev.id;
  end loop;

  -- Compensar las entregas automáticas de las ventas borradas (toma directa
  -- del depósito): igual que `eliminar_venta_revendedor`, una devolución
  -- automática por (producto, lote) con lo que SIGUE en poder de la persona.
  foreach v_grupo in array v_grupos
  loop
    v_dev_id := null;

    for v_auto in
      select ei.producto_id, ei.lote_id, sum(ei.cantidad)::int as total
      from entregas_revendedor e
      join entrega_items ei on ei.entrega_id = e.id
      where e.vendedor_id = p_vendedor_id
        and e.tipo = 'entrega'
        and e.automatica
        and e.venta_grupo_id = v_grupo
      group by ei.producto_id, ei.lote_id
      order by ei.producto_id, ei.lote_id
    loop
      select coalesce(sum(ei2.cantidad), 0)::int into v_ya
      from entregas_revendedor d
      join entrega_items ei2 on ei2.entrega_id = d.id
      where d.vendedor_id = p_vendedor_id
        and d.tipo = 'devolucion'
        and d.automatica
        and d.venta_grupo_id = v_grupo
        and ei2.producto_id = v_auto.producto_id
        and ei2.lote_id is not distinct from v_auto.lote_id;

      select coalesce(sum(s.quedan), 0)::int into v_en_lote
      from public.stock_revendedor_por_entrega(p_vendedor_id, v_auto.producto_id) s
      where s.lote_id is not distinct from v_auto.lote_id;

      v_devolver := least(v_auto.total - v_ya, v_en_lote);

      if v_devolver > 0 then
        if v_dev_id is null then
          insert into entregas_revendedor (vendedor_id, tipo, fecha, nota, admin_id, automatica, venta_grupo_id)
          values (p_vendedor_id, 'devolucion', v_hoy, null, v_yo, true, v_grupo)
          returning id into v_dev_id;
        end if;

        insert into entrega_items (entrega_id, producto_id, cantidad, lote_id)
        values (v_dev_id, v_auto.producto_id, v_devolver, v_auto.lote_id);

        insert into movimientos_stock (producto_id, tipo, cantidad, vendedor_id, entrega_id, lote_id, nota, motivo)
        values (v_auto.producto_id, 'ingreso', v_devolver, v_yo, v_dev_id, v_auto.lote_id, null, null);
      end if;
    end loop;
  end loop;

  -- Nada de lo que tiene en poder puede quedar negativo (ej.: ya vendió o
  -- devolvió después las botellas que el cierre había devuelto). La excepción
  -- deshace TODO lo de esta función.
  for v_prod in
    select distinct ei.producto_id, p.nombre
    from entregas_revendedor e
    join entrega_items ei on ei.entrega_id = e.id
    join productos p on p.id = ei.producto_id
    where e.feria_id = p_feria_id and e.vendedor_id = p_vendedor_id and e.tipo = 'entrega'
  loop
    select en_poder into v_en_poder
    from v_stock_revendedor
    where vendedor_id = p_vendedor_id and producto_id = v_prod.producto_id;

    if coalesce(v_en_poder, 0) < 0 then
      raise exception 'STOCK_REVENDEDOR_INSUFICIENTE'
        using detail = json_build_object(
          'producto', v_prod.nombre,
          'producto_id', v_prod.producto_id,
          'disponible', 0
        )::text;
    end if;
  end loop;

  -- El depósito tampoco: ningún pedido ni tamaño puede quedar en negativo y
  -- peor que antes porque las botellas devueltas ya salieron. Primero se
  -- informa el pedido (orden 1) y, si ninguno falla, el total (orden 2).
  select json_build_object(
    'producto', s.nombre,
    'producto_id', a.producto_id,
    'lote_id', x.lote_id,
    'disponible', greatest(x.antes, 0),
    'sale', x.antes - x.despues
  )
  into v_detalle
  from jsonb_to_recordset(v_antes) as a(producto_id uuid, lote_id uuid, pedido int, total int)
  join v_stock_actual s on s.producto_id = a.producto_id
  cross join lateral (
    select coalesce(sum(case when m.tipo = 'ingreso' then m.cantidad else -m.cantidad end), 0)::int as pedido
    from movimientos_stock m
    where m.producto_id = a.producto_id and m.lote_id = a.lote_id
  ) d
  cross join lateral (
    values (1, a.lote_id, a.pedido, d.pedido), (2, null::uuid, a.total, s.stock)
  ) as x(orden, lote_id, antes, despues)
  where x.despues < 0 and x.despues < x.antes
  order by x.orden, s.nombre, x.lote_id
  limit 1;

  if v_detalle is not null then
    raise exception 'DEPOSITO_SIN_BOTELLAS' using detail = v_detalle::text;
  end if;

  -- (d) y (e)
  delete from feria_degustaciones
  where feria_id = p_feria_id and vendedor_id = p_vendedor_id and origen = 'cierre';

  update feria_participantes
  set estado = 'pendiente', cerrada_at = null,
      efectivo_centavos = 0, mercado_pago_centavos = 0, banco_centavos = 0, nota = null
  where feria_id = p_feria_id and vendedor_id = p_vendedor_id;

  return json_build_object('ok', true, 'ventas_borradas', v_ventas);
end;
$function$;

revoke all on function public.feria_reabrir_participacion(uuid, uuid) from public, anon;
grant execute on function public.feria_reabrir_participacion(uuid, uuid) to authenticated, service_role;
