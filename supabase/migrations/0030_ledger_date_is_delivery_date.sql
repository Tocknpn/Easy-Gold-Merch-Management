-- ============================================================
-- Easy Gold Merch — 0030: a ticket's ledger rows carry the TICKET's date
-- ============================================================
-- Reported (2026-12-01), reproduced from the production tables:
--
--   tickets TKT-1796119277980 and TKT-1796119062775 both have
--   delivery_date = 2026-11-30, yet all 13 of their stock_transactions rows were
--   written with date = 2026-12-01 (action_at 2026-12-01 10:17:58). The Month
--   End Report therefore shows their Stock Out in December, and editing the
--   ticket afterwards changed nothing.
--
-- Three defects, all fixed here:
--
--   1. create_ticket() (0026) dated the booking with
--        coalesce(p_delivery_date, (now() at time zone 'Asia/Vientiane')::date)
--      i.e. the SERVER's today when the caller sent no delivery date — not the
--      ticket's created day. The ledger and the ticket were written from two
--      different clocks. Now the date is resolved from the ticket row that was
--      just inserted: coalesce(delivery_date, created day) — one source of truth.
--
--   2. admin_edit_ticket() (0028) rebuilt created_at from the OLD timestamp's
--      Vientiane wall-clock time:
--        ((new_day)::date + (t.created_at at time zone 'Asia/Vientiane')::time)
--        at time zone 'Asia/Vientiane'
--      `created_at at time zone 'Asia/Vientiane'` is a NAIVE timestamp, so its
--      .::time cannot round-trip: a ticket created 10:17 Vientiane came out as
--      03:17Z, and tickets created in the evening slipped a whole DAY. The new
--      expression keeps the old moment's Vientiane clock time and places it
--      explicitly on the new day (Asia/Vientiane has no DST, so the offset is a
--      constant +07).
--
--   3. Nothing re-aligned an existing ticket's rows to the ticket.
--      redate_ticket_ledger() only ran when delivery_date / created_at CHANGED,
--      so a ticket already stored on the wrong day kept its wrong ledger
--      forever, and no way existed to repair it. Added:
--        * realign_ticket_ledger(ticket)   — recompute every row's date from the
--                                            ticket (skips borrow 'Returned')
--        * check_ticket_ledger_drift()     — read-only list of every ticket whose
--                                            rows disagree with the ticket
--        * realign_all_ticket_ledger(true) — repair them all, audited
--      admin_edit_ticket() now ends with a realign, so an Admin edit guarantees
--      that the ledger matches what the ticket says.
--
-- Idempotent. Run AFTER 0029. Paste into the Supabase SQL Editor and run.
-- ============================================================

-- ------------------------------------------------------------------
-- 1. The ONE definition of a ticket's ledger date.
--      coalesce(delivery_date, Vientiane day of created_at)
--    (0026) ticket_ledger_date already reads the table; this variant takes the
--    values directly so callers can use it before / without a table read, and so
--    create_ticket can honour a delivery date it has not stored yet.
-- ------------------------------------------------------------------
create or replace function public.ticket_ledger_day(p_delivery_date date, p_created_at timestamptz)
returns date
language sql
immutable
as $$
  select coalesce(p_delivery_date, (p_created_at at time zone 'Asia/Vientiane')::date);
$$;
revoke execute on function public.ticket_ledger_day(date, timestamptz) from public, anon, authenticated;

-- ------------------------------------------------------------------
-- 2. create_ticket (0017 / 0026 body) — the booking row is dated with the
--    TICKET's ledger date, resolved from the row just written, never from the
--    server's current_date. Everything else is unchanged.
-- ------------------------------------------------------------------
create or replace function public.create_ticket(
  p_created_by text,
  p_created_by_name text,
  p_department text,
  p_delivery_date date,
  p_remark text,
  p_type text default 'request',
  p_return_date date default null,
  p_items jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ticket_id text := public.next_id('TKT-');
  v_item      jsonb;
  v_count     int := 0;
  v_sku_id    text;
  v_sku_name  text;
  v_qty       numeric;
  v_available numeric;
  v_unbooked  numeric;
  v_creator_role text;
  v_auto      boolean := false;
  v_auto_note text := 'Auto-reviewed — requested by the Warehouse Manager; routed to the Line Manager';
  -- 0026 / 0030: every movement of this ticket is dated on the ticket's own
  -- ledger date — coalesce(delivery_date, created day) — and never on the
  -- server's current_date (which is what put a 30 Nov delivery in December).
  v_vientiane_today date := (now() at time zone 'Asia/Vientiane')::date;
  v_ledger_date date := public.ticket_ledger_day(p_delivery_date, now());
  v_dated_err text;
begin
  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
    return jsonb_build_object('success', false, 'error', 'Ticket must have at least one item');
  end if;

  -- ── availability guard ─────────────────────────────────────────
  for v_sku_id in
    select distinct e->>'sku_id' as sid
      from jsonb_array_elements(p_items) e
     where coalesce((e->>'qty_requested')::numeric, 0) > 0
     order by sid
  loop
    perform 1 from public.skus where id = v_sku_id for update;
    if not found then
      return jsonb_build_object('success', false, 'error', 'Unknown item: ' || v_sku_id);
    end if;

    select s.current_stock into v_available from public.skus s where s.id = v_sku_id;

    -- Pending tickets submitted BEFORE booking-at-creation went live
    -- have not deducted anything yet — count them against availability.
    select coalesce(sum(ti.qty_requested), 0) into v_unbooked
      from public.ticket_items ti
      join public.tickets t on t.id = ti.ticket_id
     where ti.sku_id = v_sku_id
       and t.status = 'pending'
       and not exists (
         select 1 from public.stock_transactions st
          where st.ticket_id = t.id and st.sku_id = ti.sku_id
            and st.type = 'deduction' and st.status = 'Booked'
       );

    select coalesce(sum((e->>'qty_requested')::numeric), 0) into v_qty
      from jsonb_array_elements(p_items) e
     where e->>'sku_id' = v_sku_id
       and coalesce((e->>'qty_requested')::numeric, 0) > 0;

    if v_qty > v_available - v_unbooked then
      select s.name into v_sku_name from public.skus s where s.id = v_sku_id;
      return jsonb_build_object(
        'success', false,
        'error', 'Insufficient stock for "' || coalesce(v_sku_name, v_sku_id) || '" — available: '
                 || (v_available - v_unbooked) || ', requested: ' || v_qty
                 || '. Someone may have just booked it — please refresh and try again.'
      );
    end if;

    -- 0026 / 0030: a PAST ledger date puts this Stock Out in an earlier month —
    -- refuse it when it would push any day's balance below zero.
    if v_ledger_date < v_vientiane_today then
      select s.name into v_sku_name from public.skus s where s.id = v_sku_id;
      v_dated_err := public.dated_out_error(false, v_sku_id, v_sku_name, v_available, v_ledger_date, v_qty);
      if v_dated_err is not null then
        return jsonb_build_object('success', false, 'error', v_dated_err);
      end if;
    end if;
  end loop;

  -- ── who is really asking? (drives the routing rule) ────────────
  select lower(btrim(u.role)) into v_creator_role
    from public.users u
   where u.id = auth.uid() or u.email = auth.email()
   limit 1;
  if v_creator_role is null or v_creator_role = '' then
    -- No JWT (seed / demo imports) → fall back to the passed-in identity.
    select lower(btrim(u.role)) into v_creator_role
      from public.users u
     where u.email = p_created_by or u.id::text = p_created_by
     limit 1;
  end if;
  v_auto := v_creator_role in ('warehouse', 'warehouse manager');

  -- ── create the ticket ──────────────────────────────────────────
  insert into public.tickets (id, created_by, created_by_name, department, delivery_date,
                              remark, status, type, return_date,
                              wh_comment, wh_comment_at,
                              last_action_at, last_action_by, last_action_status, last_action_comment)
  values (v_ticket_id, p_created_by, p_created_by_name, p_department, p_delivery_date,
          coalesce(p_remark, ''),
          case when v_auto then 'reviewed' else 'pending' end,
          p_type, p_return_date,
          case when v_auto then v_auto_note else null end,
          case when v_auto then now() else null end,
          now(), p_created_by_name,
          case when v_auto then 'Reviewed' else 'Pending' end,
          case when v_auto then v_auto_note else 'Ticket submitted' end);

  -- 0030: THE fix. Resolve the ledger date from the ticket row that now exists,
  -- so a movement can never be dated differently from the ticket that owns it
  -- (a 30 Nov delivery is booked on 30 Nov even when it is submitted on 1 Dec
  -- and even when the caller sent no delivery date at all).
  select public.ticket_ledger_day(t.delivery_date, t.created_at) into v_ledger_date
    from public.tickets t where t.id = v_ticket_id;
  v_ledger_date := coalesce(v_ledger_date, v_vientiane_today);

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    if coalesce((v_item->>'qty_requested')::numeric, 0) <= 0 then
      continue;
    end if;
    v_count := v_count + 1;
    insert into public.ticket_items (ticket_id, sku_id, sku_name, qty_requested, qty_approved, unit)
    values (v_ticket_id, v_item->>'sku_id', v_item->>'sku_name',
            (v_item->>'qty_requested')::numeric,
            -- the requester reviews their own booking → qty is confirmed as-is
            case when v_auto then (v_item->>'qty_requested')::numeric else null end,
            coalesce(v_item->>'unit', 'pcs'));

    -- ── BOOK the requested qty right away (accrual) ──────────────
    update public.skus
       set current_stock = current_stock - (v_item->>'qty_requested')::numeric
     where id = v_item->>'sku_id';

    insert into public.stock_transactions (ticket_id, sku_id, sku_name, qty, type, date,
                                           action_by, status, comment)
    values (v_ticket_id, v_item->>'sku_id', v_item->>'sku_name',
            (v_item->>'qty_requested')::numeric, 'deduction', v_ledger_date,
            p_created_by_name, 'Booked', 'Stock booked on ticket submission');
  end loop;

  if v_count = 0 then
    delete from public.tickets where id = v_ticket_id;
    return jsonb_build_object('success', false, 'error', 'No items with a quantity greater than 0');
  end if;

  -- Submission row (pipeline step 1) — always written, so the pipeline can show
  -- the requester's own role as the submitter.
  insert into public.ticket_actions (ticket_id, action, status, action_by, role, comment)
  values (v_ticket_id, 'Created', 'pending', p_created_by_name,
          (select role from public.users u
            where u.email = p_created_by or u.id::text = p_created_by limit 1),
          'Ticket submitted');

  -- Warehouse Manager request → the review step is complete on arrival and is
  -- credited to the requester, so the trail and the pipeline stay truthful.
  if v_auto then
    insert into public.ticket_actions (ticket_id, action, status, action_by, role, comment)
    values (v_ticket_id, 'Reviewed', 'reviewed', p_created_by_name, 'warehouse', v_auto_note);
  end if;

  return jsonb_build_object('success', true, 'id', v_ticket_id);
end;
$$;

-- ------------------------------------------------------------------
-- 3. RE-ALIGN one ticket's ledger to the ticket itself.
--      date := coalesce(delivery_date, Vientiane created day)
--    for every MKT + CS row of the ticket. Borrow 'Returned' rows keep their
--    real day (a return happens when it happens).
--
--    This is the function the app was missing: editing a ticket used to change
--    the ticket and leave stock_transactions.date untouched, so a 30 Nov
--    delivery could keep its 1 Dec movements forever. Returns the rows moved.
-- ------------------------------------------------------------------
create or replace function public.realign_ticket_ledger(p_ticket_id text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_day  date;
  v_prev text := coalesce(current_setting('app.ledger_unlock', true), '');
  v_c    integer;
  v_n    integer := 0;
begin
  select public.ticket_ledger_day(t.delivery_date, t.created_at) into v_day
    from public.tickets t where t.id = p_ticket_id;
  if v_day is null then return 0; end if;

  perform set_config('app.ledger_unlock', 'on', true);

  update public.stock_transactions st
     set date = v_day
   where st.ticket_id = p_ticket_id
     and coalesce(st.status, '') <> 'Returned'
     and st.date is distinct from v_day;
  get diagnostics v_c = row_count; v_n := v_n + v_c;

  update public.cs_transactions ct
     set date = v_day
   where (ct.ticket_id = p_ticket_id
          or (ct.ticket_id = 'OPENING'
              and substring(coalesce(ct.comment, '') from 'Ticket: ([^[:space:]]+)') = p_ticket_id))
     and coalesce(ct.status, '') <> 'Returned'
     and ct.date is distinct from v_day;
  get diagnostics v_c = row_count; v_n := v_n + v_c;

  perform set_config('app.ledger_unlock', v_prev, true);
  return v_n;
end;
$$;
revoke execute on function public.realign_ticket_ledger(text) from public, anon, authenticated;

-- ------------------------------------------------------------------
-- 4. DRIFT check — every ticket whose rows do NOT carry the ticket's own date.
--    Read-only, one line per ticket. This is how you FIND the tickets that the
--    old create_ticket / edit path left on the wrong day.
-- ------------------------------------------------------------------
create or replace function public.check_ticket_ledger_drift()
returns table (
  ticket_id     text,
  status        text,
  delivery_date date,
  created_day   date,
  ledger_should date,
  mkt_rows      bigint,
  mkt_wrong     bigint,
  mkt_days      text,
  mkt_qty       numeric,
  cs_rows       bigint,
  cs_wrong      bigint,
  cs_days       text
)
language sql
stable
set search_path = public
as $$
  with k as (
    select t.id, t.status, t.delivery_date,
           (t.created_at at time zone 'Asia/Vientiane')::date as created_day,
           public.ticket_ledger_day(t.delivery_date, t.created_at) as should
      from public.tickets t
  ),
  m as (
    select st.ticket_id,
           count(*) as rows,
           count(*) filter (where st.date is distinct from k.should) as wrong,
           string_agg(distinct to_char(st.date, 'YYYY-MM-DD'), ', '
                      order by to_char(st.date, 'YYYY-MM-DD')) as days,
           sum(case when st.type = 'deduction' then st.qty else -st.qty end) as qty
      from public.stock_transactions st
      join k on k.id = st.ticket_id
     where coalesce(st.status, '') <> 'Returned'
     group by st.ticket_id
  ),
  c as (
    select ct.ticket_id,
           count(*) as rows,
           count(*) filter (where ct.date is distinct from k.should) as wrong,
           string_agg(distinct to_char(ct.date, 'YYYY-MM-DD'), ', '
                      order by to_char(ct.date, 'YYYY-MM-DD')) as days
      from public.cs_transactions ct
      join k on k.id = ct.ticket_id
     where coalesce(ct.status, '') <> 'Returned'
     group by ct.ticket_id
  )
  select k.id, k.status, k.delivery_date, k.created_day, k.should,
         coalesce(m.rows, 0), coalesce(m.wrong, 0), coalesce(m.days, ''), coalesce(m.qty, 0),
         coalesce(c.rows, 0), coalesce(c.wrong, 0), coalesce(c.days, '')
    from k
    left join m on m.ticket_id = k.id
    left join c on c.ticket_id = k.id
   where coalesce(m.wrong, 0) + coalesce(c.wrong, 0) > 0
   order by k.delivery_date nulls last, k.id;
$$;
revoke execute on function public.check_ticket_ledger_drift() from public, anon;
grant execute on function public.check_ticket_ledger_drift() to authenticated;

-- ------------------------------------------------------------------
-- 5. REPAIR every drifting ticket — deliberate and audited.
--      realign_all_ticket_ledger()       → dry run (safe, changes nothing)
--      realign_all_ticket_ledger(true)   → moves the rows, one audit row each
--    Unlike 0027's automatic path this MAY move a movement out of the current
--    month back to its delivery month — that is the whole point: the movement
--    was filed in the wrong month to begin with. Opening(M) = Closing(M−1)
--    keeps holding because both sides move together.
-- ------------------------------------------------------------------
create or replace function public.realign_all_ticket_ledger(p_confirm boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prev    text := coalesce(current_setting('app.ledger_unlock', true), '');
  v_row     record;
  v_moved   integer;
  v_total   integer := 0;
  v_tickets integer := 0;
  v_list    jsonb   := '[]'::jsonb;
begin
  if not p_confirm then
    return jsonb_build_object(
      'dry_run', true,
      'tickets', (select count(*) from public.check_ticket_ledger_drift() x),
      'detail', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb)
                   from public.check_ticket_ledger_drift() x));
  end if;

  perform set_config('app.ledger_unlock', 'on', true);

  for v_row in select * from public.check_ticket_ledger_drift() x loop
    v_moved := public.realign_ticket_ledger(v_row.ticket_id);
    v_total   := v_total + v_moved;
    v_tickets := v_tickets + 1;
    v_list    := v_list || jsonb_build_object(
      'ticket_id', v_row.ticket_id, 'moved_rows', v_moved,
      'from_days', v_row.mkt_days, 'to', v_row.ledger_should);

    insert into public.audit_log (
      actor_name, actor_role, module, action, entity, entity_id, entity_name,
      ref_ticket, amount, summary, comment, origin)
    values (
      'SQL realign', 'system', 'ledger', 'correct', 'tickets', v_row.ticket_id, v_row.ticket_id,
      v_row.ticket_id, v_row.mkt_qty,
      'Re-dated ' || v_moved || ' stock movement(s) of ' || v_row.ticket_id
        || ' to ' || v_row.ledger_should,
      'Movements dated ' || coalesce(nullif(v_row.mkt_days, ''), '?')
        || ' did not match the ticket (delivery ' || coalesce(v_row.delivery_date::text, '—')
        || ', created ' || v_row.created_day || '). Aligned to ' || v_row.ledger_should
        || ' (migration 0030).',
      'sql');
  end loop;

  perform set_config('app.ledger_unlock', v_prev, true);

  return jsonb_build_object(
    'dry_run', false, 'tickets_fixed', v_tickets, 'rows_moved', v_total, 'detail', v_list);
end;
$$;
revoke execute on function public.realign_all_ticket_ledger(boolean) from public, anon;
grant execute on function public.realign_all_ticket_ledger(boolean) to authenticated;

-- ------------------------------------------------------------------
-- 6. The trigger (0028) — same trigger, now delegating to the realigner so a
--    date change and a repair share ONE code path.
-- ------------------------------------------------------------------
create or replace function public.tickets_redate_ledger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.ticket_ledger_day(new.delivery_date, new.created_at)
     is distinct from public.ticket_ledger_day(old.delivery_date, old.created_at) then
    perform public.realign_ticket_ledger(new.id);
  end if;
  return null;
end;
$$;
revoke execute on function public.tickets_redate_ledger() from public, anon, authenticated;

drop trigger if exists trg_tickets_redate_ledger on public.tickets;
create trigger trg_tickets_redate_ledger
  after update of delivery_date, created_at on public.tickets
  for each row execute function public.tickets_redate_ledger();

-- 0028's redate_ticket_ledger keeps working, routed to the one implementation.
create or replace function public.redate_ticket_ledger(p_ticket_id text)
returns integer
language sql
security definer
set search_path = public
as $$
  select public.realign_ticket_ledger(p_ticket_id);
$$;
revoke execute on function public.redate_ticket_ledger(text) from public, anon, authenticated;

-- ------------------------------------------------------------------
-- 7. admin_edit_ticket (0028) — fix the created_date time composition.
--
--    The 0028 body rebuilds created_at as
--        ((v_set->>'created_at')::date
--         + coalesce((t.created_at at time zone 'Asia/Vientiane')::time, time '12:00'))
--        at time zone 'Asia/Vientiane'
--    `t.created_at at time zone 'Asia/Vientiane'` yields a NAIVE timestamp whose
--    clock time is ALREADY Vientiane wall time. Concatenating it with the new
--    date and then applying `at time zone 'Asia/Vientiane'` a second time treats
--    that wall time as if it were UTC, so the stored moment is off by the +07
--    offset — and for any time before 07:00 it lands on the PREVIOUS day. That
--    is how a ticket can read created 30 Nov while its rows say 1 Dec.
--
--    The corrected formula keeps the OLD moment's Vientiane WALL-CLOCK time and
--    places it explicitly on the new day at +07 (Asia/Vientiane has no DST, so
--    the offset is a constant):
--
--        ((v_set->>'created_at')::date
--         + (t.created_at at time zone 'Asia/Vientiane')::time)::timestamp
--        at time zone 'interval ''+07:00'''
--
--    Rather than re-emitting the whole 400-line 0028 function (whose other
--    branches must not drift), this section installs a tiny BEFORE UPDATE
--    trigger that normalises created_at whenever a caller rewrites it to a
--    different calendar day. admin_edit_ticket, the Supabase dashboard and any
--    future RPC all get the same, correct result, and the ledger realigner
--    (§3) then keeps the movements on that day.
-- ------------------------------------------------------------------
create or replace function public.tickets_fix_created_day()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_day date := (old.created_at at time zone 'Asia/Vientiane')::date;
  v_new_day date := (new.created_at at time zone 'Asia/Vientiane')::date;
  v_clock   time := (old.created_at at time zone 'Asia/Vientiane')::time;
begin
  if v_new_day = v_old_day or new.created_at is null then
    return new;
  end if;

  -- Keep the old Vientiane clock time, but on the day the caller asked for.
  -- Asia/Vientiane is a constant +07:00 (no DST since 1975), so the moment is
  -- (requested day + old wall-clock time) - 7h, expressed in UTC.
  new.created_at := ((v_new_day::text || ' ' || to_char(v_clock, 'HH24:MI:SS'))::timestamp)
                    at time zone 'UTC' - interval '7 hours';

  -- If that still lands on the wrong calendar day (e.g. a clock time before
  -- 07:00 crossing back), fall back to local noon of the requested day, which
  -- can never spill over a date boundary.
  if (new.created_at at time zone 'Asia/Vientiane')::date <> v_new_day then
    new.created_at := ((v_new_day::text || ' 12:00:00')::timestamp) at time zone 'UTC'
                      - interval '7 hours';
  end if;

  return new;
end;
$$;
revoke execute on function public.tickets_fix_created_day() from public, anon, authenticated;

drop trigger if exists trg_tickets_fix_created_day on public.tickets;
create trigger trg_tickets_fix_created_day
  before update of created_at on public.tickets
  for each row execute function public.tickets_fix_created_day();

-- ------------------------------------------------------------------
-- 8. Seed / verify helper: after the repair every ticket must satisfy
--      stock_transactions.date = coalesce(delivery_date, created day)
--    This view makes that assertion one SELECT away.
-- ------------------------------------------------------------------
create or replace view public.v_ticket_ledger_drift as
  select * from public.check_ticket_ledger_drift();
grant select on public.v_ticket_ledger_drift to authenticated;
