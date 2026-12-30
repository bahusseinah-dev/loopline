CREATE TABLE "user_specialties" (
	"user_id" uuid NOT NULL,
	"specialty" text NOT NULL,
	CONSTRAINT "user_specialties_pk" PRIMARY KEY("user_id","specialty"),
	CONSTRAINT "user_specialties_specialty_check" CHECK ("user_specialties"."specialty" in ('frontend', 'backend', 'database', 'mobile'))
);
--> statement-breakpoint
ALTER TABLE "user_specialties" ADD CONSTRAINT "user_specialties_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;