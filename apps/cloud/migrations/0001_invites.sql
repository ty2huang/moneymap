CREATE TABLE "join_requests" (
	"household_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"asked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "join_requests_household_id_user_id_pk" PRIMARY KEY("household_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "households" ADD COLUMN "invite_code" text;--> statement-breakpoint
ALTER TABLE "households" ADD COLUMN "suggested_role" "role" DEFAULT 'viewer' NOT NULL;--> statement-breakpoint
ALTER TABLE "join_requests" ADD CONSTRAINT "join_requests_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "join_requests" ADD CONSTRAINT "join_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "join_requests_user" ON "join_requests" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "households" ADD CONSTRAINT "households_invite_code_unique" UNIQUE("invite_code");--> statement-breakpoint
ALTER TABLE "households" ADD CONSTRAINT "households_suggested_role" CHECK ("households"."suggested_role" <> 'owner');