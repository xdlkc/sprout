CREATE TABLE IF NOT EXISTS public.anxinya_family_memories (
  family_code text PRIMARY KEY REFERENCES public.anxinya_families(family_code) ON DELETE CASCADE,
  user_md text NOT NULL DEFAULT ('# User' || chr(10)),
  memory_md text NOT NULL DEFAULT ('# Memory' || chr(10)),
  pending_turns integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.anxinya_agent_sessions (
  family_code text NOT NULL REFERENCES public.anxinya_families(family_code) ON DELETE CASCADE,
  session_id text NOT NULL CHECK (char_length(session_id) BETWEEN 1 AND 128),
  openid text NOT NULL,
  messages jsonb NOT NULL DEFAULT '[]'::jsonb,
  turns jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (family_code, session_id)
);

CREATE TABLE IF NOT EXISTS public.anxinya_agent_recall (
  id bigserial PRIMARY KEY,
  family_code text NOT NULL REFERENCES public.anxinya_families(family_code) ON DELETE CASCADE,
  session_id text NOT NULL,
  role text NOT NULL,
  summary text NOT NULL,
  tags text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS anxinya_agent_recall_family_idx
  ON public.anxinya_agent_recall (family_code, id DESC);

CREATE TABLE IF NOT EXISTS public.anxinya_family_evolution (
  id bigserial PRIMARY KEY,
  family_code text NOT NULL REFERENCES public.anxinya_families(family_code) ON DELETE CASCADE,
  target text NOT NULL,
  before_content text NOT NULL,
  after_content text NOT NULL,
  before_sha256 text NOT NULL,
  after_sha256 text NOT NULL,
  reason text NOT NULL,
  trigger_session_id text NOT NULL DEFAULT '',
  status text NOT NULL,
  rollback_of bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS anxinya_family_evolution_family_idx
  ON public.anxinya_family_evolution (family_code, id DESC);

CREATE TABLE IF NOT EXISTS public.anxinya_platform_config (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  encrypted_keys jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.anxinya_platform_skills (
  name text PRIMARY KEY CHECK (char_length(name) BETWEEN 1 AND 80),
  content text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.anxinya_platform_evolution (
  id bigserial PRIMARY KEY,
  target text NOT NULL,
  before_content text NOT NULL,
  after_content text NOT NULL,
  before_sha256 text NOT NULL,
  after_sha256 text NOT NULL,
  reason text NOT NULL,
  trigger_session_id text NOT NULL DEFAULT '',
  status text NOT NULL,
  rollback_of bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.anxinya_family_memories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_family_memories FORCE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_agent_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_agent_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_agent_recall ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_agent_recall FORCE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_family_evolution ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_family_evolution FORCE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_platform_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_platform_config FORCE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_platform_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_platform_skills FORCE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_platform_evolution ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_platform_evolution FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.anxinya_family_memories FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.anxinya_agent_sessions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.anxinya_agent_recall FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.anxinya_family_evolution FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.anxinya_platform_config FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.anxinya_platform_skills FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.anxinya_platform_evolution FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS anxinya_family_memories_member_policy ON public.anxinya_family_memories;
CREATE POLICY anxinya_family_memories_member_policy ON public.anxinya_family_memories
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.anxinya_members m WHERE m.family_code = anxinya_family_memories.family_code AND m.openid = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.anxinya_members m WHERE m.family_code = anxinya_family_memories.family_code AND m.openid = auth.uid()));

DROP POLICY IF EXISTS anxinya_agent_sessions_member_policy ON public.anxinya_agent_sessions;
CREATE POLICY anxinya_agent_sessions_member_policy ON public.anxinya_agent_sessions
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.anxinya_members m WHERE m.family_code = anxinya_agent_sessions.family_code AND m.openid = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.anxinya_members m WHERE m.family_code = anxinya_agent_sessions.family_code AND m.openid = auth.uid()));

DROP POLICY IF EXISTS anxinya_agent_recall_member_policy ON public.anxinya_agent_recall;
CREATE POLICY anxinya_agent_recall_member_policy ON public.anxinya_agent_recall
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.anxinya_members m WHERE m.family_code = anxinya_agent_recall.family_code AND m.openid = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.anxinya_members m WHERE m.family_code = anxinya_agent_recall.family_code AND m.openid = auth.uid()));

DROP POLICY IF EXISTS anxinya_family_evolution_member_policy ON public.anxinya_family_evolution;
CREATE POLICY anxinya_family_evolution_member_policy ON public.anxinya_family_evolution
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.anxinya_members m WHERE m.family_code = anxinya_family_evolution.family_code AND m.openid = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.anxinya_members m WHERE m.family_code = anxinya_family_evolution.family_code AND m.openid = auth.uid()));

CREATE OR REPLACE FUNCTION public.anxinya_family_agent_rpc(payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payload jsonb := coalesce(payload, '{}'::jsonb);
  v_action text := coalesce(v_payload->>'action', '');
  v_jwt_role text := coalesce(auth.role(), '');
  v_jwt_uid text := btrim(coalesce(auth.uid(), ''));
  v_openid text := '';
  v_code text := '';
  v_session_id text := btrim(coalesce(v_payload->>'sessionId', ''));
  v_mem public.anxinya_family_memories%ROWTYPE;
  v_sess public.anxinya_agent_sessions%ROWTYPE;
  v_snapshot jsonb;
  v_target text;
  v_current text;
  v_entry public.anxinya_family_evolution%ROWTYPE;
  v_new_id bigint;
  v_row jsonb;
  v_limit int;
BEGIN
  IF v_jwt_role = 'authenticated' AND v_jwt_uid <> '' AND v_jwt_uid <> 'anon' THEN
    v_openid := v_jwt_uid;
  ELSIF v_jwt_role = 'service_role' AND coalesce(v_payload->>'adminOverride', '') = 'true' THEN
    v_openid := '__admin__';
  ELSE
    RETURN jsonb_build_object('error', jsonb_build_object('code', 'WECHAT_AUTH_REQUIRED', 'message', '请先完成微信登录验证'));
  END IF;

  v_code := public.anxinya_valid_code(v_payload->>'familyCode');
  IF v_code = '' AND v_openid <> '__admin__' THEN
    SELECT m.family_code INTO v_code
    FROM public.anxinya_members m
    WHERE m.openid = v_openid
    ORDER BY m.member_id ASC
    LIMIT 1;
  END IF;

  IF coalesce(v_code, '') = '' THEN
    RETURN jsonb_build_object('error', jsonb_build_object('code', 'INVALID_FAMILY', 'message', '未找到所属家庭空间'));
  END IF;

  IF v_openid <> '__admin__' AND NOT EXISTS (
    SELECT 1 FROM public.anxinya_members m
    WHERE m.family_code = v_code AND m.openid = v_openid
  ) THEN
    RETURN jsonb_build_object('error', jsonb_build_object('code', 'FAMILY_FORBIDDEN', 'message', '无权访问其他家庭的数据'));
  END IF;

  INSERT INTO public.anxinya_family_memories (family_code)
  VALUES (v_code)
  ON CONFLICT (family_code) DO NOTHING;

  SELECT * INTO v_mem FROM public.anxinya_family_memories WHERE family_code = v_code;

  IF v_action = 'loadContext' THEN
    SELECT f.snapshot INTO v_snapshot FROM public.anxinya_families f WHERE f.family_code = v_code;
    IF v_session_id <> '' THEN
      SELECT * INTO v_sess
      FROM public.anxinya_agent_sessions s
      WHERE s.family_code = v_code AND s.session_id = v_session_id;
    END IF;
    RETURN jsonb_build_object(
      'familyCode', v_code,
      'openid', v_openid,
      'snapshot', v_snapshot,
      'userMd', v_mem.user_md,
      'memoryMd', v_mem.memory_md,
      'pendingTurns', v_mem.pending_turns,
      'messages', coalesce(v_sess.messages, '[]'::jsonb),
      'turns', coalesce(v_sess.turns, '[]'::jsonb)
    );
  END IF;

  IF v_action = 'readMemory' THEN
    RETURN jsonb_build_object(
      'familyCode', v_code,
      'userMd', v_mem.user_md,
      'memoryMd', v_mem.memory_md,
      'pendingTurns', v_mem.pending_turns
    );
  END IF;

  IF v_action = 'saveTurn' THEN
    IF v_session_id = '' OR char_length(v_session_id) > 128 THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'INVALID_SESSION', 'message', '会话标识无效'));
    END IF;
    INSERT INTO public.anxinya_agent_sessions (family_code, session_id, openid, messages, turns, updated_at)
    VALUES (
      v_code,
      v_session_id,
      v_openid,
      coalesce(v_payload->'messages', '[]'::jsonb),
      coalesce(v_payload->'turns', '[]'::jsonb),
      now()
    )
    ON CONFLICT (family_code, session_id) DO UPDATE
    SET messages = EXCLUDED.messages,
        turns = EXCLUDED.turns,
        updated_at = now();

    IF jsonb_typeof(v_payload->'recallRows') = 'array' THEN
      FOR v_row IN SELECT * FROM jsonb_array_elements(v_payload->'recallRows') LOOP
        INSERT INTO public.anxinya_agent_recall (family_code, session_id, role, summary, tags)
        VALUES (
          v_code,
          v_session_id,
          left(coalesce(v_row->>'role', 'assistant'), 32),
          left(coalesce(v_row->>'summary', ''), 2000),
          left(coalesce(v_row->>'tags', ''), 256)
        );
      END LOOP;
      DELETE FROM public.anxinya_agent_recall r
      WHERE r.family_code = v_code
        AND r.id NOT IN (
          SELECT id FROM public.anxinya_agent_recall
          WHERE family_code = v_code
          ORDER BY id DESC
          LIMIT 500
        );
    END IF;

    UPDATE public.anxinya_family_memories
    SET pending_turns = coalesce((v_payload->>'pendingTurns')::int, pending_turns + 1),
        updated_at = now()
    WHERE family_code = v_code;

    RETURN jsonb_build_object('ok', true, 'familyCode', v_code, 'sessionId', v_session_id);
  END IF;

  IF v_action = 'writeMemory' THEN
    v_target := coalesce(v_payload->>'target', '');
    IF v_target NOT IN ('USER.md', 'MEMORY.md') THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'INVALID_TARGET', 'message', '记忆目标无效'));
    END IF;
    SELECT * INTO v_mem FROM public.anxinya_family_memories WHERE family_code = v_code FOR UPDATE;
    INSERT INTO public.anxinya_family_evolution (
      family_code, target, before_content, after_content, before_sha256, after_sha256,
      reason, trigger_session_id, status, rollback_of
    ) VALUES (
      v_code,
      v_target,
      coalesce(v_payload->>'beforeContent', CASE WHEN v_target = 'USER.md' THEN v_mem.user_md ELSE v_mem.memory_md END),
      coalesce(v_payload->>'afterContent', ''),
      coalesce(v_payload->>'beforeSha256', ''),
      coalesce(v_payload->>'afterSha256', ''),
      left(coalesce(v_payload->>'reason', 'Memory update'), 500),
      left(coalesce(v_payload->>'triggerSessionId', ''), 128),
      coalesce(v_payload->>'status', 'applied'),
      NULL
    ) RETURNING * INTO v_entry;

    IF v_entry.status = 'applied' THEN
      IF v_target = 'USER.md' THEN
        UPDATE public.anxinya_family_memories
        SET user_md = v_entry.after_content,
            pending_turns = CASE WHEN coalesce((v_payload->>'resetPendingTurns')::boolean, false) THEN 0 ELSE pending_turns END,
            updated_at = now()
        WHERE family_code = v_code;
      ELSE
        UPDATE public.anxinya_family_memories
        SET memory_md = v_entry.after_content,
            pending_turns = CASE WHEN coalesce((v_payload->>'resetPendingTurns')::boolean, false) THEN 0 ELSE pending_turns END,
            updated_at = now()
        WHERE family_code = v_code;
      END IF;
    END IF;

    RETURN jsonb_build_object(
      'id', v_entry.id,
      'familyCode', v_code,
      'target', v_entry.target,
      'beforeSha256', v_entry.before_sha256,
      'afterSha256', v_entry.after_sha256,
      'reason', v_entry.reason,
      'status', v_entry.status,
      'createdAt', to_char(v_entry.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
    );
  END IF;

  IF v_action = 'resetPendingTurns' THEN
    UPDATE public.anxinya_family_memories
    SET pending_turns = 0, updated_at = now()
    WHERE family_code = v_code;
    RETURN jsonb_build_object('ok', true);
  END IF;

  IF v_action = 'searchRecall' THEN
    v_limit := greatest(1, least(50, coalesce((v_payload->>'limit')::int, 10)));
    IF jsonb_typeof(v_payload->'terms') <> 'array' OR jsonb_array_length(v_payload->'terms') = 0 THEN
      RETURN jsonb_build_object('results', '[]'::jsonb);
    END IF;
    RETURN jsonb_build_object(
      'results',
      coalesce((
        SELECT jsonb_agg(row_to_json(q)::jsonb)
        FROM (
          SELECT
            r.session_id AS "sessionId",
            r.role,
            r.summary,
            r.tags,
            (
              SELECT count(*)::int
              FROM jsonb_array_elements_text(v_payload->'terms') t(term)
              WHERE term <> '' AND (position(lower(t.term) in lower(r.summary)) > 0 OR position(lower(t.term) in lower(r.tags)) > 0)
            ) AS score
          FROM public.anxinya_agent_recall r
          WHERE r.family_code = v_code
            AND EXISTS (
              SELECT 1
              FROM jsonb_array_elements_text(v_payload->'terms') t(term)
              WHERE term <> '' AND (position(lower(t.term) in lower(r.summary)) > 0 OR position(lower(t.term) in lower(r.tags)) > 0)
            )
          ORDER BY score DESC, r.id DESC
          LIMIT v_limit
        ) q
      ), '[]'::jsonb)
    );
  END IF;

  IF v_action = 'listEvolution' THEN
    v_limit := greatest(1, least(100, coalesce((v_payload->>'limit')::int, 50)));
    RETURN jsonb_build_object(
      'entries',
      coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'id', e.id,
          'familyCode', e.family_code,
          'target', e.target,
          'beforeSha256', e.before_sha256,
          'afterSha256', e.after_sha256,
          'reason', e.reason,
          'triggerSessionId', e.trigger_session_id,
          'status', e.status,
          'rollbackOf', e.rollback_of,
          'createdAt', to_char(e.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
        ) ORDER BY e.id DESC)
        FROM (
          SELECT * FROM public.anxinya_family_evolution
          WHERE family_code = v_code
          ORDER BY id DESC
          LIMIT v_limit
        ) e
      ), '[]'::jsonb)
    );
  END IF;

  IF v_action = 'rollbackEvolution' THEN
    SELECT * INTO v_mem FROM public.anxinya_family_memories WHERE family_code = v_code FOR UPDATE;
    SELECT * INTO v_entry
    FROM public.anxinya_family_evolution e
    WHERE e.family_code = v_code AND e.id = (v_payload->>'id')::bigint
    FOR UPDATE;
    IF NOT FOUND OR v_entry.status <> 'applied' THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'INVALID_LEDGER', 'message', '该进化记录无法回滚'));
    END IF;
    v_current := CASE WHEN v_entry.target = 'USER.md' THEN v_mem.user_md ELSE v_mem.memory_md END;
    IF v_current <> v_entry.after_content THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'HASH_MISMATCH', 'message', '当前内容已被后续修改，请先回滚更新的记录'));
    END IF;
    IF v_entry.target = 'USER.md' THEN
      UPDATE public.anxinya_family_memories SET user_md = v_entry.before_content, updated_at = now() WHERE family_code = v_code;
    ELSE
      UPDATE public.anxinya_family_memories SET memory_md = v_entry.before_content, updated_at = now() WHERE family_code = v_code;
    END IF;
    UPDATE public.anxinya_family_evolution SET status = 'rolled_back' WHERE id = v_entry.id;
    INSERT INTO public.anxinya_family_evolution (
      family_code, target, before_content, after_content, before_sha256, after_sha256,
      reason, trigger_session_id, status, rollback_of
    ) VALUES (
      v_code, v_entry.target, v_entry.after_content, v_entry.before_content,
      v_entry.after_sha256, v_entry.before_sha256,
      'Rollback #' || v_entry.id, v_entry.trigger_session_id, 'rolled_back', v_entry.id
    ) RETURNING id INTO v_new_id;
    RETURN jsonb_build_object('ok', true, 'status', 'rolled_back', 'id', v_entry.id, 'rollbackAuditId', v_new_id);
  END IF;

  RETURN jsonb_build_object('error', jsonb_build_object('code', 'INVALID_ACTION', 'message', '未知操作'));
END;
$$;

REVOKE ALL ON FUNCTION public.anxinya_family_agent_rpc(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anxinya_family_agent_rpc(jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.anxinya_platform_admin_rpc(payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payload jsonb := coalesce(payload, '{}'::jsonb);
  v_action text := coalesce(v_payload->>'action', '');
  v_cfg public.anxinya_platform_config%ROWTYPE;
  v_skill public.anxinya_platform_skills%ROWTYPE;
  v_entry public.anxinya_platform_evolution%ROWTYPE;
  v_row jsonb;
  v_name text;
  v_current text;
  v_new_id bigint;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'ADMIN_FORBIDDEN';
  END IF;

  INSERT INTO public.anxinya_platform_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
  SELECT * INTO v_cfg FROM public.anxinya_platform_config WHERE id = 1;

  IF v_action = 'loadPlatform' THEN
    RETURN jsonb_build_object(
      'config', v_cfg.config,
      'encryptedKeys', v_cfg.encrypted_keys,
      'skills', coalesce((
        SELECT jsonb_agg(jsonb_build_object('name', s.name, 'content', s.content) ORDER BY s.name ASC)
        FROM public.anxinya_platform_skills s
      ), '[]'::jsonb),
      'evolution', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'id', e.id,
          'target', e.target,
          'beforeSha256', e.before_sha256,
          'afterSha256', e.after_sha256,
          'reason', e.reason,
          'triggerSessionId', e.trigger_session_id,
          'status', e.status,
          'rollbackOf', e.rollback_of,
          'createdAt', to_char(e.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
        ) ORDER BY e.id DESC)
        FROM (SELECT * FROM public.anxinya_platform_evolution ORDER BY id DESC LIMIT 100) e
      ), '[]'::jsonb)
    );
  END IF;

  IF v_action = 'saveConfig' THEN
    UPDATE public.anxinya_platform_config
    SET config = coalesce(v_payload->'config', config),
        encrypted_keys = coalesce(v_payload->'encryptedKeys', encrypted_keys),
        updated_at = now()
    WHERE id = 1
    RETURNING * INTO v_cfg;
    RETURN jsonb_build_object('ok', true, 'config', v_cfg.config);
  END IF;

  IF v_action = 'seedSkills' THEN
    IF jsonb_typeof(v_payload->'skills') = 'array' THEN
      FOR v_row IN SELECT * FROM jsonb_array_elements(v_payload->'skills') LOOP
        INSERT INTO public.anxinya_platform_skills (name, content)
        VALUES (v_row->>'name', v_row->>'content')
        ON CONFLICT (name) DO NOTHING;
      END LOOP;
    END IF;
    RETURN jsonb_build_object('ok', true);
  END IF;

  IF v_action = 'writeSkill' THEN
    v_name := btrim(coalesce(v_payload->>'name', ''));
    IF v_name = '' THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'INVALID_SKILL', 'message', '技能名无效'));
    END IF;
    SELECT * INTO v_skill FROM public.anxinya_platform_skills WHERE name = v_name;
    INSERT INTO public.anxinya_platform_evolution (
      target, before_content, after_content, before_sha256, after_sha256,
      reason, trigger_session_id, status, rollback_of
    ) VALUES (
      'skills/' || v_name,
      coalesce(v_payload->>'beforeContent', coalesce(v_skill.content, '')),
      coalesce(v_payload->>'afterContent', ''),
      coalesce(v_payload->>'beforeSha256', ''),
      coalesce(v_payload->>'afterSha256', ''),
      left(coalesce(v_payload->>'reason', 'Skill update'), 500),
      left(coalesce(v_payload->>'triggerSessionId', ''), 128),
      coalesce(v_payload->>'status', 'applied'),
      NULL
    ) RETURNING * INTO v_entry;

    IF v_entry.status = 'applied' THEN
      IF coalesce(v_entry.after_content, '') = '' THEN
        DELETE FROM public.anxinya_platform_skills WHERE name = v_name;
      ELSE
        INSERT INTO public.anxinya_platform_skills (name, content, updated_at)
        VALUES (v_name, v_entry.after_content, now())
        ON CONFLICT (name) DO UPDATE SET content = EXCLUDED.content, updated_at = now();
      END IF;
    END IF;

    RETURN jsonb_build_object(
      'id', v_entry.id,
      'target', v_entry.target,
      'status', v_entry.status,
      'beforeSha256', v_entry.before_sha256,
      'afterSha256', v_entry.after_sha256
    );
  END IF;

  IF v_action = 'rollbackEvolution' THEN
    SELECT * INTO v_entry
    FROM public.anxinya_platform_evolution
    WHERE id = (v_payload->>'id')::bigint
    FOR UPDATE;
    IF NOT FOUND OR v_entry.status <> 'applied' THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'INVALID_LEDGER', 'message', '无法回滚该记录'));
    END IF;
    IF v_entry.target LIKE 'skills/%' THEN
      v_name := substr(v_entry.target, 8);
      SELECT content INTO v_current FROM public.anxinya_platform_skills WHERE name = v_name;
      IF coalesce(v_current, '') <> v_entry.after_content THEN
        RETURN jsonb_build_object('error', jsonb_build_object('code', 'HASH_MISMATCH', 'message', '当前技能内容已被后续修改'));
      END IF;
      IF v_entry.before_content = '' THEN
        DELETE FROM public.anxinya_platform_skills WHERE name = v_name;
      ELSE
        INSERT INTO public.anxinya_platform_skills (name, content, updated_at)
        VALUES (v_name, v_entry.before_content, now())
        ON CONFLICT (name) DO UPDATE SET content = EXCLUDED.content, updated_at = now();
      END IF;
    END IF;
    UPDATE public.anxinya_platform_evolution SET status = 'rolled_back' WHERE id = v_entry.id;
    INSERT INTO public.anxinya_platform_evolution (
      target, before_content, after_content, before_sha256, after_sha256,
      reason, trigger_session_id, status, rollback_of
    ) VALUES (
      v_entry.target, v_entry.after_content, v_entry.before_content,
      v_entry.after_sha256, v_entry.before_sha256,
      'Rollback #' || v_entry.id, v_entry.trigger_session_id, 'rolled_back', v_entry.id
    ) RETURNING id INTO v_new_id;
    RETURN jsonb_build_object('ok', true, 'status', 'rolled_back', 'id', v_entry.id, 'rollbackAuditId', v_new_id);
  END IF;

  IF v_action = 'listFamilies' THEN
    RETURN jsonb_build_object(
      'families',
      coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'familyCode', f.family_code,
          'familyName', f.family_name,
          'babyNames', f.baby_names,
          'memberCount', (SELECT count(*)::int FROM public.anxinya_members m WHERE m.family_code = f.family_code),
          'sessionCount', (SELECT count(*)::int FROM public.anxinya_agent_sessions s WHERE s.family_code = f.family_code),
          'updatedAt', to_char(f.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
        ) ORDER BY f.updated_at DESC)
        FROM (SELECT * FROM public.anxinya_families ORDER BY updated_at DESC LIMIT 100) f
      ), '[]'::jsonb)
    );
  END IF;

  RETURN jsonb_build_object('error', jsonb_build_object('code', 'INVALID_ACTION', 'message', '未知管理操作'));
END;
$$;

REVOKE ALL ON FUNCTION public.anxinya_platform_admin_rpc(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anxinya_platform_admin_rpc(jsonb) TO service_role;
