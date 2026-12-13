-- Contar zero num item nunca contado grava a contagem (quantidade 0): o item sai de "Não contado"
-- e passa a dar alerta de acabando. Os outros movimentos continuam sem quantidade zero.
alter table public.estoque_movimentos drop constraint if exists estoque_movimentos_quantidade_check,
  add constraint estoque_movimentos_quantidade_check check (quantidade <> 0 or origem = 'contagem');
