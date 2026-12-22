-- 0096_entregas_eliminar_corregir.sql
--
-- Un admin puede eliminar entregas y devoluciones cargadas a mano, y corregir
-- entregas. Aditiva: una tabla de archivo y tres funciones nuevas; no cambia
-- ninguna tabla, vista ni función existente.
--
-- Reglas:
--  - No se toca lo ya vendido ni lo ya devuelto: por cada par (producto,
--    pedido) de la persona, entregadas - vendidas - devueltas no puede quedar
--    negativo (solo se rechaza si el cambio lo empeora).
--  - El depósito no queda en negativo.
--  - Lo automático se corrige desde la venta; lo de una feria cerrada,
--    reabriendo.
--  - Se borra la fila (no se anula) y queda la foto en `entregas_borradas`; los
--    movimientos de lo eliminado pasan a `movimientos_stock_borrados`.
--
-- Orden de bloqueos (el mismo que feria y "agarra directo"): vendedores ->
-- entrega -> feria -> participante -> candado del depósito.
--
-- Vuelta atrás: `drop function` de las tres. La tabla puede quedar.

-- ── 1) Archivo ───────────────────────────────────────────────────────────
create table public.entregas_borradas (
  id uuid primary key default gen_random_uuid(),
  entrega_id uuid not null,
  vendedor_id uuid not null,
  accion text not null check (accion in ('eliminada', 'corregida')),
  tipo text not null,
  fecha date not null,
  nota text,
  admin_id uuid not null,
  created_at timestamptz not null,
  feria_id uuid,
  items jsonb not null,
  items_despues jsonb,
  fecha_despues date,
  borrada_por uuid,
  borrada_at timestamptz not null default now()
);

create index idx_entregas_borradas_vendedor_id
  on public.entregas_borradas (vendedor_id, borrada_at desc);
create index idx_entregas_borradas_entrega_id
  on public.entregas_borradas (entrega_id);

alter table public.entregas_borradas enable row level security;

create policy entregas_borradas_select on public.entregas_borradas
  for select to authenticated using (public.es_admin());

revoke all on table public.entregas_borradas from anon, authenticated;
grant select on table public.entregas_borradas to authenticated;

-- ── 2) Saldos de una persona para una lista de pares (uso interno) ───────
-- `p_pares` es un arreglo de objetos con `producto_id` y `lote_id` (lo demás
-- se ignora). Por cada par distinto devuelve:
--   saldo    = entregadas - ventas atadas a ítems de ese par - devueltas
--   en_poder = lo mismo que `v_stock_revendedor` para el producto (sin filas, 0)
create function public.entrega_saldos(p_vendedor_id uuid, p_pares jsonb)
returns jsonb
language sql
stable
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'producto_id', q.producto_id,
    'lote_id', q.lote_id,
    'saldo',
      coalesce((
        select sum(case when e.tipo = 'entrega' then ei.cantidad else -ei.cantidad end)
        from public.entregas_revendedor e
        join public.entrega_items ei on ei.entrega_id = e.id
        where e.vendedor_id = p_vendedor_id
          and ei.producto_id = q.producto_id
          and ei.lote_id is not distinct from q.lote_id
      ), 0)
      - coalesce((
        select sum(vr.cantidad)
        from public.ventas_revendedor vr
        join public.entrega_items ei on ei.id = vr.entrega_item_id
        join public.entregas_revendedor e on e.id = ei.entrega_id
        where e.vendedor_id = p_vendedor_id
          and ei.producto_id = q.producto_id
          and ei.lote_id is not distinct from q.lote_id
      ), 0),
    'en_poder',
      coalesce((
        select sum(case when e.tipo = 'entrega' then ei.cantidad else -ei.cantidad end)
        from public.entregas_revendedor e
        join public.entrega_items ei on ei.entrega_id = e.id
        where e.vendedor_id = p_vendedor_id and ei.producto_id = q.producto_id
      ), 0)
      - coalesce((
        select sum(vr.cantidad)
        from public.ventas_revendedor vr
        where vr.vendedor_id = p_vendedor_id and vr.producto_id = q.producto_id
      ), 0)
  )), '[]'::jsonb)
  from (
    select distinct p.producto_id, p.lote_id
    from jsonb_to_recordset(p_pares) as p(producto_id uuid, lote_id uuid)
  ) q;
$$;

revoke all on function public.entrega_saldos(uuid, jsonb) from public, anon, authenticated;

-- ── 3) eliminar_entrega_revendedor (entrega o devolución) ────────────────
create function public.eliminar_entrega_revendedor(p_entrega_id uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_e public.entregas_revendedor%rowtype;
  v_vendedor_id uuid;
  v_feria_estado text;
  v_part_estado text;
  v_items jsonb;
  v_antes jsonb;
  v_despues jsonb;
  v_vendidas bigint;
  v_de_feria boolean;
  v_detalle json;
begin
  if not public.es_admin() then
    raise exception 'NO_AUTORIZADO';
  end if;

  select vendedor_id into v_vendedor_id
  from public.entregas_revendedor where id = p_entrega_id;

  if found then
    perform 1 from public.vendedores where id = v_vendedor_id for no key update;
    select * into v_e from public.entregas_revendedor where id = p_entrega_id for update;
  end if;

  -- No existe (o la borraron mientras esperábamos el bloqueo).
  if v_e.id is null then
    if exists (
      select 1 from public.entregas_borradas
      where entrega_id = p_entrega_id and accion = 'eliminada'
    ) then
      return json_build_object('entrega_id', p_entrega_id, 'ya_estaba', true);
    end if;
    raise exception 'ENTREGA_NO_ENCONTRADA';
  end if;

  if v_e.automatica then
    raise exception 'ENTREGA_AUTOMATICA';
  end if;

  if v_e.feria_id is not null then
    if v_e.tipo = 'devolucion' then
      raise exception 'DEVOLUCION_DE_FERIA';
    end if;

    select estado into v_feria_estado
    from public.feria_revendedoras where id = v_e.feria_id for share;
    if v_feria_estado <> 'abierta' then
      raise exception 'FERIA_CERRADA';
    end if;

    select estado into v_part_estado
    from public.feria_participantes
    where feria_id = v_e.feria_id and vendedor_id = v_e.vendedor_id
    for update;
    if v_part_estado <> 'pendiente' then
      raise exception 'PARTICIPACION_CERRADA';
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtext('ananja:deposito'));

  select coalesce(jsonb_agg(jsonb_build_object(
    'item_id', ei.id,
    'producto_id', ei.producto_id,
    'lote_id', ei.lote_id,
    'cantidad', ei.cantidad,
    'costo_ananja_unitario_centavos', ei.costo_ananja_unitario_centavos,
    'precio_sugerido_centavos', ei.precio_sugerido_centavos,
    'costo_lote_unitario_centavos', ei.costo_lote_unitario_centavos,
    'costo_produccion_unitario_centavos', ei.costo_produccion_unitario_centavos
  ) order by ei.producto_id, ei.lote_id), '[]'::jsonb)
  into v_items
  from public.entrega_items ei
  where ei.entrega_id = v_e.id;

  v_antes := public.entrega_saldos(v_e.vendedor_id, v_items);

  if v_e.tipo = 'entrega' then
    -- Con ventas atadas a sus ítems no se elimina.
    select sum(vr.cantidad), bool_or(vr.feria_id is not null)
      into v_vendidas, v_de_feria
    from public.ventas_revendedor vr
    join public.entrega_items ei on ei.id = vr.entrega_item_id
    where ei.entrega_id = v_e.id;

    if v_vendidas > 0 then
      select json_build_object('cantidad', v_vendidas, 'producto', p.nombre, 'producto_id', p.id)
        into v_detalle
      from public.ventas_revendedor vr
      join public.entrega_items ei on ei.id = vr.entrega_item_id
      join public.productos p on p.id = ei.producto_id
      where ei.entrega_id = v_e.id
      order by p.nombre
      limit 1;

      if v_de_feria then
        raise exception 'ENTREGA_CON_VENTAS_DE_FERIA' using detail = v_detalle::text;
      end if;
      raise exception 'ENTREGA_CON_VENTAS' using detail = v_detalle::text;
    end if;
  else
    -- Eliminar una devolución saca las botellas del depósito: tienen que estar,
    -- en ese pedido y en total.
    select json_build_object(
      'disponible', greatest(least(coalesce(q.quedan, s.stock), s.stock), 0),
      'producto', s.nombre,
      'producto_id', i.producto_id,
      'lote_id', i.lote_id
    )
    into v_detalle
    from jsonb_to_recordset(v_items) as i(producto_id uuid, lote_id uuid, cantidad int)
    join public.v_stock_actual s on s.producto_id = i.producto_id
    left join public.v_stock_por_lote q
      on q.lote_id = i.lote_id and q.producto_id = i.producto_id
    where (i.lote_id is not null and coalesce(q.quedan, 0) < i.cantidad)
      or s.stock < (
        select sum(j.cantidad)
        from jsonb_to_recordset(v_items) as j(producto_id uuid, cantidad int)
        where j.producto_id = i.producto_id
      )
    order by s.nombre, i.lote_id
    limit 1;

    if v_detalle is not null then
      raise exception 'DEPOSITO_SIN_BOTELLAS' using detail = v_detalle::text;
    end if;
  end if;

  insert into public.entregas_borradas (
    entrega_id, vendedor_id, accion, tipo, fecha, nota, admin_id, created_at,
    feria_id, items, borrada_por
  ) values (
    v_e.id, v_e.vendedor_id, 'eliminada', v_e.tipo, v_e.fecha, v_e.nota, v_e.admin_id,
    v_e.created_at, v_e.feria_id, v_items, public.mi_vendedor_id()
  );

  insert into public.movimientos_stock_borrados (
    movimiento_id, producto_id, tipo, cantidad, vendedor_id, comprobante_id,
    nota, created_at, lote_id, entrega_id, motivo, borrado_por
  )
  select id, producto_id, tipo, cantidad, vendedor_id, comprobante_id,
         nota, created_at, lote_id, entrega_id, motivo, public.mi_vendedor_id()
  from public.movimientos_stock where entrega_id = v_e.id;

  delete from public.movimientos_stock where entrega_id = v_e.id;
  delete from public.entrega_items where entrega_id = v_e.id;
  delete from public.entregas_revendedor where id = v_e.id;

  -- Red final: nada de lo que tiene la persona quedó negativo y peor que antes.
  v_despues := public.entrega_saldos(v_e.vendedor_id, v_items);

  -- El texto depende de qué devoluciones hay en el par: feria > a mano > solo
  -- automáticas.
  select json_build_object(
    'origen', case d.rango when 1 then 'feria' when 2 then 'manual' else 'automatica' end,
    'producto', p.nombre,
    'producto_id', m.producto_id,
    'lote_id', m.lote_id
  )
  into v_detalle
  from jsonb_to_recordset(v_despues) as m(producto_id uuid, lote_id uuid, saldo int)
  join jsonb_to_recordset(v_antes) as a(producto_id uuid, lote_id uuid, saldo int)
    on a.producto_id = m.producto_id and a.lote_id is not distinct from m.lote_id
  join public.productos p on p.id = m.producto_id
  cross join lateral (
    select min(case
             when not e.automatica and e.feria_id is not null then 1
             when not e.automatica then 2
             else 3
           end) as rango
    from public.entregas_revendedor e
    join public.entrega_items ei on ei.entrega_id = e.id
    where e.vendedor_id = v_e.vendedor_id and e.tipo = 'devolucion'
      and ei.producto_id = m.producto_id and ei.lote_id is not distinct from m.lote_id
  ) d
  where m.saldo < 0 and m.saldo < a.saldo
  order by d.rango, p.nombre
  limit 1;

  if v_detalle is not null then
    raise exception 'ENTREGA_CON_DEVOLUCIONES' using detail = v_detalle::text;
  end if;

  -- Solo alcanzable con ventas viejas sin ítem atado: el par cierra, pero el
  -- total del producto en poder de la persona no.
  select json_build_object('cantidad', -m.en_poder, 'producto', p.nombre, 'producto_id', p.id)
    into v_detalle
  from jsonb_to_recordset(v_despues) as m(producto_id uuid, lote_id uuid, en_poder int)
  join jsonb_to_recordset(v_antes) as a(producto_id uuid, lote_id uuid, en_poder int)
    on a.producto_id = m.producto_id and a.lote_id is not distinct from m.lote_id
  join public.productos p on p.id = m.producto_id
  where m.en_poder < 0 and m.en_poder < a.en_poder
  limit 1;

  if v_detalle is not null then
    raise exception 'ENTREGA_CON_VENTAS' using detail = v_detalle::text;
  end if;

  return json_build_object('entrega_id', v_e.id, 'ya_estaba', false);
end;
$$;

revoke all on function public.eliminar_entrega_revendedor(uuid) from public, anon;
grant execute on function public.eliminar_entrega_revendedor(uuid) to authenticated;

-- ── 4) corregir_entrega_revendedor ───────────────────────────────────────
-- p_items: [{item_id, producto_id, lote_id, cantidad}]; lo que no viene se quita.
-- p_antes: {fecha, items:[{item_id, producto_id, lote_id, cantidad}]}, tal como
-- lo vio el formulario.
create function public.corregir_entrega_revendedor(
  p_entrega_id uuid,
  p_fecha date,
  p_items jsonb,
  p_antes jsonb
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_e public.entregas_revendedor%rowtype;
  v_vendedor_id uuid;
  v_feria_estado text;
  v_part_estado text;
  v_viejos jsonb;      -- ítems actuales (foto completa)
  v_nuevos jsonb;      -- lo pedido, ya normalizado
  v_despues_items jsonb;
  v_pares jsonb;
  v_antes jsonb;
  v_despues jsonb;
  v_stock_antes jsonb;
  v_quitados uuid[];   -- ítems que no vienen
  v_cambiados uuid[];  -- ítems que cambian producto o pedido
  v_movs jsonb := '{}'::jsonb; -- item_id -> movimiento, de los que cambian
  v_r record;
  v_mov_id uuid;
  v_costo bigint;
  v_sugerido bigint;
  v_primera_venta date;
  v_con_feria boolean;
  v_codigo text;
  v_detalle json;
begin
  if not public.es_admin() then
    raise exception 'NO_AUTORIZADO';
  end if;

  select vendedor_id into v_vendedor_id
  from public.entregas_revendedor where id = p_entrega_id;

  if found then
    perform 1 from public.vendedores where id = v_vendedor_id for no key update;
    select * into v_e from public.entregas_revendedor where id = p_entrega_id for update;
  end if;

  if v_e.id is null then
    raise exception 'ENTREGA_NO_ENCONTRADA';
  end if;

  if v_e.automatica then
    raise exception 'ENTREGA_AUTOMATICA';
  end if;

  if v_e.feria_id is not null then
    if v_e.tipo = 'devolucion' then
      raise exception 'DEVOLUCION_DE_FERIA';
    end if;

    select estado into v_feria_estado
    from public.feria_revendedoras where id = v_e.feria_id for share;
    if v_feria_estado <> 'abierta' then
      raise exception 'FERIA_CERRADA';
    end if;

    select estado into v_part_estado
    from public.feria_participantes
    where feria_id = v_e.feria_id and vendedor_id = v_e.vendedor_id
    for update;
    if v_part_estado <> 'pendiente' then
      raise exception 'PARTICIPACION_CERRADA';
    end if;
  end if;

  if v_e.tipo <> 'entrega' then
    raise exception 'SOLO_ENTREGAS';
  end if;

  perform pg_advisory_xact_lock(hashtext('ananja:deposito'));

  -- ── Validaciones de forma ──────────────────────────────────────────────
  -- Antes de 2020 (incluye '-infinity') es un error de tipeo. Una entrega que
  -- ya tuviera una fecha así se puede corregir mientras la fecha no cambie.
  if p_fecha is null or (p_fecha < date '2020-01-01' and p_fecha is distinct from v_e.fecha) then
    raise exception 'FECHA_INVALIDA';
  end if;
  if p_fecha > (now() at time zone 'America/Argentina/Buenos_Aires')::date then
    raise exception 'FECHA_FUTURA';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 then
    raise exception 'SIN_ITEMS';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_items) x
    where nullif(x->>'producto_id', '') is null
      or coalesce(x->>'cantidad', '') !~ '^[0-9]{1,6}$'
  ) then
    raise exception 'SIN_ITEMS';
  end if;

  select jsonb_agg(jsonb_build_object(
    'item_id', nullif(x->>'item_id', '')::uuid,
    'producto_id', (x->>'producto_id')::uuid,
    'lote_id', nullif(x->>'lote_id', '')::uuid,
    'cantidad', (x->>'cantidad')::int
  ))
  into v_nuevos
  from jsonb_array_elements(p_items) x;

  if exists (
    select 1 from jsonb_to_recordset(v_nuevos) as n(cantidad int) where n.cantidad <= 0
  ) then
    raise exception 'SIN_ITEMS';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(v_nuevos) as n(item_id uuid)
    where n.item_id is not null group by n.item_id having count(*) > 1
  ) or exists (
    select 1 from jsonb_to_recordset(v_nuevos) as n(producto_id uuid, lote_id uuid)
    group by n.producto_id, n.lote_id having count(*) > 1
  ) then
    raise exception 'ITEM_DUPLICADO';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'item_id', ei.id,
    'producto_id', ei.producto_id,
    'lote_id', ei.lote_id,
    'cantidad', ei.cantidad,
    'costo_ananja_unitario_centavos', ei.costo_ananja_unitario_centavos,
    'precio_sugerido_centavos', ei.precio_sugerido_centavos,
    'costo_lote_unitario_centavos', ei.costo_lote_unitario_centavos,
    'costo_produccion_unitario_centavos', ei.costo_produccion_unitario_centavos
  ) order by ei.producto_id, ei.lote_id), '[]'::jsonb)
  into v_viejos
  from public.entrega_items ei
  where ei.entrega_id = v_e.id;

  -- ── Reintento: ya está como se pide (se compara sin ids) ───────────────
  if p_fecha = v_e.fecha
    and not exists (
      (select producto_id, lote_id, cantidad
         from jsonb_to_recordset(v_nuevos) as n(producto_id uuid, lote_id uuid, cantidad int)
       except
       select producto_id, lote_id, cantidad
         from jsonb_to_recordset(v_viejos) as o(producto_id uuid, lote_id uuid, cantidad int))
      union all
      (select producto_id, lote_id, cantidad
         from jsonb_to_recordset(v_viejos) as o(producto_id uuid, lote_id uuid, cantidad int)
       except
       select producto_id, lote_id, cantidad
         from jsonb_to_recordset(v_nuevos) as n(producto_id uuid, lote_id uuid, cantidad int))
    )
  then
    return json_build_object('entrega_id', v_e.id, 'sin_cambios', true);
  end if;

  -- ── Nadie la cambió desde que se abrió el formulario (ids incluidos) ───
  if p_antes is null
    or jsonb_typeof(p_antes->'items') is distinct from 'array'
    or nullif(p_antes->>'fecha', '')::date is distinct from v_e.fecha
    or jsonb_array_length(p_antes->'items') <> jsonb_array_length(v_viejos)
    or exists (
      select item_id, producto_id, lote_id, cantidad
        from jsonb_to_recordset(v_viejos)
          as o(item_id uuid, producto_id uuid, lote_id uuid, cantidad int)
      except
      select nullif(x->>'item_id', '')::uuid, nullif(x->>'producto_id', '')::uuid,
             nullif(x->>'lote_id', '')::uuid, nullif(x->>'cantidad', '')::int
        from jsonb_array_elements(p_antes->'items') x
    )
  then
    raise exception 'ENTREGA_CAMBIO';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(v_nuevos) as n(item_id uuid)
    where n.item_id is null or not exists (
      select 1 from jsonb_to_recordset(v_viejos) as o(item_id uuid) where o.item_id = n.item_id
    )
  ) then
    raise exception 'ITEM_DESCONOCIDO';
  end if;

  select coalesce(array_agg(o.item_id), '{}') into v_quitados
  from jsonb_to_recordset(v_viejos) as o(item_id uuid)
  where not exists (
    select 1 from jsonb_to_recordset(v_nuevos) as n(item_id uuid) where n.item_id = o.item_id
  );

  select coalesce(array_agg(o.item_id), '{}') into v_cambiados
  from jsonb_to_recordset(v_viejos) as o(item_id uuid, producto_id uuid, lote_id uuid)
  join jsonb_to_recordset(v_nuevos) as n(item_id uuid, producto_id uuid, lote_id uuid)
    on n.item_id = o.item_id
  where n.producto_id <> o.producto_id or n.lote_id is distinct from o.lote_id;

  -- Un renglón que cambia tiene que ir a un pedido que tenga ese tamaño.
  if exists (
    select 1
    from jsonb_to_recordset(v_nuevos) as n(item_id uuid, producto_id uuid, lote_id uuid)
    where n.item_id = any(v_cambiados)
      and not exists (
        select 1 from public.lote_items li
        where li.lote_id = n.lote_id and li.producto_id = n.producto_id
      )
  ) then
    raise exception 'LOTE_INVALIDO';
  end if;

  -- Cada ítem, con su único movimiento (y ningún movimiento de más).
  if exists (
    select 1
    from jsonb_to_recordset(v_viejos) as o(producto_id uuid, lote_id uuid, cantidad int)
    where (
      select count(*) from public.movimientos_stock m
      where m.entrega_id = v_e.id and m.producto_id = o.producto_id
        and m.lote_id is not distinct from o.lote_id
        and m.tipo = 'egreso' and m.cantidad = o.cantidad
    ) <> 1
  ) or (
    select count(*) from public.movimientos_stock m where m.entrega_id = v_e.id
  ) <> jsonb_array_length(v_viejos) then
    raise exception 'ENTREGA_INCONSISTENTE';
  end if;

  -- Sacar más botellas del depósito solo si la persona sigue pudiendo recibir.
  if exists (
    select 1
    from (
      select producto_id, lote_id, cantidad
        from jsonb_to_recordset(v_nuevos) as n(producto_id uuid, lote_id uuid, cantidad int)
      union all
      select producto_id, lote_id, -cantidad
        from jsonb_to_recordset(v_viejos) as o(producto_id uuid, lote_id uuid, cantidad int)
    ) d
    group by d.producto_id, d.lote_id
    having sum(d.cantidad) > 0
  ) and not exists (
    select 1 from public.vendedores
    where id = v_e.vendedor_id and activo and (rol = 'revendedor' or (rol = 'admin' and revende))
  ) then
    raise exception 'REVENDEDOR_INVALIDO';
  end if;

  if p_fecha > v_e.fecha then
    select min(vr.fecha) into v_primera_venta
    from public.ventas_revendedor vr
    join public.entrega_items ei on ei.id = vr.entrega_item_id
    where ei.entrega_id = v_e.id;

    if p_fecha > v_primera_venta then
      raise exception 'FECHA_POSTERIOR_A_VENTA'
        using detail = json_build_object('fecha', v_primera_venta)::text;
    end if;
  end if;

  -- ── Renglones con ventas ───────────────────────────────────────────────
  -- Bloquean: quitarlo o cambiarle tamaño/pedido; bajarlo por debajo de lo
  -- vendido.
  with vendidos as (
    select o.item_id, o.producto_id, o.cantidad as vieja, n.cantidad as nueva,
           (o.item_id = any(v_quitados) or o.item_id = any(v_cambiados)) as se_va,
           v.vendidas, v.de_feria
    from jsonb_to_recordset(v_viejos) as o(item_id uuid, producto_id uuid, cantidad int)
    left join jsonb_to_recordset(v_nuevos) as n(item_id uuid, cantidad int)
      on n.item_id = o.item_id
    cross join lateral (
      select coalesce(sum(vr.cantidad), 0)::int as vendidas,
             coalesce(bool_or(vr.feria_id is not null), false) as de_feria
      from public.ventas_revendedor vr where vr.entrega_item_id = o.item_id
    ) v
  ),
  bloqueos as (
    select * from vendidos
    where vendidas > 0 and (se_va or (nueva < vieja and nueva < vendidas))
  )
  select
    bool_or(b.de_feria),
    (array_agg(
      case when b.se_va then 'ITEM_CON_VENTAS' else 'CANTIDAD_MENOR_A_VENDIDA' end
      order by b.se_va desc, p.nombre, b.item_id))[1],
    (array_agg(
      json_build_object(
        'item_id', b.item_id, 'cantidad', b.vendidas,
        'producto', p.nombre, 'producto_id', b.producto_id)
      order by b.de_feria desc, b.se_va desc, p.nombre, b.item_id))[1]
  into v_con_feria, v_codigo, v_detalle
  from bloqueos b
  join public.productos p on p.id = b.producto_id;

  if v_codigo is not null then
    if v_con_feria then
      v_codigo := 'ENTREGA_CON_VENTAS_DE_FERIA';
    end if;
    raise exception '%', v_codigo using detail = v_detalle::text;
  end if;

  -- ── Estado previo ──────────────────────────────────────────────────────
  v_pares := v_viejos || v_nuevos;
  v_antes := public.entrega_saldos(v_e.vendedor_id, v_pares);

  -- Disponibilidad en el pedido, leída ANTES de tocar nada, contra el neto que
  -- cada par saca de más (`v_stock_por_lote.quedan` recorta en 0, así que
  -- mirarla después no alcanza).
  select json_build_object(
    'lote_id', d.lote_id,
    'producto_id', d.producto_id,
    'disponible', coalesce(q.quedan, 0)
  )
  into v_detalle
  from (
    select x.producto_id, x.lote_id, sum(x.cantidad) as delta
    from (
      select producto_id, lote_id, cantidad
        from jsonb_to_recordset(v_nuevos) as n(producto_id uuid, lote_id uuid, cantidad int)
      union all
      select producto_id, lote_id, -cantidad
        from jsonb_to_recordset(v_viejos) as o(producto_id uuid, lote_id uuid, cantidad int)
    ) x
    group by x.producto_id, x.lote_id
  ) d
  left join public.v_stock_por_lote q
    on q.lote_id = d.lote_id and q.producto_id = d.producto_id
  where d.lote_id is not null and d.delta > 0 and coalesce(q.quedan, 0) < d.delta
  order by d.producto_id, d.lote_id
  limit 1;

  if v_detalle is not null then
    raise exception 'STOCK_LOTE_INSUFICIENTE' using detail = v_detalle::text;
  end if;

  -- Stock total por producto, antes.
  select coalesce(jsonb_agg(jsonb_build_object('producto_id', s.producto_id, 'stock', s.stock)), '[]'::jsonb)
    into v_stock_antes
  from public.v_stock_actual s;

  -- ── Aplicar (en este orden por el índice único) ────────────────────────
  -- 1) Quitados: se archiva su movimiento. Cambiados: se borra el ítem y se
  --    guarda su movimiento para reusarlo.
  for v_r in
    select o.item_id, o.producto_id, o.lote_id
    from jsonb_to_recordset(v_viejos) as o(item_id uuid, producto_id uuid, lote_id uuid)
    where o.item_id = any(v_quitados) or o.item_id = any(v_cambiados)
  loop
    select id into v_mov_id
    from public.movimientos_stock
    where entrega_id = v_e.id and producto_id = v_r.producto_id
      and lote_id is not distinct from v_r.lote_id;

    if v_r.item_id = any(v_quitados) then
      insert into public.movimientos_stock_borrados (
        movimiento_id, producto_id, tipo, cantidad, vendedor_id, comprobante_id,
        nota, created_at, lote_id, entrega_id, motivo, borrado_por
      )
      select id, producto_id, tipo, cantidad, vendedor_id, comprobante_id,
             nota, created_at, lote_id, entrega_id, motivo, public.mi_vendedor_id()
      from public.movimientos_stock where id = v_mov_id;

      delete from public.movimientos_stock where id = v_mov_id;
    else
      v_movs := v_movs || jsonb_build_object(v_r.item_id::text, v_mov_id);
    end if;

    delete from public.entrega_items where id = v_r.item_id;
  end loop;

  -- 2) Cambios de cantidad: se actualizan el ítem (conserva costos) y su
  --    movimiento (conserva fecha y quién lo cargó).
  for v_r in
    select o.item_id, o.producto_id, o.lote_id, n.cantidad
    from jsonb_to_recordset(v_viejos) as o(item_id uuid, producto_id uuid, lote_id uuid, cantidad int)
    join jsonb_to_recordset(v_nuevos) as n(item_id uuid, cantidad int) on n.item_id = o.item_id
    where n.cantidad <> o.cantidad and not (o.item_id = any(v_cambiados))
  loop
    update public.entrega_items set cantidad = v_r.cantidad where id = v_r.item_id;
    update public.movimientos_stock set cantidad = v_r.cantidad
    where entrega_id = v_e.id and producto_id = v_r.producto_id
      and lote_id is not distinct from v_r.lote_id;
  end loop;

  -- 3) Los que cambian de tamaño o pedido: ítem nuevo, con los precios del
  --    pedido nuevo (la foto de costo la saca el trigger).
  for v_r in
    select n.item_id, n.producto_id, n.lote_id, n.cantidad
    from jsonb_to_recordset(v_nuevos) as n(item_id uuid, producto_id uuid, lote_id uuid, cantidad int)
    where n.item_id = any(v_cambiados)
  loop
    v_costo := null;
    v_sugerido := null;
    select d.costo_ananja_centavos,
           case when d.precio_minorista_sugerido_centavos > 0
                then d.precio_minorista_sugerido_centavos end
      into v_costo, v_sugerido
    from public.v_costo_lote_vigente d
    where d.lote_id = v_r.lote_id and d.producto_id = v_r.producto_id and d.tiene_costos;

    if v_costo is null or v_costo <= 0 then
      raise exception 'COSTO_FALTANTE'
        using detail = json_build_object(
          'lote_id', v_r.lote_id, 'producto_id', v_r.producto_id)::text;
    end if;

    insert into public.entrega_items (
      entrega_id, producto_id, cantidad, lote_id,
      costo_ananja_unitario_centavos, precio_sugerido_centavos
    ) values (v_e.id, v_r.producto_id, v_r.cantidad, v_r.lote_id, v_costo, v_sugerido);

    update public.movimientos_stock
    set producto_id = v_r.producto_id, lote_id = v_r.lote_id, cantidad = v_r.cantidad
    where id = (v_movs->>(v_r.item_id::text))::uuid;
  end loop;

  update public.entregas_revendedor set fecha = p_fecha where id = v_e.id;

  -- ── Depósito: el total no queda negativo y peor que antes ──────────────
  select json_build_object(
    'producto', s.nombre, 'producto_id', s.producto_id, 'disponible', greatest(a.stock, 0))
  into v_detalle
  from public.v_stock_actual s
  join jsonb_to_recordset(v_stock_antes) as a(producto_id uuid, stock int)
    on a.producto_id = s.producto_id
  where s.stock < 0 and s.stock < a.stock
  order by s.nombre
  limit 1;

  if v_detalle is not null then
    raise exception 'STOCK_INSUFICIENTE' using detail = v_detalle::text;
  end if;

  -- ── Saldos de la persona ───────────────────────────────────────────────
  v_despues := public.entrega_saldos(v_e.vendedor_id, v_pares);

  -- Pares de un renglón quitado o cambiado.
  select json_build_object(
    'origen', case d.rango when 1 then 'feria' when 2 then 'manual' else 'automatica' end,
    'producto', p.nombre,
    'producto_id', m.producto_id,
    'lote_id', m.lote_id
  )
  into v_detalle
  from jsonb_to_recordset(v_despues) as m(producto_id uuid, lote_id uuid, saldo int)
  join jsonb_to_recordset(v_antes) as a(producto_id uuid, lote_id uuid, saldo int)
    on a.producto_id = m.producto_id and a.lote_id is not distinct from m.lote_id
  join public.productos p on p.id = m.producto_id
  cross join lateral (
    select min(case
             when not e.automatica and e.feria_id is not null then 1
             when not e.automatica then 2
             else 3
           end) as rango
    from public.entregas_revendedor e
    join public.entrega_items ei on ei.entrega_id = e.id
    where e.vendedor_id = v_e.vendedor_id and e.tipo = 'devolucion'
      and ei.producto_id = m.producto_id and ei.lote_id is not distinct from m.lote_id
  ) d
  where m.saldo < 0 and m.saldo < a.saldo
    and exists (
      select 1
      from jsonb_to_recordset(v_viejos) as o(item_id uuid, producto_id uuid, lote_id uuid)
      where (o.item_id = any(v_quitados) or o.item_id = any(v_cambiados))
        and o.producto_id = m.producto_id and o.lote_id is not distinct from m.lote_id
    )
  order by d.rango, p.nombre
  limit 1;

  if v_detalle is not null then
    raise exception 'ENTREGA_CON_DEVOLUCIONES' using detail = v_detalle::text;
  end if;

  -- Pares de un renglón al que solo se le bajó la cantidad. El mínimo es para
  -- ESTA entrega: su cantidad anterior menos lo que sobraba en el par.
  select json_build_object(
    'minimo', o.cantidad - greatest(a.saldo, 0),
    'item_id', o.item_id,
    'producto', p.nombre,
    'producto_id', m.producto_id,
    'lote_id', m.lote_id
  )
  into v_detalle
  from jsonb_to_recordset(v_despues) as m(producto_id uuid, lote_id uuid, saldo int)
  join jsonb_to_recordset(v_antes) as a(producto_id uuid, lote_id uuid, saldo int)
    on a.producto_id = m.producto_id and a.lote_id is not distinct from m.lote_id
  join jsonb_to_recordset(v_viejos) as o(item_id uuid, producto_id uuid, lote_id uuid, cantidad int)
    on o.producto_id = m.producto_id and o.lote_id is not distinct from m.lote_id
  join public.productos p on p.id = m.producto_id
  where m.saldo < 0 and m.saldo < a.saldo
  order by p.nombre
  limit 1;

  if v_detalle is not null then
    raise exception 'CANTIDAD_MENOR_A_COMPROMETIDA' using detail = v_detalle::text;
  end if;

  -- Solo alcanzable con ventas viejas sin ítem atado.
  select json_build_object('cantidad', -m.en_poder, 'producto', p.nombre, 'producto_id', p.id)
    into v_detalle
  from jsonb_to_recordset(v_despues) as m(producto_id uuid, lote_id uuid, en_poder int)
  join jsonb_to_recordset(v_antes) as a(producto_id uuid, lote_id uuid, en_poder int)
    on a.producto_id = m.producto_id and a.lote_id is not distinct from m.lote_id
  join public.productos p on p.id = m.producto_id
  where m.en_poder < 0 and m.en_poder < a.en_poder
  limit 1;

  if v_detalle is not null then
    raise exception 'ENTREGA_CON_VENTAS' using detail = v_detalle::text;
  end if;

  -- ── Rastro ─────────────────────────────────────────────────────────────
  select coalesce(jsonb_agg(jsonb_build_object(
    'item_id', ei.id,
    'producto_id', ei.producto_id,
    'lote_id', ei.lote_id,
    'cantidad', ei.cantidad,
    'costo_ananja_unitario_centavos', ei.costo_ananja_unitario_centavos,
    'precio_sugerido_centavos', ei.precio_sugerido_centavos,
    'costo_lote_unitario_centavos', ei.costo_lote_unitario_centavos,
    'costo_produccion_unitario_centavos', ei.costo_produccion_unitario_centavos
  ) order by ei.producto_id, ei.lote_id), '[]'::jsonb)
  into v_despues_items
  from public.entrega_items ei
  where ei.entrega_id = v_e.id;

  insert into public.entregas_borradas (
    entrega_id, vendedor_id, accion, tipo, fecha, nota, admin_id, created_at,
    feria_id, items, items_despues, fecha_despues, borrada_por
  ) values (
    v_e.id, v_e.vendedor_id, 'corregida', v_e.tipo, v_e.fecha, v_e.nota, v_e.admin_id,
    v_e.created_at, v_e.feria_id, v_viejos, v_despues_items, p_fecha, public.mi_vendedor_id()
  );

  return json_build_object('entrega_id', v_e.id, 'sin_cambios', false);
end;
$$;

revoke all on function public.corregir_entrega_revendedor(uuid, date, jsonb, jsonb) from public, anon;
grant execute on function public.corregir_entrega_revendedor(uuid, date, jsonb, jsonb) to authenticated;
