CREATE TYPE "public"."device_kind" AS ENUM('computer', 'phone');--> statement-breakpoint
CREATE TABLE "device_approvals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"session_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"public_key" "bytea" NOT NULL,
	"name" text NOT NULL,
	"kind" "device_kind" NOT NULL,
	"cpace" "bytea" NOT NULL,
	"asked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answer" "bytea",
	"identity_id" "bytea",
	"answer_confirmation" "bytea",
	"confirmation" "bytea",
	CONSTRAINT "device_approvals_session_id_unique" UNIQUE("session_id")
);
--> statement-breakpoint
CREATE TABLE "device_sessions" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"identity_id" "bytea" NOT NULL,
	"public_key" "bytea" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "devices" (
	"identity_id" "bytea" NOT NULL,
	"public_key" "bytea" NOT NULL,
	"name" text NOT NULL,
	"original_name" text NOT NULL,
	"kind" "device_kind" NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	CONSTRAINT "devices_identity_id_public_key_pk" PRIMARY KEY("identity_id","public_key")
);
--> statement-breakpoint
CREATE TABLE "identities" (
	"id" "bytea" PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"newest_since" timestamp with time zone DEFAULT now() NOT NULL,
	"was_kept" boolean DEFAULT false NOT NULL,
	CONSTRAINT "identities_user_number" UNIQUE("user_id","number")
);
--> statement-breakpoint
CREATE TABLE "invites" (
	"key" "bytea" PRIMARY KEY NOT NULL,
	"household_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "statements" (
	"identity_id" "bytea" NOT NULL,
	"number" integer NOT NULL,
	"statement" "bytea" NOT NULL,
	"signature" "bytea" NOT NULL,
	CONSTRAINT "statements_identity_id_number_pk" PRIMARY KEY("identity_id","number")
);
--> statement-breakpoint
ALTER TABLE "join_requests" ADD COLUMN "invite_key" "bytea";--> statement-breakpoint
ALTER TABLE "join_requests" ADD COLUMN "signature" "bytea";--> statement-breakpoint
ALTER TABLE "join_requests" ADD COLUMN "identity_id" "bytea";--> statement-breakpoint
ALTER TABLE "device_approvals" ADD CONSTRAINT "device_approvals_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_approvals" ADD CONSTRAINT "device_approvals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_approvals" ADD CONSTRAINT "device_approvals_identity_id_identities_id_fk" FOREIGN KEY ("identity_id") REFERENCES "public"."identities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_sessions" ADD CONSTRAINT "device_sessions_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_sessions" ADD CONSTRAINT "device_sessions_device" FOREIGN KEY ("identity_id","public_key") REFERENCES "public"."devices"("identity_id","public_key") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_identity_id_identities_id_fk" FOREIGN KEY ("identity_id") REFERENCES "public"."identities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identities" ADD CONSTRAINT "identities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "statements" ADD CONSTRAINT "statements_identity_id_identities_id_fk" FOREIGN KEY ("identity_id") REFERENCES "public"."identities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "device_approvals_user" ON "device_approvals" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "device_sessions_of_device" ON "device_sessions" USING btree ("identity_id","public_key");--> statement-breakpoint
CREATE INDEX "invites_household" ON "invites" USING btree ("household_id");--> statement-breakpoint
ALTER TABLE "join_requests" ADD CONSTRAINT "join_requests_invite_key_invites_key_fk" FOREIGN KEY ("invite_key") REFERENCES "public"."invites"("key") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "join_requests" ADD CONSTRAINT "join_requests_identity_id_identities_id_fk" FOREIGN KEY ("identity_id") REFERENCES "public"."identities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "join_requests" ADD CONSTRAINT "join_requests_invite_key_unique" UNIQUE("invite_key");