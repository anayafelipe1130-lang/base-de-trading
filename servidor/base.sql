-- Base de trading: perfiles, órdenes copiadas y límite de preguntas. Se puede ejecutar más de una vez.
create table if not exists public.perfiles(
 id uuid primary key references auth.users(id) on delete cascade,
 nombre text not null check(char_length(nombre) between 1 and 40),
 creado timestamptz not null default now());
create table if not exists public.ordenes(
 usuario uuid not null default auth.uid() references auth.users(id) on delete cascade,
 k text not null check(char_length(k)<=120),
 copiada timestamptz not null,
 estado text not null check(estado in('pendiente','abierta','sl','tp1','tp2','tp3','cancelada','caducada')),
 a_mano boolean not null default false,
 entrada_real numeric check(entrada_real>0),
 datos jsonb not null check(octet_length(datos::text)<3000),
 cambiada timestamptz not null default now(),
 primary key(usuario,k));
create table if not exists public.uso_chat(
 usuario uuid not null references auth.users(id) on delete cascade,
 dia date not null, n int not null default 0, primary key(usuario,dia));

alter table public.perfiles enable row level security;
alter table public.ordenes enable row level security;
alter table public.uso_chat enable row level security;

drop policy if exists "perfil propio" on public.perfiles;
create policy "perfil propio" on public.perfiles for all to authenticated
 using((select auth.uid())=id) with check((select auth.uid())=id);
drop policy if exists "ordenes propias" on public.ordenes;
create policy "ordenes propias" on public.ordenes for all to authenticated
 using((select auth.uid())=usuario) with check((select auth.uid())=usuario);
-- uso_chat no tiene política: solo la función del servidor puede tocarla

revoke all on public.perfiles,public.ordenes,public.uso_chat from anon,authenticated;
grant select,insert,update,delete on public.perfiles,public.ordenes to authenticated;
grant all on public.perfiles,public.ordenes,public.uso_chat to service_role;

-- Tope de 500 órdenes por persona
create or replace function public.tope_ordenes() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (select count(*) from public.ordenes where usuario=new.usuario)>=500
  and not exists(select 1 from public.ordenes where usuario=new.usuario and k=new.k) then
  raise exception 'Máximo de 500 órdenes guardadas'; end if;
 return new; end $$;
drop trigger if exists tope_ordenes on public.ordenes;
create trigger tope_ordenes before insert on public.ordenes for each row execute function public.tope_ordenes();

-- Descuenta una pregunta: 'ok', 'persona' (tope de la persona) o 'todos' (tope de la página)
create or replace function public.gasta_pregunta(quien uuid,tope int,tope_todos int) returns text
language plpgsql security definer set search_path='' as $$
declare hoy date:=(now() at time zone 'America/Panama')::date; mias int;
begin
 perform pg_advisory_xact_lock(823741);
 if (select coalesce(sum(n),0) from public.uso_chat where dia=hoy)>=tope_todos then return 'todos'; end if;
 insert into public.uso_chat as u(usuario,dia,n) values(quien,hoy,1)
  on conflict(usuario,dia) do update set n=u.n+1 where u.n<tope returning n into mias;
 if mias is null then return 'persona'; end if;
 return 'ok'; end $$;

-- Resumen sin personas, para comparar lo previsto con lo que pasó
create or replace function public.resumen_ordenes() returns table(orden text,copias bigint,entrada_media numeric,estados jsonb)
language sql stable security definer set search_path='' as $$
 select k,sum(c)::bigint,round(sum(e)/nullif(sum(ce),0),6),jsonb_object_agg(estado,c)
 from(select k,estado,count(*)c,sum(entrada_real)e,count(entrada_real)ce from public.ordenes
  where copiada>now()-interval '30 days' group by k,estado)x group by k order by k desc limit 200 $$;

revoke all on function public.tope_ordenes(),public.gasta_pregunta(uuid,int,int),public.resumen_ordenes() from public,anon,authenticated;
grant execute on function public.gasta_pregunta(uuid,int,int),public.resumen_ordenes() to service_role;
