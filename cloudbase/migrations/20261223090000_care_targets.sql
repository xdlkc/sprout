-- The legacy snapshot contains only family-readable material. Never merge a
-- personal projection into it, including on a version conflict or bootstrap.
BEGIN;
CREATE TABLE public.anxinya_care (
  family_code text NOT NULL REFERENCES public.anxinya_families ON DELETE CASCADE,
  id text NOT NULL CHECK (id ~ '^[a-zA-Z0-9:_-]{1,128}$'),
  owner_id text NOT NULL,
  target text NOT NULL,
  kind text NOT NULL,
  audience text NOT NULL DEFAULT '',
  revision bigint NOT NULL,
  body jsonb NOT NULL,
  PRIMARY KEY (family_code,id)
);
ALTER TABLE public.anxinya_care ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_care FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.anxinya_care FROM PUBLIC, anon, authenticated, service_role;
CREATE POLICY care_member ON public.anxinya_care FOR ALL
USING (auth.role()='authenticated' AND EXISTS (
  SELECT FROM public.anxinya_members m WHERE m.family_code=anxinya_care.family_code AND m.openid=auth.uid()
  AND (m.member_id=owner_id OR audience IN ('all',m.member_id))))
WITH CHECK (auth.role()='authenticated' AND EXISTS (
  SELECT FROM public.anxinya_members m WHERE m.family_code=anxinya_care.family_code AND m.openid=auth.uid()
  AND (m.member_id=owner_id OR (kind IN ('task','pack','handoff') AND audience IN ('all',m.member_id)))));

-- Keep all previously deployed onboarding, invitation, media and CAS checks.
-- Relax only the minimum baby count for journals with a pregnancy resource.
DO $$
DECLARE src text := pg_get_functiondef('public.anxinya_rpc(jsonb)'::regprocedure);
BEGIN
  IF position('OR jsonb_array_length(v_snapshot->''babies'') = 0' in src)=0 THEN
    RAISE EXCEPTION 'unexpected journal RPC version';
  END IF;
  src := replace(src, 'public.anxinya_rpc(', 'anxinya_agent_private.journal_v1(');
  src := replace(src, 'OR jsonb_array_length(v_snapshot->''babies'') = 0',
    'OR (jsonb_array_length(v_snapshot->''babies'') = 0 AND coalesce(jsonb_array_length(v_snapshot->''resources''),0)=0)');
  EXECUTE src;
END $$;
REVOKE ALL ON FUNCTION anxinya_agent_private.journal_v1(jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION anxinya_agent_private.apply_care(code text, actor text, snap jsonb, ops jsonb)
RETURNS void LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  op jsonb; prior public.anxinya_care%ROWTYPE; subject public.anxinya_care%ROWTYPE;
  typ text; dest text; who text; scope text; ver bigint; child jsonb; member text;
BEGIN
  FOR op IN SELECT value FROM jsonb_array_elements(ops) ORDER BY (value->>'kind'='pregnancy') DESC LOOP
    typ := op->>'kind'; dest := op->>'target';
    SELECT * INTO prior FROM public.anxinya_care r WHERE r.family_code=code AND r.id=op->>'id' FOR UPDATE;
    IF prior.id IS NOT NULL AND (prior.kind<>typ OR prior.target<>dest OR
      (prior.owner_id<>actor AND (typ NOT IN ('task','pack','handoff') OR prior.audience NOT IN ('all',actor)))) THEN
      RAISE insufficient_privilege;
    END IF;
    IF coalesce(op->>'stamp','')='' OR typ NOT IN ('pregnancy','task','appointment','handoff','draft','pack','visit',
      'note','weight','pressure','glucose','movement','contraction','mood','water','timer','recovery','question') THEN
      RAISE insufficient_privilege;
    END IF;
    IF prior.body->>'stamp'=op->>'stamp' THEN CONTINUE; END IF;
    IF prior.id IS NULL AND coalesce((op->>'rev')::bigint,0)<>0 THEN RAISE insufficient_privilege; END IF;
    ver := coalesce(prior.revision,0);
    IF coalesce((op->>'rev')::bigint,0)<>ver OR coalesce((prior.body->>'deleted')::boolean,false) THEN
      RAISE EXCEPTION USING ERRCODE='P4001', MESSAGE=op->>'id';
    END IF;
    who := coalesce(prior.owner_id,actor);
    scope := CASE WHEN typ IN ('pregnancy','task','pack','handoff','appointment') THEN coalesce(op->>'audience','') ELSE '' END;
    IF prior.owner_id<>actor AND typ IN ('task','pack') THEN
      op := prior.body || jsonb_build_object('done', (op->>'done')::boolean, 'stamp',op->>'stamp','updated',op->'updated');
      scope := prior.audience;
    END IF;
    FOREACH member IN ARRAY ARRAY[scope,coalesce(op->>'assignee','')] LOOP
      IF member NOT IN ('','all') AND NOT EXISTS (SELECT FROM public.anxinya_members m WHERE m.family_code=code AND m.member_id=member)
      THEN RAISE insufficient_privilege; END IF;
    END LOOP;
    SELECT value INTO child FROM jsonb_array_elements(snap->'babies') WHERE value->>'id'=dest;
    SELECT * INTO subject FROM public.anxinya_care r WHERE r.family_code=code AND r.id=dest AND r.kind='pregnancy';
    IF typ='pregnancy' THEN
      IF dest IS DISTINCT FROM op->>'id' OR NOT EXISTS(SELECT FROM jsonb_array_elements(snap->'resources') WHERE value->>'id'=dest)
        OR scope<>'all' OR op ? 'deleted' OR op->>'status' NOT IN ('active','archived')
        OR (prior.body->>'status'='archived' AND (prior.body->>'babyId' IS DISTINCT FROM op->>'babyId' OR op->>'status'<>'archived'))
      THEN RAISE insufficient_privilege; END IF;
      IF op->>'status'='archived' AND NOT EXISTS(SELECT FROM jsonb_array_elements(snap->'babies')
        WHERE value->>'id'=op->>'babyId' AND value->>'id'='born-' || dest AND value->>'pregnancyId'=dest AND value->>'birth' <= (now() AT TIME ZONE 'Asia/Shanghai')::date::text)
      THEN RAISE insufficient_privilege; END IF;
    ELSIF child IS NULL AND (subject.id IS NULL OR (typ NOT IN ('task','pack') AND subject.owner_id<>actor)) THEN
      RAISE insufficient_privilege;
    ELSIF child IS NOT NULL AND typ IN ('appointment','visit','question','movement','contraction') THEN
      RAISE insufficient_privilege;
    END IF;
    IF typ='visit' AND coalesce(op->>'parent','')<>'' AND NOT coalesce((op->>'deleted')::boolean,false) THEN
      IF NOT EXISTS (SELECT FROM public.anxinya_care v WHERE v.family_code=code AND v.target=dest
        AND v.kind='visit' AND v.id=op->>'parent' AND v.owner_id=actor AND v.body->>'archived'='true'
        AND v.body->>'day' < op->>'day' AND NOT coalesce((v.body->>'deleted')::boolean,false)) THEN RAISE insufficient_privilege; END IF;
      IF EXISTS (SELECT FROM public.anxinya_care v WHERE v.family_code=code AND v.target=dest
        AND v.kind='visit' AND v.id<>op->>'id' AND v.body->>'parent'=op->>'parent'
        AND NOT coalesce((v.body->>'deleted')::boolean,false)) THEN
        RAISE EXCEPTION USING ERRCODE='P4001', MESSAGE=op->>'id';
      END IF;
    END IF;
    IF typ='appointment' THEN
      op := jsonb_build_object('id',op->'id','kind',typ,'target',dest,'day',op->'day','time',op->'time',
        'place',op->'place','assignee',op->'assignee','stamp',op->'stamp','updated',op->'updated','deleted',coalesce(op->'deleted','false'));
    END IF;
    IF typ IN ('weight','pressure','movement','contraction','glucose','question') AND child IS NOT NULL
      THEN RAISE insufficient_privilege; END IF;
    IF coalesce(op->>'photo','')<>'' AND (typ NOT IN ('visit','note') OR NOT EXISTS (
      SELECT FROM public.anxinya_originals o WHERE o.family_code=code AND o.owner_id=actor AND o.path=op->>'photo'))
    THEN RAISE insufficient_privilege; END IF;
    op := op || jsonb_build_object('owner',who,'audience',scope,'rev',ver+1);
    INSERT INTO public.anxinya_care VALUES(code,op->>'id',who,dest,typ,scope,ver+1,op)
    ON CONFLICT (family_code,id) DO UPDATE SET audience=excluded.audience,revision=excluded.revision,body=excluded.body;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION anxinya_agent_private.apply_care(text,text,jsonb,jsonb) FROM PUBLIC, anon, authenticated, service_role;

-- Medical originals are never put in the family-signable object store. The
-- logical media name is validated as usual. A short-lived, subject-bound grant
-- permits reading only an original still attached to a visible personal row.
CREATE TABLE public.anxinya_originals (
  family_code text REFERENCES public.anxinya_families ON DELETE CASCADE,
  owner_id text NOT NULL, path text NOT NULL, bytes bytea NOT NULL,
  ticket uuid, expires timestamptz, created_at timestamptz DEFAULT now(),
  PRIMARY KEY(family_code,owner_id,path)
);
ALTER TABLE public.anxinya_originals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_originals FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.anxinya_originals FROM PUBLIC, anon, authenticated, service_role;
CREATE POLICY original_owner ON public.anxinya_originals FOR ALL USING (
  auth.role()='authenticated' AND EXISTS(SELECT FROM public.anxinya_members m
    WHERE m.family_code=anxinya_originals.family_code AND m.openid=auth.uid() AND m.member_id=owner_id));

CREATE FUNCTION anxinya_agent_private.original(req jsonb,code text,actor text)
RETURNS jsonb LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE
  ref text:=req->>'path'; grant_id uuid; data bytea;
BEGIN
  IF actor IS NULL OR ref IS NULL OR ref NOT LIKE 'cloud://private/anxinya/%' OR NOT public.anxinya_validate_media(code,
    jsonb_build_object('babies',jsonb_build_array(jsonb_build_object('records',jsonb_build_array(jsonb_build_object('photo',ref))))))
    THEN RAISE insufficient_privilege; END IF;
  IF req->>'action'='uploadOriginal' THEN
    data := decode(req->>'bytes','base64');
    IF length(data) NOT BETWEEN 1 AND 5242880 THEN RAISE insufficient_privilege; END IF;
    INSERT INTO public.anxinya_originals(family_code,owner_id,path,bytes) VALUES(code,actor,ref,data)
      ON CONFLICT DO NOTHING;
    RETURN '{"ok":true}';
  END IF;
  IF NOT EXISTS(SELECT FROM public.anxinya_care r WHERE r.family_code=code AND r.id=req->>'id' AND
    r.owner_id=actor AND r.kind IN ('visit','note') AND r.body->>'photo'=ref AND NOT coalesce((r.body->>'deleted')::boolean,false))
    THEN RAISE insufficient_privilege; END IF;
  IF req->>'action'='signOriginal' THEN
    UPDATE public.anxinya_originals SET ticket=gen_random_uuid(),expires=now()+interval '60 seconds'
     WHERE family_code=code AND owner_id=actor AND path=ref RETURNING ticket INTO grant_id;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    RETURN jsonb_build_object('ticket',grant_id);
  END IF;
  UPDATE public.anxinya_originals SET ticket=NULL,expires=NULL WHERE family_code=code AND owner_id=actor AND path=ref
    AND ticket::text=req->>'ticket' AND expires>now() RETURNING bytes INTO data;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  RETURN jsonb_build_object('bytes',replace(encode(data,'base64'),E'\n',''));
END $$;
REVOKE ALL ON FUNCTION anxinya_agent_private.original(jsonb,text,text) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.anxinya_rpc(payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  req jsonb := payload; act text := payload->>'action'; code text := public.anxinya_valid_code(payload->>'familyCode');
  reply jsonb; actor text; snap jsonb := payload->'snapshot'; old_snap jsonb; resources jsonb; conflict_id text;
  enabled boolean := coalesce(payload->>'careVersion'='1',false) AND coalesce(auth.role()='authenticated',false)
    AND coalesce(auth.uid(),'') NOT IN ('','anon');
BEGIN
  IF act IN ('uploadOriginal','signOriginal','readOriginal') THEN
    IF NOT enabled THEN RAISE insufficient_privilege; END IF;
    SELECT m.member_id INTO actor FROM public.anxinya_members m WHERE m.family_code=code AND m.openid=auth.uid();
    RETURN anxinya_agent_private.original(req,code,actor);
  END IF;
  IF act IN ('saveFamilySnapshot','getFamilyState') AND auth.role()='authenticated' AND
    NOT EXISTS (SELECT FROM public.anxinya_members m WHERE m.family_code=code AND m.openid=auth.uid()) THEN
    RAISE insufficient_privilege;
  END IF;
  IF jsonb_array_length(coalesce(payload->'careOps','[]'::jsonb))>0 AND NOT enabled THEN
    RAISE insufficient_privilege;
  END IF;
  IF act='saveFamilySnapshot' AND snap IS NOT NULL THEN
    SELECT f.snapshot INTO old_snap FROM public.anxinya_families f WHERE f.family_code=code FOR UPDATE;
    -- Legacy clients may edit a child but cannot replace the pregnancy link.
    IF EXISTS (
      SELECT FROM jsonb_array_elements(old_snap->'babies') b
      JOIN jsonb_array_elements(snap->'babies') n ON n->>'id'=b->>'id'
      WHERE b ? 'pregnancyId' AND b->>'pregnancyId' IS DISTINCT FROM n->>'pregnancyId'
    ) THEN RAISE insufficient_privilege; END IF;
    IF EXISTS (
      SELECT FROM jsonb_array_elements(snap->'babies') b
      WHERE b ? 'pregnancyId' AND (b->>'id' IS DISTINCT FROM 'born-' || (b->>'pregnancyId')
        OR (NOT EXISTS(SELECT FROM jsonb_array_elements(old_snap->'babies') old WHERE old->>'id'=b->>'id')
          AND (NOT enabled OR NOT EXISTS(SELECT FROM jsonb_array_elements(req->'careOps') op
            WHERE op->>'kind'='pregnancy' AND op->>'id'=b->>'pregnancyId' AND op->>'status'='archived' AND op->>'babyId'=b->>'id'))))
    ) THEN RAISE insufficient_privilege; END IF;
    IF old_snap ? 'resources' AND (NOT enabled OR NOT snap ? 'resources') THEN
      snap := snap || jsonb_build_object('resources',old_snap->'resources');
      req := jsonb_set(req,'{snapshot}',snap);
    END IF;
    IF EXISTS (SELECT FROM jsonb_array_elements(old_snap->'resources') old
      WHERE NOT EXISTS (SELECT FROM jsonb_array_elements(snap->'resources') r WHERE r->>'id'=old->>'id'))
    THEN RAISE insufficient_privilege; END IF;
  END IF;
  IF act IN ('saveFamilySnapshot','createFamily') AND snap ? 'resources' THEN
    IF NOT public.anxinya_validate_media(code,jsonb_build_object('babies',snap->'resources')) THEN RAISE insufficient_privilege; END IF;
  END IF;
  BEGIN
    reply := anxinya_agent_private.journal_v1(req);
    IF reply ? 'error' OR coalesce((reply->>'conflict')::boolean,false) OR NOT enabled OR coalesce(reply->>'activeFamilyCode','')='' THEN
      RETURN reply;
    END IF;
    code := reply->>'activeFamilyCode';
    actor := reply#>>'{member,id}';
    IF NOT EXISTS (SELECT FROM public.anxinya_members m WHERE m.family_code=code AND m.openid=auth.uid() AND m.member_id=actor)
    THEN RAISE insufficient_privilege; END IF;
    IF act IN ('saveFamilySnapshot','createFamily') THEN
      PERFORM anxinya_agent_private.apply_care(code,actor,reply->'snapshot',payload->'careOps');
    END IF;
      IF EXISTS (SELECT FROM jsonb_array_elements(reply#>'{snapshot,resources}') res
        WHERE res->>'resource' IS DISTINCT FROM 'true' OR NOT EXISTS (
          SELECT FROM public.anxinya_care r WHERE r.family_code=code AND r.kind='pregnancy' AND r.id=res->>'id'))
        THEN RAISE insufficient_privilege; END IF;
  EXCEPTION WHEN SQLSTATE 'P4001' THEN
    GET STACKED DIAGNOSTICS conflict_id=MESSAGE_TEXT;
    reply := public.anxinya_build_result(code,auth.uid()) || jsonb_build_object('careConflict',conflict_id);
  END;
  resources := reply#>'{snapshot,resources}';
  IF resources IS NOT NULL THEN
    reply := jsonb_set(reply,'{mediaFiles}',coalesce(reply->'mediaFiles','[]') ||
      public.anxinya_extract_media(code,jsonb_build_object('babies',resources)));
  END IF;
  RETURN reply || jsonb_build_object('care',coalesce((SELECT jsonb_agg(r.body) FROM public.anxinya_care r
    WHERE r.family_code=code AND (r.owner_id=actor OR r.audience IN ('all',actor))), '[]'));
EXCEPTION WHEN insufficient_privilege OR unique_violation THEN
  PERFORM set_config('response.status','403',true);
  RETURN '{"error":{"code":"FAMILY_FORBIDDEN","message":"无权访问该档案"}}'::jsonb;
END $$;
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='anxinya_owner') THEN
-- Only the non-login RPC owner can execute the multi-row onboarding and
-- membership checks. Do not recurse into members from its own policy.
ALTER TABLE public.anxinya_families ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_families FORCE ROW LEVEL SECURITY;
CREATE POLICY journal_rpc ON public.anxinya_families FOR ALL TO anxinya_owner
  USING (auth.role() IN ('anon','authenticated','service_role'))
  WITH CHECK (auth.role() IN ('anon','authenticated','service_role'));
ALTER TABLE public.anxinya_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_members FORCE ROW LEVEL SECURITY;
CREATE POLICY journal_rpc ON public.anxinya_members FOR ALL TO anxinya_owner
  USING (auth.role() IN ('anon','authenticated','service_role'))
  WITH CHECK (auth.role() IN ('anon','authenticated','service_role'));
ALTER TABLE public.anxinya_creation_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_creation_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY journal_rpc ON public.anxinya_creation_receipts FOR ALL TO anxinya_owner
  USING (auth.role() IN ('anon','authenticated','service_role'))
  WITH CHECK (auth.role() IN ('anon','authenticated','service_role'));
    ALTER TABLE public.anxinya_originals OWNER TO anxinya_owner;
    ALTER FUNCTION anxinya_agent_private.original(jsonb,text,text) OWNER TO anxinya_owner;
    ALTER TABLE public.anxinya_care OWNER TO anxinya_owner;
    ALTER FUNCTION anxinya_agent_private.apply_care(text,text,jsonb,jsonb) OWNER TO anxinya_owner;
    ALTER FUNCTION anxinya_agent_private.journal_v1(jsonb) OWNER TO anxinya_owner;
  END IF;
END $$;
COMMIT;
