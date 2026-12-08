-- migration-phase: expand
CREATE TABLE "nightly_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"ok" boolean,
	"failed_steps" text[] DEFAULT '{}'::text[] NOT NULL,
	"revoke_failures" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "nightly_runs_revoke_failures_check" CHECK ("nightly_runs"."revoke_failures" >= 0),
	CONSTRAINT "nightly_runs_finished_check" CHECK (("nightly_runs"."finished_at" IS NULL) = ("nightly_runs"."ok" IS NULL))
);
--> statement-breakpoint
CREATE INDEX "nightly_runs_started_at_idx" ON "nightly_runs" USING btree ("started_at");
