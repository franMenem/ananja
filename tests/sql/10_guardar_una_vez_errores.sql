-- guardar_una_vez (0102): errores, repetición y permisos.

select t.lote('L1', 10, 10, 10);
insert into t.ids (alias, id) select 'cat', id from public.categorias_gasto where nombre = 'Otros';

create function t.items(p_cantidad int) returns jsonb language sql stable as $$
  select jsonb_build_array(jsonb_build_object('producto_id', t.id('b250'), 'cantidad', p_cantidad, 'lote_id', t.id('L1')))
$$;
create function t.venta_args(p_cantidad int, p_extra jsonb default '{}') returns jsonb language sql stable as $$
  select jsonb_build_object('p_monto_centavos', 1000, 'p_medio_pago', 'banco', 'p_imagen_path', null,
    'p_fecha', t.hoy(), 'p_items', t.items(p_cantidad)) || p_extra
$$;
create function t.una(p_clave uuid, p_op text, p_args jsonb) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  set local role authenticated;
  v := public.guardar_una_vez(p_clave, p_op, p_args);
  reset role;
  return v;
end $$;
create function t.q(p_clave uuid, p_op text, p_args jsonb) returns text language sql as
$$ select format('select public.guardar_una_vez(%L, %L, %L::jsonb)', p_clave, p_op, p_args) $$;

-- Todo lo que trae un error, ejecutando como la app.
create function t.capturar(p_sql text) returns jsonb language plpgsql as $$
declare v_msg text; v_det text; v_hint text; v_estado text;
begin
  begin
    set local role authenticated;
    execute p_sql;
    raise exception 'NO_FALLO';
  exception when others then
    get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail,
      v_hint = pg_exception_hint, v_estado = returned_sqlstate;
  end;
  return jsonb_build_object('message', v_msg, 'detail', v_det, 'hint', v_hint, 'code', v_estado);
end $$;

-- El mismo error, directo y por el envoltorio, y sin dejar la clave.
create function t.mismo_error(p_directa text, p_op text, p_args jsonb, p_message text, p_code text) returns void
language plpgsql as $$
declare v_directo jsonb; v_una jsonb;
begin
  v_directo := t.capturar(p_directa);
  v_una := t.capturar(t.q(gen_random_uuid(), p_op, p_args));
  perform t.ok(v_directo->>'message' like p_message and v_directo->>'code' = p_code,
    p_op || ': error directo esperado, salió ' || v_directo::text);
  -- El detalle de una restricción trae ids nuevos en cada intento.
  if p_code like '23%' then
    perform t.ok((v_una - 'detail') = (v_directo - 'detail') and v_una->>'detail' <> '',
      p_op || ': mismo error, ' || v_una::text);
  else
    perform t.igual(v_una, v_directo, p_op || ': mismo error');
  end if;
  perform t.ok((select count(*) = 0 from public.operaciones), p_op || ': el error no deja la clave');
end $$;

-- ── Errores de la función: salen tal cual ────────────────────────────────
select t.como('admin');
select t.mismo_error(
  format($q$select public.crear_comprobante(1000, 'banco', null, %L, p_items := %L)$q$, t.hoy(), t.items(50)),
  'crear_comprobante', t.venta_args(50), 'STOCK_LOTE_INSUFICIENTE', 'P0001');
select t.mismo_error(
  format($q$select public.crear_gasto(10, %L, 'banco', %L)$q$, gen_random_uuid(), t.hoy()),
  'crear_gasto', jsonb_build_object('p_monto_centavos', 10, 'p_categoria_id', '00000000-0000-4000-8000-000000000000',
    'p_medio_pago', 'banco', 'p_fecha', t.hoy()), '%foreign key%', '23503');
select t.mismo_error(
  $q$select public.crear_categoria_gasto('Otros')$q$,
  'crear_categoria_gasto', '{"p_nombre": "Otros"}', 'CATEGORIA_DUPLICADA', 'P0001');
select t.mismo_error(
  $q$select public.registrar_cobro('no-es-un-id', 1, 'banco', null)$q$,
  'registrar_cobro', '{"p_comprobante_id": "no-es-un-id", "p_monto_centavos": 1, "p_medio_pago": "banco", "p_fecha": null}',
  'invalid input syntax%', '22P02');
select t.mismo_error(
  $q$select public.crear_ajuste_caja('cheque', 1, 'x')$q$,
  'crear_ajuste_caja', '{"p_medio_pago": "cheque", "p_monto_centavos": 1, "p_nota": "x"}',
  'invalid input value for enum%', '22P02');

-- Rol sin permiso: el mismo error que hoy.
select t.como('rev');
select t.mismo_error(
  format($q$select public.crear_gasto(10, %L, 'banco', %L)$q$, t.id('cat'), t.hoy()),
  'crear_gasto', jsonb_build_object('p_monto_centavos', 10, 'p_categoria_id', t.id('cat'),
    'p_medio_pago', 'banco', 'p_fecha', t.hoy()), 'NO_AUTORIZADO', 'P0001');

-- Con `hint` y un `errcode` propio (función cambiada solo para probarlo).
begin;
select t.como('admin');
create or replace function public.crear_deuda(p_descripcion text, p_moneda text, p_monto_centavos bigint,
  p_fecha date, p_nota text default null) returns json language plpgsql security definer set search_path = public as $$
begin
  raise exception 'MENSAJE_INVENTADO' using detail = 'detalle', hint = 'pista', errcode = 'ZZ123';
end $$;
select t.mismo_error($q$select public.crear_deuda('a', 'ARS', 1, null)$q$, 'crear_deuda',
  '{"p_descripcion": "a", "p_moneda": "ARS", "p_monto_centavos": 1, "p_fecha": null}', 'MENSAJE_INVENTADO', 'ZZ123');
rollback;

-- ── Lo que se rechaza antes de ejecutar ──────────────────────────────────
select t.como('admin');
select t.error(t.q(null, 'crear_comprobante', t.venta_args(1)), 'CLAVE_INVALIDA');
select t.error(t.q(gen_random_uuid(), 'crear_comprobante', null), 'ARGS_INVALIDOS');
select t.error(t.q(gen_random_uuid(), 'crear_comprobante', '[1]'), 'ARGS_INVALIDOS');
select t.error(t.q(gen_random_uuid(), 'crear_comprobante', '"x"'), 'ARGS_INVALIDOS');
select t.error(t.q(gen_random_uuid(), 'crear_comprobante', 'null'), 'ARGS_INVALIDOS');
select t.error(t.q(gen_random_uuid(), null, '{}'), 'OPERACION_INVALIDA');
select t.error(t.q(gen_random_uuid(), 'eliminar_comprobante', '{}'), 'OPERACION_INVALIDA');
select t.error(t.q(gen_random_uuid(), 'tomar_del_deposito', '{}'), 'OPERACION_INVALIDA');
select t.error(t.q(gen_random_uuid(), 'guardar_una_vez', '{}'), 'OPERACION_INVALIDA');
select t.error(t.q(gen_random_uuid(), 'actualizar_comprobante', '{}'), 'OPERACION_INVALIDA');
select t.error(t.q(gen_random_uuid(), 'crear_comprobante', t.venta_args(1, '{"p_inventado": 1}')), 'ARGS_INVALIDOS');
select t.error(t.q(gen_random_uuid(), 'crear_comprobante', t.venta_args(1) - 'p_fecha'), 'ARGS_INVALIDOS');
select t.error(t.q(gen_random_uuid(), 'crear_cliente', '{}'), 'ARGS_INVALIDOS');
-- Nombres que intentan salirse de la consulta.
select t.error(t.q(gen_random_uuid(), 'crear_cliente', '{"p_nombre": "a", "p_nota := null) --": 1}'), 'ARGS_INVALIDOS');
select t.ok((select count(*) = 0 from public.operaciones), 'ningún rechazo deja clave');

-- ── Misma clave ──────────────────────────────────────────────────────────
insert into t.ids (alias, id) values ('k1', gen_random_uuid()), ('k2', gen_random_uuid());

-- El error de negocio libera la clave; "Guardar igual" usa la misma.
select t.error(t.q(t.id('k1'), 'crear_comprobante', t.venta_args(50)), 'STOCK_LOTE_INSUFICIENTE');
create temp table primera as
  select t.una(t.id('k1'), 'crear_comprobante', t.venta_args(50, '{"p_permitir_negativo": true}')) as r;
select t.ok((select count(*) = 1 from public.comprobantes), 'guardar igual carga una venta');

create temp table antes as select t.tablas() || jsonb_build_object('comprobantes',
  (select jsonb_agg(to_jsonb(c)) from public.comprobantes c)) as f;
-- Lo que no cuenta para decidir si es el mismo pedido.
select t.igual(t.una(t.id('k1'), 'crear_comprobante', t.venta_args(50, a.extra)), (select r from primera), 'repetido ' || a.extra::text)
from (values ('{}'::jsonb), ('{"p_permitir_negativo": false}'), ('{"p_estado_ocr": "propuesto"}'),
  ('{"p_ocr_monto_centavos": 555}')) a(extra);
-- Mismo pedido con las claves en otro orden.
select t.igual(public.guardar_una_vez(t.id('k1'), 'crear_comprobante',
  (select jsonb_object_agg(key, value order by key desc) from jsonb_each(t.venta_args(50)))),
  (select r from primera), 'otro orden');
select t.igual((select t.tablas() || jsonb_build_object('comprobantes',
  (select jsonb_agg(to_jsonb(c)) from public.comprobantes c))), (select f from antes), 'repetir no agrega nada');

-- Pedido distinto.
select t.error(t.q(t.id('k1'), 'crear_comprobante', t.venta_args(49)), 'OPERACION_YA_GUARDADA');
select t.error(t.q(t.id('k1'), 'crear_comprobante', t.venta_args(50, '{"p_nota": null}')), 'OPERACION_YA_GUARDADA');
-- Otra operación u otra persona.
select t.error(t.q(t.id('k1'), 'crear_cliente', '{"p_nombre": "a"}'), 'CLAVE_INVALIDA');
select t.como('admin2');
select t.error(t.q(t.id('k1'), 'crear_comprobante', t.venta_args(50)), 'CLAVE_INVALIDA');
-- Sin sesión: no es un error de negocio, aunque la clave exista.
select t.como(null);
select t.igual(t.capturar(t.q(t.id('k1'), 'crear_comprobante', t.venta_args(50))) - 'detail' - 'hint',
  '{"message": "NO_AUTORIZADO", "code": "42501"}', 'sin sesión');

-- ── Cliente: se guarda solo el id y se relee ─────────────────────────────
select t.como('admin');
create temp table cliente as select t.una(t.id('k2'), 'crear_cliente', '{"p_nombre": "Persona Inventada", "p_telefono": "000"}') as r;
select t.igual((select respuesta from public.operaciones where clave = t.id('k2')),
  (select jsonb_build_object('id', r->'id') from cliente), 'del cliente solo el id');
update public.clientes set nombre = 'Nombre Corregido' where id = (select (r->>'id')::uuid from cliente);
select t.igual(t.una(t.id('k2'), 'crear_cliente', '{"p_nombre": "Persona Inventada", "p_telefono": "000"}'),
  (select to_jsonb(c) from public.clientes c where c.id = (select (r->>'id')::uuid from cliente)), 'relee la fila');
delete from public.clientes where id = (select (r->>'id')::uuid from cliente);
select t.error(t.q(t.id('k2'), 'crear_cliente', '{"p_nombre": "Persona Inventada", "p_telefono": "000"}'),
  'OPERACION_YA_GUARDADA');
select t.ok((select count(*) = 0 from public.clientes where nombre like 'Persona%'), 'no lo recrea');

-- ── Quien dejó de ser admin no relee la ficha repitiendo ─────────────────
insert into t.ids (alias, id) values ('k3', gen_random_uuid());
select t.como('admin2');
select t.ok(t.una(t.id('k3'), 'crear_cliente', '{"p_nombre": "Ficha Inventada"}')->>'id' is not null, 'alta');
update public.vendedores set activo = false where id = t.id('admin2');
select t.igual(t.capturar(t.q(t.id('k3'), 'crear_cliente', '{"p_nombre": "Ficha Inventada"}')) - 'detail' - 'hint',
  '{"message": "NO_AUTORIZADO", "code": "42501"}', 'admin dado de baja');
update public.vendedores set activo = true where id = t.id('admin2');
select t.como('admin');

-- ── Lo guardado se borró: repetir devuelve lo viejo y no lo recrea ───────
select public.eliminar_comprobante((select (r->>'comprobante_id')::uuid from primera));
select t.igual(t.una(t.id('k1'), 'crear_comprobante', t.venta_args(50)), (select r from primera), 'respuesta vieja');
select t.ok((select count(*) = 0 from public.comprobantes), 'no recrea la venta');

-- ── Permisos ─────────────────────────────────────────────────────────────
select t.ok(not has_function_privilege('anon', 'public.guardar_una_vez(uuid, text, jsonb)', 'execute'), 'anon no ejecuta');
select t.ok(has_function_privilege('authenticated', 'public.guardar_una_vez(uuid, text, jsonb)', 'execute'), 'authenticated ejecuta');
select t.ok(not has_table_privilege(r.rol, 'public.operaciones', p.permiso), r.rol || ' sin ' || p.permiso)
from (values ('anon'), ('authenticated')) r(rol),
  (values ('select'), ('insert'), ('update'), ('delete'), ('truncate')) p(permiso);
select t.ok((select relrowsecurity from pg_class where oid = 'public.operaciones'::regclass), 'RLS activa');
select t.ok((select count(*) = 0 from pg_policies where tablename = 'operaciones'), 'sin políticas');
select t.igual(t.capturar('select * from public.operaciones')->'code', '"42501"', 'authenticated no lee la tabla');
do $$
declare v_code text;
begin
  set local role anon;
  begin
    perform public.guardar_una_vez(gen_random_uuid(), 'crear_cliente', '{"p_nombre": "a"}');
  exception when insufficient_privilege then v_code := sqlstate;
  end;
  reset role;
  perform t.ok(v_code = '42501', 'anon no ejecuta (llamada)');
end $$;
