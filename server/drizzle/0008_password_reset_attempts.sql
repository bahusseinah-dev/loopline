CREATE TABLE "password_reset_attempts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"email" text NOT NULL,
	"locale" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "password_reset_attempts_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "password_reset_attempts_locale_check" CHECK ("password_reset_attempts"."locale" in ('ar', 'en'))
);
--> statement-breakpoint
ALTER TABLE "verification_codes" DROP CONSTRAINT "verification_codes_owner_check";--> statement-breakpoint
ALTER TABLE "verification_codes" ADD COLUMN "password_reset_attempt_id" uuid;--> statement-breakpoint
ALTER TABLE "verification_codes" ADD CONSTRAINT "verification_codes_password_reset_attempt_id_fk" FOREIGN KEY ("password_reset_attempt_id") REFERENCES "public"."password_reset_attempts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "verification_codes_password_reset_attempt_id_index" ON "verification_codes" USING btree ("password_reset_attempt_id");--> statement-breakpoint
ALTER TABLE "verification_codes" ADD CONSTRAINT "verification_codes_owner_check" CHECK (("verification_codes"."sign_up_attempt_id" is not null) = ("verification_codes"."purpose" = 'sign_up')
        and ("verification_codes"."user_id" is not null) = ("verification_codes"."purpose" = 'new_device')
        and ("verification_codes"."password_reset_attempt_id" is not null) = ("verification_codes"."purpose" = 'password_reset'));