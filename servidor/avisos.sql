-- Avisos: aparatos que los reciben, avisos ya mandados y la tarea de cada 5 minutos. Se puede ejecutar más de una vez.
create extension if not exists pg_cron;
create extension if not exists pg_net;

alter table public.ordenes drop constraint if exists ordenes_estado_check;
alter table public.ordenes add constraint ordenes_estado_check
 check(estado in('pendiente','abierta','sl','tp1','tp2','tp3','cancelada','caducada','cerrada'));

create table if not exists public.aparatos(
 endpoint text primary key check(char_length(endpoint)<1000 and endpoint ~
  '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/'),
 usuario uuid not null default auth.uid() references auth.users(id) on delete cascade,
 p256dh text not null check(char_length(p256dh)<200), auth text not null check(char_length(auth)<100),
 nuevas boolean not null default true, mercado boolean not null default true, mias boolean not null default true,
 creado timestamptz not null default now());
create index if not exists aparatos_usuario on public.aparatos(usuario);
create table if not exists public.avisados(
 usuario uuid not null references auth.users(id) on delete cascade, k text not null, tipo text not null,
 t timestamptz not null default now(), primary key(usuario,k,tipo));
create table if not exists public.servidor(k text primary key, v jsonb not null);

alter table public.aparatos enable row level security;
alter table public.avisados enable row level security;
alter table public.servidor enable row level security;
drop policy if exists "aparatos propios" on public.aparatos;
create policy "aparatos propios" on public.aparatos for all to authenticated
 using((select auth.uid())=usuario) with check((select auth.uid())=usuario);
revoke all on public.aparatos,public.avisados,public.servidor from anon,authenticated;
grant select,insert,update,delete on public.aparatos to authenticated;
grant all on public.aparatos,public.avisados,public.servidor to service_role;

create or replace function public.tope_aparatos() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (select count(*) from public.aparatos where usuario=new.usuario and endpoint<>new.endpoint)>=8 then
  raise exception 'Máximo de 8 aparatos'; end if;
 return new; end $$;
revoke all on function public.tope_aparatos() from public,anon,authenticated;
drop trigger if exists tope_aparatos on public.aparatos;
create trigger tope_aparatos before insert on public.aparatos for each row execute function public.tope_aparatos();

-- Clave al azar que solo conocen la base y la función: nadie más puede lanzar la revisión
insert into public.servidor values('secreto',to_jsonb(gen_random_uuid()::text||gen_random_uuid()::text)) on conflict do nothing;

select cron.schedule('avisos-base-de-trading','*/5 * * * *',$$
 select net.http_post(url:='https://jzddyqlntoehhitushvm.supabase.co/functions/v1/claude/ronda',
  headers:=jsonb_build_object('content-type','application/json','x-ronda',(select v#>>'{}' from public.servidor where k='secreto')),
  body:='{}'::jsonb,timeout_milliseconds:=50000) $$);
