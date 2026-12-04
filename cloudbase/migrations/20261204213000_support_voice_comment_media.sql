-- Album voice comments: validate and sign the per-family audio attachment stored on
-- babies[].comments.<id>.audio alongside journal record media.
BEGIN;

CREATE OR REPLACE FUNCTION public.anxinya_validate_media(p_code text, p_snapshot jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_baby jsonb;
  v_rec jsonb;
  v_item jsonb;
  v_day_kv record;
  v_meal jsonb;
  v_val text;
  v_comment jsonb;
  v_pattern text := '^cloud://[A-Za-z0-9_-]+/anxinya/' || p_code || '/anxinya-[A-Za-z0-9-]+\.[A-Za-z0-9]+$';
BEGIN
  IF jsonb_typeof(p_snapshot->'babies') <> 'array' THEN
    RETURN false;
  END IF;

  FOR v_baby IN SELECT value FROM jsonb_array_elements(p_snapshot->'babies') LOOP
    IF jsonb_typeof(v_baby->'records') = 'array' THEN
      FOR v_rec IN SELECT value FROM jsonb_array_elements(v_baby->'records') LOOP
        FOREACH v_val IN ARRAY ARRAY[coalesce(v_rec->>'photo', ''), coalesce(v_rec->>'audio', '')] LOOP
          IF v_val <> '' AND v_val !~ '^/assets/[\w-]+\.\w+$' AND v_val !~ v_pattern THEN
            RETURN false;
          END IF;
        END LOOP;

        IF v_rec ? 'photos' AND jsonb_typeof(v_rec->'photos') <> 'null' THEN
          IF jsonb_typeof(v_rec->'photos') <> 'array' OR jsonb_array_length(v_rec->'photos') > 9 THEN
            RETURN false;
          END IF;
          FOR v_item IN SELECT value FROM jsonb_array_elements(v_rec->'photos') LOOP
            IF jsonb_typeof(v_item) <> 'string' THEN
              RETURN false;
            END IF;
            v_val := v_item #>> '{}';
            IF v_val = '' OR (v_val !~ '^/assets/[\w-]+\.\w+$' AND v_val !~ v_pattern) THEN
              RETURN false;
            END IF;
          END LOOP;
        END IF;
      END LOOP;
    END IF;

    IF jsonb_typeof(v_baby->'days') = 'object' THEN
      FOR v_day_kv IN SELECT key, value FROM jsonb_each(v_baby->'days') LOOP
        IF jsonb_typeof(v_day_kv.value->'meals') = 'array' THEN
          FOR v_meal IN SELECT value FROM jsonb_array_elements(v_day_kv.value->'meals') LOOP
            v_val := coalesce(v_meal->>'photo', '');
            IF v_val <> '' AND v_val !~ '^/assets/[\w-]+\.\w+$' AND v_val !~ v_pattern THEN
              RETURN false;
            END IF;
          END LOOP;
        END IF;
      END LOOP;
    END IF;

    -- Album voice comments keep their recording in the same per-family namespace.
    IF jsonb_typeof(v_baby->'comments') = 'object' THEN
      FOR v_comment IN SELECT value FROM jsonb_each(v_baby->'comments') LOOP
        IF jsonb_typeof(v_comment) = 'object' AND v_comment ? 'audio' AND jsonb_typeof(v_comment->'audio') <> 'null' THEN
          IF jsonb_typeof(v_comment->'audio') <> 'string' THEN
            RETURN false;
          END IF;
          v_val := v_comment->>'audio';
          IF v_val <> '' AND v_val !~ v_pattern THEN
            RETURN false;
          END IF;
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.anxinya_extract_media(p_code text, p_snapshot jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_baby jsonb;
  v_rec jsonb;
  v_item jsonb;
  v_day_kv record;
  v_meal jsonb;
  v_val text;
  v_comment jsonb;
  v_pattern text := '^cloud://[A-Za-z0-9_-]+/anxinya/' || p_code || '/anxinya-[A-Za-z0-9-]+\.[A-Za-z0-9]+$';
  v_set text[] := ARRAY[]::text[];
BEGIN
  IF jsonb_typeof(p_snapshot->'babies') = 'array' THEN
    FOR v_baby IN SELECT value FROM jsonb_array_elements(p_snapshot->'babies') LOOP
      IF jsonb_typeof(v_baby->'records') = 'array' THEN
        FOR v_rec IN SELECT value FROM jsonb_array_elements(v_baby->'records') LOOP
          FOREACH v_val IN ARRAY ARRAY[coalesce(v_rec->>'photo', ''), coalesce(v_rec->>'audio', '')] LOOP
            IF v_val ~ v_pattern AND NOT (v_val = ANY(v_set)) THEN
              v_set := array_append(v_set, v_val);
            END IF;
          END LOOP;

          IF jsonb_typeof(v_rec->'photos') = 'array' THEN
            FOR v_item IN SELECT value FROM jsonb_array_elements(v_rec->'photos') LOOP
              IF jsonb_typeof(v_item) = 'string' THEN
                v_val := v_item #>> '{}';
                IF v_val ~ v_pattern AND NOT (v_val = ANY(v_set)) THEN
                  v_set := array_append(v_set, v_val);
                END IF;
              END IF;
            END LOOP;
          END IF;
        END LOOP;
      END IF;
      IF jsonb_typeof(v_baby->'days') = 'object' THEN
        FOR v_day_kv IN SELECT key, value FROM jsonb_each(v_baby->'days') LOOP
          IF jsonb_typeof(v_day_kv.value->'meals') = 'array' THEN
            FOR v_meal IN SELECT value FROM jsonb_array_elements(v_day_kv.value->'meals') LOOP
              v_val := coalesce(v_meal->>'photo', '');
              IF v_val ~ v_pattern AND NOT (v_val = ANY(v_set)) THEN
                v_set := array_append(v_set, v_val);
              END IF;
            END LOOP;
          END IF;
        END LOOP;
      END IF;
      IF jsonb_typeof(v_baby->'comments') = 'object' THEN
        FOR v_comment IN SELECT value FROM jsonb_each(v_baby->'comments') LOOP
          IF jsonb_typeof(v_comment) = 'object' AND jsonb_typeof(v_comment->'audio') = 'string' THEN
            v_val := v_comment->>'audio';
            IF v_val ~ v_pattern AND NOT (v_val = ANY(v_set)) THEN
              v_set := array_append(v_set, v_val);
            END IF;
          END IF;
        END LOOP;
      END IF;
    END LOOP;
  END IF;
  RETURN to_jsonb(v_set);
END;
$function$;

COMMIT;
