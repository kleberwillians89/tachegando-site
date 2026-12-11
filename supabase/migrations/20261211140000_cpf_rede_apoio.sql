create table if not exists private.tc_web_apoio_responsavel (
  user_id uuid primary key references private.tc_web_apoio(user_id) on delete cascade,
  cpf text not null check (cpf ~ '^[0-9]{11}$')
);

alter table private.tc_web_apoio_responsavel enable row level security;
revoke all on private.tc_web_apoio_responsavel from public, anon, authenticated;

create or replace function public.app_support_registration(p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.confirmed_actor();
  cpf_value text := p_data->>'responsible_cpf';
  result jsonb;
  n integer;
  i integer;
  total integer;
  rest integer;
begin
  if cpf_value is null or cpf_value !~ '^[0-9]{11}$' or cpf_value ~ '^([0-9])\1+$' then
    raise exception 'CPF do responsável inválido.' using errcode = '22023';
  end if;

  for n in 9..10 loop
    total := 0;
    for i in 1..n loop
      total := total + substr(cpf_value, i, 1)::integer * (n + 2 - i);
    end loop;
    rest := total % 11;
    if substr(cpf_value, n + 1, 1)::integer <> (case when rest < 2 then 0 else 11 - rest end) then
      raise exception 'CPF do responsável inválido.' using errcode = '22023';
    end if;
  end loop;

  result := public.app_onboarding('support', p_data - 'responsible_cpf');
  insert into private.tc_web_apoio_responsavel(user_id, cpf) values (actor, cpf_value)
    on conflict (user_id) do nothing;
  return result;
end $$;

revoke all on function public.app_support_registration(jsonb) from public, anon, authenticated;
grant execute on function public.app_support_registration(jsonb) to authenticated;
