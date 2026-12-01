-- Il saldo proprio del conto non e piu un Pocket con un nome suo: nelle
-- liste compare come "Conto" sotto il nome del conto.
UPDATE "accounts" SET "name" = 'Conto'
WHERE "is_default" = true AND "name" IN ('Principale', 'Non assegnato', 'Libero');
