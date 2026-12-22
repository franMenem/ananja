-- Permisos: solo admin. Se prueba con el rol de Postgres que usa Supabase.

begin;
select t.lote('L1', 10, 20, 0);
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5))) as id;
create temp table x as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',1))) as id;
select t.eliminar(id) from x;
update vendedores set encargado_id = t.id('coord') where id = t.id('rev');
grant select on e, x to authenticated, anon;

-- Revendedora y coordinadora (la dueña de la entrega y su encargada).
do $$
declare
  quien text;
  q text;
  v_msg text;
begin
  foreach quien in array array['rev', 'coord'] loop
    perform t.como(quien);
    set local role authenticated;
    foreach q in array array[
      format('select public.eliminar_entrega_revendedor(%L)', (select id from e)),
      format('select public.eliminar_entrega_revendedor(%L)', (select id from x)),
      format('select public.corregir_entrega_revendedor(%L, t.hoy(), ''[]'', null)', (select id from e))
    ] loop
      begin
        execute q;
        v_msg := 'NO_FALLO';
      exception when others then
        v_msg := sqlerrm;
      end;
      perform t.ok(v_msg = 'NO_AUTORIZADO', quien || ': ' || q || ' -> ' || v_msg);
    end loop;
    perform t.ok((select count(*) from public.entregas_borradas) = 0, quien || ' no ve el archivo');
    reset role;
  end loop;
end $$;

-- Sin sesión.
do $$
declare
  q text;
  v_estado text;
begin
  perform t.como('nadie');
  set local role anon;
  foreach q in array array[
    format('select public.eliminar_entrega_revendedor(%L)', (select id from e)),
    format('select public.corregir_entrega_revendedor(%L, current_date, ''[]'', null)', (select id from e)),
    'select count(*) from public.entregas_borradas',
    'select public.entrega_saldos(gen_random_uuid(), ''[]'')'
  ] loop
    begin
      execute q;
      v_estado := 'NO_FALLO';
    exception when others then
      v_estado := sqlstate;
    end;
    perform t.ok(v_estado = '42501', 'anon: ' || q || ' -> ' || v_estado);
  end loop;
end $$;
reset role;

-- El admin lee el archivo pero no escribe las tablas ni usa la ayuda interna.
do $$
declare
  q text;
  v_estado text;
begin
  perform t.como('admin');
  set local role authenticated;
  perform t.ok((select count(*) from public.entregas_borradas) = 1, 'admin ve el archivo');
  foreach q in array array[
    'delete from public.entregas_borradas',
    'update public.entregas_borradas set nota = ''x''',
    'insert into public.entregas_borradas select * from public.entregas_borradas',
    'select public.entrega_saldos(gen_random_uuid(), ''[]'')'
  ] loop
    begin
      execute q;
      v_estado := 'NO_FALLO';
    exception when others then
      v_estado := sqlstate;
    end;
    perform t.ok(v_estado = '42501', 'admin: ' || q || ' -> ' || v_estado);
  end loop;
  perform public.eliminar_entrega_revendedor((select id from e));
  reset role;
end $$;
rollback;
