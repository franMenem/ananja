# Dos sesiones a la vez sobre la misma entrega (lo corre scripts/sql/probar.sh,
# con PGDATABASE y PSQL ya puestos). La primera deja la transacción abierta; la
# segunda tiene que esperar y recién después decidir.
set -uo pipefail

psql_() { "$PSQL" -X -q -At -v ON_ERROR_STOP=1 "$@"; }

psql_ -c "select t.lote('L1', 10, 100, 0)" >/dev/null
fallas=0

# $1: nombre, $2: SQL de la primera, $3: SQL de la segunda, $4: esperado
carrera() {
  local nombre="$1" primera="$2" segunda="$3" esperado="$4" salida inicio demora
  psql_ -c "begin" -c "$primera" -c "select pg_sleep(3)" -c "commit" >/dev/null 2>&1 &
  local pid=$!
  sleep 1
  inicio=$(date +%s)
  salida="$(psql_ -c "$segunda" 2>&1 | tr '\n' ' ')"
  demora=$(($(date +%s) - inicio))
  wait "$pid" || { echo "$nombre: falló la primera"; fallas=$((fallas + 1)); }
  if [[ "$salida" != *"$esperado"* || "$demora" -lt 1 ]]; then
    echo "$nombre: esperado '$esperado' después de esperar; salió '$salida' en ${demora}s"
    fallas=$((fallas + 1))
  fi
}

nueva() { psql_ -c "select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)))"; }
limpiar() {
  psql_ -c "delete from ventas_revendedor" -c "delete from movimientos_stock where entrega_id is not null" \
    -c "delete from entregas_revendedor"
}

e="$(nueva)"
carrera "vender y eliminar" "select t.venta('rev','b250',2,'L1')" \
  "select t.eliminar('$e')" "ENTREGA_CON_VENTAS"
limpiar

e="$(nueva)"
carrera "eliminar y vender" "select t.eliminar('$e')" \
  "select t.venta('rev','b250',2,'L1')" "STOCK_REVENDEDOR_INSUFICIENTE"
limpiar

e="$(nueva)"
carrera "dos eliminaciones" "select t.eliminar('$e')" \
  "select t.eliminar('$e')" '"ya_estaba": true'

e="$(nueva)"
items="$(psql_ -c "select jsonb_build_array(t.r('b250','L1',3, t.item('$e','b250','L1')))")"
antes="$(psql_ -c "select t.antes('$e')")"
carrera "dos correcciones iguales" "select t.corregir('$e', '$items', null, '$antes')" \
  "select t.corregir('$e', '$items', null, '$antes')" '"sin_cambios": true'
limpiar

# Corregir contra "agarra directo" de OTRA persona (así no las ordena el bloqueo
# de la fila): los dos quieren las últimas 3 botellas del pedido L2.
psql_ -c "select t.lote('L2', 9, 8, 0)" -c "update vendedores set toma_directo = true where id = t.id('rev2')" >/dev/null
subir() {
  e="$(psql_ -c "select t.entrega('rev', jsonb_build_array(t.r('b250','L2',5)))")"
  items="$(psql_ -c "select jsonb_build_array(t.r('b250','L2',8, t.item('$e','b250','L2')))")"
  antes="$(psql_ -c "select t.antes('$e')")"
}
sin_sobregiro() {
  local quedan
  quedan="$(psql_ -c "select 8 - coalesce(sum(case tipo when 'egreso' then cantidad else -cantidad end), 0) from movimientos_stock where lote_id = t.id('L2') and entrega_id is not null")"
  [[ "$quedan" == 0 ]] || { echo "$1: en L2 quedaron $quedan botellas (esperado 0)"; fallas=$((fallas + 1)); }
}

subir
carrera "corregir y agarrar directo" "select t.corregir('$e', '$items', null, '$antes')" \
  "select t.venta('rev2','b250',3,'L2')" "DEPOSITO_INSUFICIENTE"
sin_sobregiro "corregir y agarrar directo"
limpiar

subir
carrera "agarrar directo y corregir" "select t.venta('rev2','b250',3,'L2')" \
  "select t.corregir('$e', '$items', null, '$antes')" "STOCK_LOTE_INSUFICIENTE"
sin_sobregiro "agarrar directo y corregir"
limpiar

# Dos ediciones de la misma venta directa (0097): los ítems y los movimientos
# tienen que quedar iguales, sin repetidos.
item() { echo "jsonb_build_array(jsonb_build_object('producto_id', t.id('b250'), 'cantidad', $1, 'lote_id', t.id('L1')))"; }
c="$(psql_ -c "select t.como('admin')" -c "select crear_comprobante(1000000, 'efectivo', null, t.hoy(), null, 'no_intentado', null, $(item 2))->>'comprobante_id'" | tail -1)"
editar() {
  echo "select t.como('$1'); select actualizar_comprobante('$c', 1000000, 'efectivo', null, t.hoy(), null, 'no_intentado', null, $(item "$2"))"
}
carrera "dos ediciones de una venta" "$(editar admin 3)" "$(editar admin2 4)" '"comprobante_id"'
quedo="$(psql_ -c "select (select string_agg(cantidad::text, ',') from comprobante_items where comprobante_id = '$c')
  || ' / ' || (select string_agg(cantidad::text, ',') from movimientos_stock where comprobante_id = '$c')")"
[[ "$quedo" == "4 / 4" ]] || { echo "dos ediciones: ítems / movimientos = $quedo (esperado 4 / 4)"; fallas=$((fallas + 1)); }

# Cerrar la feria entera mientras se toca una entrega suya: hay que esperar el
# cierre y rechazar por la feria cerrada.
feria_con_entrega() {
  psql_ -c "select t.feria('$1')" >/dev/null
  e="$(psql_ -c "select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)), 0, 'entrega', t.id('$1'))")"
  psql_ -c "select t.cerrar_parte('$1','rev','b250', 5)" >/dev/null
}
cerrar() { echo "select t.como('admin'); select public.feria_cerrar(t.id('$1'))"; }

feria_con_entrega F1
carrera "cerrar la feria y eliminar" "$(cerrar F1)" "select t.eliminar('$e')" "FERIA_CERRADA"

feria_con_entrega F2
items="$(psql_ -c "select jsonb_build_array(t.r('b250','L1',3, t.item('$e','b250','L1')))")"
antes="$(psql_ -c "select t.antes('$e')")"
carrera "cerrar la feria y corregir" "$(cerrar F2)" "select t.corregir('$e', '$items', null, '$antes')" "FERIA_CERRADA"

# ── 0098 y 0099 ─────────────────────────────────────────────────────────
# Entre las dos piden más de lo que hay en el pedido D (10 botellas), que es lo
# único que hay en el depósito. Contra las funciones viejas (HASTA=0097) la
# segunda no espera, o pasa, y el depósito queda en negativo.
psql_ -c "select t.lote('D', 7, 10, 0)" -c "insert into clientes (nombre) values ('Cliente Prueba')" >/dev/null

deposito_limpio() {
  psql_ -c "delete from cobros" -c "delete from comprobantes" -c "delete from ventas_revendedor" \
    -c "delete from movimientos_stock" -c "delete from entregas_revendedor" -c "select t.como('admin')" \
    -c "insert into movimientos_stock (producto_id, tipo, cantidad, vendedor_id, lote_id)
        values (t.id('b250'), 'ingreso', 10, t.id('admin'), t.id('D'))"
}

# Ni el depósito ni el pedido en negativo. El pedido se suma a mano:
# `v_stock_por_lote.quedan` nunca baja de 0.
sin_negativos() {
  local quedo
  quedo="$(psql_ -c "select (select stock from v_stock_actual where producto_id = t.id('b250'))
    || ' ' || (select li.cantidad - coalesce(sum(case when m.tipo = 'egreso' then m.cantidad
        when m.entrega_id is not null then -m.cantidad else 0 end), 0)
      from lote_items li left join movimientos_stock m on m.lote_id = li.lote_id and m.producto_id = li.producto_id
      where li.lote_id = t.id('D') and li.producto_id = t.id('b250') group by li.cantidad)")"
  [[ "$quedo" != *-* ]] || { echo "$1: depósito / pedido D = $quedo"; fallas=$((fallas + 1)); }
}

# $1: cantidad, $2: pedido (vacío = sin pedido)
items() { echo "jsonb_build_array(jsonb_build_object('producto_id', t.id('b250'), 'cantidad', $1, 'lote_id', t.id('${2-D}')))"; }
entregar() { echo "select t.entrega('$1', $(items "$2" "${3-D}"))"; }
vender() {
  echo "select t.como('admin'); select crear_comprobante(1000000, 'efectivo', null, t.hoy(), null, 'no_intentado', null, $(items "$1" "${2-D}"))"
}
# Antes de 0098 la salida manual no tenía `p_permitir_negativo`: que falle por
# el parámetro no dice nada, así que contra la función vieja se llama sin él.
control=""
[[ "$(psql_ -c "select pronargs from pg_proc where proname = 'registrar_egreso_manual'")" == 5 ]] && control=", null, false"
sacar() {
  echo "select t.como('admin'); select registrar_egreso_manual(t.id('b250'), 'rotura', jsonb_build_array(jsonb_build_object('cantidad', $1, 'lote_id', t.id('${2-D}')))$control)"
}
falta="STOCK_LOTE_INSUFICIENTE"

deposito_limpio
carrera "dos entregas" "$(entregar rev 6)" "$(entregar rev2 6)" "$falta"
sin_negativos "dos entregas"
deposito_limpio
carrera "dos entregas, al revés" "$(entregar rev2 6)" "$(entregar rev 6)" "$falta"
sin_negativos "dos entregas, al revés"
deposito_limpio
carrera "dos entregas sin pedido" "$(entregar rev 6 '')" "$(entregar rev2 6 '')" "STOCK_INSUFICIENTE"
sin_negativos "dos entregas sin pedido"

deposito_limpio
carrera "entrega y venta" "$(entregar rev 6)" "$(vender 6)" "$falta"
sin_negativos "entrega y venta"
deposito_limpio
carrera "venta y entrega" "$(vender 6)" "$(entregar rev 6)" "$falta"
sin_negativos "venta y entrega"
deposito_limpio
carrera "venta y entrega sin pedido" "$(vender 6 '')" "$(entregar rev 6 '')" "STOCK_INSUFICIENTE"
sin_negativos "venta y entrega sin pedido"

deposito_limpio
carrera "venta y salida manual" "$(vender 6)" "$(sacar 6)" "STOCK_"
sin_negativos "venta y salida manual"
deposito_limpio
carrera "salida manual y venta" "$(sacar 6)" "$(vender 6)" "$falta"
sin_negativos "salida manual y venta"
deposito_limpio
carrera "entrega y salida manual" "$(entregar rev 6)" "$(sacar 6)" "STOCK_"
sin_negativos "entrega y salida manual"
deposito_limpio
carrera "dos salidas manuales" "$(sacar 6)" "$(sacar 6)" "STOCK_"
sin_negativos "dos salidas manuales"

# Una venta de 2 que se sube a 8, contra una entrega de 5.
venta_de_dos() {
  deposito_limpio
  c="$(psql_ -c "$(vender 2)" | tail -1 | sed 's/.*"comprobante_id" : "\([^"]*\)".*/\1/')"
  subir_venta="select t.como('admin'); select actualizar_comprobante('$c', 1000000, 'efectivo', null, t.hoy(), null, 'no_intentado', null, $(items 8))"
}
venta_de_dos
carrera "editar la venta y entregar" "$subir_venta" "$(entregar rev 5)" "$falta"
sin_negativos "editar la venta y entregar"
venta_de_dos
carrera "entregar y editar la venta" "$(entregar rev 5)" "$subir_venta" "$falta"
sin_negativos "entregar y editar la venta"

# Una entrega de 2 que se corrige a 8, contra una entrega de 5 a otra persona.
entrega_de_dos() {
  deposito_limpio
  e="$(psql_ -c "$(entregar rev 2)" | tail -1)"
  items8="$(psql_ -c "select jsonb_build_array(t.r('b250','D',8, t.item('$e','b250','D')))")"
  antes="$(psql_ -c "select t.antes('$e')")"
  corregir="select t.corregir('$e', '$items8', null, '$antes')"
}
entrega_de_dos
carrera "corregir y entregar a otra" "$corregir" "$(entregar rev2 5)" "$falta"
sin_negativos "corregir y entregar a otra"
entrega_de_dos
carrera "entregar a otra y corregir" "$(entregar rev2 5)" "$corregir" "$falta"
sin_negativos "entregar a otra y corregir"

# ── Cobros: nunca más que el monto de la venta ──────────────────────────
# Venta de 1000 sin cobrar.
venta_sin_cobrar() {
  deposito_limpio
  c="$(psql_ -c "select t.como('admin')" -c "select crear_comprobante(1000, 'efectivo', null, t.hoy(), null, 'no_intentado', null, $(items 1), false, (select id from clientes), 0)->>'comprobante_id'" | tail -1)"
}
# $1: monto, $2: cobrado ahora
editar_cobrado() {
  echo "select t.como('admin'); select actualizar_comprobante('$c', $1, 'efectivo', null, t.hoy(), null, 'no_intentado', null, $(items 1), false, (select id from clientes), $2)"
}
cobrar() { echo "select t.como('admin'); select registrar_cobro('$c', $1, 'efectivo', t.hoy())"; }
sin_exceso() {
  local quedo
  quedo="$(psql_ -c "select cobrado_total_centavos <= monto_centavos from v_saldo_comprobante where comprobante_id = '$c'")"
  [[ "$quedo" == t ]] || { echo "$1: quedó cobrado de más"; fallas=$((fallas + 1)); }
}

venta_sin_cobrar
carrera "editar y cobrar" "$(editar_cobrado 1000 1000)" "$(cobrar 1000)" "COBRO_EXCEDE_DEUDA"
sin_exceso "editar y cobrar"
venta_sin_cobrar
carrera "cobrar y editar" "$(cobrar 1000)" "$(editar_cobrado 1000 1000)" "COBRADO_INVALIDO"
sin_exceso "cobrar y editar"
venta_sin_cobrar
carrera "dos cobros" "$(cobrar 600)" "$(cobrar 700)" "COBRO_EXCEDE_DEUDA"
sin_exceso "dos cobros"
venta_sin_cobrar
carrera "dos cobros, al revés" "$(cobrar 700)" "$(cobrar 600)" "COBRO_EXCEDE_DEUDA"
sin_exceso "dos cobros, al revés"
# No regresión: ya daba bien antes, porque el cobro nuevo bloquea la venta por
# la clave foránea de `cobros`.
venta_sin_cobrar
carrera "cobrar y bajar el monto" "$(cobrar 600)" "$(editar_cobrado 500 0)" "MONTO_MENOR_A_COBRADO"
sin_exceso "cobrar y bajar el monto"
# El otro orden: baja el monto y el cobro ya no entra.
venta_sin_cobrar
carrera "bajar el monto y cobrar" "$(editar_cobrado 500 0)" "$(cobrar 600)" "COBRO_EXCEDE_DEUDA"
sin_exceso "bajar el monto y cobrar"


# ── 0100: reabrir la parte de una feria contra una entrega a otra persona ─
# Depósito de un solo pedido con 10: 'rev' lleva 5 a la feria y el cierre
# devuelve 4, así que quedan 9. Reabrir saca 4 y la otra entrega pide 7.
# $1: nombre del pedido y de la feria.
feria_cerrada() {
  deposito_limpio
  psql_ -c "delete from movimientos_stock" -c "select t.lote('E$1', 3, 10, 0)" -c "select t.feria('G$1')" \
    -c "select t.entrega('rev', jsonb_build_array(t.r('b250','E$1',5)), 1, 'entrega', t.id('G$1'))" \
    -c "select t.cerrar_parte('G$1','rev','b250', 4)" >/dev/null
}
reabrir() { echo "select t.como('admin'); select public.feria_reabrir_participacion(t.id('G$1'), t.id('rev'))"; }
# $1: nombre de la carrera, $2: pedido
sin_negativos_feria() {
  local quedo
  quedo="$(psql_ -c "select (select stock from v_stock_actual where producto_id = t.id('b250'))
    || ' ' || (select sum(case tipo when 'ingreso' then cantidad else -cantidad end)
      from movimientos_stock where lote_id = t.id('E$2') and producto_id = t.id('b250'))")"
  [[ "$quedo" != *-* ]] || { echo "$1: depósito / pedido = $quedo"; fallas=$((fallas + 1)); }
}

feria_cerrada 1
carrera "entregar y reabrir la feria" "$(entregar rev2 7 E1)" "$(reabrir 1)" "DEPOSITO_SIN_BOTELLAS"
sin_negativos_feria "entregar y reabrir la feria" 1
feria_cerrada 2
carrera "reabrir la feria y entregar" "$(reabrir 2)" "$(entregar rev2 7 E2)" "$falta"
sin_negativos_feria "reabrir la feria y entregar" 2

exit $((fallas > 0))
