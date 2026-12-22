-- Ayudas y datos inventados para tests/sql (ver probar.sh). Todo vive en el
-- schema `t` de la base descartable.

create schema t;
create table t.ids (alias text primary key, id uuid not null, user_id uuid);
-- Cuenta los `t.error` que corrieron (una secuencia no vuelve atrás con el
-- rollback de cada escenario).
create sequence t.errores_corridos;

create function t.id(p_alias text) returns uuid language sql stable as
$$ select id from t.ids where alias = p_alias $$;

-- Sesión simulada.
create function t.como(p_alias text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',
    coalesce((select user_id::text from t.ids where alias = p_alias), ''), false);
end $$;

create function t.hoy() returns date language sql stable as
$$ select (now() at time zone 'America/Argentina/Buenos_Aires')::date $$;

create function t.ok(p_cond boolean, p_que text) returns void language plpgsql as $$
begin
  if p_cond is distinct from true then
    raise exception 'NO SE CUMPLE: %', p_que;
  end if;
end $$;

create function t.igual(p_a jsonb, p_b jsonb, p_que text) returns void language plpgsql as $$
begin
  if p_a is distinct from p_b then
    raise exception 'DISTINTO: %  |  esperado %  |  obtenido %', p_que, p_b, p_a;
  end if;
end $$;

-- ── Foto de todo lo calculado (stock, deuda, ganancia, plata) ─────────────
create function t.foto() returns jsonb language plpgsql as $$
declare
  v_sub text := current_setting('request.jwt.claim.sub', true);
  v_foto jsonb;
begin
  perform t.como('admin');
  select jsonb_build_object(
    'stock_actual', (select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text), '[]') from public.v_stock_actual x),
    'stock_lote', (select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text), '[]') from public.v_stock_por_lote x),
    -- Sin las filas en cero: una fila que desaparece y una en cero son lo mismo.
    'stock_revendedor', (select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text), '[]') from public.v_stock_revendedor x where x.en_poder <> 0),
    'deuda', (select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text), '[]') from public.v_deuda_vendedor x),
    'margen', (select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text), '[]') from public.v_margen_ventas x),
    'plata', (select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text), '[]') from public.v_plata_en_manos x)
  ) into v_foto;
  perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), false);
  return v_foto;
end $$;

-- Todo lo que una operación rechazada no puede haber tocado.
create function t.tablas() returns jsonb language sql as $$
  select jsonb_build_object(
    'entregas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from public.entregas_revendedor x),
    'items', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from public.entrega_items x),
    'movimientos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from public.movimientos_stock x),
    'mov_borrados', (select count(*) from public.movimientos_stock_borrados),
    'entregas_borradas', (select to_regclass('public.entregas_borradas') is not null),
    'ventas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from public.ventas_revendedor x)
  )
$$;

-- Ejecuta `p_sql` y exige ese error exacto (mensaje y, si se pasa, `detail`
-- completo), con la foto y las tablas iguales antes y después.
create function t.error(p_sql text, p_codigo text, p_detail jsonb default null) returns void
language plpgsql as $$
declare
  v_antes jsonb := jsonb_build_object('f', t.foto(), 't', t.tablas());
  v_msg text;
  v_det text;
  v_borradas bigint;
begin
  perform nextval('t.errores_corridos');
  execute 'select count(*) from public.entregas_borradas' into v_borradas;
  begin
    execute p_sql;
    raise exception 'NO_FALLO';
  exception when others then
    get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
  end;
  if v_msg <> p_codigo then
    raise exception 'ERROR DISTINTO: esperado %, obtenido % (%) en: %', p_codigo, v_msg, v_det, p_sql;
  end if;
  if p_detail is not null then
    perform t.igual(nullif(v_det, '')::jsonb, p_detail, 'detail de ' || p_codigo);
  end if;
  perform t.igual(jsonb_build_object('f', t.foto(), 't', t.tablas()), v_antes, 'no cambia nada tras ' || p_codigo);
  perform t.ok((select count(*) from public.entregas_borradas) = v_borradas, 'sin rastro tras ' || p_codigo);
end $$;

-- ── Datos inventados ─────────────────────────────────────────────────────
create function t.persona(p_alias text, p_nombre text, p_rol text) returns void language plpgsql as $$
declare v_user uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (v_user, p_alias || '@prueba.test', jsonb_build_object('display_name', p_nombre));
  update public.vendedores set rol = p_rol where user_id = v_user;
  insert into t.ids select p_alias, id, v_user from public.vendedores where user_id = v_user;
end $$;

select t.persona('admin', 'Admin Uno', 'admin');
select t.persona('admin2', 'Admin Dos', 'admin');
select t.persona('rev', 'Revendedora Prueba', 'revendedor');
select t.persona('rev2', 'Otra Revendedora', 'revendedor');
select t.persona('coord', 'Coordinadora Prueba', 'coordinador');

insert into t.ids (alias, id) select 'b250', id from public.productos where presentacion_ml = 250;
insert into t.ids (alias, id) select 'b500', id from public.productos where presentacion_ml = 500;

-- Un pedido con `p_250` y `p_500` botellas. `p_costo` escala sus costos; con
-- 0 queda sin costos.
create function t.lote(p_alias text, p_dias int, p_250 int, p_500 int, p_costo int default 1000)
returns void language plpgsql as $$
declare
  v_lote uuid;
  v_prod record;
begin
  perform t.como('admin');
  insert into public.lotes_produccion (fecha, vendedor_id, created_at)
  values (t.hoy() - p_dias, t.id('admin'), now() - make_interval(days => p_dias))
  returning id into v_lote;
  insert into t.ids (alias, id) values (p_alias, v_lote);

  for v_prod in
    select * from (values (t.id('b250'), p_250), (t.id('b500'), p_500)) v(producto, cantidad)
    where v.cantidad > 0
  loop
    insert into public.lote_items (lote_id, producto_id, cantidad)
    values (v_lote, v_prod.producto, v_prod.cantidad);
    insert into public.movimientos_stock (producto_id, tipo, cantidad, vendedor_id, lote_id)
    values (v_prod.producto, 'ingreso', v_prod.cantidad, t.id('admin'), v_lote);
    if p_costo > 0 then
      insert into public.lote_costos (lote_id, producto_id, concepto, total_centavos, se_paga, a_pagar_centavos)
      values
        (v_lote, v_prod.producto, 'aceite', p_costo * v_prod.cantidad, false, null),
        (v_lote, v_prod.producto, 'envase', p_costo * v_prod.cantidad / 10, true, 0);
    end if;
  end loop;

  if p_costo > 0 then
    insert into public.lote_costos (lote_id, concepto, total_centavos, se_paga, a_pagar_centavos)
    values (v_lote, 'transporte', p_costo, true, 0);
  end if;
end $$;

-- Renglón de entrega: (producto, pedido, cantidad[, ítem]).
create function t.r(p_producto text, p_lote text, p_cantidad int, p_item uuid default null)
returns jsonb language sql stable as $$
  select jsonb_build_object('item_id', p_item, 'producto_id', t.id(p_producto),
    'lote_id', t.id(p_lote), 'cantidad', p_cantidad)
$$;

create function t.entrega(p_persona text, p_items jsonb, p_dias int default 0,
  p_tipo text default 'entrega', p_feria uuid default null, p_forzar boolean default false)
returns uuid language plpgsql as $$
begin
  perform t.como('admin');
  return (public.registrar_entrega_revendedor(
    t.id(p_persona), p_tipo, t.hoy() - p_dias, null, p_items, p_forzar, p_feria)->>'entrega_id')::uuid;
end $$;

create function t.devolucion(p_persona text, p_items jsonb, p_dias int default 0)
returns uuid language sql as $$ select t.entrega(p_persona, p_items, p_dias, 'devolucion') $$;

create function t.venta(p_persona text, p_producto text, p_cantidad int, p_lote text default null,
  p_dias int default 0)
returns uuid language plpgsql as $$
begin
  perform t.como('admin');
  return (public.registrar_venta_revendedor_admin(
    t.id(p_persona), t.id(p_producto), p_cantidad, t.hoy() - p_dias, 500000, 'efectivo',
    null, null, t.id(p_lote))->>'id')::uuid;
end $$;

-- El ítem de una entrega para (producto, pedido).
create function t.item(p_entrega uuid, p_producto text, p_lote text) returns uuid language sql stable as $$
  select id from public.entrega_items
  where entrega_id = p_entrega and producto_id = t.id(p_producto)
    and lote_id is not distinct from t.id(p_lote)
$$;

-- `p_antes` tal como lo arma el formulario.
create function t.antes(p_entrega uuid) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'fecha', e.fecha,
    'items', (select jsonb_agg(jsonb_build_object(
        'item_id', i.id, 'producto_id', i.producto_id, 'lote_id', i.lote_id, 'cantidad', i.cantidad))
      from public.entrega_items i where i.entrega_id = e.id))
  from public.entregas_revendedor e where e.id = p_entrega
$$;

create function t.eliminar(p_entrega uuid, p_como text default 'admin') returns jsonb
language plpgsql as $$
begin
  perform t.como(p_como);
  return public.eliminar_entrega_revendedor(p_entrega)::jsonb;
end $$;

create function t.corregir(p_entrega uuid, p_items jsonb, p_fecha date default null,
  p_antes jsonb default null, p_como text default 'admin') returns jsonb
language plpgsql as $$
begin
  perform t.como(p_como);
  return public.corregir_entrega_revendedor(
    p_entrega,
    coalesce(p_fecha, (select fecha from public.entregas_revendedor where id = p_entrega)),
    p_items,
    coalesce(p_antes, t.antes(p_entrega)))::jsonb;
end $$;

-- Texto SQL de las dos llamadas, para `t.error`.
create function t.q_eliminar(p_entrega uuid) returns text language sql as
$$ select format('select t.eliminar(%L)', p_entrega) $$;
create function t.q_corregir(p_entrega uuid, p_items jsonb, p_fecha date default null,
  p_antes jsonb default null) returns text language sql as
$$ select format('select t.corregir(%L, %L::jsonb, %L::date, %L::jsonb)', p_entrega, p_items, p_fecha, p_antes) $$;

create function t.stock(p_lote text, p_producto text) returns int language sql stable as $$
  select quedan::int from public.v_stock_por_lote
  where lote_id = t.id(p_lote) and producto_id = t.id(p_producto)
$$;

create function t.en_poder(p_persona text, p_producto text) returns int language sql stable as $$
  select coalesce((select en_poder::int from public.v_stock_revendedor
    where vendedor_id = t.id(p_persona) and producto_id = t.id(p_producto)), 0)
$$;

-- Feria abierta con precios.
create function t.feria(p_alias text) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  perform t.como('admin');
  v_id := (public.feria_crear('Feria ' || p_alias, null, t.hoy(), null, jsonb_build_array(
    jsonb_build_object('producto_id', t.id('b250'), 'precio_centavos', 300000),
    jsonb_build_object('producto_id', t.id('b500'), 'precio_centavos', 500000)))->>'feria_id')::uuid;
  insert into t.ids (alias, id) values (p_alias, v_id);
  return v_id;
end $$;

-- Cierra la parte de `p_persona` devolviendo `p_devueltas` botellas de `p_producto`.
create function t.cerrar_parte(p_feria text, p_persona text, p_producto text, p_devueltas int)
returns void language plpgsql as $$
begin
  perform t.como('admin');
  perform public.feria_cerrar_participacion(
    t.id(p_feria), t.id(p_persona), t.hoy(),
    case when p_devueltas > 0 then jsonb_build_array(jsonb_build_object(
      'producto_id', t.id(p_producto), 'cantidad', p_devueltas)) else '[]'::jsonb end,
    '[]', '[]', 0, 0, 0, null);
end $$;

grant usage on schema t to anon, authenticated;
grant select on all tables in schema t to anon, authenticated;
grant execute on all functions in schema t to anon, authenticated;
