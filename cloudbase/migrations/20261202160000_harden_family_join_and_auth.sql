-- Add per-family join lock (`join_locked`, default false), member `setJoinLock` RPC,
-- locked-family protection on `previewFamily` / `joinFamily`, and admin `setFamilyJoinLock`.
BEGIN;

ALTER TABLE public.anxinya_families
  ADD COLUMN IF NOT EXISTS join_locked boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.anxinya_build_result(p_code text, p_openid text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me public.anxinya_members%ROWTYPE;
  v_fam public.anxinya_families%ROWTYPE;
  v_members jsonb;
BEGIN
  SELECT * INTO v_me
  FROM public.anxinya_members
  WHERE member_id = public.anxinya_member_id(p_code, p_openid)
    AND family_code = p_code
    AND openid = p_openid;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', jsonb_build_object('code', 'FORBIDDEN', 'message', '请先确认加入该家庭'));
  END IF;

  SELECT * INTO v_fam
  FROM public.anxinya_families
  WHERE family_code = p_code;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', jsonb_build_object('code', 'NOT_FOUND', 'message', '未找到这个家庭码'));
  END IF;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object('id', m.member_id, 'role', m.role, 'nickname', m.nickname)
      ORDER BY m.member_id ASC
    ),
    '[]'::jsonb
  )
  INTO v_members
  FROM public.anxinya_members m
  WHERE m.family_code = p_code;

  RETURN jsonb_build_object(
    'openid', p_openid,
    'activeFamilyCode', p_code,
    'familyCode', p_code,
    'familyName', v_fam.family_name,
    'babyNames', v_fam.baby_names,
    'aiEnabled', coalesce(v_fam.ai_enabled, false),
    'joinLocked', coalesce(v_fam.join_locked, false),
    'revision', v_fam.revision,
    'member', jsonb_build_object(
      'id', v_me.member_id,
      'role', v_me.role,
      'nickname', v_me.nickname,
      'prefs', v_me.prefs
    ),
    'members', v_members,
    'snapshot', v_fam.snapshot,
    'mediaFiles', public.anxinya_extract_media(p_code, v_fam.snapshot)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.anxinya_rpc(payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payload jsonb := coalesce(payload, '{}'::jsonb);
  v_token text := btrim(coalesce(v_payload->>'clientToken', ''));
  v_action text := coalesce(v_payload->>'action', '');
  v_jwt_role text := coalesce(auth.role(), '');
  v_jwt_uid text := btrim(coalesce(auth.uid(), ''));
  v_openid text := '';
  v_legacy_openid text := '';
  v_code text;
  v_preferred text;
  v_member_input jsonb;
  v_profile jsonb;
  v_fam public.anxinya_families%ROWTYPE;
  v_prev public.anxinya_members%ROWTYPE;
  v_receipt_id text;
  v_existing_code text;
  v_candidate text;
  v_snapshot jsonb;
  v_names jsonb;
  v_expected_rev bigint;
  v_families jsonb;
  v_count int;
  v_base jsonb;
  v_locked boolean;
  i int;
BEGIN
  IF v_jwt_role = 'authenticated' AND v_jwt_uid <> '' AND v_jwt_uid <> 'anon' THEN
    v_openid := v_jwt_uid;
    IF char_length(v_token) >= 24 AND char_length(v_token) <= 256 AND v_token ~ '^[A-Za-z0-9._-]+$' THEN
      v_legacy_openid := 'tcb_' || substr(
        encode(sha256(convert_to('anxinya:sprout:pepper:v1:' || v_token, 'UTF8')), 'hex'),
        1,
        28
      );
      IF EXISTS (SELECT 1 FROM public.anxinya_members m WHERE m.openid = v_legacy_openid) THEN
        INSERT INTO public.anxinya_members (member_id, family_code, openid, role, nickname, prefs, created_at, updated_at)
        SELECT
          public.anxinya_member_id(m.family_code, v_openid),
          m.family_code,
          v_openid,
          m.role,
          m.nickname,
          m.prefs,
          m.created_at,
          now()
        FROM public.anxinya_members m
        WHERE m.openid = v_legacy_openid
        ON CONFLICT (member_id) DO NOTHING;

        DELETE FROM public.anxinya_members WHERE openid = v_legacy_openid;
      END IF;

      UPDATE public.anxinya_creation_receipts
      SET openid = v_openid
      WHERE openid = v_legacy_openid;
    END IF;
  ELSIF char_length(v_token) >= 24 AND char_length(v_token) <= 256 AND v_token ~ '^[A-Za-z0-9._-]+$' THEN
    v_openid := 'tcb_' || substr(
      encode(sha256(convert_to('anxinya:sprout:pepper:v1:' || v_token, 'UTF8')), 'hex'),
      1,
      28
    );
  END IF;

  IF v_openid = '' THEN
    RETURN jsonb_build_object('error', jsonb_build_object('code', 'UNAUTHENTICATED', 'message', '需要微信身份'));
  END IF;

  v_member_input := coalesce(
    v_payload->'member',
    jsonb_build_object(
      'role', v_payload->'role',
      'nickname', v_payload->'nickname',
      'prefs', v_payload->'prefs'
    )
  );

  IF v_action = 'createFamily' THEN
    v_receipt_id := substr(
      encode(
        sha256(
          convert_to(
            'creation:' || v_openid || ':' || left(coalesce(nullif(v_payload->>'creationId', ''), gen_random_uuid()::text), 128),
            'UTF8'
          )
        ),
        'hex'
      ),
      1,
      32
    );

    SELECT r.family_code INTO v_existing_code
    FROM public.anxinya_creation_receipts r
    WHERE r.receipt_id = v_receipt_id AND r.openid = v_openid;

    IF FOUND THEN
      RETURN public.anxinya_build_result(v_existing_code, v_openid);
    END IF;

    v_snapshot := v_payload->'snapshot';
    IF jsonb_typeof(v_snapshot->'babies') <> 'array' OR jsonb_array_length(v_snapshot->'babies') = 0 THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'INVALID_SNAPSHOT', 'message', '家庭至少需要一份宝宝档案'));
    END IF;

    v_locked := lower(btrim(coalesce(v_payload->>'joinLocked', v_payload->>'join_locked', 'false'))) IN ('true', 't', '1');
    v_names := public.anxinya_snapshot_names(v_snapshot);
    v_code := public.anxinya_valid_code(v_payload->>'familyCode');
    IF v_code ~ '^[A-HJ-NP-Z2-9]{8}$' THEN
      v_candidate := v_code;
    ELSE
      v_candidate := public.anxinya_generate_code();
    END IF;

    FOR i IN 1..20 LOOP
      IF NOT public.anxinya_validate_media(v_candidate, v_snapshot) THEN
        RETURN jsonb_build_object('error', jsonb_build_object('code', 'INVALID_MEDIA', 'message', '媒体文件不属于当前家庭'));
      END IF;

      INSERT INTO public.anxinya_families (family_code, family_name, baby_names, snapshot, join_locked, revision)
      VALUES (
        v_candidate,
        v_names->>'family_name',
        v_names->'baby_names',
        v_snapshot,
        v_locked,
        1
      )
      ON CONFLICT (family_code) DO NOTHING;

      IF FOUND THEN
        v_profile := public.anxinya_normalize_member(v_member_input);
        INSERT INTO public.anxinya_members (member_id, family_code, openid, role, nickname, prefs)
        VALUES (
          public.anxinya_member_id(v_candidate, v_openid),
          v_candidate,
          v_openid,
          v_profile->>'role',
          v_profile->>'nickname',
          v_profile->'prefs'
        )
        ON CONFLICT (member_id) DO UPDATE
        SET role = EXCLUDED.role,
            nickname = EXCLUDED.nickname,
            prefs = EXCLUDED.prefs,
            updated_at = now();

        INSERT INTO public.anxinya_creation_receipts (receipt_id, openid, family_code)
        VALUES (v_receipt_id, v_openid, v_candidate)
        ON CONFLICT (receipt_id) DO NOTHING;

        RETURN public.anxinya_build_result(v_candidate, v_openid);
      END IF;

      v_candidate := public.anxinya_generate_code();
    END LOOP;

    RETURN jsonb_build_object('error', jsonb_build_object('code', 'CODE_BUSY', 'message', '请重试生成家庭码'));
  END IF;

  v_code := public.anxinya_valid_code(v_payload->>'familyCode');

  IF v_action = 'bootstrap' THEN
    SELECT coalesce(
      jsonb_agg(
        jsonb_build_object(
          'familyCode', f.family_code,
          'familyName', f.family_name,
          'babyNames', f.baby_names
        )
        ORDER BY m.member_id ASC
      ),
      '[]'::jsonb
    )
    INTO v_families
    FROM public.anxinya_members m
    JOIN public.anxinya_families f ON f.family_code = m.family_code
    WHERE m.openid = v_openid;

    IF coalesce(v_payload->>'familyCode', '') <> '' THEN
      IF v_code = '' OR NOT EXISTS (
        SELECT 1 FROM public.anxinya_members m WHERE m.family_code = v_code AND m.openid = v_openid
      ) THEN
        RETURN jsonb_build_object('error', jsonb_build_object('code', 'FORBIDDEN', 'message', '请先确认加入该家庭'));
      END IF;
    END IF;

    v_preferred := public.anxinya_valid_code(v_payload->>'preferredFamilyCode');
    IF v_code = '' THEN
      SELECT m.family_code INTO v_code
      FROM public.anxinya_members m
      WHERE m.openid = v_openid AND m.family_code = v_preferred
      LIMIT 1;
    END IF;
    IF coalesce(v_code, '') = '' THEN
      SELECT m.family_code INTO v_code
      FROM public.anxinya_members m
      WHERE m.openid = v_openid
      ORDER BY m.member_id ASC
      LIMIT 1;
    END IF;

    IF coalesce(v_code, '') = '' THEN
      RETURN jsonb_build_object(
        'openid', v_openid,
        'families', v_families,
        'activeFamilyCode', '',
        'member', null,
        'members', '[]'::jsonb,
        'snapshot', null
      );
    END IF;

    v_base := public.anxinya_build_result(v_code, v_openid);
    IF v_base ? 'error' THEN
      RETURN v_base;
    END IF;
    RETURN v_base || jsonb_build_object('families', v_families);
  END IF;

  IF v_code = '' THEN
    RETURN jsonb_build_object('error', jsonb_build_object('code', 'INVALID_CODE', 'message', '请输入含数字和字母的8位家庭码'));
  END IF;

  IF v_action = 'previewFamily' THEN
    SELECT * INTO v_fam FROM public.anxinya_families WHERE family_code = v_code;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'NOT_FOUND', 'message', '未找到这个家庭码'));
    END IF;
    IF coalesce(v_fam.join_locked, false) AND NOT EXISTS (
      SELECT 1 FROM public.anxinya_members m
      WHERE m.member_id = public.anxinya_member_id(v_code, v_openid)
        AND m.family_code = v_code
        AND m.openid = v_openid
    ) THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'FAMILY_LOCKED', 'message', '该家庭已开启成员锁定，请让家人先在「我的」页解锁后再加入'));
    END IF;
    SELECT count(*)::int INTO v_count FROM public.anxinya_members WHERE family_code = v_code;
    RETURN jsonb_build_object(
      'familyCode', v_code,
      'familyName', v_fam.family_name,
      'babyNames', v_fam.baby_names,
      'memberCount', v_count,
      'joinLocked', coalesce(v_fam.join_locked, false)
    );
  END IF;

  IF v_action = 'joinFamily' THEN
    SELECT * INTO v_fam FROM public.anxinya_families WHERE family_code = v_code FOR SHARE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'NOT_FOUND', 'message', '未找到这个家庭码'));
    END IF;

    SELECT * INTO v_prev
    FROM public.anxinya_members
    WHERE member_id = public.anxinya_member_id(v_code, v_openid)
      AND family_code = v_code
      AND openid = v_openid;

    IF NOT FOUND AND coalesce(v_fam.join_locked, false) THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'FAMILY_LOCKED', 'message', '该家庭已开启成员锁定，请让家人先在「我的」页解锁后再加入'));
    END IF;

    IF FOUND THEN
      v_profile := public.anxinya_normalize_member(v_member_input, v_prev.role, v_prev.nickname, v_prev.prefs);
    ELSE
      v_profile := public.anxinya_normalize_member(v_member_input);
    END IF;

    INSERT INTO public.anxinya_members (member_id, family_code, openid, role, nickname, prefs)
    VALUES (
      public.anxinya_member_id(v_code, v_openid),
      v_code,
      v_openid,
      v_profile->>'role',
      v_profile->>'nickname',
      v_profile->'prefs'
    )
    ON CONFLICT (member_id) DO UPDATE
    SET role = EXCLUDED.role,
        nickname = EXCLUDED.nickname,
        prefs = EXCLUDED.prefs,
        updated_at = now();

    RETURN public.anxinya_build_result(v_code, v_openid);
  END IF;

  IF v_action = 'setJoinLock' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.anxinya_members m
      WHERE m.member_id = public.anxinya_member_id(v_code, v_openid)
        AND m.family_code = v_code
        AND m.openid = v_openid
    ) THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'FORBIDDEN', 'message', '请先确认加入该家庭'));
    END IF;

    v_locked := lower(btrim(coalesce(v_payload->>'joinLocked', v_payload->>'join_locked', 'false'))) IN ('true', 't', '1');
    UPDATE public.anxinya_families
    SET join_locked = v_locked,
        updated_at = now()
    WHERE family_code = v_code;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'NOT_FOUND', 'message', '未找到这个家庭码'));
    END IF;

    RETURN public.anxinya_build_result(v_code, v_openid);
  END IF;

  IF v_action = 'updateMember' THEN
    SELECT * INTO v_prev
    FROM public.anxinya_members
    WHERE member_id = public.anxinya_member_id(v_code, v_openid)
      AND family_code = v_code
      AND openid = v_openid;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'FORBIDDEN', 'message', '请先确认加入该家庭'));
    END IF;

    v_profile := public.anxinya_normalize_member(v_member_input, v_prev.role, v_prev.nickname, v_prev.prefs);
    UPDATE public.anxinya_members
    SET role = v_profile->>'role',
        nickname = v_profile->>'nickname',
        prefs = v_profile->'prefs',
        updated_at = now()
    WHERE member_id = v_prev.member_id;

    RETURN public.anxinya_build_result(v_code, v_openid);
  END IF;

  IF v_action = 'getFamilyState' THEN
    RETURN public.anxinya_build_result(v_code, v_openid);
  END IF;

  IF v_action = 'saveFamilySnapshot' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.anxinya_members m
      WHERE m.member_id = public.anxinya_member_id(v_code, v_openid)
        AND m.family_code = v_code
        AND m.openid = v_openid
    ) THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'FORBIDDEN', 'message', '请先确认加入该家庭'));
    END IF;

    v_snapshot := v_payload->'snapshot';
    IF v_snapshot IS NULL THEN
      RETURN public.anxinya_build_result(v_code, v_openid);
    END IF;

    IF jsonb_typeof(v_snapshot->'babies') <> 'array' OR jsonb_array_length(v_snapshot->'babies') = 0 THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'INVALID_SNAPSHOT', 'message', '家庭至少需要一份宝宝档案'));
    END IF;

    IF NOT public.anxinya_validate_media(v_code, v_snapshot) THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'INVALID_MEDIA', 'message', '媒体文件不属于当前家庭'));
    END IF;

    SELECT * INTO v_fam
    FROM public.anxinya_families
    WHERE family_code = v_code
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'NOT_FOUND', 'message', '未找到这个家庭码'));
    END IF;

    IF v_payload ? 'expectedRevision' AND jsonb_typeof(v_payload->'expectedRevision') = 'number' THEN
      v_expected_rev := (v_payload->>'expectedRevision')::bigint;
      IF v_fam.revision <> v_expected_rev THEN
        RETURN jsonb_build_object(
          'conflict', true,
          'revision', v_fam.revision,
          'snapshot', v_fam.snapshot
        );
      END IF;
    END IF;

    v_names := public.anxinya_snapshot_names(v_snapshot);
    UPDATE public.anxinya_families
    SET snapshot = v_snapshot,
        family_name = v_names->>'family_name',
        baby_names = v_names->'baby_names',
        revision = v_fam.revision + 1,
        updated_at = now()
    WHERE family_code = v_code;

    RETURN public.anxinya_build_result(v_code, v_openid);
  END IF;

  RETURN jsonb_build_object('error', jsonb_build_object('code', 'INVALID_ACTION', 'message', '未知操作'));
END;
$$;

CREATE OR REPLACE FUNCTION anxinya_agent_private.anxinya_platform_admin_rpc(payload jsonb DEFAULT '{}'::jsonb)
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
  v_fam public.anxinya_families%ROWTYPE;
  v_row jsonb;
  v_name text;
  v_code text;
  v_enabled boolean;
  v_locked boolean;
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
          'code', f.family_code,
          'familyCode', f.family_code,
          'familyName', f.family_name,
          'aiEnabled', coalesce(f.ai_enabled, false),
          'joinLocked', coalesce(f.join_locked, false),
          'babies', coalesce(
            (
              SELECT jsonb_agg(coalesce(nullif(btrim(b->>'name'), ''), '宝宝'))
              FROM jsonb_array_elements(
                CASE WHEN jsonb_typeof(f.snapshot->'babies') = 'array' THEN f.snapshot->'babies' ELSE '[]'::jsonb END
              ) b
            ),
            CASE
              WHEN jsonb_typeof(f.snapshot->'baby') = 'object' AND coalesce(btrim(f.snapshot->'baby'->>'name'), '') <> ''
                THEN jsonb_build_array(btrim(f.snapshot->'baby'->>'name'))
              WHEN jsonb_typeof(f.baby_names) = 'array' THEN f.baby_names
              ELSE '[]'::jsonb
            END
          ),
          'babyNames', coalesce(
            (
              SELECT jsonb_agg(coalesce(nullif(btrim(b->>'name'), ''), '宝宝'))
              FROM jsonb_array_elements(
                CASE WHEN jsonb_typeof(f.snapshot->'babies') = 'array' THEN f.snapshot->'babies' ELSE '[]'::jsonb END
              ) b
            ),
            CASE
              WHEN jsonb_typeof(f.snapshot->'baby') = 'object' AND coalesce(btrim(f.snapshot->'baby'->>'name'), '') <> ''
                THEN jsonb_build_array(btrim(f.snapshot->'baby'->>'name'))
              WHEN jsonb_typeof(f.baby_names) = 'array' THEN f.baby_names
              ELSE '[]'::jsonb
            END
          ),
          'memberCount', greatest(
            (SELECT count(*)::int FROM public.anxinya_members m WHERE m.family_code = f.family_code),
            CASE WHEN jsonb_typeof(f.snapshot->'members') = 'array' THEN jsonb_array_length(f.snapshot->'members') ELSE 0 END
          ),
          'recordCount', coalesce((
            SELECT sum(
              CASE WHEN jsonb_typeof(b->'records') = 'array' THEN jsonb_array_length(b->'records') ELSE 0 END
            )::int
            FROM jsonb_array_elements(
              CASE WHEN jsonb_typeof(f.snapshot->'babies') = 'array' THEN f.snapshot->'babies' ELSE '[]'::jsonb END
            ) b
          ), 0) + CASE WHEN jsonb_typeof(f.snapshot->'records') = 'array' THEN jsonb_array_length(f.snapshot->'records') ELSE 0 END,
          'sessionCount', (SELECT count(*)::int FROM public.anxinya_agent_sessions s WHERE s.family_code = f.family_code),
          'revision', f.revision,
          'updatedAt', to_char(f.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
        ) ORDER BY f.updated_at DESC)
        FROM (SELECT * FROM public.anxinya_families ORDER BY updated_at DESC LIMIT 200) f
      ), '[]'::jsonb)
    );
  END IF;

  IF v_action = 'setFamilyAiAccess' THEN
    v_code := upper(btrim(coalesce(nullif(btrim(v_payload->>'code'), ''), v_payload->>'familyCode', '')));
    v_enabled := CASE
      WHEN lower(btrim(coalesce(v_payload->>'aiEnabled', v_payload->>'ai_enabled', 'false'))) IN ('true', 't', '1')
        THEN true
      ELSE false
    END;
    IF v_code = '' THEN
      RAISE EXCEPTION 'FAMILY_NOT_FOUND';
    END IF;
    UPDATE public.anxinya_families
    SET ai_enabled = v_enabled,
        updated_at = now()
    WHERE family_code = v_code
    RETURNING * INTO v_fam;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'FAMILY_NOT_FOUND';
    END IF;

    RETURN jsonb_build_object(
      'code', v_fam.family_code,
      'familyCode', v_fam.family_code,
      'aiEnabled', v_fam.ai_enabled,
      'joinLocked', coalesce(v_fam.join_locked, false),
      'updatedAt', to_char(v_fam.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
    );
  END IF;

  IF v_action = 'setFamilyJoinLock' THEN
    v_code := upper(btrim(coalesce(nullif(btrim(v_payload->>'code'), ''), v_payload->>'familyCode', '')));
    v_locked := CASE
      WHEN lower(btrim(coalesce(v_payload->>'joinLocked', v_payload->>'join_locked', 'false'))) IN ('true', 't', '1')
        THEN true
      ELSE false
    END;
    IF v_code = '' THEN
      RAISE EXCEPTION 'FAMILY_NOT_FOUND';
    END IF;
    UPDATE public.anxinya_families
    SET join_locked = v_locked,
        updated_at = now()
    WHERE family_code = v_code
    RETURNING * INTO v_fam;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'FAMILY_NOT_FOUND';
    END IF;

    RETURN jsonb_build_object(
      'code', v_fam.family_code,
      'familyCode', v_fam.family_code,
      'aiEnabled', coalesce(v_fam.ai_enabled, false),
      'joinLocked', v_fam.join_locked,
      'updatedAt', to_char(v_fam.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
    );
  END IF;

  RETURN jsonb_build_object('error', jsonb_build_object('code', 'INVALID_ACTION', 'message', '未知管理操作'));
END;
$$;

GRANT EXECUTE ON FUNCTION public.anxinya_rpc(jsonb) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.anxinya_build_result(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SCHEMA anxinya_agent_private FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA anxinya_agent_private FROM PUBLIC, anon, authenticated, service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anxinya_app') THEN
    GRANT EXECUTE ON FUNCTION public.anxinya_rpc(jsonb) TO anxinya_app;
    REVOKE ALL ON FUNCTION public.anxinya_build_result(text, text) FROM anxinya_app;
    REVOKE ALL ON SCHEMA anxinya_agent_private FROM anxinya_app;
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA anxinya_agent_private FROM anxinya_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anxinya_owner') THEN
    ALTER FUNCTION public.anxinya_build_result(text, text) OWNER TO anxinya_owner;
    ALTER FUNCTION public.anxinya_rpc(jsonb) OWNER TO anxinya_owner;
    ALTER FUNCTION anxinya_agent_private.anxinya_platform_admin_rpc(jsonb) OWNER TO anxinya_owner;
    GRANT USAGE ON SCHEMA anxinya_agent_private TO anxinya_owner;
    GRANT EXECUTE ON FUNCTION public.anxinya_build_result(text, text) TO anxinya_owner;
    GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA anxinya_agent_private TO anxinya_owner;
  END IF;
END
$$;

COMMIT;
