-- Add member viewMode preference (`caregiver` / `viewer`) to `anxinya_normalize_member`.
BEGIN;

CREATE OR REPLACE FUNCTION public.anxinya_normalize_member(
  p_input jsonb,
  p_prev_role text DEFAULT NULL,
  p_prev_nickname text DEFAULT NULL,
  p_prev_prefs jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roles constant text[] := ARRAY['妈妈', '爸爸', '奶奶', '外婆', '爷爷', '外公', '月嫂/育儿嫂', '其他'];
  v_filters constant text[] := ARRAY['全部', '喝奶', '便尿', '睡眠'];
  v_volumes constant int[] := ARRAY[90, 120, 150, 180];
  v_view_modes constant text[] := ARRAY['caregiver', 'viewer'];
  v_in jsonb := coalesce(p_input, '{}'::jsonb);
  v_in_prefs jsonb := coalesce(v_in->'prefs', '{}'::jsonb);
  v_merged_prefs jsonb := coalesce(p_prev_prefs, '{}'::jsonb) || v_in_prefs;
  v_role text;
  v_is_elder boolean;
  v_large boolean;
  v_view_mode text;
  v_haptic boolean;
  v_ml int;
  v_filter text;
  v_fallback_name text;
  v_nickname text;
BEGIN
  IF (v_in->>'role') = ANY(v_roles) THEN
    v_role := v_in->>'role';
  ELSIF p_prev_role = ANY(v_roles) THEN
    v_role := p_prev_role;
  ELSE
    v_role := '妈妈';
  END IF;

  v_is_elder := v_role = ANY(ARRAY['奶奶', '外婆', '爷爷', '外公']);

  IF v_role IS DISTINCT FROM p_prev_role AND v_is_elder AND jsonb_typeof(v_in_prefs->'large') <> 'boolean' THEN
    v_large := true;
  ELSIF jsonb_typeof(v_merged_prefs->'large') = 'boolean' THEN
    v_large := (v_merged_prefs->>'large')::boolean;
  ELSE
    v_large := v_is_elder;
  END IF;

  IF v_role IS DISTINCT FROM p_prev_role AND v_is_elder AND NOT (coalesce(v_in_prefs->>'viewMode', '') = ANY(v_view_modes)) THEN
    v_view_mode := 'viewer';
  ELSIF coalesce(v_merged_prefs->>'viewMode', '') = ANY(v_view_modes) THEN
    v_view_mode := v_merged_prefs->>'viewMode';
  ELSIF v_is_elder THEN
    v_view_mode := 'viewer';
  ELSE
    v_view_mode := 'caregiver';
  END IF;

  IF jsonb_typeof(v_merged_prefs->'haptic') = 'boolean' THEN
    v_haptic := (v_merged_prefs->>'haptic')::boolean;
  ELSE
    v_haptic := true;
  END IF;

  BEGIN
    v_ml := (v_merged_prefs->>'defaultBottleMl')::int;
  EXCEPTION WHEN OTHERS THEN
    v_ml := 120;
  END;
  IF NOT (v_ml = ANY(v_volumes)) THEN
    v_ml := 120;
  END IF;

  IF (v_merged_prefs->>'defaultFilter') = ANY(v_filters) THEN
    v_filter := v_merged_prefs->>'defaultFilter';
  ELSE
    v_filter := '全部';
  END IF;

  IF p_prev_nickname IS NOT NULL AND p_prev_nickname <> '' AND p_prev_nickname IS DISTINCT FROM p_prev_role THEN
    v_fallback_name := p_prev_nickname;
  ELSE
    v_fallback_name := v_role;
  END IF;

  IF v_in ? 'nickname' AND jsonb_typeof(v_in->'nickname') <> 'null' THEN
    v_nickname := left(btrim(v_in->>'nickname'), 16);
  ELSE
    v_nickname := left(btrim(v_fallback_name), 16);
  END IF;
  IF v_nickname = '' THEN
    v_nickname := v_role;
  END IF;

  RETURN jsonb_build_object(
    'role', v_role,
    'nickname', v_nickname,
    'prefs', jsonb_build_object(
      'large', v_large,
      'viewMode', v_view_mode,
      'haptic', v_haptic,
      'defaultBottleMl', v_ml,
      'defaultFilter', v_filter
    )
  );
END;
$$;

COMMIT;
