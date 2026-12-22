-- Extension-only migration (NOT loaded by PGlite; run on disposable PostgreSQL / Supabase with PostGIS).
-- Explicitly tracked in EXTENSION_ONLY_MIGRATIONS inside tests/integration/pg-harness.ts.
-- Installs PostGIS in dedicated `gis` schema per Supabase guidance (never pollutes `public` API exposure).

CREATE SCHEMA IF NOT EXISTS gis;
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA gis;

REVOKE ALL ON SCHEMA gis FROM public, anon, authenticated;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT USAGE ON SCHEMA gis TO service_role;
  END IF;
END $$;

ALTER TABLE public.resolution_site_reports
  ADD COLUMN IF NOT EXISTS geom gis.geography(Point, 4326) NULL;

-- Longitude FIRST (SRID 4326: lon=X, lat=Y).
CREATE OR REPLACE FUNCTION public.sync_site_report_geom()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, gis, pg_temp
AS $$
BEGIN
  IF NEW.latitude IS NOT NULL AND NEW.longitude IS NOT NULL
     AND NEW.latitude BETWEEN -90 AND 90
     AND NEW.longitude BETWEEN -180 AND 180
  THEN
    NEW.geom := gis.ST_SetSRID(gis.ST_MakePoint(NEW.longitude, NEW.latitude), 4326)::gis.geography;
  ELSE
    NEW.geom := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_site_report_geom ON public.resolution_site_reports;
CREATE TRIGGER trg_sync_site_report_geom
  BEFORE INSERT OR UPDATE OF latitude, longitude ON public.resolution_site_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_site_report_geom();

UPDATE public.resolution_site_reports
SET geom = gis.ST_SetSRID(gis.ST_MakePoint(longitude, latitude), 4326)::gis.geography
WHERE geom IS NULL
  AND latitude IS NOT NULL
  AND longitude IS NOT NULL
  AND latitude BETWEEN -90 AND 90
  AND longitude BETWEEN -180 AND 180;

CREATE INDEX IF NOT EXISTS idx_resolution_site_reports_geom
  ON public.resolution_site_reports USING gist (geom);
