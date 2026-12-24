-- Hidden account used by the /admin password sign-in. Never listed as staff or approver.
ALTER TABLE "Employee" ADD COLUMN "isSystem" BOOLEAN NOT NULL DEFAULT false;
