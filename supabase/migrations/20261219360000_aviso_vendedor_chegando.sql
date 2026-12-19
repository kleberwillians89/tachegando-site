-- Aviso "o vendedor está chegando": o cliente recebe um push quando o vendedor que ele chamou chega a ~300 m do ponto do chamado.
-- O ponto do chamado (só latitude e longitude, ligado à conversa) fica guardado por no máximo 3 horas e é apagado:
--   • na hora em que o aviso sai; • quando o chamado é dado como recebido; • ao vencer (3 h). Nunca há histórico de posição.
-- Aplicada em 19/12/2026 com o ok do dono.

create table if not exists private.tc_web_call_point (
  conversation_id uuid primary key,
  consumer_id uuid not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '3 hours'
);
alter table private.tc_web_call_point enable row level security;
revoke all on private.tc_web_call_point from public, anon, authenticated;

-- 1) O app passa a mandar latitude/longitude ao chamar; o servidor guarda o ponto. Resto de tc_web_pilot fica igual.
do $$
declare def text;
begin
  def := pg_get_functiondef('public.tc_web_pilot(text,jsonb)'::regprocedure);
  if def not like '%tc_web_call_point%' then
    def := replace(def,
      $a$    on conflict(id) do nothing;
    return jsonb_build_object('id',conversation.id);$a$,
      $b$    on conflict(id) do nothing;
    if p_data->>'latitude' is not null and p_data->>'longitude' is not null
       and (p_data->>'latitude')::double precision between -90 and 90 and (p_data->>'longitude')::double precision between -180 and 180 then
      insert into private.tc_web_call_point(conversation_id,consumer_id,latitude,longitude)
        values(conversation.id,actor,(p_data->>'latitude')::double precision,(p_data->>'longitude')::double precision)
        on conflict(conversation_id) do update set latitude=excluded.latitude,longitude=excluded.longitude,
          created_at=now(),expires_at=now()+interval '3 hours';
    end if;
    return jsonb_build_object('id',conversation.id);$b$);
    if def not like '%tc_web_call_point%' then raise exception 'ponto de troca não encontrado em tc_web_pilot'; end if;
    execute def;
  end if;
end $$;

-- 2) A cada 2 minutos: vendedor ao vivo (posição vista há menos de 60 s) a ≤ 300 m do ponto → avisa e apaga o ponto.
create or replace function private.tc_web_push_chegando() returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  -- limpeza: vencidos e chamados já recebidos
  delete from private.tc_web_call_point where expires_at < now();
  delete from private.tc_web_call_point p using private.tc_journey_requests q
    where q.conversation_id = p.conversation_id and q.received_at is not null and q.received_at >= p.created_at;

  for r in
    select p.conversation_id, p.consumer_id, v.name vendedor
    from private.tc_web_call_point p
    join private.tc_web_conversations c on c.id = p.conversation_id
    join public.vendors v on v.id = c.vendor_id
    join public.app_vendor_map_sessions s on s.vendor_id = c.vendor_id and s.seen_at > now() - interval '60 seconds'
    where 12742000 * asin(sqrt(least(1.0, power(sin(radians(s.latitude - p.latitude) / 2), 2)
          + cos(radians(p.latitude)) * cos(radians(s.latitude)) * power(sin(radians(s.longitude - p.longitude) / 2), 2)))) <= 300
  loop
    delete from private.tc_web_call_point where conversation_id = r.conversation_id;
    perform private.tc_web_notify(r.consumer_id, 'route', coalesce(r.vendedor, 'O vendedor') || ' está chegando',
      'Fique de olho: ele está a poucos metros de você.', 'mapa', r.conversation_id);
  end loop;
end $$;
revoke all on function private.tc_web_push_chegando() from public, anon, authenticated;

select cron.schedule('tc-push-chegando', '*/2 * * * *', 'select private.tc_web_push_chegando()');
