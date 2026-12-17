create table public.auth_email_rate_limits (scope text not null, subject_hash text not null, window_start timestamptz not null, attempts integer not null default 1, primary key(scope,subject_hash,window_start));
alter table public.auth_email_rate_limits enable row level security;
revoke all on public.auth_email_rate_limits from public,anon,authenticated;
grant select,insert,update,delete on public.auth_email_rate_limits to service_role;
create function public.consume_auth_email_limit(p_scope text,p_subject_hash text) returns boolean language plpgsql security invoker set search_path = '' as $$
declare n integer;
begin
if p_scope not in ('confirmation','recovery','signup') or p_subject_hash !~ '^[a-f0-9]{64}$' then return false; end if;
insert into public.auth_email_rate_limits(scope,subject_hash,window_start) values(p_scope,p_subject_hash,date_trunc('hour',now())) on conflict(scope,subject_hash,window_start) do update set attempts=public.auth_email_rate_limits.attempts+1 returning attempts into n;
return n <= 3;
end; $$;
revoke all on function public.consume_auth_email_limit(text,text) from public,anon,authenticated;
grant execute on function public.consume_auth_email_limit(text,text) to service_role;
