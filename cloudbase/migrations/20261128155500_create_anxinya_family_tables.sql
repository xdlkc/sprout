CREATE TABLE public.anxinya_families (
  family_code varchar(8) PRIMARY KEY CHECK (family_code ~ '^[A-Z0-9]{8}$'),
  family_name text NOT NULL DEFAULT '我的家庭',
  baby_names jsonb NOT NULL DEFAULT '[]'::jsonb,
  snapshot jsonb NOT NULL,
  revision bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.anxinya_members (
  member_id varchar(32) PRIMARY KEY,
  family_code varchar(8) NOT NULL REFERENCES public.anxinya_families(family_code) ON DELETE CASCADE,
  openid varchar(128) NOT NULL,
  role varchar(32) NOT NULL,
  nickname varchar(32) NOT NULL,
  prefs jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (family_code, openid)
);

CREATE INDEX idx_anxinya_members_openid ON public.anxinya_members (openid);
CREATE INDEX idx_anxinya_members_family_code ON public.anxinya_members (family_code);

CREATE TABLE public.anxinya_creation_receipts (
  receipt_id varchar(32) PRIMARY KEY,
  openid varchar(128) NOT NULL,
  family_code varchar(8) NOT NULL REFERENCES public.anxinya_families(family_code) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.anxinya_families ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_creation_receipts ENABLE ROW LEVEL SECURITY;

GRANT ALL ON public.anxinya_families TO service_role;
GRANT ALL ON public.anxinya_members TO service_role;
GRANT ALL ON public.anxinya_creation_receipts TO service_role;
