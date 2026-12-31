-- Better Auth saves the address of people's Google pictures, which nothing shows. A trigger also stops the version of the
-- Worker that's online while this runs, or that it goes back to.
CREATE FUNCTION "forget_picture"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."image" := NULL;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER "users_forget_picture" BEFORE INSERT OR UPDATE ON "users" FOR EACH ROW EXECUTE FUNCTION "forget_picture"();--> statement-breakpoint
UPDATE "users" SET "image" = NULL WHERE "image" IS NOT NULL;
