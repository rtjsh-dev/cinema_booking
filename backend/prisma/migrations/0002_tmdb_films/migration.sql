-- AlterTable
ALTER TABLE "films" ADD COLUMN     "listed" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "synced_at" TIMESTAMPTZ,
ADD COLUMN     "tmdb_id" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "films_tmdb_id_key" ON "films"("tmdb_id");
