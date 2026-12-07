-- Backup diário automático no Google Drive
CREATE TABLE "CloudBackup" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "refreshTokenEnc" TEXT,
    "googleEmail" VARCHAR(254),
    "folderId" VARCHAR(200),
    "passwordEnc" TEXT,
    "connectedAt" TIMESTAMP(3),
    "connectedByEmail" VARCHAR(254),
    "oauthStateHash" VARCHAR(64),
    "oauthStateExpiresAt" TIMESTAMP(3),
    "pendingPasswordEnc" TEXT,
    "runningSince" TIMESTAMP(3),
    "lastRunAt" TIMESTAMP(3),
    "lastSuccessAt" TIMESTAMP(3),
    "lastError" VARCHAR(500),
    "lastFileName" VARCHAR(200),
    "lastBytes" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CloudBackup_pkey" PRIMARY KEY ("id")
);
