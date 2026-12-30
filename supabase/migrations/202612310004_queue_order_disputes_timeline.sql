-- The disputed queue includes reopened appeals, work just handed to a department or
-- crew leads their queue, and the citizen timeline says which step each event was.
-- Patches the function that owns these queries. Fails if its source has drifted.
do $migration$
declare
  source text:=pg_get_functiondef('public.resolution_core(text,text,jsonb)'::regprocedure);
  stage_old text:=$q$coalesce(f,'all')='all' or v.stage=f$q$;
  stage_new text:=$q$coalesce(f,'all')='all' or v.stage=f or (f='DISPUTED' and v.stage='APPEAL')$q$;
  page_old text:=$q$select * from matches order by escalated desc,due_at nulls last, report desc offset pos limit page_size$q$;
  page_new text:=$q$select *,(m.role in ('department','worker') and exists(select from resolution_events h
           where h.report=matches.report and h.action in ('ASSIGN','ALLOCATE','REWORK','REINSPECT','SEND_BACK')
             and h.created>now()-interval '24 hours')) as fresh
       from matches order by escalated desc,fresh desc,due_at nulls last, report desc offset pos limit page_size$q$;
  list_old text:=$q$) order by v.escalated desc,v.due_at nulls last,v.report desc) from paged v$q$;
  list_new text:=$q$) order by v.escalated desc,v.fresh desc,v.due_at nulls last,v.report desc) from paged v$q$;
  track_old text:=$q$jsonb_build_object('stage',stage,'at',created) order by id)$q$;
  track_new text:=$q$jsonb_build_object('action',action,'stage',stage,'at',created) order by id)$q$;
begin
  if position('(f=''DISPUTED'' and v.stage=''APPEAL'')' in source)>0 then return; end if;
  if position(stage_old in source)=0 or position(page_old in source)=0
    or position(list_old in source)=0 or position(track_old in source)=0 then
    raise exception 'resolution_core has changed; queue patch not applied';
  end if;
  source:=replace(source,stage_old,stage_new);
  source:=replace(source,page_old,page_new);
  source:=replace(source,list_old,list_new);
  source:=replace(source,track_old,track_new);
  execute source;
end $migration$;
