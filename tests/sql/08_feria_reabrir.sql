-- 0100: reabrir la parte de una persona en una feria no puede dejar el
-- depósito ni un pedido en negativo. Los `t.error` de acá tienen que fallar
-- con HASTA=0099.

create function t.q_reabrir(p_feria text default 'F1', p_persona text default 'rev') returns text
language sql as $$
  select format('select t.como(''admin''); select public.feria_reabrir_participacion(%L, %L)',
    t.id(p_feria), t.id(p_persona))
$$;

-- `execute` de `t.error` corre las dos sentencias y falla en la segunda.
create function t.reabrir(p_feria text default 'F1', p_persona text default 'rev') returns json
language plpgsql as $$
begin
  perform t.como('admin');
  return public.feria_reabrir_participacion(t.id(p_feria), t.id(p_persona));
end $$;

-- Lo que `t.tablas` no mira y reabrir también escribe.
create function t.resto() returns jsonb language sql as $$
  select jsonb_build_object(
    'participantes', (select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text), '[]') from public.feria_participantes x),
    'degustaciones', (select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text), '[]') from public.feria_degustaciones x),
    'ventas_borradas', (select count(*) from public.ventas_revendedor_borradas),
    'mov_borrados', (select count(*) from public.movimientos_stock_borrados)
  )
$$;

create function t.detalle(p_lote text, p_disponible int, p_sale int, p_producto text default 'b250')
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'producto', (select nombre from public.productos where id = t.id(p_producto)),
    'producto_id', t.id(p_producto), 'lote_id', t.id(p_lote),
    'disponible', p_disponible, 'sale', p_sale)
$$;

create function t.total(p_producto text default 'b250') returns int language sql stable as
$$ select stock from public.v_stock_actual where producto_id = t.id(p_producto) $$;

-- Suma de movimientos del par, que es lo que mira la función (`quedan` no baja
-- de cero).
create function t.suma(p_lote text, p_producto text default 'b250') returns int language sql stable as $$
  select coalesce(sum(case when tipo = 'ingreso' then cantidad else -cantidad end), 0)::int
  from public.movimientos_stock where lote_id = t.id(p_lote) and producto_id = t.id(p_producto)
$$;

create function t.salida(p_cantidad int, p_lote text default null, p_producto text default 'b250')
returns void language plpgsql as $$
begin
  perform t.como('admin');
  perform public.registrar_egreso_manual(t.id(p_producto), 'rotura',
    jsonb_build_array(jsonb_build_object('cantidad', p_cantidad, 'lote_id', t.id(p_lote))));
end $$;

-- Feria F1 con `p_items` llevados por 'rev'.
create function t.llevar(p_items jsonb) returns void language plpgsql as $$
begin
  perform t.feria('F1');
  perform t.entrega('rev', p_items, 1, 'entrega', t.id('F1'));
end $$;

create function t.cerrar(p_devueltas int, p_degustadas int) returns void language plpgsql as $$
begin
  perform t.como('admin');
  perform public.feria_cerrar_participacion(
    t.id('F1'), t.id('rev'), t.hoy(),
    case when p_devueltas > 0 then jsonb_build_array(jsonb_build_object(
      'producto_id', t.id('b250'), 'cantidad', p_devueltas)) else '[]'::jsonb end,
    case when p_degustadas > 0 then jsonb_build_array(jsonb_build_object(
      'producto_id', t.id('b250'), 'cantidad', p_degustadas)) else '[]'::jsonb end,
    '[]', 0, 0, 0, null);
end $$;

-- ── Todo ya salió a otra persona, o una parte ────────────────────────────
begin;
select t.lote('L1', 10, 10, 0);
select t.llevar(jsonb_build_array(t.r('b250','L1',5)));
select t.cerrar_parte('F1','rev','b250', 4);
create temp table e as select t.entrega('rev2', jsonb_build_array(t.r('b250','L1',9))) as id;
create temp table f as select t.resto() as r;
select t.ok(t.stock('L1','b250') = 0, 'depósito vacío');
select t.error(t.q_reabrir(), 'DEPOSITO_SIN_BOTELLAS', t.detalle('L1', 0, 4));
select t.igual(t.resto(), (select r from f), 'nada cambió');
-- Queda una parte: sigue sin alcanzar.
select t.eliminar(id) from e;
select t.entrega('rev2', jsonb_build_array(t.r('b250','L1',7)));
select t.error(t.q_reabrir(), 'DEPOSITO_SIN_BOTELLAS', t.detalle('L1', 2, 4));
rollback;

-- ── Las botellas siguen ahí: como siempre ────────────────────────────────
begin;
select t.lote('L1', 10, 10, 0);
select t.llevar(jsonb_build_array(t.r('b250','L1',5)));
select t.cerrar_parte('F1','rev','b250', 4);
-- Justo las 4 devueltas.
select t.entrega('rev2', jsonb_build_array(t.r('b250','L1',5)));
select t.igual(t.reabrir()::jsonb, '{"ok": true, "ventas_borradas": 1}', 'reabre');
select t.ok(t.stock('L1','b250') = 0 and t.total() = 0, 'depósito en 0');
select t.ok(t.en_poder('rev','b250') = 5, 'vuelve a tener lo que llevó');
select t.ok((select estado = 'pendiente' from feria_participantes), 'pendiente');
-- Reabrir de nuevo no hace nada.
select t.igual(t.reabrir()::jsonb, '{"ok": true, "ventas_borradas": 0}', 'idempotente');
rollback;

-- ── Con degustación del cierre sale neto: solo las devueltas ─────────────
begin;
select t.lote('L1', 10, 10, 0);
select t.llevar(jsonb_build_array(t.r('b250','L1',6)));
select t.cerrar(3, 2);
select t.ok(t.stock('L1','b250') = 7, 'vuelven 3');
create temp table e as select t.entrega('rev2', jsonb_build_array(t.r('b250','L1',5))) as id;
select t.error(t.q_reabrir(), 'DEPOSITO_SIN_BOTELLAS', t.detalle('L1', 2, 3));
select t.eliminar(id) from e;
select t.entrega('rev2', jsonb_build_array(t.r('b250','L1',4)));
select t.reabrir();
select t.ok(t.stock('L1','b250') = 0 and t.total() = 0, 'depósito en 0');
select t.ok((select count(*) = 0 from feria_degustaciones), 'sin degustación');
rollback;

-- Solo degustación: no sale nada, así que no bloquea ni con el depósito en 0.
begin;
select t.lote('L1', 10, 10, 0);
select t.llevar(jsonb_build_array(t.r('b250','L1',5)));
select t.cerrar(0, 2);
select t.entrega('rev2', jsonb_build_array(t.r('b250','L1',5)));
select t.reabrir();
select t.ok(t.stock('L1','b250') = 0 and t.total() = 0, 'depósito en 0');
rollback;

-- ── Dos pedidos y falta en uno solo (el total alcanza) ───────────────────
begin;
select t.lote('L1', 10, 10, 0);
select t.lote('L2', 8, 10, 0);
select t.llevar(jsonb_build_array(t.r('b250','L1',3), t.r('b250','L2',3)));
select t.cerrar_parte('F1','rev','b250', 6);
select t.entrega('rev2', jsonb_build_array(t.r('b250','L2',10)));
create temp table f as select t.resto() as r;
select t.ok(t.total() = 10, 'el total alcanza');
select t.error(t.q_reabrir(), 'DEPOSITO_SIN_BOTELLAS', t.detalle('L2', 0, 3));
select t.igual(t.resto(), (select r from f), 'nada cambió');
rollback;

-- ── Lo que ya estaba en negativo y no empeora no bloquea ─────────────────
begin;
select t.lote('L1', 10, 10, 2);
select t.lote('L2', 8, 10, 0);
select t.llevar(jsonb_build_array(t.r('b250','L1',5)));
select t.cerrar_parte('F1','rev','b250', 4);
-- Otro tamaño y otro pedido en negativo.
select t.salida(5, 'L1', 'b500');
select t.salida(12, 'L2');
select t.ok(t.total('b500') = -3 and t.suma('L2') = -2, 'negativos previos');
select t.reabrir();
select t.ok(t.total('b500') = -3 and t.stock('L1','b250') = 5, 'reabre igual');
rollback;

-- Ya en negativo y la reapertura no lo empeora: solo la degustación del cierre.
begin;
select t.lote('L1', 10, 10, 0);
select t.llevar(jsonb_build_array(t.r('b250','L1',5)));
select t.cerrar(0, 2);
select t.salida(8, 'L1');
select t.ok(t.total() = -3 and t.suma('L1') = -3, 'negativo previo en el par devuelto');
select t.reabrir();
select t.ok(t.total() = -3 and t.suma('L1') = -3, 'sigue igual');
rollback;

-- Ya en negativo y empeora: `disponible` es 0, no el negativo.
begin;
select t.lote('L1', 10, 10, 0);
select t.llevar(jsonb_build_array(t.r('b250','L1',5)));
select t.cerrar_parte('F1','rev','b250', 4);
select t.salida(12, 'L1');
select t.ok(t.suma('L1') = -3, 'negativo previo');
select t.error(t.q_reabrir(), 'DEPOSITO_SIN_BOTELLAS', t.detalle('L1', 0, 4));
rollback;

-- ── Dos tamaños fallan a la vez: informa el primero por nombre ───────────
begin;
select t.lote('L1', 10, 10, 10);
select t.llevar(jsonb_build_array(t.r('b500','L1',5), t.r('b250','L1',5)));
select t.como('admin');
select public.feria_cerrar_participacion(t.id('F1'), t.id('rev'), t.hoy(),
  jsonb_build_array(
    jsonb_build_object('producto_id', t.id('b500'), 'cantidad', 3),
    jsonb_build_object('producto_id', t.id('b250'), 'cantidad', 4)),
  '[]', '[]', 0, 0, 0, null);
select t.entrega('rev2', jsonb_build_array(t.r('b500','L1',8), t.r('b250','L1',9)));
select t.error(t.q_reabrir(), 'DEPOSITO_SIN_BOTELLAS', t.detalle('L1', 0, 4));
rollback;

-- ── Salida sin pedido ────────────────────────────────────────────────────
-- El total alcanza: no rechaza, aunque `quedan` de L1 (que la descuenta) no.
begin;
select t.lote('L1', 10, 10, 0);
select t.lote('L2', 8, 10, 0);
select t.llevar(jsonb_build_array(t.r('b250','L1',5)));
select t.cerrar_parte('F1','rev','b250', 4);
select t.salida(15);
select t.ok(t.total() = 4 and t.stock('L1','b250') < 4, 'quedan de L1 no alcanzaría');
select t.reabrir();
select t.ok(t.total() = 0, 'total en 0');
rollback;

-- El total no alcanza: rechaza sin pedido.
begin;
select t.lote('L1', 10, 10, 0);
select t.lote('L2', 8, 10, 0);
select t.llevar(jsonb_build_array(t.r('b250','L1',5)));
select t.cerrar_parte('F1','rev','b250', 4);
select t.salida(17);
create temp table f as select t.resto() as r;
select t.error(t.q_reabrir(), 'DEPOSITO_SIN_BOTELLAS', t.detalle(null, 2, 4));
select t.igual(t.resto(), (select r from f), 'nada cambió');
rollback;

-- Dos pedidos y falla solo el total: `sale` es la suma del tamaño.
begin;
select t.lote('L1', 10, 10, 0);
select t.lote('L2', 8, 10, 0);
select t.llevar(jsonb_build_array(t.r('b250','L1',3), t.r('b250','L2',3)));
select t.cerrar_parte('F1','rev','b250', 6);
select t.salida(16);
select t.error(t.q_reabrir(), 'DEPOSITO_SIN_BOTELLAS', t.detalle(null, 4, 6));
rollback;

-- ── Ventas con entrega automática: la compensación cuenta ────────────────
-- El cierre de hoy no crea entregas automáticas; se arma la fila a mano, como
-- las que compensa `feria_reabrir_participacion`.
create function t.automatica(p_cantidad int) returns void language plpgsql as $$
declare v_entrega uuid;
begin
  insert into public.entregas_revendedor (vendedor_id, tipo, fecha, admin_id, automatica, venta_grupo_id)
  select t.id('rev'), 'entrega', t.hoy(), t.id('admin'), true, v.grupo_id
  from public.ventas_revendedor v where v.feria_id = t.id('F1') limit 1
  returning id into v_entrega;
  insert into public.entrega_items (entrega_id, producto_id, cantidad, lote_id)
  values (v_entrega, t.id('b250'), p_cantidad, t.id('L1'));
  insert into public.movimientos_stock (producto_id, tipo, cantidad, vendedor_id, entrega_id, lote_id)
  values (t.id('b250'), 'egreso', p_cantidad, t.id('admin'), v_entrega, t.id('L1'));
end $$;

begin;
select t.lote('L1', 10, 10, 0);
select t.llevar(jsonb_build_array(t.r('b250','L1',5)));
select t.cerrar_parte('F1','rev','b250', 4);
select t.automatica(2);
select t.entrega('rev2', jsonb_build_array(t.r('b250','L1',7)));
select t.ok(t.stock('L1','b250') = 0, 'depósito vacío');
-- Salen 4 de la devolución y vuelven 2.
select t.error(t.q_reabrir(), 'DEPOSITO_SIN_BOTELLAS', t.detalle('L1', 0, 2));
rollback;

begin;
select t.lote('L1', 10, 10, 0);
select t.llevar(jsonb_build_array(t.r('b250','L1',5)));
select t.cerrar_parte('F1','rev','b250', 4);
select t.automatica(4);
select t.entrega('rev2', jsonb_build_array(t.r('b250','L1',5)));
select t.reabrir();
select t.ok(t.stock('L1','b250') = 0 and t.total() = 0, 'la compensación cubre la devolución');
rollback;

-- ── El control de lo que tiene la persona sigue ganando ──────────────────
begin;
select t.lote('L1', 10, 10, 0);
select t.llevar(jsonb_build_array(t.r('b250','L1',5)));
select t.cerrar_parte('F1','rev','b250', 5);
-- Fila armada a mano: devolvió más de lo que se llevó. Y el depósito vacío,
-- para que fallen los dos controles.
insert into public.entregas_revendedor (vendedor_id, tipo, fecha, admin_id)
values (t.id('rev'), 'devolucion', t.hoy(), t.id('admin'));
insert into public.entrega_items (entrega_id, producto_id, cantidad, lote_id)
select id, t.id('b250'), 11, t.id('L1') from public.entregas_revendedor
where tipo = 'devolucion' and feria_id is null;
select t.salida(10);
select t.error(t.q_reabrir(), 'STOCK_REVENDEDOR_INSUFICIENTE',
  jsonb_build_object('producto', (select nombre from productos where id = t.id('b250')),
    'producto_id', t.id('b250'), 'disponible', 0));
rollback;

-- ── Firma y permisos ─────────────────────────────────────────────────────
begin;
select t.ok(count(*) = 1 and bool_and(prosecdef and proconfig = array['search_path=public']
    and has_function_privilege('authenticated', oid, 'execute')
    and has_function_privilege('service_role', oid, 'execute')
    and not has_function_privilege('anon', oid, 'execute')), 'permisos')
from pg_proc where pronamespace = 'public'::regnamespace and proname = 'feria_reabrir_participacion';
rollback;
