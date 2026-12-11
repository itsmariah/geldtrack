-- CreateTable
CREATE TABLE "ApelidoDescricao" (
    "id" SERIAL NOT NULL,
    "familiaId" INTEGER NOT NULL,
    "chave" TEXT NOT NULL,
    "descricao" TEXT NOT NULL,
    "categoria" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApelidoDescricao_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ApelidoDescricao_familiaId_chave_key" ON "ApelidoDescricao"("familiaId", "chave");

-- AddForeignKey
ALTER TABLE "ApelidoDescricao" ADD CONSTRAINT "ApelidoDescricao_familiaId_fkey" FOREIGN KEY ("familiaId") REFERENCES "Familia"("id") ON DELETE CASCADE ON UPDATE CASCADE;
