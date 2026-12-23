-- 0104_feria_eliminar_y_precio.sql
--
-- Un admin puede eliminar una feria abierta y cambiar lo que se le cobra a cada
-- revendedora por las botellas que llevó. Una tabla y dos funciones nuevas; se
-- redefine solo `insertar_venta_revendedor` (interna, misma firma).
--
-- Reglas:
--  - Eliminar es por persona. Sin ventas atadas a lo que llevó: sus entregas y
--    su degustación vuelven al depósito. Con ventas: no se toca nada suyo, sus
--    entregas quedan como entregas comunes (`feria_id` null).
--  - No se elimina con la feria o alguna parte cerrada. Todo o nada.
--  - El precio nuevo vale también para lo ya vendido de esos ítems: cambia la
--    deuda. No cambian las fotos de costo ni el precio sugerido.
--  - Las dos se pueden repetir después de un corte (`ya_estaba`, `sin_cambios`).
--
-- Orden de bloqueos: vendedores -> entregas -> feria -> participantes -> candado
-- del depósito -> ventas (`eliminar_venta_revendedor` toma el depósito antes que
-- las ventas y no bloquea al vendedor).
--
-- Vuelta atrás: `drop function` de las dos nuevas e `insertar_venta_revendedor`
-- con el cuerpo de la 0078 (§5). La tabla puede quedar.

-- ── 1) insertar_venta_revendedor ─────────────────────────────────────────
-- Antes, el cierre de una feria podía tomar botellas de una entrega común más
-- vieja del mismo pedido y cobrar el precio de esa entrega.
create or replace function public.insertar_venta_revendedor(
  p_vendedor_id uuid,
  p_producto_id uuid,
  p_cantidad int,
  p_precio_venta_centavos bigint,
  p_medio_pago medio_pago,
  p_fecha date,
  p_nota text,
  p_registrada_por uuid,
  p_grupo_id uuid,
  p_lote_id uuid default null,
  p_feria_id uuid default null
)
returns json
language plpgsql
set search_path = public
as $$
declare
  v_dueño_grupo uuid;
  v_vendedor_id uuid := p_vendedor_id;
  v_precio_manual_centavos bigint;
  v_costo_centavos bigint;
  v_en_poder int;
  v_en_lote int;
  v_nombre text;
  v_grupo_id uuid := gen_random_uuid();
  v_venta_id uuid;
  v_ids uuid[] := '{}';
  v_resto int;
  v_tomar int;
  v_tramo record;
  v_toma_directo boolean;
  v_faltante int;
  v_vuelta int;
begin
  if p_cantidad is null or p_cantidad <= 0 then
    raise exception 'CANTIDAD_INVALIDA';
  end if;

  -- Opcional acá (una venta cargada por un admin puede no tenerlo); si
  -- viene, tiene que ser > 0. registrar_venta_revendedor lo exige antes.
  if p_precio_venta_centavos is not null and p_precio_venta_centavos <= 0 then
    raise exception 'PRECIO_INVALIDO';
  end if;

  if p_fecha is null then
    raise exception 'FECHA_INVALIDA';
  end if;

  if p_fecha > (now() at time zone 'America/Argentina/Buenos_Aires')::date then
    raise exception 'FECHA_FUTURA';
  end if;

  perform 1 from vendedores where id = v_vendedor_id for no key update;

  if p_grupo_id is not null then
    select vendedor_id into v_dueño_grupo from ventas_revendedor where grupo_id = p_grupo_id limit 1;
    if v_dueño_grupo is not null then
      if v_dueño_grupo <> v_vendedor_id then
        raise exception 'GRUPO_INVALIDO';
      end if;
      select array_agg(id order by created_at, id) into v_ids
      from ventas_revendedor where grupo_id = p_grupo_id;
      return json_build_object('id', v_ids[1], 'grupo_id', p_grupo_id, 'ids', v_ids, 'ya_existia', true);
    end if;
    v_grupo_id := p_grupo_id;
  end if;

  -- ── NUEVO: "agarra directo del depósito" ────────────────────────────────
  -- Si la persona tiene el interruptor y no le alcanza lo que tiene en poder
  -- (en total, o del lote elegido), lo que falta se saca del depósito ahora:
  -- se crea una entrega automática atada a esta venta (`v_grupo_id`) y las
  -- validaciones y el reparto de más abajo corren sobre el stock ya
  -- completado. Sin el flag este bloque no hace nada.
  select v.toma_directo into v_toma_directo from vendedores v where v.id = v_vendedor_id;

  if coalesce(v_toma_directo, false) then
    if p_lote_id is null then
      select coalesce(en_poder, 0) into v_en_poder
      from v_stock_revendedor where vendedor_id = v_vendedor_id and producto_id = p_producto_id;
      v_faltante := p_cantidad - coalesce(v_en_poder, 0);
    else
      select coalesce(sum(s.quedan), 0) into v_en_lote
      from public.stock_revendedor_por_entrega(v_vendedor_id, p_producto_id) s
      where s.lote_id = p_lote_id;
      v_faltante := p_cantidad - v_en_lote;
    end if;

    if v_faltante > 0 then
      perform public.tomar_del_deposito(
        v_vendedor_id, p_producto_id, v_faltante, p_fecha, p_lote_id, v_grupo_id, null
      );
    end if;
  end if;
  -- ── fin de lo nuevo ─────────────────────────────────────────────────────

  select en_poder into v_en_poder
  from v_stock_revendedor where vendedor_id = v_vendedor_id and producto_id = p_producto_id;

  if coalesce(v_en_poder, 0) < p_cantidad then
    select nombre into v_nombre from productos where id = p_producto_id;
    raise exception 'STOCK_REVENDEDOR_INSUFICIENTE'
      using detail = json_build_object(
        'producto', v_nombre,
        'producto_id', p_producto_id,
        'disponible', coalesce(v_en_poder, 0)
      )::text;
  end if;

  -- Si se eligió lote, ese lote puntual tiene que alcanzar por sí solo —
  -- no cae a los demás lotes aunque el total de arriba sobre. Chequeo
  -- aparte (antes de repartir) para no dejar filas parciales insertadas: el
  -- loop de abajo, filtrado al mismo lote, es la garantía real (misma fila
  -- bloqueada con `for no key update`, no hay carrera en el medio).
  if p_lote_id is not null then
    select coalesce(sum(s.quedan), 0) into v_en_lote
    from public.stock_revendedor_por_entrega(v_vendedor_id, p_producto_id) s
    where s.lote_id = p_lote_id;

    if v_en_lote < p_cantidad then
      select nombre into v_nombre from productos where id = p_producto_id;
      raise exception 'STOCK_INSUFICIENTE_LOTE'
        using detail = json_build_object(
          'producto', v_nombre,
          'producto_id', p_producto_id,
          'lote_id', p_lote_id,
          'disponible', v_en_lote
        )::text;
    end if;
  end if;

  select precio_centavos into v_precio_manual_centavos
  from revendedor_precios where vendedor_id = v_vendedor_id and producto_id = p_producto_id;

  v_resto := p_cantidad;

  -- ── NUEVO (0104) ────────────────────────────────────────────────────────
  -- Venta del cierre de una feria: primero lo que llevó a ESA feria. Se usa
  -- `cantidad - vendidas` del ítem y no `quedan`, que le resta al ítem más
  -- nuevo las devoluciones viejas del mismo pedido. Lo que falte (vuelta 2, la
  -- única sin feria) sigue el reparto de siempre, que ya descuenta lo anterior.
  for v_vuelta in (case when p_feria_id is null then 2 else 1 end)..2 loop
  for v_tramo in
    select x.entrega_item_id, x.lote_id, x.quedan, x.costo_ananja_unitario_centavos, x.fecha
    from (
      select ei.id as entrega_item_id, ei.lote_id,
             (ei.cantidad - coalesce((
               select sum(vr.cantidad) from ventas_revendedor vr where vr.entrega_item_id = ei.id
             ), 0))::int as quedan,
             ei.costo_ananja_unitario_centavos, e.fecha,
             row_number() over (order by e.fecha, e.created_at, ei.id) as orden
      from entregas_revendedor e
      join entrega_items ei on ei.entrega_id = e.id
      where v_vuelta = 1
        and e.feria_id = p_feria_id
        and e.vendedor_id = v_vendedor_id
        and e.tipo = 'entrega'
        and ei.producto_id = p_producto_id
        and ei.lote_id is not distinct from p_lote_id
      union all
      select s.entrega_item_id, s.lote_id, s.quedan, s.costo_ananja_unitario_centavos, s.fecha, s.orden
      from public.stock_revendedor_por_entrega(v_vendedor_id, p_producto_id) s
      where v_vuelta = 2
        and (p_lote_id is null or s.lote_id = p_lote_id)
    ) x
    where x.quedan > 0
    order by x.orden
  loop
    exit when v_resto <= 0;

    if v_tramo.fecha > p_fecha then
      select nombre into v_nombre from productos where id = p_producto_id;
      raise exception 'FECHA_ANTERIOR_A_ENTREGA'
        using detail = json_build_object(
          'producto', v_nombre,
          'producto_id', p_producto_id,
          'entrega_fecha', v_tramo.fecha
        )::text;
    end if;

    v_tomar := least(v_tramo.quedan, v_resto);
    v_costo_centavos := coalesce(v_tramo.costo_ananja_unitario_centavos, v_precio_manual_centavos);

    if v_costo_centavos is null then
      raise exception 'PRECIO_NO_ASIGNADO';
    end if;

    insert into ventas_revendedor (
      vendedor_id, producto_id, cantidad, precio_venta_centavos, precio_costo_centavos,
      medio_pago, fecha, nota, entrega_item_id, lote_id, grupo_id, registrada_por, feria_id
    ) values (
      v_vendedor_id, p_producto_id, v_tomar, p_precio_venta_centavos, v_costo_centavos,
      p_medio_pago, p_fecha, p_nota, v_tramo.entrega_item_id,
      v_tramo.lote_id, v_grupo_id, p_registrada_por, p_feria_id
    ) returning id into v_venta_id;

    v_ids := array_append(v_ids, v_venta_id);
    v_resto := v_resto - v_tomar;
  end loop;
  end loop;

  -- No debería pasar: ya se validó arriba (total y, si corresponde, el
  -- lote elegido). Red de seguridad por si los datos quedaron
  -- inconsistentes (ej. una devolución forzada con "Guardar igual").
  if v_resto > 0 then
    select nombre into v_nombre from productos where id = p_producto_id;
    if p_lote_id is not null then
      raise exception 'STOCK_INSUFICIENTE_LOTE'
        using detail = json_build_object(
          'producto', v_nombre,
          'producto_id', p_producto_id,
          'lote_id', p_lote_id,
          'disponible', p_cantidad - v_resto
        )::text;
    else
      raise exception 'STOCK_REVENDEDOR_INSUFICIENTE'
        using detail = json_build_object(
          'producto', v_nombre,
          'producto_id', p_producto_id,
          'disponible', p_cantidad - v_resto
        )::text;
    end if;
  end if;

  return json_build_object('id', v_ids[1], 'grupo_id', v_grupo_id, 'ids', v_ids);
end;
$$;

revoke all on function public.insertar_venta_revendedor(uuid, uuid, int, bigint, medio_pago, date, text, uuid, uuid, uuid, uuid) from public, anon, authenticated;

-- ── 2) Archivo de ferias eliminadas ──────────────────────────────────────
create table public.ferias_borradas (
  feria_id uuid primary key,
  nombre text not null,
  lugar text,
  fecha date not null,
  nota text,
  admin_id uuid,
  created_at timestamptz not null,
  -- {precios, participantes, degustaciones, entregas_desatadas}
  datos jsonb not null,
  borrada_por uuid,
  borrada_at timestamptz not null default now()
);

alter table public.ferias_borradas enable row level security;

create policy ferias_borradas_select on public.ferias_borradas
  for select to authenticated using (public.es_admin());

revoke all on table public.ferias_borradas from anon, authenticated;
grant select on table public.ferias_borradas to authenticated;

-- ── 3) feria_eliminar ────────────────────────────────────────────────────
-- p_antes: [{vendedor_id, entregadas, vendidas, degustadas_carga}], una fila por
-- persona, tal como lo mostró la pantalla. Personas = participantes más los
-- dueños de las entregas de la feria. `vendidas` son las ventas atadas a los
-- ítems de esas entregas, tengan o no `feria_id`.
create function public.feria_eliminar(p_feria_id uuid, p_antes jsonb)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_feria public.feria_revendedoras%rowtype;
  v_bloqueados uuid[];
  v_actual jsonb;
  v_visto jsonb;
  v_cerradas jsonb;
  v_datos jsonb;
  v_persona record;
  v_id uuid;
  v_codigo text;
  v_detalle text;
begin
  if not public.es_admin() then
    raise exception 'NO_AUTORIZADO';
  end if;

  select coalesce(array_agg(q.vendedor_id), '{}') into v_bloqueados
  from (
    select vendedor_id from public.feria_participantes where feria_id = p_feria_id
    union
    select vendedor_id from public.entregas_revendedor where feria_id = p_feria_id
  ) q;

  perform 1 from public.vendedores where id = any(v_bloqueados) order by id for no key update;
  perform 1 from public.entregas_revendedor where feria_id = p_feria_id order by id for update;
  select * into v_feria from public.feria_revendedoras where id = p_feria_id for update;

  -- No existe (o la eliminaron mientras esperábamos los bloqueos).
  if v_feria.id is null then
    if exists (select 1 from public.ferias_borradas where feria_id = p_feria_id) then
      return json_build_object('feria_id', p_feria_id, 'ya_estaba', true);
    end if;
    raise exception 'FERIA_NO_ENCONTRADA';
  end if;

  perform 1 from public.feria_participantes
  where feria_id = p_feria_id order by vendedor_id for update;

  perform pg_advisory_xact_lock(hashtext('ananja:deposito'));

  perform 1 from public.ventas_revendedor
  where entrega_item_id in (
    select ei.id
    from public.entrega_items ei
    join public.entregas_revendedor e on e.id = ei.entrega_id
    where e.feria_id = p_feria_id
  )
  order by id for update;

  if v_feria.estado <> 'abierta' then
    raise exception 'FERIA_CERRADA';
  end if;

  select jsonb_agg(v.nombre order by v.nombre) into v_cerradas
  from public.feria_participantes fp
  join public.vendedores v on v.id = fp.vendedor_id
  where fp.feria_id = p_feria_id and fp.estado <> 'pendiente';

  if v_cerradas is not null then
    raise exception 'PARTES_CERRADAS'
      using detail = jsonb_build_object('personas', v_cerradas)::text;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'vendedor_id', q.vendedor_id,
    'entregadas', coalesce((
      select sum(ei.cantidad)
      from public.entregas_revendedor e
      join public.entrega_items ei on ei.entrega_id = e.id
      where e.feria_id = p_feria_id and e.vendedor_id = q.vendedor_id and e.tipo = 'entrega'
    ), 0)::int,
    'vendidas', coalesce((
      select sum(vr.cantidad)
      from public.entregas_revendedor e
      join public.entrega_items ei on ei.entrega_id = e.id
      join public.ventas_revendedor vr on vr.entrega_item_id = ei.id
      where e.feria_id = p_feria_id and e.vendedor_id = q.vendedor_id and e.tipo = 'entrega'
    ), 0)::int,
    'degustadas_carga', coalesce((
      select sum(d.cantidad)
      from public.feria_degustaciones d
      where d.feria_id = p_feria_id and d.vendedor_id = q.vendedor_id and d.origen = 'carga'
    ), 0)::int
  ) order by q.vendedor_id), '[]'::jsonb)
  into v_actual
  from (
    select vendedor_id from public.feria_participantes where feria_id = p_feria_id
    union
    select vendedor_id from public.entregas_revendedor where feria_id = p_feria_id
  ) q;

  if p_antes is null or jsonb_typeof(p_antes) <> 'array' then
    raise exception 'FERIA_CAMBIO';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'vendedor_id', a.vendedor_id,
    'entregadas', a.entregadas,
    'vendidas', a.vendidas,
    'degustadas_carga', a.degustadas_carga
  ) order by a.vendedor_id), '[]'::jsonb)
  into v_visto
  from jsonb_to_recordset(p_antes)
    as a(vendedor_id uuid, entregadas int, vendidas int, degustadas_carga int);

  -- Alguien que no se llegó a bloquear también cuenta como cambio.
  if v_visto is distinct from v_actual or exists (
    select 1 from jsonb_to_recordset(v_actual) as a(vendedor_id uuid)
    where a.vendedor_id <> all(v_bloqueados)
  ) then
    raise exception 'FERIA_CAMBIO';
  end if;

  -- La foto, antes de tocar nada.
  select jsonb_build_object(
    'precios', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'producto_id', fp.producto_id, 'precio_centavos', fp.precio_centavos
      ) order by fp.producto_id), '[]'::jsonb)
      from public.feria_precios fp where fp.feria_id = p_feria_id
    ),
    'participantes', v_actual,
    'degustaciones', (
      select coalesce(jsonb_agg(to_jsonb(d) - 'feria_id' order by d.vendedor_id, d.producto_id), '[]'::jsonb)
      from public.feria_degustaciones d where d.feria_id = p_feria_id
    ),
    'entregas_desatadas', (
      select coalesce(jsonb_agg(e.id order by e.id), '[]'::jsonb)
      from public.entregas_revendedor e
      join jsonb_to_recordset(v_actual) as a(vendedor_id uuid, vendidas int)
        on a.vendedor_id = e.vendedor_id and a.vendidas > 0
      where e.feria_id = p_feria_id
    )
  ) into v_datos;

  for v_persona in
    select a.vendedor_id, a.vendidas, v.nombre
    from jsonb_to_recordset(v_actual) as a(vendedor_id uuid, vendidas int)
    join public.vendedores v on v.id = a.vendedor_id
    order by a.vendedor_id
  loop
    if v_persona.vendidas > 0 then
      update public.entregas_revendedor set feria_id = null
      where feria_id = p_feria_id and vendedor_id = v_persona.vendedor_id;
      continue;
    end if;

    for v_id in
      select id from public.entregas_revendedor
      where feria_id = p_feria_id and vendedor_id = v_persona.vendedor_id
      order by created_at desc, id
    loop
      begin
        perform public.eliminar_entrega_revendedor(v_id);
      exception when raise_exception then
        get stacked diagnostics v_codigo = message_text, v_detalle = pg_exception_detail;
        if v_codigo not in ('ENTREGA_CON_DEVOLUCIONES', 'ENTREGA_CON_VENTAS') then
          raise;
        end if;
        -- Mismo código, diciendo de quién es.
        raise exception '%', v_codigo
          using detail = (coalesce(nullif(v_detalle, ''), '{}')::jsonb
            || jsonb_build_object('persona', v_persona.nombre))::text;
      end;
    end loop;

    for v_id in
      select producto_id from public.feria_degustaciones
      where feria_id = p_feria_id and vendedor_id = v_persona.vendedor_id and origen = 'carga'
      order by producto_id
    loop
      perform public.feria_quitar_degustacion(p_feria_id, v_persona.vendedor_id, v_id);
    end loop;
  end loop;

  insert into public.ferias_borradas (
    feria_id, nombre, lugar, fecha, nota, admin_id, created_at, datos, borrada_por
  ) values (
    v_feria.id, v_feria.nombre, v_feria.lugar, v_feria.fecha, v_feria.nota,
    v_feria.admin_id, v_feria.created_at, v_datos, public.mi_vendedor_id()
  );

  -- Se van en cascada precios, participantes y las filas de degustación (los
  -- egresos de quien ya vendió quedan como salida del depósito).
  delete from public.feria_revendedoras where id = p_feria_id;

  return json_build_object('feria_id', p_feria_id, 'ya_estaba', false);
end;
$$;

revoke all on function public.feria_eliminar(uuid, jsonb) from public, anon;
grant execute on function public.feria_eliminar(uuid, jsonb) to authenticated;

-- ── 4) feria_cambiar_precio ──────────────────────────────────────────────
-- p_precios: [{producto_id, precio_centavos}], solo los tamaños que cambian.
-- p_antes: [{item_id, costo_centavos, cantidad, vendidas}] de TODOS los ítems que
-- la persona llevó a esa feria, tal como los mostró la pantalla.
create function public.feria_cambiar_precio(
  p_feria_id uuid,
  p_vendedor_id uuid,
  p_precios jsonb,
  p_antes jsonb
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_feria_estado text;
  v_part_estado text;
  v_items uuid[];      -- los que cambian (ellos o alguna de sus ventas)
  v_actual jsonb;
  v_visto jsonb;
  v_otra text;
  v_pre_manos jsonb;
  v_pre_enc jsonb;
  v_viejos jsonb := '{}'::jsonb; -- entrega_id -> foto de sus ítems
  v_entrega record;
  v_fila record;
  v_antes numeric;
begin
  if not public.es_admin() then
    raise exception 'NO_AUTORIZADO';
  end if;

  if p_precios is null or jsonb_typeof(p_precios) <> 'array' or jsonb_array_length(p_precios) < 1 then
    raise exception 'PRECIO_INVALIDO';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_precios) x
    where nullif(x->>'producto_id', '') is null
      or coalesce(x->>'precio_centavos', '') !~ '^[1-9][0-9]{0,11}$'
  ) or exists (
    select 1 from jsonb_array_elements(p_precios) x
    group by (x->>'producto_id')::uuid having count(*) > 1
  ) then
    raise exception 'PRECIO_INVALIDO';
  end if;

  perform 1 from public.vendedores where id = p_vendedor_id for no key update;
  perform 1 from public.entregas_revendedor
  where feria_id = p_feria_id and vendedor_id = p_vendedor_id order by id for update;

  select estado into v_feria_estado
  from public.feria_revendedoras where id = p_feria_id for share;
  if v_feria_estado is null then
    raise exception 'FERIA_NO_ENCONTRADA';
  end if;
  if v_feria_estado <> 'abierta' then
    raise exception 'FERIA_CERRADA';
  end if;

  select estado into v_part_estado
  from public.feria_participantes
  where feria_id = p_feria_id and vendedor_id = p_vendedor_id
  for update;
  if v_part_estado is null then
    raise exception 'PARTICIPANTE_NO_ENCONTRADO';
  end if;
  if v_part_estado <> 'pendiente' then
    raise exception 'PARTICIPACION_CERRADA';
  end if;

  perform 1 from public.ventas_revendedor
  where entrega_item_id in (
    select ei.id
    from public.entrega_items ei
    join public.entregas_revendedor e on e.id = ei.entrega_id
    where e.feria_id = p_feria_id and e.vendedor_id = p_vendedor_id and e.tipo = 'entrega'
  )
  order by id for update;

  if exists (
    select 1 from jsonb_to_recordset(p_precios) as n(producto_id uuid)
    where not exists (
      select 1
      from public.entregas_revendedor e
      join public.entrega_items ei on ei.entrega_id = e.id
      where e.feria_id = p_feria_id and e.vendedor_id = p_vendedor_id and e.tipo = 'entrega'
        and ei.producto_id = n.producto_id
    )
  ) then
    raise exception 'PRODUCTO_INVALIDO';
  end if;

  select coalesce(array_agg(ei.id), '{}') into v_items
  from public.entregas_revendedor e
  join public.entrega_items ei on ei.entrega_id = e.id
  join jsonb_to_recordset(p_precios) as n(producto_id uuid, precio_centavos bigint)
    on n.producto_id = ei.producto_id
  where e.feria_id = p_feria_id and e.vendedor_id = p_vendedor_id and e.tipo = 'entrega'
    and (
      ei.costo_ananja_unitario_centavos is distinct from n.precio_centavos
      or exists (
        select 1 from public.ventas_revendedor vr
        where vr.entrega_item_id = ei.id
          and vr.precio_costo_centavos is distinct from n.precio_centavos
      )
    );

  -- Va antes de comparar `p_antes`: así se puede repetir después de un corte.
  if cardinality(v_items) = 0 then
    return json_build_object('sin_cambios', true);
  end if;

  -- Una venta del cierre de OTRA feria que salió de estas botellas (posible
  -- antes de la 0104): su precio se corrige desde esa feria.
  select f.nombre into v_otra
  from public.ventas_revendedor vr
  join public.feria_revendedoras f on f.id = vr.feria_id
  where vr.entrega_item_id = any(v_items) and vr.feria_id <> p_feria_id
  order by f.nombre
  limit 1;
  if v_otra is not null then
    raise exception 'VENTA_DE_OTRA_FERIA'
      using detail = json_build_object('feria', v_otra)::text;
  end if;

  select jsonb_agg(jsonb_build_object(
    'item_id', ei.id,
    'costo_centavos', ei.costo_ananja_unitario_centavos,
    'cantidad', ei.cantidad,
    'vendidas', coalesce((
      select sum(vr.cantidad) from public.ventas_revendedor vr where vr.entrega_item_id = ei.id
    ), 0)::int
  ) order by ei.id)
  into v_actual
  from public.entregas_revendedor e
  join public.entrega_items ei on ei.entrega_id = e.id
  where e.feria_id = p_feria_id and e.vendedor_id = p_vendedor_id and e.tipo = 'entrega';

  if p_antes is null or jsonb_typeof(p_antes) <> 'array' then
    raise exception 'FERIA_CAMBIO';
  end if;

  select jsonb_agg(jsonb_build_object(
    'item_id', a.item_id,
    'costo_centavos', a.costo_centavos,
    'cantidad', a.cantidad,
    'vendidas', a.vendidas
  ) order by a.item_id)
  into v_visto
  from jsonb_to_recordset(p_antes)
    as a(item_id uuid, costo_centavos bigint, cantidad int, vendidas int);

  if v_visto is distinct from v_actual then
    raise exception 'FERIA_CAMBIO';
  end if;

  -- ── Fotos de antes ─────────────────────────────────────────────────────
  select coalesce(jsonb_object_agg(tenedor_id::text, total_centavos), '{}'::jsonb)
    into v_pre_manos from public.v_plata_en_manos;
  select coalesce(jsonb_object_agg(encargado_id::text, saldo_centavos), '{}'::jsonb)
    into v_pre_enc from public.v_deuda_encargados;

  for v_entrega in
    select distinct entrega_id from public.entrega_items where id = any(v_items)
  loop
    select v_viejos || jsonb_build_object(v_entrega.entrega_id::text, jsonb_agg(jsonb_build_object(
      'item_id', ei.id,
      'producto_id', ei.producto_id,
      'lote_id', ei.lote_id,
      'cantidad', ei.cantidad,
      'costo_ananja_unitario_centavos', ei.costo_ananja_unitario_centavos,
      'precio_sugerido_centavos', ei.precio_sugerido_centavos,
      'costo_lote_unitario_centavos', ei.costo_lote_unitario_centavos,
      'costo_produccion_unitario_centavos', ei.costo_produccion_unitario_centavos,
      'ventas', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', vr.id, 'precio_costo_centavos', vr.precio_costo_centavos
        ) order by vr.id), '[]'::jsonb)
        from public.ventas_revendedor vr where vr.entrega_item_id = ei.id
      )
    ) order by ei.producto_id, ei.lote_id))
    into v_viejos
    from public.entrega_items ei where ei.entrega_id = v_entrega.entrega_id;
  end loop;

  -- ── Aplicar ────────────────────────────────────────────────────────────
  update public.entrega_items ei
  set costo_ananja_unitario_centavos = n.precio_centavos
  from jsonb_to_recordset(p_precios) as n(producto_id uuid, precio_centavos bigint)
  where ei.id = any(v_items) and n.producto_id = ei.producto_id;

  update public.ventas_revendedor vr
  set precio_costo_centavos = ei.costo_ananja_unitario_centavos
  from public.entrega_items ei
  where ei.id = vr.entrega_item_id and ei.id = any(v_items);

  -- ── Plata que ya se movió: mismas reglas (1) y (3) de
  -- `eliminar_rendicion_revendedor` (0092). La excepción deshace todo.
  for v_fila in
    select pm.tenedor_id, pm.nombre, pm.total_centavos,
           coalesce((
             select sum(di.monto_centavos)
             from public.depositos_informados di
             where di.tenedor_id = pm.tenedor_id and di.estado = 'pendiente'
           ), 0) as pendiente
    from public.v_plata_en_manos pm
  loop
    v_antes := coalesce((v_pre_manos ->> v_fila.tenedor_id::text)::numeric, 0);
    if v_fila.total_centavos < v_antes
       and (v_fila.total_centavos < 0 or v_fila.pendiente > v_fila.total_centavos) then
      raise exception 'PLATA_YA_DEPOSITADA'
        using detail = json_build_object(
          'tenedor', v_fila.nombre,
          'en_mano_centavos', v_fila.total_centavos,
          'pendiente_centavos', v_fila.pendiente
        )::text;
    end if;
  end loop;

  for v_fila in
    select de.encargado_id, de.nombre, de.saldo_centavos
    from public.v_deuda_encargados de
  loop
    v_antes := coalesce((v_pre_enc ->> v_fila.encargado_id::text)::numeric, 0);
    if v_fila.saldo_centavos < 0 and v_fila.saldo_centavos < v_antes then
      raise exception 'DIFERENCIA_YA_PAGADA'
        using detail = json_build_object(
          'encargado', v_fila.nombre,
          'saldo_centavos', v_fila.saldo_centavos
        )::text;
    end if;
  end loop;

  -- ── Rastro, con la misma forma que `corregir_entrega_revendedor` ───────
  insert into public.entregas_borradas (
    entrega_id, vendedor_id, accion, tipo, fecha, nota, admin_id, created_at,
    feria_id, items, items_despues, fecha_despues, borrada_por
  )
  select e.id, e.vendedor_id, 'corregida', e.tipo, e.fecha, e.nota, e.admin_id, e.created_at,
         e.feria_id, v_viejos -> e.id::text,
         (select jsonb_agg(jsonb_build_object(
            'item_id', ei.id,
            'producto_id', ei.producto_id,
            'lote_id', ei.lote_id,
            'cantidad', ei.cantidad,
            'costo_ananja_unitario_centavos', ei.costo_ananja_unitario_centavos,
            'precio_sugerido_centavos', ei.precio_sugerido_centavos,
            'costo_lote_unitario_centavos', ei.costo_lote_unitario_centavos,
            'costo_produccion_unitario_centavos', ei.costo_produccion_unitario_centavos
          ) order by ei.producto_id, ei.lote_id)
          from public.entrega_items ei where ei.entrega_id = e.id),
         e.fecha, public.mi_vendedor_id()
  from public.entregas_revendedor e
  where v_viejos ? e.id::text;

  return json_build_object('sin_cambios', false);
end;
$$;

revoke all on function public.feria_cambiar_precio(uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.feria_cambiar_precio(uuid, uuid, jsonb, jsonb) to authenticated;
