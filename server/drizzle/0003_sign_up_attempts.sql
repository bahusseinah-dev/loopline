CREATE TABLE "sign_up_attempts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"password_hash" text NOT NULL,
	"locale" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sign_up_attempts_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "sign_up_attempts_locale_check" CHECK ("sign_up_attempts"."locale" in ('ar', 'en'))
);
--> statement-breakpoint
ALTER TABLE "verification_codes" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "verification_codes" ADD COLUMN "sign_up_attempt_id" uuid;--> statement-breakpoint
ALTER TABLE "verification_codes" ADD CONSTRAINT "verification_codes_sign_up_attempt_id_sign_up_attempts_id_fk" FOREIGN KEY ("sign_up_attempt_id") REFERENCES "public"."sign_up_attempts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "verification_codes_sign_up_attempt_id_index" ON "verification_codes" USING btree ("sign_up_attempt_id");--> statement-breakpoint
ALTER TABLE "verification_codes" ADD CONSTRAINT "verification_codes_owner_check" CHECK (case when "verification_codes"."purpose" = 'sign_up'
        then "verification_codes"."sign_up_attempt_id" is not null and "verification_codes"."user_id" is null
        else "verification_codes"."user_id" is not null and "verification_codes"."sign_up_attempt_id" is null end);